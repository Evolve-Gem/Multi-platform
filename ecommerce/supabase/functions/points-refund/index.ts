import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/**
 * 积分退还 Edge Function
 * Body: { user_id, amount, description, related_id? }
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { user_id, amount, description, related_id } = await req.json() as {
      user_id: string;
      amount: number;
      description: string;
      related_id?: string;
    };

    if (!user_id || !amount || !description) throw new Error('缺少必要参数');

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data, error } = await supabase.rpc('add_points', {
      p_user_id:     user_id,
      p_amount:      amount,
      p_type:        'refund',
      p_description: description,
      p_related_id:  related_id ?? null,
    });

    if (error) throw new Error(error.message);

    const result = data as { success: boolean; error?: string; tx_id?: string; balance_after?: number };
    if (!result.success) throw new Error(result.error ?? '退还失败');

    return new Response(
      JSON.stringify({ success: true, tx_id: result.tx_id, balance_after: result.balance_after }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[points-refund]', msg);
    return new Response(
      JSON.stringify({ success: false, error: msg }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
