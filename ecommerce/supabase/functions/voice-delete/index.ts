import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'DELETE, OPTIONS',
};

const QWEN_API_KEY = 'sk-683c3829865e4b6fa5a0847a872c48b5';
const QWEN_CLONE_ENDPOINT =
  'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/customization';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== 'DELETE') {
    return new Response(
      JSON.stringify({ error: '仅支持 DELETE 请求' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  // 解析请求体
  let voiceId = '';
  try {
    const body = await req.json();
    voiceId = (body.voice_id as string | undefined) ?? '';
  } catch {
    return new Response(
      JSON.stringify({ error: '请求体解析失败' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  if (!voiceId.trim()) {
    return new Response(
      JSON.stringify({ error: '缺少 voice_id 参数' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  console.log('[voice-delete] 删除音色:', voiceId);

  // 调用阿里云 API 删除远端音色
  try {
    const upstream = await fetch(QWEN_CLONE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${QWEN_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'qwen-voice-enrollment',
        input: {
          action: 'delete',
          voice: voiceId.trim(),
        },
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      // 404 视为已删除，不阻断本地删除流程
      if (upstream.status !== 404) {
        console.error('[voice-delete] 远端删除失败:', upstream.status, errText);
      }
    } else {
      const result = await upstream.json().catch(() => ({})) as Record<string, unknown>;
      console.log('[voice-delete] 远端删除响应:', JSON.stringify(result).slice(0, 200));
    }
  } catch (err) {
    // 网络失败不阻断本地删除
    console.warn('[voice-delete] 远端删除网络错误:', err instanceof Error ? err.message : String(err));
  }

  // 从 custom_voices 表删除本地记录
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceKey);

  const { error: dbError } = await supabase
    .from('custom_voices')
    .delete()
    .eq('voice_id', voiceId.trim());

  if (dbError) {
    console.error('[voice-delete] 数据库删除失败:', dbError.message);
    return new Response(
      JSON.stringify({ error: '本地记录删除失败: ' + dbError.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  console.log('[voice-delete] 音色删除成功:', voiceId);

  return new Response(
    JSON.stringify({ success: true, voice_id: voiceId }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});
