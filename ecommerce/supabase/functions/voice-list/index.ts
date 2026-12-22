import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const QWEN_API_KEY = 'sk-683c3829865e4b6fa5a0847a872c48b5';
const QWEN_CLONE_ENDPOINT =
  'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/customization';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== 'GET') {
    return new Response(
      JSON.stringify({ error: '仅支持 GET 请求' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceKey);

  const ANON_USER_ID = '00000000-0000-0000-0000-000000000001';

  // 从 custom_voices 表查询本地列表
  const { data: localVoices, error: dbError } = await supabase
    .from('custom_voices')
    .select('id, voice_id, voice_name, target_model, audio_file_name, audio_duration, status, created_at')
    .eq('user_id', ANON_USER_ID)
    .order('created_at', { ascending: false });

  if (dbError) {
    console.error('[voice-list] 查询数据库失败:', dbError.message);
    return new Response(
      JSON.stringify({ error: '查询音色列表失败: ' + dbError.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  const voices = Array.isArray(localVoices) ? localVoices : [];

  // 同步远端状态（可选，失败不影响返回）
  try {
    const remoteResp = await fetch(QWEN_CLONE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${QWEN_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'qwen-voice-enrollment',
        input: { action: 'list' },
      }),
    });

    if (remoteResp.ok) {
      const remoteData = await remoteResp.json() as Record<string, unknown>;
      const remoteOutput = remoteData.output as Record<string, unknown> | undefined;
      const remoteList = remoteOutput?.voices as Array<{ voice_id?: string; status?: string }> | undefined;

      if (Array.isArray(remoteList) && remoteList.length > 0) {
        // 批量同步状态
        for (const remoteVoice of remoteList) {
          const rid = remoteVoice.voice_id;
          const rstatus = remoteVoice.status ?? 'active';
          if (!rid) continue;
          const local = voices.find((v) => v.voice_id === rid);
          if (local && local.status !== rstatus) {
            await supabase
              .from('custom_voices')
              .update({ status: rstatus })
              .eq('voice_id', rid);
            local.status = rstatus;
          }
        }
      }
    }
  } catch (err) {
    // 远端同步失败不影响主流程
    console.warn('[voice-list] 远端状态同步失败:', err instanceof Error ? err.message : String(err));
  }

  return new Response(
    JSON.stringify({ voices }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});
