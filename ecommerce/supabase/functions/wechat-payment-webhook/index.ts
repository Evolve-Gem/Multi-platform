import { createClient } from 'npm:@supabase/supabase-js@2.45.0';
import { Aes } from 'npm:wechatpay-axios-plugin';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

async function decryptTradeState(
  MCH_API_V3_KEY: string,
  associatedData: string,
  nonce: string,
  ciphertext: string
): Promise<{ status: string; order_no: string }> {
  const plaintext = await Aes.AesGcm.decrypt(ciphertext, MCH_API_V3_KEY, nonce, associatedData);
  const obj = JSON.parse(plaintext);
  return {
    status:   (obj.trade_state ?? '').toString() === 'SUCCESS' ? 'SUCCESS' : 'OTHERS',
    order_no: obj.out_trade_no ?? '',
  };
}

/**
 * 微信支付回调 Webhook
 * 接收微信回调 → 解密验证 → 更新订单 → 发放积分（幂等）
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const MCH_API_V3_KEY = Deno.env.get('MCH_API_V3_KEY');
  if (!MCH_API_V3_KEY) {
    console.error('[wechat-payment-webhook] MCH_API_V3_KEY 未配置');
    return new Response(JSON.stringify({ code: 'FAIL', message: '配置错误' }), { status: 500 });
  }

  try {
    const body = await req.json() as {
      resource?: {
        associated_data: string;
        nonce: string;
        ciphertext: string;
      };
    };

    if (!body.resource) throw new Error('无效的回调数据');

    const { status, order_no } = await decryptTradeState(
      MCH_API_V3_KEY,
      body.resource.associated_data,
      body.resource.nonce,
      body.resource.ciphertext,
    );

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    if (status !== 'SUCCESS') {
      // 更新订单状态为 failed
      await supabase
        .from('recharge_orders')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('order_no', order_no)
        .eq('status', 'pending');
      return new Response(JSON.stringify({ code: 'SUCCESS' }), { headers: { 'Content-Type': 'application/json' } });
    }

    // 乐观锁：仅当 status=pending 时才更新，防止重复回调
    const { data: updated, error: updateError } = await supabase
      .from('recharge_orders')
      .update({
        status:    'paid',
        paid_at:   new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('order_no', order_no)
      .eq('status', 'pending')  // 乐观锁条件
      .select('user_id, points, package_name, id')
      .maybeSingle();

    if (updateError) throw new Error(updateError.message);

    if (updated) {
      // 只有本次是第一次 paid 才发放积分
      const { data: addResult, error: addError } = await supabase.rpc('add_points', {
        p_user_id:     updated.user_id,
        p_amount:      updated.points,
        p_type:        'recharge',
        p_description: `充值${updated.package_name}，获得${updated.points}积分`,
        p_related_id:  updated.id,
      });

      if (addError) {
        console.error('[wechat-payment-webhook] 积分发放失败:', addError.message);
      } else {
        const r = addResult as { success: boolean };
        if (!r.success) {
          console.error('[wechat-payment-webhook] 积分发放 RPC 失败');
        }
      }
      console.log(`[wechat-payment-webhook] 订单 ${order_no} 支付成功，发放 ${updated.points} 积分`);
    } else {
      // 已处理过，直接返回成功（幂等）
      console.log(`[wechat-payment-webhook] 订单 ${order_no} 已处理，跳过`);
    }

    return new Response(
      JSON.stringify({ code: 'SUCCESS' }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[wechat-payment-webhook]', msg);
    return new Response(
      JSON.stringify({ code: 'FAIL', message: msg }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
