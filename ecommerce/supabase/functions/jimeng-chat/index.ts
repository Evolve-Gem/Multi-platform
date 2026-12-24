import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Skill = 'canvas' | 'drama';
type Action =
  | 'send'
  | 'get_session'
  | 'list_sessions'
  | 'create_session'
  | 'delete_session'
  | 'set_prefs';

interface ChatAttachment {
  filename?: string;
  mime?: string;
  /** 原始 base64（可无 data: 前缀） */
  base64?: string;
}

interface SendBody {
  action?: Action;
  sessionId?: string;
  skill?: Skill;
  text?: string;
  jobId?: string;
  /** 对话上传的图片，由本机 Agent Worker 落到 workspace/source/ */
  attachments?: ChatAttachment[];
  /** 删除会话时是否尝试清理历史里的即梦成片记录 */
  purgeOutputs?: boolean;
  /** 用户选择的即梦视频模型（jimeng-novel canonical id） */
  videoModel?: string;
}

const DEFAULT_VIDEO_MODEL = 'seedance2.0_vision';

/** idle/running 等粗阶段 → 可高亮的细阶段 */
function bootstrapStage(skill: Skill, current?: string | null) {
  const s = (current || 'idle').toLowerCase();
  const coarse = !s || s === 'idle' || s === 'running';
  if (!coarse) return current as string;
  return 'cp1';
}

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function sanitizeFilename(name: string, fallbackExt: string) {
  const base = (name || `product.${fallbackExt}`)
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return base.includes('.') ? base : `${base}.${fallbackExt}`;
}

function normalizeAttachments(raw: ChatAttachment[] | undefined) {
  if (!Array.isArray(raw) || raw.length === 0) return [] as Array<{
    filename: string;
    mime: string;
    base64: string;
  }>;
  if (raw.length > 4) throw new Error('一次最多上传 4 张图');
  return raw.map((a, i) => {
    const mime = (a.mime || 'image/jpeg').toLowerCase();
    if (!ALLOWED_MIME.has(mime)) throw new Error(`不支持的图片类型：${mime}`);
    let b64 = (a.base64 || '').trim();
    const dataUrl = /^data:([^;]+);base64,(.+)$/i.exec(b64);
    if (dataUrl) {
      b64 = dataUrl[2];
    }
    if (!b64) throw new Error('图片数据为空');
    // base64 长度粗估字节
    const approx = Math.floor(b64.length * 0.75);
    if (approx > MAX_ATTACHMENT_BYTES) throw new Error('单张图片请小于 5MB');
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg';
    return {
      filename: sanitizeFilename(a.filename || `product_${i + 1}.${ext}`, ext),
      mime,
      base64: b64,
    };
  });
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function adminClient(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
}

async function requireUser(req: Request, supabase: SupabaseClient) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return { error: json(401, { error: '未授权，请先登录' }) };
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return { error: json(401, { error: '无效的登录凭证' }) };
  return { user };
}

async function ensureSession(
  supabase: SupabaseClient,
  userId: string,
  skill: Skill,
  sessionId?: string,
) {
  if (sessionId) {
    const { data, error } = await supabase
      .from('jimeng_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
  }

  const { data, error } = await supabase
    .from('jimeng_sessions')
    .insert({
      user_id: userId,
      skill,
      title: '短剧/带货会话',
      stage: 'idle',
      agent_state: {},
    })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const supabase = adminClient();
    const auth = await requireUser(req, supabase);
    if ('error' in auth && auth.error) return auth.error;
    const user = auth.user!;

    const body = (await req.json()) as SendBody;
    const action: Action = body.action || 'send';

    if (action === 'list_sessions') {
      // 画布入口已下线：只列短剧会话
      const skill: Skill = 'drama';
      const { data, error } = await supabase
        .from('jimeng_sessions')
        .select('id, title, skill, stage, canvas_web_url, agent_state, updated_at, created_at')
        .eq('user_id', user.id)
        .eq('skill', skill)
        .order('updated_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return json(200, { sessions: data || [] });
    }

    if (action === 'create_session') {
      const skill: Skill = 'drama';
      const videoModel = (body.videoModel || DEFAULT_VIDEO_MODEL).trim() || DEFAULT_VIDEO_MODEL;
      const { data, error } = await supabase
        .from('jimeng_sessions')
        .insert({
          user_id: user.id,
          skill,
          title: '新对话',
          stage: 'idle',
          agent_state: { video_model: videoModel },
        })
        .select('*')
        .single();
      if (error) throw error;
      return json(200, { session: data, messages: [], jobs: [] });
    }

    if (action === 'set_prefs') {
      if (!body.sessionId) return json(400, { error: '缺少 sessionId' });
      const session = await ensureSession(supabase, user.id, body.skill || 'drama', body.sessionId);
      const prev = (session.agent_state || {}) as Record<string, unknown>;
      const nextState = { ...prev };
      if (body.videoModel && String(body.videoModel).trim()) {
        nextState.video_model = String(body.videoModel).trim();
      }
      const { data, error } = await supabase
        .from('jimeng_sessions')
        .update({ agent_state: nextState })
        .eq('id', session.id)
        .eq('user_id', user.id)
        .select('*')
        .single();
      if (error) throw error;
      return json(200, { session: data });
    }

    if (action === 'delete_session') {
      if (!body.sessionId) return json(400, { error: '缺少 sessionId' });
      const { data: existing, error: findErr } = await supabase
        .from('jimeng_sessions')
        .select('id, agent_state')
        .eq('id', body.sessionId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (findErr) throw findErr;
      if (!existing) return json(404, { error: '会话不存在' });

      // 清理历史页里挂到本会话的成片（Storage 对象尽力删）
      if (body.purgeOutputs !== false) {
        const { data: recs } = await supabase
          .from('video_records')
          .select('id, video_url, config')
          .eq('user_id', user.id);
        const mine = (recs || []).filter((r) => {
          const cfg = (r.config || {}) as { source?: string; jimeng?: { session_id?: string } };
          return cfg.source === 'jimeng' && cfg.jimeng?.session_id === existing.id;
        });
        for (const r of mine) {
          const url = String(r.video_url || '');
          const m = /\/storage\/v1\/object\/public\/video-outputs\/(.+)$/.exec(url)
            || /\/video-outputs\/(.+)$/.exec(url);
          if (m?.[1]) {
            const path = decodeURIComponent(m[1].split('?')[0]);
            await supabase.storage.from('video-outputs').remove([path]);
          }
          await supabase.from('video_records').delete().eq('id', r.id);
        }
      }

      const { error: delErr } = await supabase
        .from('jimeng_sessions')
        .delete()
        .eq('id', existing.id)
        .eq('user_id', user.id);
      if (delErr) throw delErr;
      return json(200, { ok: true, deletedId: existing.id });
    }

    if (action === 'get_session') {
      if (!body.sessionId) return json(400, { error: '缺少 sessionId' });
      const session = await ensureSession(supabase, user.id, body.skill || 'drama', body.sessionId);
      const [{ data: messages }, { data: jobs }] = await Promise.all([
        supabase
          .from('jimeng_messages')
          .select('*')
          .eq('session_id', session.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('jimeng_jobs')
          .select('*')
          .eq('session_id', session.id)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);
      return json(200, { session, messages: messages || [], jobs: jobs || [] });
    }

    // 已废除独立积分确认（approve_job）；拍板只走对话 send
    if ((body.action as string) === 'approve_job') {
      return json(410, { error: '已移除独立积分确认，请在对话框回复继续' });
    }

    // action === send：只入队 Agent，不再走烟测出图捷径
    const text = (body.text || '').trim();
    let attachments: ReturnType<typeof normalizeAttachments> = [];
    try {
      attachments = normalizeAttachments(body.attachments);
    } catch (e) {
      return json(400, { error: e instanceof Error ? e.message : '附件无效' });
    }
    if (!text && attachments.length === 0) {
      return json(400, { error: '请输入内容或上传图片' });
    }
    // 画布 CLI 已下线：入队一律 drama + jimeng-novel
    const skill: Skill = 'drama';
    const session = await ensureSession(supabase, user.id, skill, body.sessionId);

    // 用户消息：正文 + 缩略 Markdown 图（便于前端 react-markdown 展示）
    const imageMd = attachments
      .map((a) => `\n\n![${a.filename}](data:${a.mime};base64,${a.base64})`)
      .join('');
    const userContent = `${text || '（已上传图片）'}${imageMd}`;

    await supabase.from('jimeng_messages').insert({
      session_id: session.id,
      user_id: user.id,
      role: 'user',
      content: userContent,
    });

    // 上一轮在等用户（含历史残留的 pending_approval）→ 收尾，开新 turn
    await supabase
      .from('jimeng_jobs')
      .update({ status: 'cancelled', error_message: '被新消息取代' })
      .eq('session_id', session.id)
      .in('status', ['waiting_user', 'pending_approval']);

    const promptForAgent = attachments.length
      ? `${text || '请查看我上传的商品图'}\n\n（系统：用户上传了 ${attachments.length} 张图，Worker 会写入 source/，请按 Skill 质检后继续）`
      : text;

    const { data: job, error: jobErr } = await supabase
      .from('jimeng_jobs')
      .insert({
        session_id: session.id,
        user_id: user.id,
        status: 'queued',
        skill,
        intent: 'agent_turn',
        prompt: promptForAgent,
        cli_tool: 'jimeng-novel',
        // 大图交给本机 Worker 落盘，Edge 不写本机路径
        result_json: attachments.length ? { attachments } : null,
      })
      .select('*')
      .single();
    if (jobErr) throw jobErr;

    // 默认标题时用首句当会话名，方便历史列表辨认
    const defaultTitles = new Set(['短剧/带货会话', '画布创作会话', '新对话', '即梦会话']);
    const nextTitle = text
      ? text.replace(/\s+/g, ' ').slice(0, 40)
      : (attachments[0]?.filename ? `图·${attachments[0].filename}`.slice(0, 40) : '');
    const prevState = (session.agent_state || {}) as Record<string, unknown>;
    const videoModel = (body.videoModel || prevState.video_model || DEFAULT_VIDEO_MODEL) as string;
    const sessionPatch: Record<string, unknown> = {
      skill,
      // 粗阶段改成可高亮的细阶段（Agent 后续 set_stage 可覆盖）
      stage: bootstrapStage(skill, session.stage),
      agent_state: {
        ...prevState,
        video_model: videoModel,
        stage_label: prevState.stage_label || '选题与方向',
      },
      updated_at: new Date().toISOString(),
    };
    if (nextTitle && defaultTitles.has(session.title || '')) {
      sessionPatch.title = nextTitle;
    }
    await supabase.from('jimeng_sessions').update(sessionPatch).eq('id', session.id);

    const ack = {
      id: crypto.randomUUID(),
      session_id: session.id,
      user_id: user.id,
      role: 'assistant' as const,
      content: '收到，正在按即梦能力处理…',
      job_id: job.id,
      created_at: new Date().toISOString(),
    };
    await supabase.from('jimeng_messages').insert({
      session_id: session.id,
      user_id: user.id,
      role: 'assistant',
      content: ack.content,
      job_id: job.id,
    });

    const { data: sessionFresh } = await supabase
      .from('jimeng_sessions')
      .select('*')
      .eq('id', session.id)
      .maybeSingle();

    return json(200, {
      session: sessionFresh || { ...session, ...sessionPatch },
      message: ack,
      job,
      agentSource: 'skill-agent',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '服务器内部错误';
    console.error('[jimeng-chat]', err);
    return json(500, { error: message });
  }
});
