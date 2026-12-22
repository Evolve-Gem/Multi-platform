import { createClient } from 'npm:@supabase/supabase-js@2.45.0';
import { Wechatpay } from 'npm:wechatpay-axios-plugin';
import ShortUniqueId from 'npm:short-unique-id';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function generateOrderNo(): string {
  const uid = new ShortUniqueId({ length: 8 });
  const yymmdd = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return `RCH-${yymmdd}-${uid.rnd()}`;
}

async function createWechatPayUrl(
  MERCHANT_ID: string,
  MERCHANT_APP_ID: string,
  MCH_CERT_SERIAL_NO: string,
  MCH_PRIVATE_KEY: string,
  WECHAT_PAY_PUBLIC_KEY_ID: string,
  WECHAT_PAY_PUBLIC_KEY: string,
  outTradeNo: string,
  amount: number,  // 元
  notifyUrl: string,
  description: string,
) {
  try {
    const wxpay = new Wechatpay({
      mchid: MERCHANT_ID,
      serial: MCH_CERT_SERIAL_NO,
      privateKey: MCH_PRIVATE_KEY,
      certs: { [WECHAT_PAY_PUBLIC_KEY_ID]: WECHAT_PAY_PUBLIC_KEY },
    });
    const res = await wxpay.v3.pay.transactions.native.post(
      {
        mchid: MERCHANT_ID,
        out_trade_no: outTradeNo,
        appid: MERCHANT_APP_ID,
        description,
        notify_url: notifyUrl,
        amount: { total: Math.round(amount * 100) },
      },
      { headers: { 'Wechatpay-Serial': WECHAT_PAY_PUBLIC_KEY_ID } }
    );
    if (res.data.code_url) {
      console.log(`[WeChatPay SUCCESS] outTradeNo=${outTradeNo}, url=${res.data.code_url}`);
      return { success: true, url: res.data.code_url as string };
    }
    console.error(`[WeChatPay FAILED] outTradeNo=${outTradeNo}, error=${res.data.message || JSON.stringify(res.data)}`);
    return { success: false, error: res.data.message || JSON.stringify(res.data) };
  } catch (err: unknown) {
    const e = err as { message?: string };
    console.error(`[WeChatPay ERROR] outTradeNo=${outTradeNo}, error=${e?.message || String(err)}`);
    return { success: false, error: e?.message || String(err) };
  }
}

/**
 * 创建充值订单 Edge Function
 * Body: { user_id, package_id }
 * Returns: { order_no, qr_url, amount, points, package_name }
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const MERCHANT_ID             = Deno.env.get('MERCHANT_ID');
    const MERCHANT_APP_ID         = Deno.env.get('MERCHANT_APP_ID');
    const MCH_CERT_SERIAL_NO      = Deno.env.get('MCH_CERT_SERIAL_NO');
    const MCH_PRIVATE_KEY         = Deno.env.get('MCH_PRIVATE_KEY');
    const WECHAT_PAY_PUBLIC_KEY_ID = Deno.env.get('WECHAT_PAY_PUBLIC_KEY_ID');
    const WECHAT_PAY_PUBLIC_KEY    = Deno.env.get('WECHAT_PAY_PUBLIC_KEY');

    if (!MERCHANT_ID || !MERCHANT_APP_ID || !MCH_CERT_SERIAL_NO || !MCH_PRIVATE_KEY ||
        !WECHAT_PAY_PUBLIC_KEY_ID || !WECHAT_PAY_PUBLIC_KEY) {
      throw new Error('微信支付配置不完整，请在插件中心配置支付密钥');
    }

    const SUPABASE_URL      = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const { user_id, package_id } = await req.json() as { user_id: string; package_id: string };
    if (!user_id || !package_id) throw new Error('缺少必要参数');

    // 套餐配置
    const PACKAGES: Record<string, { name: string; points: number; amount: number }> = {
      trial: { name: '体验包', points: 1000,  amount: 15  },
      basic: { name: '基础包', points: 5000,  amount: 68  },
      pro:   { name: '专业包', points: 15000, amount: 188 },
      team:  { name: '团队包', points: 50000, amount: 568 },
    };
    const pkg = PACKAGES[package_id];
    if (!pkg) throw new Error('无效的套餐');

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 检查用户是否存在
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', user_id)
      .maybeSingle();
    if (!profile) throw new Error('用户不存在');

    const orderNo = generateOrderNo();
    const notifyUrl = `${SUPABASE_URL.replace('/rest/v1', '')}/functions/v1/wechat-payment-webhook`;

    // 生成微信支付二维码
    const payResult = await createWechatPayUrl(
      MERCHANT_ID,
      MERCHANT_APP_ID,
      MCH_CERT_SERIAL_NO,
      MCH_PRIVATE_KEY,
      WECHAT_PAY_PUBLIC_KEY_ID,
      WECHAT_PAY_PUBLIC_KEY,
      orderNo,
      pkg.amount,
      notifyUrl,
      `电商视频生成工具 - ${pkg.name}`,
    );

    if (!payResult.success) throw new Error(`微信支付创建失败: ${payResult.error}`);

    // 保存订单
    const { error: insertError } = await supabase.from('recharge_orders').insert({
      order_no:       orderNo,
      user_id,
      package_name:   pkg.name,
      points:         pkg.points,
      amount:         pkg.amount * 100, // 存分
      status:         'pending',
      payment_method: 'wechat',
      wechat_pay_url: payResult.url,
    });
    if (insertError) throw new Error(`创建订单失败: ${insertError.message}`);

    return new Response(
      JSON.stringify({
        success: true,
        order_no:     orderNo,
        qr_url:       payResult.url,
        amount:       pkg.amount,
        points:       pkg.points,
        package_name: pkg.name,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[create-payment-order]', msg);
    return new Response(
      JSON.stringify({ success: false, error: msg }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
