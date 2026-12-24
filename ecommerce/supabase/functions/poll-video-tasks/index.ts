import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

// =========================================================
// poll-video-tasks
// 由 pg_cron 每分钟调用：扫描所有 processing 记录，
// 查询 Seedance 任务状态，成功则转存视频并置 completed，
// 失败则置 failed，超时/孤儿记录兜底置 failed。
// 全程服务端执行，不依赖前端连接，避免孤儿记录。
// =========================================================

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SEEDANCE_API_BASE = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks';

// 无 task_id 的记录超过该时长视为孤儿（任务创建未完成），置 failed
const ORPHAN_MINUTES = 5;
// 有 task_id 但一直 processing 超过该时长，置 failed（超时兜底）
const TIMEOUT_MINUTES = 60;
// 单次最多处理记录数，避免函数运行过久
const BATCH_LIMIT = 50;

interface SeedanceTaskResponse {
  id: string;
  status: 'pending' | 'processing' | 'succeeded' | 'failed';
  content?: { video_url?: string };
  error?: { message?: string };
}

interface PendingRecord {
  id: string;
  task_id: string | null;
  created_at: string;
  updated_at: string;
}

async function querySeedanceTask(apiKey: string, taskId: string): Promise<SeedanceTaskResponse> {
  const response = await fetch(`${SEEDANCE_API_BASE}/${taskId}`, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${apiKey}` },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Seedance 查询任务失败 (${response.status}): ${errText}`);
  }

  return await response.json() as SeedanceTaskResponse;
}

/** 把 Storage 公网链接里的内网主机换成 SUPABASE_PUBLIC_URL，供浏览器播放 */
function toBrowserStorageUrl(url: string): string {
  const publicBase = (Deno.env.get('SUPABASE_PUBLIC_URL') || '').replace(/\/$/, '');
  if (!url) return url;
  if (!publicBase) {
    return url
      .replace(/^https?:\/\/kong:8000/, 'http://127.0.0.1:54321')
      .replace(/^https?:\/\/api-gw:8000/, 'http://127.0.0.1:54321');
  }
  try {
    const u = new URL(url);
    const internal =
      /^(kong|api-gw|rest|localhost|127\.0\.0\.1)$/i.test(u.hostname) ||
      u.hostname.endsWith('.supabase_network') ||
      u.hostname.endsWith('.internal');
    if (internal) {
      return `${publicBase}${u.pathname}${u.search}`;
    }
  } catch {
    /* ignore parse errors, fall through */
  }
  return url
    .replace(/^https?:\/\/kong:8000/, publicBase)
    .replace(/^https?:\/\/api-gw:8000/, publicBase);
}

// 将 Seedance 临时视频 URL 转存到 Supabase Storage，返回永久 URL
async function transferVideo(
  supabase: ReturnType<typeof createClient>,
  recordId: string,
  videoUrl: string
): Promise<string> {
  try {
    const videoRes = await fetch(videoUrl);
    if (!videoRes.ok || !videoRes.body) {
      console.error(`[poll-video-tasks] 下载视频失败，状态码：${videoRes.status}`);
      return videoUrl;
    }
    const contentType = videoRes.headers.get('content-type') || 'video/mp4';
    const ext = contentType.includes('webm') ? 'webm' : 'mp4';
    const filePath = `outputs/${recordId}.${ext}`;
    const { data: upData, error: upErr } = await supabase.storage
      .from('video-outputs')
      .upload(filePath, videoRes.body, { contentType, upsert: true });
    if (!upErr && upData) {
      const { data: pubData } = supabase.storage.from('video-outputs').getPublicUrl(filePath);
      if (pubData?.publicUrl) {
        // getPublicUrl 常带 Docker 内网主机（kong / api-gw）；浏览器只能走对外 PUBLIC_URL
        const permanentUrl = toBrowserStorageUrl(pubData.publicUrl);
        console.log(`[poll-video-tasks] 视频已转存：${permanentUrl}`);
        return permanentUrl;
      }
    } else {
      console.error('[poll-video-tasks] Storage 上传失败：', upErr?.message);
    }
  } catch (err) {
    console.error('[poll-video-tasks] 视频转存异常：', err instanceof Error ? err.message : err);
  }
  return videoUrl;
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

  const now = Date.now();
  const summary = { scanned: 0, completed: 0, failed: 0, orphaned: 0, timeout: 0, pending: 0, errors: [] as string[] };

  try {
    const { data, error } = await supabase
      .from('video_records')
      .select('id, task_id, created_at, updated_at')
      .eq('status', 'processing')
      .order('created_at', { ascending: true })
      .limit(BATCH_LIMIT);

    if (error) {
      return new Response(
        JSON.stringify({ error: `查询记录失败：${error.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const records = Array.isArray(data) ? (data as PendingRecord[]) : [];
    summary.scanned = records.length;

    for (const rec of records) {
      const ageMs = now - new Date(rec.created_at).getTime();

      // 1. 孤儿记录：无 task_id 且超过阈值 → 任务创建未完成，置 failed
      if (!rec.task_id) {
        if (ageMs > ORPHAN_MINUTES * 60 * 1000) {
          await supabase
            .from('video_records')
            .update({
              status: 'failed',
              error_message: '生成任务创建超时，系统已自动标记为失败，请重新生成',
              updated_at: new Date().toISOString(),
            })
            .eq('id', rec.id);
          summary.orphaned += 1;
        } else {
          summary.pending += 1;
        }
        continue;
      }

      // 2. 超时兜底：有 task_id 但 processing 过久 → 先查一次，仍无结果再置 failed
      try {
        const task = await querySeedanceTask(apiKey, rec.task_id);

        if (task.status === 'succeeded') {
          const videoUrl = task.content?.video_url;
          if (!videoUrl) {
            await supabase
              .from('video_records')
              .update({ status: 'failed', error_message: '任务成功但视频地址为空', updated_at: new Date().toISOString() })
              .eq('id', rec.id);
            summary.failed += 1;
          } else {
            const permanentUrl = await transferVideo(supabase, rec.id, videoUrl);
            await supabase
              .from('video_records')
              .update({ status: 'completed', video_url: permanentUrl, updated_at: new Date().toISOString() })
              .eq('id', rec.id);
            summary.completed += 1;
          }
        } else if (task.status === 'failed') {
          await supabase
            .from('video_records')
            .update({
              status: 'failed',
              error_message: task.error?.message || '视频生成失败',
              updated_at: new Date().toISOString(),
            })
            .eq('id', rec.id);
          summary.failed += 1;
        } else if (ageMs > TIMEOUT_MINUTES * 60 * 1000) {
          // 仍在 processing 但已超时
          await supabase
            .from('video_records')
            .update({
              status: 'failed',
              error_message: '视频生成超时，系统已自动标记为失败，请重新生成',
              updated_at: new Date().toISOString(),
            })
            .eq('id', rec.id);
          summary.timeout += 1;
        } else {
          summary.pending += 1;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '未知错误';
        // 查询失败：若已超时则置 failed，否则留待下次重试
        if (ageMs > TIMEOUT_MINUTES * 60 * 1000) {
          await supabase
            .from('video_records')
            .update({ status: 'failed', error_message: `生成状态查询失败且超时：${msg}`, updated_at: new Date().toISOString() })
            .eq('id', rec.id);
          summary.timeout += 1;
        }
        summary.errors.push(`${rec.id}: ${msg}`);
      }
    }

    console.log('[poll-video-tasks] 处理完成：', JSON.stringify(summary));

    return new Response(
      JSON.stringify({ success: true, ...summary }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    console.error('[poll-video-tasks] 错误：', message);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
