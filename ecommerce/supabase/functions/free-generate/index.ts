import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// =========================================================
// 类型定义
// =========================================================
interface FreeGenerateRequest {
  recordId: string;
  prompt: string;          // 含 [IMAGE_N] 占位符的提示词
  images: string[];        // 按顺序排列的图片 URL，最多 9 张
  imageNames?: string[];   // 与 images 对应的文件名（可选）
  duration: number;        // 秒；上限随模型（2.0 系列 15，2.5/2.6 系列 30）
  ratio: string;           // '9:16' | '1:1' | '16:9'
  model?: string;          // 模型端点或标识
  enable_subtitle?: boolean; // 字幕开关
}

interface SeedanceContentItem {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
  role?: string;
}

interface SeedanceCreateBody {
  model: string;
  content: SeedanceContentItem[];
  ratio: string;
  duration: number;
  generate_audio: boolean;
  watermark: boolean;
}

interface SeedanceTaskResponse {
  id: string;
  status: 'pending' | 'processing' | 'succeeded' | 'failed';
  content?: { video_url?: string };
  error?: { message?: string };
}

// =========================================================
// Seedance API 常量与模型映射
// =========================================================
const SEEDANCE_API_BASE = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks';
const DEFAULT_SEEDANCE_MODEL = 'doubao-seedance-2-0-260128';

const MODEL_MAPPING: Record<string, string> = {
  // 官方参数
  'doubao-seedance-2-0-260128': 'doubao-seedance-2-0-260128',
  'doubao-seedance-2-0-fast-260128': 'doubao-seedance-2-0-fast-260128',
  'doubao-seedance-2-0-mini-260615': 'doubao-seedance-2-0-mini-260615',
  'doubao-seedance-2-5-260628': 'doubao-seedance-2-5-260628',
  'doubao-seedance-2-5-flash-261115': 'doubao-seedance-2-5-flash-261115',
  'doubao-seedance-2-6-261215': 'doubao-seedance-2-6-261215',
  // 别名适配
  'seedance-2.0': 'doubao-seedance-2-0-260128',
  'seedance-2.0-fast': 'doubao-seedance-2-0-fast-260128',
  'seedance-2.0-mini': 'doubao-seedance-2-0-mini-260615',
  'seedance-2.5': 'doubao-seedance-2-5-260628',
  'seedance-2.5-flash': 'doubao-seedance-2-5-flash-261115',
  'seedance-2.6': 'doubao-seedance-2-6-261215',
  'seedance2.0': 'doubao-seedance-2-0-260128',
  'seedance2.0fast': 'doubao-seedance-2-0-fast-260128',
  'seedance2.0mini': 'doubao-seedance-2-0-mini-260615',
  'seedance2.5': 'doubao-seedance-2-5-260628',
  'seedance2.5flash': 'doubao-seedance-2-5-flash-261115',
  'seedance2.6': 'doubao-seedance-2-6-261215',
};

/** 各模型单段最长秒数（未列出的默认 15，与 2.0 系列一致） */
const MODEL_MAX_DURATION: Record<string, number> = {
  'doubao-seedance-2-0-260128': 15,
  'doubao-seedance-2-0-fast-260128': 15,
  'doubao-seedance-2-0-mini-260615': 15,
  'doubao-seedance-2-5-260628': 30,
  'doubao-seedance-2-5-flash-261115': 30,
  'doubao-seedance-2-6-261215': 30,
};

function resolveModel(inputModel?: string): string {
  if (!inputModel) return DEFAULT_SEEDANCE_MODEL;
  return MODEL_MAPPING[inputModel.trim()] || inputModel.trim();
}

function maxDurationForModel(inputModel?: string): number {
  const resolved = resolveModel(inputModel);
  return MODEL_MAX_DURATION[resolved] ?? 15;
}

// =========================================================
// 创建视频任务
// =========================================================
async function createSeedanceTask(
  apiKey: string,
  req: FreeGenerateRequest
): Promise<string> {
  let finalPrompt = req.prompt;
  if (!req.enable_subtitle) {
    finalPrompt += '\n\n【要求】画面中不要出现任何字幕、文字叠加或水印。';
  }

  const content: SeedanceContentItem[] = [
    { type: 'text', text: finalPrompt },
  ];

  // 添加参考图片（最多 9 张）
  for (const url of req.images.slice(0, 9)) {
    content.push({
      type: 'image_url',
      image_url: { url },
      role: 'reference_image',
    });
  }

  const targetModel = resolveModel(req.model);

  const body: SeedanceCreateBody = {
    model: targetModel,
    content,
    ratio: req.ratio,
    duration: req.duration,
    generate_audio: true,
    watermark: false,
  };

  console.log('[free-generate] 创建任务，模型：', targetModel, '提示词长度：', req.prompt.length, '图片数量：', req.images.length);

  const response = await fetch(SEEDANCE_API_BASE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error(`[free-generate] 创建任务 HTTP ${response.status}：`, errText);
    throw new Error(`Seedance 创建任务失败 (${response.status}): ${errText}`);
  }

  const data: SeedanceTaskResponse = await response.json();
  console.log('[free-generate] 创建任务响应：', JSON.stringify(data));
  if (!data.id) {
    throw new Error(`Seedance 响应缺少任务 ID: ${JSON.stringify(data)}`);
  }

  console.log('[free-generate] 任务创建成功，task_id:', data.id);
  return data.id;
}

// =========================================================
// 主处理函数
// =========================================================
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

  let body: FreeGenerateRequest;
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: '请求体解析失败' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 参数校验
  const { recordId, prompt, images, imageNames, duration, ratio, model } = body;
  if (!recordId) {
    return new Response(
      JSON.stringify({ error: '缺少 recordId 参数' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  if (!prompt?.trim()) {
    return new Response(
      JSON.stringify({ error: '提示词不能为空' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  const resolvedModel = resolveModel(model || DEFAULT_SEEDANCE_MODEL);
  const maxDur = maxDurationForModel(resolvedModel);
  const dur = Number(duration);
  if (isNaN(dur) || dur < 4 || dur > maxDur) {
    return new Response(
      JSON.stringify({ error: `时长参数无效，当前模型范围 4-${maxDur} 秒` }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  const imageList = Array.isArray(images) ? images.slice(0, 9) : [];

  try {
    // 1. 创建 Seedance 任务
    const taskId = await createSeedanceTask(apiKey, {
      recordId,
      prompt: prompt.trim(),
      images: imageList,
      imageNames: Array.isArray(imageNames) ? imageNames : [],
      duration: dur,
      ratio: ratio || '9:16',
      model: resolvedModel,
    });

    // 2. 写入 task_id，状态置为 processing，立即返回
    //    后续由 poll-video-tasks 定时任务轮询 Seedance 并转存视频，
    //    即使前端断开也不会产生孤儿记录。
    const { error: updateErr } = await supabase
      .from('video_records')
      .update({ task_id: taskId, status: 'processing', updated_at: new Date().toISOString() })
      .eq('id', recordId);

    if (updateErr) {
      console.error('[free-generate] 写入 task_id 失败：', updateErr.message);
    }

    console.log('[free-generate] 任务已创建并返回，task_id:', taskId);

    return new Response(
      JSON.stringify({ success: true, taskId }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    console.error('[free-generate] 错误：', message);

    await supabase
      .from('video_records')
      .update({ status: 'failed', error_message: message })
      .eq('id', recordId);

    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
