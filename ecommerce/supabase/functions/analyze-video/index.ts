// CORS 响应头
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// =========================================================
// 类型定义
// =========================================================
interface AnalyzeRequest {
  videoUrl: string;
  model: 'qwen';
  platform: 'seedance' | 'kling' | 'jimeng' | 'runway';
}

interface AnalyzeResponse {
  id: string;
  videoUrl: string;
  model: string;
  platform: string;
  status: 'completed';
  shots: Shot[];
  scriptSegments: ScriptSegment[];
  fullScript: string;
  createdAt: string;
}

interface Shot {
  id: string;
  timeRange: string;
  startTime: number;
  endTime: number;
  shotSize: string;
  cameraMove: string;
  composition: string;
  lighting: string;
  colorStyle: string;
  rhythm: string;
  scriptText: string;
  prompt: string;
}

interface ScriptSegment {
  id: string;
  timeRange: string;
  text: string;
  tags: string[];
  rhetoricTags: string[];
  wordsPerSecond: number;
}

// =========================================================
// 系统提示词：引导 LLM 输出结构化视频分析
// =========================================================
const ANALYSIS_SYSTEM_PROMPT = `你是一位专业的电商短视频视听语言分析师。你的任务是对电商短视频进行深度拆解分析。

【重要提示】视频中的音频无法被分析，因此口播文稿部分（scriptText、scriptSegments）请留空或标注为"音频不可用，仅提供分镜结构"。重点对视频的视听语言进行分析。

请从以下维度进行分析，并以严格的 JSON 格式返回结果：

1. 分镜拆解（shots）：将视频按时间轴拆分为多个分镜，每个分镜包含：
   - timeRange: 时间范围（如 "0:00-0:03"）
   - startTime/endTime: 起止秒数
   - shotSize: 景别（特写/近景/中景/全景）
   - cameraMove: 运镜（固定/推/拉/摇/移/跟/升降）
   - composition: 构图（中心构图/三分法/对角线/对称构图/框架构图/留白）
   - lighting: 光线（自然光/柔光/硬光/侧光/逆光/顶光/底光）
   - colorStyle: 色彩风格（暖色调/冷色调/高饱和/低饱和/黑白/复古/电影感）
   - rhythm: 节奏（极快/快/中速/慢/极慢）
   - scriptText: 该分镜对应的口播文字（注：音频不可用，此项可留空）
   - prompt: 用 Seedance 格式生成的 AI 视频提示词

2. 口播文稿分段（scriptSegments）（注：音频不可用，此项可返回空数组）：
   - timeRange: 时间范围
   - text: 口播文本
   - tags: 文稿结构标签（钩子/卖点/信任构建/CTA）
   - rhetoricTags: 措辞技巧（对比/反问/数字/紧迫感）
   - wordsPerSecond: 语速（字数/秒）

返回的 JSON 格式必须包含：shots, scriptSegments, fullScript 字段。`;

// =========================================================
// API 调用结果类型
// =========================================================
interface ApiResult {
  content: string | null;
  error?: string;
  rawResponse?: string;
  statusCode?: number;
}

// =========================================================
// 调用千问 API 进行视频分析
// =========================================================
async function callQwenApi(videoUrl: string): Promise<ApiResult> {
  const apiKey = 'sk-683c3829865e4b6fa5a0847a872c48b5';
  const endpoint = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'qwen3.5-omni-flash',
        messages: [
          { role: 'system', content: ANALYSIS_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: '请分析这段电商短视频的视听语言和口播内容，返回结构化 JSON 结果。' },
              {
                type: 'video_url',
                video_url: { url: videoUrl },
              },
            ],
          },
        ],
        modalities: ['text'],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const msg = `千问 API HTTP ${response.status}: ${errText}`;
      console.error('[analyze-video]', msg);
      return { content: null, error: msg };
    }

    const data = await response.json();
    const content =
      data.choices?.[0]?.message?.content ||
      data.choices?.[0]?.text ||
      '';

    console.log('[analyze-video] 千问 API 响应:', JSON.stringify(data).slice(0, 500));
    return { content: typeof content === 'string' ? content : JSON.stringify(content) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[analyze-video] 千问 API 调用失败:', msg);
    return { content: null, error: `千问 API 调用异常: ${msg}` };
  }
}

// =========================================================
// 抖音链接处理工具函数
// =========================================================

// 从分享文案中提取抖音链接
function extractDouyinUrl(text: string): string | null {
  const patterns = [
    /https?:\/\/v\.douyin\.com\/[^\s]+/g,
    /https?:\/\/www\.douyin\.com\/video\/[^\s]+/g,
    /https?:\/\/iesdouyin\.com\/[^\s]+/g,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[0];
  }
  return null;
}

// 判断是否为抖音链接
function isDouyinUrl(url: string): boolean {
  return (
    url.includes('v.douyin.com') ||
    url.includes('douyin.com/video') ||
    url.includes('iesdouyin.com')
  );
}

// 解析抖音链接获取视频直链
async function parseDouyinUrl(douyinUrl: string): Promise<{ videoUrl: string; error?: string }> {
  try {
    console.log('[analyze-video] 开始解析抖音链接:', douyinUrl);

    const apiUrl = `https://api.nobb.cc/douyin/index.php?url=${encodeURIComponent(douyinUrl)}&quality=1080p`;

    const response = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15',
      },
    });

    if (!response.ok) {
      return { videoUrl: '', error: `解析接口请求失败: HTTP ${response.status}` };
    }

    const data = await response.json();
    console.log('[analyze-video] 抖音解析响应:', JSON.stringify(data).slice(0, 500));

    if (data.code === 200 && data.url) {
      console.log('[analyze-video] 解析成功，视频直链:', data.url.substring(0, 100));
      return { videoUrl: data.url };
    }

    return { videoUrl: '', error: data.msg || '解析失败，请检查链接是否有效' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[analyze-video] 抖音链接解析异常:', msg);
    return { videoUrl: '', error: `解析异常: ${msg}` };
  }
}

// =========================================================
// 解析 AI 返回的内容为结构化结果
// =========================================================
function parseAiResponse(content: string): AnalyzeResponse | null {
  try {
    // 尝试从 Markdown 代码块中提取 JSON
    const jsonMatch = content.match(/```json\s*([\s\S]*?)\s*```/);
    const jsonStr = jsonMatch ? jsonMatch[1] : content;

    const parsed = JSON.parse(jsonStr.trim());
    if (parsed.shots && parsed.scriptSegments) {
      return {
        id: crypto.randomUUID(),
        videoUrl: '',
        model: '',
        platform: '',
        status: 'completed',
        shots: parsed.shots,
        scriptSegments: parsed.scriptSegments,
        fullScript: parsed.fullScript || parsed.scriptSegments.map((s: ScriptSegment) => s.text).join(' '),
        createdAt: new Date().toISOString(),
      };
    }
    return null;
  } catch (err) {
    console.error('[analyze-video] JSON 解析失败:', err);
    return null;
  }
}

// =========================================================
// 主处理函数
// =========================================================
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  let body: AnalyzeRequest;
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: '请求体解析失败' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (!body.videoUrl) {
    return new Response(
      JSON.stringify({ error: '缺少 videoUrl 参数' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 链接预处理：抖音链接解析为视频直链
  let analysisUrl = body.videoUrl;

  if (isDouyinUrl(body.videoUrl)) {
    // 直接是抖音链接
    const parseResult = await parseDouyinUrl(body.videoUrl);
    if (parseResult.error) {
      return new Response(
        JSON.stringify({ error: '抖音链接解析失败', details: parseResult.error }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    analysisUrl = parseResult.videoUrl;
  } else {
    // 尝试从文案中提取抖音链接
    const extractedUrl = extractDouyinUrl(body.videoUrl);
    if (extractedUrl) {
      console.log('[analyze-video] 从文案中提取到抖音链接:', extractedUrl);
      const parseResult = await parseDouyinUrl(extractedUrl);
      if (parseResult.error) {
        return new Response(
          JSON.stringify({ error: '抖音链接解析失败', details: parseResult.error }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      analysisUrl = parseResult.videoUrl;
    }
  }

  // 调用千问 API（内置 API Key）
  const apiResult = await callQwenApi(analysisUrl);

  // API 调用失败
  if (apiResult.content === null) {
    const errorResponse: Record<string, unknown> = {
      error: 'API 调用失败',
      details: apiResult.error || '未知错误',
      model: body.model,
      videoUrl: body.videoUrl,
    };

    if (apiResult.statusCode !== undefined) {
      errorResponse.statusCode = apiResult.statusCode;
    }
    if (apiResult.rawResponse) {
      errorResponse.rawResponse = apiResult.rawResponse.substring(0, 2000);
    }

    console.error('[analyze-video] API 调用失败，返回错误:', JSON.stringify(errorResponse));

    return new Response(
      JSON.stringify(errorResponse),
      { status: apiResult.statusCode || 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  console.log('[analyze-video] API 调用成功，content 长度:', apiResult.content.length);

  // 解析 AI 返回内容
  const parsed = parseAiResponse(apiResult.content);
  if (!parsed) {
    console.error('[analyze-video] AI 返回结果解析失败，原始内容前2000字:', apiResult.content.substring(0, 2000));
    return new Response(
      JSON.stringify({
        error: 'AI 返回结果解析失败',
        details: 'AI 返回的内容无法解析为结构化 JSON，请检查模型输出格式',
        model: body.model,
        videoUrl: body.videoUrl,
        rawContent: apiResult.content.substring(0, 2000),
      }),
      { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 组装最终响应
  parsed.videoUrl = body.videoUrl;
  parsed.model = body.model;
  parsed.platform = body.platform;

  return new Response(
    JSON.stringify(parsed),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
});
