// CORS 响应头
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// 阿里云 Qwen-TTS API 配置
const QWEN_API_KEY = 'sk-683c3829865e4b6fa5a0847a872c48b5';
const QWEN_TTS_ENDPOINT =
  'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';

// =========================================================
// 将远程音频 URL 转存至 Supabase Storage，返回持久化公开 URL
// =========================================================
async function streamAudioToStorage(
  audioUrl: string,
  supabaseUrl: string,
  serviceKey: string,
): Promise<{ publicUrl: string }> {
  try {
    const response = await fetch(audioUrl);
    if (!response.ok) {
      console.warn('[tts-generate] 音频下载失败，fallback 原始 URL:', response.status);
      return { publicUrl: audioUrl };
    }
    const contentType = response.headers.get('content-type') ?? 'audio/mpeg';
    const ext = contentType.includes('mp3') ? 'mp3' : (contentType.split('/')[1]?.split(';')[0] ?? 'mp3');
    const filePath = `uploads/${crypto.randomUUID()}.${ext}`;

    const uploadResp = await fetch(
      `${supabaseUrl}/storage/v1/object/generated-audio/${filePath}`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${serviceKey}`,
          'Content-Type': contentType,
          'x-upsert': 'true',
        },
        body: response.body,
        // @ts-ignore duplex required for streaming body in Deno
        duplex: 'half',
      },
    );

    if (!uploadResp.ok) {
      const errText = await uploadResp.text().catch(() => '');
      console.error('[tts-generate] 上传到 Storage 失败:', errText);
      return { publicUrl: audioUrl };
    }

    const publicUrl = `${supabaseUrl}/storage/v1/object/public/generated-audio/${filePath}`;
    return { publicUrl };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[tts-generate] 转存音频异常:', msg);
    return { publicUrl: audioUrl };
  }
}

// =========================================================
// 主处理函数
// =========================================================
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

  // 解析请求体
  let text: string;
  let voice: string;

  try {
    const body = await req.json();
    if (!body.text) throw new Error('缺少 text 参数');
    text = String(body.text).slice(0, 512);
    voice = body.voice_id ?? 'Cherry';
  } catch (err) {
    const msg = err instanceof Error ? err.message : '请求体解析失败';
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  console.log('[tts-generate] 调用 Qwen-TTS，voice:', voice, 'text长度:', text.length);

  // 调用阿里云 Qwen-TTS API
  let upstream: Response;
  try {
    upstream = await fetch(QWEN_TTS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${QWEN_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'qwen3-tts-flash',
        input: { text, voice },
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
    console.error('[tts-generate] Qwen-TTS HTTP 错误:', upstream.status, errText);
    return new Response(
      JSON.stringify({ error: `TTS 服务错误: HTTP ${upstream.status}`, details: errText }),
      { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  let result: Record<string, unknown>;
  try {
    result = await upstream.json();
  } catch {
    return new Response(
      JSON.stringify({ error: 'TTS 接口返回数据解析失败' }),
      { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  console.log('[tts-generate] Qwen-TTS 响应:', JSON.stringify(result).slice(0, 300));

  // 提取音频 URL
  const output = result.output as { audio?: { url?: string; expires_at?: number } } | undefined;
  const usage = result.usage as { characters?: number } | undefined;
  const rawAudioUrl = output?.audio?.url ?? '';

  if (!rawAudioUrl) {
    console.error('[tts-generate] 未获取到音频 URL，原始响应:', JSON.stringify(result).slice(0, 500));
    return new Response(
      JSON.stringify({ error: 'TTS 未返回音频地址', details: JSON.stringify(result).slice(0, 500) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  console.log('[tts-generate] 合成成功，原始 URL:', rawAudioUrl.substring(0, 80));

  // 转存至 Storage 获取持久化 URL
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const { publicUrl: audioUrl } = await streamAudioToStorage(rawAudioUrl, supabaseUrl, serviceKey);

  console.log('[tts-generate] 最终音频 URL:', audioUrl.substring(0, 80));

  return new Response(
    JSON.stringify({
      audioUrl,
      usageCharacters: usage?.characters ?? 0,
      audioFormat: 'mp3',
    }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});
