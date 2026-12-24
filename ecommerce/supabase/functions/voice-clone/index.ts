import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const QWEN_API_KEY = 'sk-683c3829865e4b6fa5a0847a872c48b5';
const QWEN_CLONE_ENDPOINT =
  'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/customization';

// 音频 MIME → base64 前缀映射
function getMimePrefix(filename: string, type: string): string {
  if (type && type.startsWith('audio/')) return type;
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
  };
  return map[ext] ?? 'audio/mpeg';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: '仅支持 POST 请求' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  // 解析 FormData
  let audioFile: File | null = null;
  let voiceName = '';
  let language = 'zh';

  try {
    const form = await req.formData();
    audioFile = form.get('audio_file') as File | null;
    voiceName = (form.get('voice_name') as string | null) ?? '';
    language = (form.get('language') as string | null) ?? 'zh';
  } catch {
    return new Response(
      JSON.stringify({ error: '请求体解析失败，需要 multipart/form-data' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  if (!audioFile) {
    return new Response(
      JSON.stringify({ error: '缺少 audio_file 字段' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
  if (!voiceName.trim()) {
    return new Response(
      JSON.stringify({ error: '缺少 voice_name 字段' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  // 将音频文件转 base64
  const arrayBuffer = await audioFile.arrayBuffer();
  const uint8 = new Uint8Array(arrayBuffer);
  const binary = Array.from(uint8).map((b) => String.fromCharCode(b)).join('');
  const base64Audio = btoa(binary);
  const mimeType = getMimePrefix(audioFile.name, audioFile.type);
  const audioDataUrl = `data:${mimeType};base64,${base64Audio}`;

  console.log('[voice-clone] 开始创建音色:', voiceName, 'language:', language, 'fileSize:', uint8.length);

  // 调用阿里云声音复刻 API
  let upstream: Response;
  try {
    upstream = await fetch(QWEN_CLONE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${QWEN_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'qwen-voice-enrollment',
        input: {
          action: 'create',
          target_model: 'qwen3-tts-vc-2026-01-22',
          preferred_name: voiceName.trim(),
          audio: { data: audioDataUrl },
          language,
        },
      }),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(
      JSON.stringify({ error: `网络请求失败: ${msg}` }),
      { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    console.error('[voice-clone] API HTTP 错误:', upstream.status, errText);
    return new Response(
      JSON.stringify({ error: `声音复刻 API 错误: HTTP ${upstream.status}`, details: errText }),
      { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  let result: Record<string, unknown>;
  try {
    result = await upstream.json();
  } catch {
    return new Response(
      JSON.stringify({ error: '声音复刻 API 返回数据解析失败' }),
      { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  console.log('[voice-clone] API 响应:', JSON.stringify(result).slice(0, 300));

  // 提取 voice ID
  const output = result.output as Record<string, unknown> | undefined;
  const voiceId = (output?.voice as string) ?? (output?.voice_id as string) ?? '';

  if (!voiceId) {
    console.error('[voice-clone] 未获取到 voice ID，原始响应:', JSON.stringify(result));
    return new Response(
      JSON.stringify({ error: '未获取到音色 ID', details: JSON.stringify(result).slice(0, 500) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  // 保存到 custom_voices 表
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceKey);

  // user_id 使用固定占位 UUID（当前功能无鉴权），保证非空约束通过
  const ANON_USER_ID = '00000000-0000-0000-0000-000000000001';

  const { error: dbError } = await supabase.from('custom_voices').insert({
    user_id: ANON_USER_ID,
    voice_id: voiceId,
    voice_name: voiceName.trim(),
    target_model: 'qwen3-tts-vc-2026-01-22',
    audio_file_name: audioFile.name,
    audio_duration: audioFile.size > 0 ? null : null, // 时长由前端校验
    status: 'active',
  });

  if (dbError) {
    console.error('[voice-clone] 数据库写入失败:', dbError.message);
    // 即使 DB 写入失败，音色已在远端创建，返回成功并附带警告
    return new Response(
      JSON.stringify({
        success: true,
        voice_id: voiceId,
        warning: '音色已创建，但本地记录保存失败: ' + dbError.message,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  console.log('[voice-clone] 音色创建成功，voice_id:', voiceId);

  return new Response(
    JSON.stringify({ success: true, voice_id: voiceId, voice_name: voiceName.trim() }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});
