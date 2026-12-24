import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Seedream API 配置
const SEEDREAM_API_BASE = 'https://ark.cn-beijing.volces.com/api/v3/images/generations';
const SEEDREAM_MODEL = 'doubao-seedream-5-0-260128';

interface GenerateImageRequest {
  recordId: string;
  mode: 'text2img' | 'img2img';
  prompt: string;
  refImageUrl?: string;
  size?: string;
}

interface SeedreamResponse {
  data?: Array<{ url?: string; b64_json?: string }>;
  error?: { message?: string; code?: string };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const apiKey = Deno.env.get('SEEDANCE_API_KEY');
  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: 'SEEDANCE_API_KEY 未配置' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  let body: GenerateImageRequest;
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: '请求体解析失败' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const { recordId, mode, prompt, refImageUrl, size = '1920x1920' } = body;

  // 尺寸校验：确保乘积 ≥ 3686400
  const [w, h] = size.split('x').map(Number);
  if (!w || !h || w * h < 3686400) {
    return new Response(
      JSON.stringify({ error: `尺寸 ${size} 不满足最小 3686400 像素要求` }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  if (!recordId || !prompt) {
    return new Response(
      JSON.stringify({ error: '缺少必要参数 recordId / prompt' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    // 更新状态为生成中
    await supabase
      .from('image_records')
      .update({ status: 'processing' })
      .eq('id', recordId);

    // 构建请求体
    const requestBody: Record<string, unknown> = {
      model: SEEDREAM_MODEL,
      prompt,
      size,
      sequential_image_generation: 'disabled',
      response_format: 'url',
      stream: false,
      watermark: true,
    };

    // 图生图：使用 image 字段传入参考图
    if (mode === 'img2img' && refImageUrl) {
      requestBody['image'] = refImageUrl;
    }

    console.log('[generate-image] 发起请求，model:', SEEDREAM_MODEL, 'mode:', mode);

    const response = await fetch(SEEDREAM_API_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });

    const respText = await response.text();
    console.log('[generate-image] API 响应状态:', response.status, '内容:', respText.slice(0, 500));

    if (!response.ok) {
      throw new Error(`Seedream API 错误 (${response.status}): ${respText}`);
    }

    const respData: SeedreamResponse = JSON.parse(respText);
    const tempImageUrl = respData.data?.[0]?.url;
    if (!tempImageUrl) {
      throw new Error(`Seedream 未返回图片 URL: ${respText}`);
    }

    // 将临时图片转存到 Supabase Storage（永久链接）
    let permanentUrl = tempImageUrl;
    try {
      const imgRes = await fetch(tempImageUrl);
      if (imgRes.ok) {
        const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
        const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
        const filePath = `outputs/${recordId}.${ext}`;
        const imgBuffer = await imgRes.arrayBuffer();

        const { data: upData, error: upErr } = await supabase.storage
          .from('image-outputs')
          .upload(filePath, imgBuffer, { contentType, upsert: true });

        if (!upErr && upData) {
          const { data: pubData } = supabase.storage.from('image-outputs').getPublicUrl(filePath);
          if (pubData?.publicUrl) {
            permanentUrl = pubData.publicUrl;
            console.log('[generate-image] 已转存至 Storage:', permanentUrl);
          }
        } else {
          console.error('[generate-image] Storage 上传失败:', upErr?.message);
        }
      }
    } catch (transferErr) {
      console.error('[generate-image] 转存异常:', transferErr);
    }

    // 更新数据库为完成状态
    await supabase
      .from('image_records')
      .update({ status: 'completed', image_url: permanentUrl })
      .eq('id', recordId);

    console.log('[generate-image] 完成，图片URL:', permanentUrl);

    return new Response(
      JSON.stringify({ success: true, imageUrl: permanentUrl }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    console.error('[generate-image] 错误:', message);

    await supabase
      .from('image_records')
      .update({ status: 'failed', error_message: message })
      .eq('id', recordId);

    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
