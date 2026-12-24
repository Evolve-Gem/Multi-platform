import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  LayoutGrid, MessageSquare, Send, ExternalLink, Sparkles,
  ImagePlus, X, Plus, Trash2, Download, Cpu,
} from 'lucide-react';
import { cn, downloadFile } from '@/lib/utils';
import { supabase } from '@/db/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { feishuAuthEnabled } from '@/lib/feishuAuth';
import {
  DEFAULT_JIMENG_VIDEO_MODEL,
  JIMENG_VIDEO_MODEL_OPTIONS,
  isJimengVideoModelId,
  type JimengVideoModelId,
} from '@/lib/jimengModels';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';

type JimengSkillTab = 'canvas' | 'drama';

interface CapabilityCard {
  title: string;
  desc: string;
  /** 用于匹配 session.stage 的关键字 */
  stageKeys: string[];
}

interface JimengMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  job_id?: string | null;
  created_at?: string;
}

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
  mime: string;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** 单换行变 Markdown 硬换行，避免 Agent 分段挤成一墙字 */
function withSoftBreaks(md: string) {
  return md.replace(/([^\n])\n(?!\n)/g, '$1  \n');
}

/** 聊天里允许展示的链接：http(s) 与 data:image（上传预览）；拦掉其它危险协议 */
function chatUrlTransform(url: string) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u) || /^data:image\//i.test(u)) return u;
  if (u.startsWith('/') || u.startsWith('./') || u.startsWith('../') || u.startsWith('#')) return u;
  return '';
}

function isVideoUrl(url: string) {
  return /\.(mp4|webm)(\?|$)/i.test(url) || /\/video-outputs\//i.test(url);
}

/** 按 src 稳住，避免轮询重绘时 video 被卸载重载 */
const StableVideo = React.memo(function StableVideo({
  src,
  className,
}: {
  src: string;
  className?: string;
}) {
  return (
    <video
      src={src}
      controls
      playsInline
      preload="metadata"
      className={className}
    />
  );
}, (prev, next) => prev.src === next.src && prev.className === next.className);

/** 点击缩略图 → Dialog 放大；遮罩 / 关闭钮 / Esc 退出 */
function ZoomableImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!src) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block max-w-full cursor-zoom-in border-0 bg-transparent p-0 text-left"
        aria-label={alt ? `放大查看：${alt}` : '放大查看图片'}
      >
        <img src={src} alt={alt || ''} loading="lazy" className={className} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className={cn(
            'max-w-[min(96vw,1200px)] border-0 bg-transparent p-2 shadow-none',
            '[&>button]:right-2 [&>button]:top-2 [&>button]:rounded-full',
            '[&>button]:bg-black/60 [&>button]:text-white [&>button]:opacity-100',
          )}
        >
          <DialogTitle className="sr-only">{alt || '图片预览'}</DialogTitle>
          <img
            src={src}
            alt={alt || ''}
            className="mx-auto max-h-[90vh] w-auto max-w-full object-contain"
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** 对话气泡：渲染 Markdown（加粗/换行/列表/图片/视频），默认不执行 raw HTML */
const ChatBubbleBody = React.memo(function ChatBubbleBody({
  content,
  tone,
}: {
  content: string;
  tone: 'user' | 'assistant' | 'system';
}) {
  return (
    <div
      className={cn(
        'text-sm leading-relaxed break-words',
        '[&_p]:my-1.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
        '[&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5',
        '[&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5',
        '[&_li]:my-0.5',
        '[&_strong]:font-semibold',
        '[&_img]:mt-2 [&_img]:max-h-48 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:object-contain [&_button_img]:pointer-events-none',
        tone === 'user' && '[&_a]:underline [&_a]:text-primary-foreground/90',
        tone !== 'user' && '[&_a]:underline [&_a]:text-primary',
      )}
    >
      <ReactMarkdown
        urlTransform={chatUrlTransform}
        components={{
          a: ({ href, children }) => {
            const url = href || '';
            if (url && isVideoUrl(url)) {
              return (
                <span className="block my-2 space-y-1">
                  <StableVideo
                    src={url}
                    className="max-h-56 w-full rounded-lg bg-black/80 object-contain"
                  />
                  <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs">
                    {children}
                  </a>
                </span>
              );
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
            );
          },
          img: ({ src, alt }) => (
            <ZoomableImage src={src || ''} alt={alt || ''} />
          ),
        }}
      >
        {withSoftBreaks(content)}
      </ReactMarkdown>
    </div>
  );
});

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const m = /^data:[^;]+;base64,(.+)$/i.exec(result);
      resolve(m ? m[1] : result);
    };
    reader.onerror = () => reject(reader.error || new Error('读图失败'));
    reader.readAsDataURL(file);
  });
}

interface JimengJob {
  id: string;
  status: string;
  prompt: string;
  web_url: string | null;
  project_id: string | null;
  error_message: string | null;
  intent: string;
}

interface JimengDeliverable {
  local_path?: string;
  name: string;
  url: string;
  kind?: 'image' | 'video' | 'file' | string;
  record_id?: string | null;
  uploaded_at?: string;
}

interface JimengSession {
  id: string;
  title?: string;
  skill: JimengSkillTab;
  canvas_project_id: string | null;
  canvas_web_url: string | null;
  stage?: string | null;
  agent_state?: {
    stage_label?: string;
    deliverables?: JimengDeliverable[];
    video_model?: string;
  } | null;
  updated_at?: string;
  created_at?: string;
}

interface JimengSessionListItem {
  id: string;
  title: string;
  skill: JimengSkillTab;
  stage?: string | null;
  canvas_web_url?: string | null;
  agent_state?: JimengSession['agent_state'];
  updated_at?: string;
  created_at?: string;
}

/** 短剧侧栏能力卡：文生图并入短剧；画布 Tab 已下线 */
const DRAMA_CAPS: CapabilityCard[] = [
  { title: '文生图 / 图生图', desc: '按提示词或参考图出图', stageKeys: ['t2i', 'i2i', 'image'] },
  { title: '剧本与大纲', desc: '选题、设定、分集剧本', stageKeys: ['cp1', 'cp2', 's1', 's2', 's3', 'script', 'outline', 'setting'] },
  { title: '角色 / 场景资产', desc: '设定提取与生图', stageKeys: ['cp3', 's4', 's5', 's6', 'cast', 'asset'] },
  { title: '分镜与出片', desc: '分段提示词、多段视频', stageKeys: ['cp4', 's7', 's8', 'shot', 'shoot'] },
  { title: '合成交付', desc: '字幕、拼接、超分', stageKeys: ['s9', 'compose', 'deliver'] },
];

const JimengPage: React.FC = () => {
  const { user } = useAuth();
  const authOn = feishuAuthEnabled();
  /** 入口仅短剧；后端仍可识别历史 canvas 会话字段 */
  const skill: JimengSkillTab = 'drama';
  const [draft, setDraft] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [sending, setSending] = useState(false);
  const [session, setSession] = useState<JimengSession | null>(null);
  const [sessionList, setSessionList] = useState<JimengSessionListItem[]>([]);
  const [messages, setMessages] = useState<JimengMessage[]>([]);
  const [jobs, setJobs] = useState<JimengJob[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [videoModel, setVideoModel] = useState<JimengVideoModelId>(DEFAULT_JIMENG_VIDEO_MODEL);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);

  const caps = DRAMA_CAPS;
  const skillTitle = '短剧 / 带货剧';
  const stageLabel = session?.agent_state?.stage_label
    || (session?.stage && session.stage !== 'idle' && session.stage !== 'running'
      ? session.stage
      : '');
  const skillSub = stageLabel
    ? `当前：${stageLabel}`
    : '文生图、带货短剧，从剧本到成片';

  const selectedModelOpt =
    JIMENG_VIDEO_MODEL_OPTIONS.find((m) => m.id === videoModel) ?? JIMENG_VIDEO_MODEL_OPTIONS[0];

  // 能力卡高亮：粗阶段 running 兜底到 cp1
  const activeStage = useMemo(() => {
    const raw = (session?.stage || '').toLowerCase();
    if (!raw || raw === 'idle') return '';
    const matched = caps.some((c) => c.stageKeys.some((k) => raw.includes(k.toLowerCase())));
    if (matched) return raw;
    if (raw === 'running' || raw === 'waiting_user') {
      return 'cp1';
    }
    return raw;
  }, [session?.stage, caps]);
  const canvasUrl = session?.canvas_web_url || jobs.find((j) => j.web_url)?.web_url || null;
  const deliverables = useMemo(
    () => (session?.agent_state?.deliverables || []).filter((d) => d?.url),
    [session?.agent_state?.deliverables],
  );

  const mergeRemote = useCallback((msgs: JimengMessage[], remoteJobs: JimengJob[]) => {
    // 内容没变就别换引用，避免对话里 video 被整段重挂
    setMessages((prev) => {
      if (
        prev.length === msgs.length
        && prev.every((m, i) => m.id === msgs[i]?.id && m.content === msgs[i]?.content && m.role === msgs[i]?.role)
      ) {
        return prev;
      }
      return msgs;
    });
    setJobs((prev) => {
      if (
        prev.length === remoteJobs.length
        && prev.every((j, i) => j.id === remoteJobs[i]?.id && j.status === remoteJobs[i]?.status)
      ) {
        return prev;
      }
      return remoteJobs;
    });
  }, []);

  const refreshSessionList = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke('jimeng-chat', {
      body: { action: 'list_sessions', skill },
    });
    if (error) {
      console.error('[JimengPage] list_sessions', error);
      return;
    }
    setSessionList((data?.sessions || []) as JimengSessionListItem[]);
  }, [skill]);

  const refreshSession = useCallback(
    async (sessionId: string) => {
      const { data, error } = await supabase.functions.invoke('jimeng-chat', {
        body: { action: 'get_session', sessionId, skill },
      });
      if (error) {
        console.error('[JimengPage] get_session', error);
        return;
      }
      if (data?.session) {
        const s = data.session as JimengSession;
        setSession((prev) => {
          if (
            prev
            && prev.id === s.id
            && prev.stage === s.stage
            && prev.canvas_web_url === s.canvas_web_url
            && JSON.stringify(prev.agent_state?.deliverables || [])
              === JSON.stringify(s.agent_state?.deliverables || [])
            && prev.agent_state?.stage_label === s.agent_state?.stage_label
            && prev.agent_state?.video_model === s.agent_state?.video_model
          ) {
            return prev;
          }
          return s;
        });
        const vm = s.agent_state?.video_model;
        if (isJimengVideoModelId(vm)) setVideoModel(vm);
      }
      mergeRemote(
        ((data?.messages || []) as Array<Record<string, unknown>>).map((m) => ({
          id: String(m.id),
          role: m.role as JimengMessage['role'],
          content: String(m.content),
          job_id: (m.job_id as string | null) || null,
          created_at: m.created_at as string | undefined,
        })),
        (data?.jobs || []) as JimengJob[],
      );
      void refreshSessionList();
    },
    [mergeRemote, skill, refreshSessionList],
  );

  const selectVideoModel = async (id: JimengVideoModelId) => {
    setVideoModel(id);
    if (!session?.id) return;
    const { data, error } = await supabase.functions.invoke('jimeng-chat', {
      body: { action: 'set_prefs', sessionId: session.id, skill, videoModel: id },
    });
    if (error) {
      console.error('[JimengPage] set_prefs', error);
      return;
    }
    if (data?.session) setSession(data.session as JimengSession);
  };

  const clearPendingImages = useCallback(() => {
    setPendingImages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
  }, []);

  const createSession = async () => {
    const { data, error } = await supabase.functions.invoke('jimeng-chat', {
      body: { action: 'create_session', skill, videoModel },
    });
    if (error) {
      const detail = await error.context?.text?.().catch(() => '') || error.message;
      setMessages((prev) => [
        ...prev,
        { id: `local-ns-${Date.now()}`, role: 'system', content: `新建失败：${detail}` },
      ]);
      return;
    }
    const s = (data?.session as JimengSession) || null;
    setSession(s);
    const vm = s?.agent_state?.video_model;
    if (isJimengVideoModelId(vm)) setVideoModel(vm);
    setMessages([]);
    setJobs([]);
    clearPendingImages();
    setDraft('');
    void refreshSessionList();
  };

  const openSession = async (id: string) => {
    if (session?.id === id) return;
    setMessages([]);
    setJobs([]);
    await refreshSession(id);
  };

  const deleteSession = async (id: string) => {
    if (!window.confirm('删除后聊天与本会话成片记录都会清掉，确定？')) return;
    setDeletingId(id);
    try {
      const { error } = await supabase.functions.invoke('jimeng-chat', {
        body: { action: 'delete_session', sessionId: id, purgeOutputs: true },
      });
      if (error) {
        const detail = await error.context?.text?.().catch(() => '') || error.message;
        setMessages((prev) => [
          ...prev,
          { id: `local-del-${Date.now()}`, role: 'system', content: `删除失败：${detail}` },
        ]);
        return;
      }
      if (session?.id === id) {
        setSession(null);
        setMessages([]);
        setJobs([]);
      }
      await refreshSessionList();
    } finally {
      setDeletingId(null);
    }
  };

  useEffect(() => {
    void refreshSessionList();
  }, [refreshSessionList]);

  // 新消息时滚到对话区底部（面板高度固定，内部滚动）
  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, sending]);

  useEffect(() => {
    if (!session?.id) return;
    const channel = supabase
      .channel(`jimeng-${session.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'jimeng_messages', filter: `session_id=eq.${session.id}` },
        () => { void refreshSession(session.id); },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'jimeng_jobs', filter: `session_id=eq.${session.id}` },
        () => { void refreshSession(session.id); },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'jimeng_sessions', filter: `id=eq.${session.id}` },
        (payload) => {
          setSession(payload.new as JimengSession);
        },
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session?.id, refreshSession]);

  useEffect(() => {
    if (!session?.id) return;
    // 仅生成中轮询；waiting_user 等人回话时不刷，避免对话视频反复重载
    const hasActive = jobs.some((j) => ['queued', 'running'].includes(j.status));
    if (!hasActive) return;
    const timer = setInterval(() => { void refreshSession(session.id); }, 5000);
    return () => clearInterval(timer);
  }, [session?.id, jobs, refreshSession]);

  const onPickImages = (files: FileList | File[] | null) => {
    if (!files || (Array.isArray(files) ? files.length === 0 : files.length === 0)) return;
    const list = Array.isArray(files) ? files : Array.from(files);
    const next: PendingImage[] = [];
    const errors: string[] = [];
    list.forEach((file) => {
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        errors.push(`${file.name}：仅支持 jpg/png/webp/gif`);
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        errors.push(`${file.name}：请小于 5MB`);
        return;
      }
      next.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        mime: file.type,
      });
    });
    if (errors.length) {
      setMessages((prev) => [
        ...prev,
        { id: `local-img-err-${Date.now()}`, role: 'system', content: errors.join('；') },
      ]);
    }
    if (next.length) {
      setPendingImages((prev) => [...prev, ...next].slice(0, 4));
    }
  };

  /** 对话框 Ctrl/Cmd+V 粘贴图片 */
  const onPasteDraft = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (!item.type.startsWith('image/')) continue;
      const file = item.getAsFile();
      if (!file) continue;
      const named =
        file.name && file.name !== 'image.png'
          ? file
          : new File([file], `paste-${Date.now()}.${file.type.split('/')[1] || 'png'}`, {
              type: file.type,
            });
      imageFiles.push(named);
    }
    if (!imageFiles.length) return;
    e.preventDefault();
    onPickImages(imageFiles);
  };

  const removePendingImage = (id: string) => {
    setPendingImages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const sendDraft = async () => {
    const text = draft.trim();
    if ((!text && pendingImages.length === 0) || sending) return;
    if (authOn && !user?.id) {
      setMessages((prev) => [
        ...prev,
        { id: `local-${Date.now()}`, role: 'system', content: '请先飞书登录后再对话。' },
      ]);
      return;
    }

    const imagesSnapshot = [...pendingImages];
    setSending(true);
    setDraft('');
    clearPendingImages();

    // 乐观展示：正文 + 本地预览图（Markdown data URL 稍后由服务端消息覆盖）
    const localPreviewMd = imagesSnapshot
      .map((p) => `\n\n![${p.file.name}](${p.previewUrl})`)
      .join('');
    setMessages((prev) => [
      ...prev,
      {
        id: `local-u-${Date.now()}`,
        role: 'user',
        content: `${text || '（已上传图片）'}${localPreviewMd}`,
      },
    ]);

    try {
      const attachments = await Promise.all(
        imagesSnapshot.map(async (p) => ({
          filename: p.file.name,
          mime: p.mime,
          base64: await fileToBase64(p.file),
        })),
      );

      const { data, error } = await supabase.functions.invoke('jimeng-chat', {
        body: {
          action: 'send',
          sessionId: session?.id,
          skill,
          text,
          videoModel,
          attachments: attachments.length ? attachments : undefined,
        },
      });

      if (error) {
        const detail = await error.context?.text?.().catch(() => '') || error.message;
        setMessages((prev) => [
          ...prev,
          { id: `local-e-${Date.now()}`, role: 'system', content: `发送失败：${detail}` },
        ]);
        return;
      }

      if (data?.session) setSession(data.session as JimengSession);
      if (data?.message) {
        setMessages((prev) => [
          ...prev,
          {
            id: String(data.message.id),
            role: 'assistant',
            content: String(data.message.content),
            job_id: data.message.job_id || null,
          },
        ]);
      }
      if (data?.job) {
        setJobs((prev) => [data.job as JimengJob, ...prev.filter((j) => j.id !== data.job.id)]);
      }
      if (data?.session?.id) void refreshSession(data.session.id);
      else void refreshSessionList();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 md:py-8 space-y-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl md:text-2xl font-semibold text-foreground tracking-tight flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-primary" />
          即梦
        </h1>
        <p className="text-sm text-muted-foreground">
          对话驱动：文生图、商品剧情短剧，画板同步查看结果
        </p>
      </div>

      {/* 视频模型选择（展示对齐自由创作；id 为即梦 CLI） */}
      <div className="rounded-xl border border-border bg-card p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
            <Cpu className="w-3.5 h-3.5 text-primary" />
            生成模型
          </div>
          <span className="text-[11px] text-muted-foreground truncate max-w-[55%]">
            {selectedModelOpt.desc}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2">
          {JIMENG_VIDEO_MODEL_OPTIONS.map((m) => {
            const isSelected = videoModel === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => void selectVideoModel(m.id)}
                className={cn(
                  'flex flex-col items-start p-2.5 rounded-xl border text-left transition-all duration-200',
                  isSelected
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/40 shadow-sm'
                    : 'border-border/80 bg-background hover:bg-muted/40 hover:border-border',
                )}
              >
                <div className="flex items-start gap-1.5 w-full justify-between mb-1">
                  <span className="text-xs font-bold text-foreground leading-snug">{m.name}</span>
                  <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full border shrink-0 font-medium', m.tagClass)}>
                    {m.tag}
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-foreground/90 mb-0.5">
                  约 ¥{m.pricePerSec.toFixed(2)}/秒
                  <span className="ml-1 font-normal text-muted-foreground">· 最长 {m.maxDuration}s</span>
                </span>
                <span className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                  {m.desc}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-muted-foreground/80 leading-relaxed">
          选项样式对齐自由创作；实扣以即梦报价为准。Agent 建视频节点会优先用当前所选模型。
        </p>
      </div>

      {/* 大屏固定视口高度；对话区内部滚动，不随消息撑高整页 */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 xl:h-[calc(100vh-11rem)] xl:min-h-[420px]">
        <section className="xl:col-span-3 xl:h-full xl:min-h-0 xl:overflow-y-auto space-y-3 pr-0.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">{skillTitle}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">{skillSub}</p>
            </div>
            <button
              type="button"
              onClick={() => void createSession()}
              className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-primary text-primary-foreground px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" />
              新建
            </button>
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border">
              历史对话
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-border">
              {sessionList.length === 0 ? (
                <p className="px-3 py-4 text-xs text-muted-foreground">还没有会话，点「新建」开始</p>
              ) : (
                sessionList.map((s) => {
                  const active = session?.id === s.id;
                  return (
                    <div
                      key={s.id}
                      className={cn(
                        'flex items-start gap-1 px-2 py-2',
                        active ? 'bg-primary/10' : 'hover:bg-muted/50',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => void openSession(s.id)}
                        className="flex-1 text-left min-w-0 px-1"
                      >
                        <div className="text-sm text-foreground truncate">{s.title || '未命名'}</div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {s.stage && s.stage !== 'idle' ? s.stage : '草稿'}
                          {s.updated_at ? ` · ${new Date(s.updated_at).toLocaleString()}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === s.id}
                        onClick={() => void deleteSession(s.id)}
                        className="shrink-0 h-7 w-7 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 flex items-center justify-center disabled:opacity-50"
                        aria-label="删除对话"
                        title="删除对话"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="space-y-2">
            {caps.map((c) => {
              const active = Boolean(
                activeStage &&
                  c.stageKeys.some((k) => activeStage.includes(k.toLowerCase())),
              );
              return (
                <div
                  key={c.title}
                  className={cn(
                    'rounded-xl border bg-card p-3',
                    active ? 'border-primary ring-1 ring-primary/30' : 'border-border'
                  )}
                >
                  <div className="text-sm font-semibold text-foreground flex items-center gap-2">
                    {c.title}
                    {active && (
                      <span className="text-[10px] font-medium text-primary">进行中</span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 leading-relaxed">{c.desc}</div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="xl:col-span-5 h-[min(60vh,480px)] xl:h-full xl:min-h-0 flex flex-col rounded-2xl border border-border bg-card overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/40 shrink-0">
            <span className="text-sm font-semibold text-foreground">产出 / 画板</span>
            <a
              href={canvasUrl || 'https://jimeng.jianying.com'}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-primary inline-flex items-center gap-1 hover:underline"
            >
              {canvasUrl ? '打开画布' : '打开即梦网页'} <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-muted/20">
            {deliverables.length > 0 ? (
              <div className="space-y-3">
                <div className="text-xs font-medium text-muted-foreground">本会话产出（图/视频可预览，视频也会进站内历史）</div>
                {deliverables.map((d) => {
                  const asVideo = d.kind === 'video' || (!d.kind && isVideoUrl(d.url));
                  return (
                    <div key={d.url} className="rounded-xl border border-border bg-card overflow-hidden">
                      {asVideo ? (
                        <StableVideo
                          src={d.url}
                          className="w-full max-h-64 bg-black object-contain"
                        />
                      ) : (
                        <ZoomableImage
                          src={d.url}
                          alt={d.name}
                          className="w-full max-h-64 bg-muted object-contain"
                        />
                      )}
                      <div className="flex items-center justify-between gap-2 px-3 py-2">
                        <span className="text-xs text-foreground truncate">{d.name}</span>
                        <button
                          type="button"
                          onClick={() => void downloadFile(d.url, d.name || (asVideo ? 'jimeng.mp4' : 'jimeng.png'))}
                          className="shrink-0 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                        >
                          <Download className="w-3 h-3" />
                          下载
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                <LayoutGrid className="w-10 h-10 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
                  资产图、分段视频、成片交付后会出现在这里，也会进对话气泡。
                </p>
              </div>
            )}
            {canvasUrl && (
              <p className="text-xs text-muted-foreground break-all">
                画布：
                <a href={canvasUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                  {canvasUrl}
                </a>
              </p>
            )}
            {jobs[0] && (
              <p className="text-xs text-muted-foreground">
                {jobs[0].status === 'completed'
                  ? '最近一次已完成'
                  : jobs[0].status === 'failed'
                    ? `生成失败${jobs[0].error_message ? `：${jobs[0].error_message}` : ''}`
                    : jobs[0].status === 'queued' || jobs[0].status === 'running'
                      ? '生成中…'
                      : jobs[0].status === 'waiting_user'
                        ? '等待你回复'
                        : ''}
              </p>
            )}
          </div>
        </section>

        <section className="xl:col-span-4 h-[min(70vh,560px)] xl:h-full xl:min-h-0 flex flex-col rounded-2xl border border-border bg-card overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/40 shrink-0">
            <MessageSquare className="w-4 h-4 text-primary" />
            <span className="text-sm font-semibold text-foreground">对话</span>
          </div>
          <div ref={messagesScrollRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={cn(
                  'rounded-xl px-3 py-2 max-w-[95%]',
                  m.role === 'user' && 'ml-auto bg-primary text-primary-foreground',
                  m.role === 'assistant' && 'bg-muted text-foreground',
                  m.role === 'system' && 'bg-amber-500/10 text-amber-900 dark:text-amber-200 border border-amber-500/20'
                )}
              >
                <ChatBubbleBody content={m.content} tone={m.role} />
              </div>
            ))}
          </div>
          <div className="border-t border-border p-3 space-y-2 shrink-0">
            {pendingImages.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingImages.map((img) => (
                  <div key={img.id} className="relative w-16 h-16 rounded-lg overflow-hidden border border-border bg-muted">
                    <img src={img.previewUrl} alt={img.file.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removePendingImage(img.id)}
                      className="absolute top-0.5 right-0.5 h-5 w-5 rounded-full bg-black/60 text-white flex items-center justify-center"
                      aria-label="移除图片"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2 items-end">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(e) => {
                  onPickImages(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={sending || pendingImages.length >= 4}
                className="shrink-0 h-10 w-10 rounded-xl border border-border bg-background text-foreground flex items-center justify-center hover:bg-muted disabled:opacity-60"
                aria-label="上传图片"
                title="上传商品图"
              >
                <ImagePlus className="w-4 h-4" />
              </button>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={onPasteDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendDraft();
                  }
                }}
                rows={2}
                disabled={sending}
                placeholder="输入需求（文生图或短剧均可），可粘贴或点左侧上传商品/参考图…"
                className="flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => void sendDraft()}
                disabled={sending || (!draft.trim() && pendingImages.length === 0)}
                className="shrink-0 self-end h-10 w-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center hover:opacity-90 disabled:opacity-60"
                aria-label="发送"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default JimengPage;
