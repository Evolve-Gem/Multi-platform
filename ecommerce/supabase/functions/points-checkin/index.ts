import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const CHECK_IN_POINTS = 50;

/**
 * 签到 Edge Function
 * Body: { user_id }
 * 返回: { success, already_checked_in, points_earned?, balance_after? }
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { user_id } = await req.json() as { user_id: string };
    if (!user_id) throw new Error('缺少 user_id');

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const today = new Date().toISOString().split('T')[0];

    // 检查今日是否已签到
    const { data: existing } = await supabase
      .from('check_in_records')
      .select('id')
      .eq('user_id', user_id)
      .eq('check_in_date', today)
      .maybeSingle();

    if (existing) {
      return new Response(
        JSON.stringify({ success: true, already_checked_in: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 赠送积分（原子操作）
    const { data: addResult, error: addError } = await supabase.rpc('add_points', {
      p_user_id:     user_id,
      p_amount:      CHECK_IN_POINTS,
      p_type:        'check_in',
      p_description: '每日签到奖励',
      p_related_id:  null,
    });

    if (addError) throw new Error(addError.message);

    const result = addResult as { success: boolean; error?: string; balance_after?: number };
    if (!result.success) throw new Error(result.error ?? '积分发放失败');

    // 写入签到记录
    await supabase.from('check_in_records').insert({
      user_id,
      check_in_date: today,
      points_earned: CHECK_IN_POINTS,
    });

    return new Response(
      JSON.stringify({
        success: true,
        already_checked_in: false,
        points_earned: CHECK_IN_POINTS,
        balance_after: result.balance_after,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[points-checkin]', msg);
    return new Response(
      JSON.stringify({ success: false, error: msg }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
