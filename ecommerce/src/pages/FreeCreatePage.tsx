import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { Sparkles, History, RotateCcw, Clock, Video, Cpu } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import InlineImageInput, {
  type InlineImageInputRef,
  type InlineImage,
} from '@/components/InlineImageInput';
import VideoResult from '@/components/VideoResult';
import { supabase } from '@/db/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { VideoRecord, AspectRatio } from '@/types/index';
import { cn } from '@/lib/utils';

const MAX_FREE_IMAGES = 9;

// ─── 模型定义（maxDuration 与方舟官方一致；pricePerSec 为 720p/无视频输入刊例折合）──
export type SeedanceModelId =
  | 'doubao-seedance-2-0-260128'
  | 'doubao-seedance-2-0-fast-260128'
  | 'doubao-seedance-2-0-mini-260615'
  | 'doubao-seedance-2-5-260628'
  | 'doubao-seedance-2-5-flash-261115'
  | 'doubao-seedance-2-6-261215';

export interface SeedanceModelOption {
  id: SeedanceModelId;
  name: string;
  tag: string;
  tagClass: string;
  desc: string;
  /** 单段最长秒数 */
  maxDuration: 15 | 30;
  /** 刊例约价：元/秒（720p、输入不含视频） */
  pricePerSec: number;
}

export const SEEDANCE_MODEL_OPTIONS: SeedanceModelOption[] = [
  {
    id: 'doubao-seedance-2-0-260128',
    name: 'Seedance 2.0',
    tag: '标准版',
    tagClass: 'bg-primary/10 text-primary border-primary/20',
    desc: '画质与动态表现佳，适合高品质电商视频成片',
    maxDuration: 15,
    pricePerSec: 0.99,
  },
  {
    id: 'doubao-seedance-2-0-fast-260128',
    name: 'Seedance 2.0 Fast',
    tag: '极速版',
    tagClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
    desc: '生成更快，动态流畅，适合快速制作与预览',
    maxDuration: 15,
    pricePerSec: 0.8,
  },
  {
    id: 'doubao-seedance-2-0-mini-260615',
    name: 'Seedance 2.0 Mini',
    tag: '轻量版',
    tagClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    desc: '轻量高性价比，适合快速测试创意',
    maxDuration: 15,
    pricePerSec: 0.5,
  },
  {
    id: 'doubao-seedance-2-5-260628',
    name: 'Seedance 2.5',
    tag: '加长',
    tagClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20',
    desc: '单段最长 30 秒，画质与多模态能力更强',
    maxDuration: 30,
    pricePerSec: 1.51,
  },
  {
    id: 'doubao-seedance-2-5-flash-261115',
    name: 'Seedance 2.5 Flash',
    tag: '加长·快',
    tagClass: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20',
    desc: '最长 30 秒，性价比更高的 2.5 系列',
    maxDuration: 30,
    pricePerSec: 0.99,
  },
  {
    id: 'doubao-seedance-2-6-261215',
    name: 'Seedance 2.6',
    tag: '最新',
    tagClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
    desc: '单段最长 30 秒，新一代成片能力',
    maxDuration: 30,
    pricePerSec: 1.51,
  },
];

function durationOptionsFor(maxDuration: number): number[] {
  return Array.from({ length: maxDuration - 3 }, (_, i) => i + 4);
}

// ─── 上传图片到 Supabase Storage ─────────────────────────────────────────────
async function uploadImageToStorage(file: File): Promise<InlineImage> {
  const ext = file.type === 'image/webp' ? 'webp' : file.name.split('.').pop() ?? 'jpg';
  const safeName = file.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 30);
  const path = `products/${Date.now()}_${safeName}.${ext}`;

  // 超 1MB 自动压缩
  let uploadFile = file;
  if (file.size > 1 * 1024 * 1024) {
    uploadFile = await compressImage(file);
    const kb = (uploadFile.size / 1024).toFixed(1);
    toast.success(`图片已压缩至 ${kb} KB`);
  }

  const { error } = await supabase.storage
    .from('product-images')
    .upload(path, uploadFile, { contentType: uploadFile.type, upsert: false });

  if (error) throw new Error(error.message);

  const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(path);

  return {
    id: `uploaded_${Date.now()}`,
    name: file.name,
    url: urlData.publicUrl,
  };
}

async function compressImage(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 1080;
      const scale = img.width > maxDim || img.height > maxDim
        ? Math.min(maxDim / img.width, maxDim / img.height)
        : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('canvas error')); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        if (!blob) { reject(new Error('压缩失败')); return; }
        resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.webp'), { type: 'image/webp' }));
      }, 'image/webp', 0.82);
    };
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = url;
  });
}

// ─── 组件 ─────────────────────────────────────────────────────────────────────
const FreeCreatePage: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const [duration, setDuration] = useState(5);
  const [ratio, setRatio] = useState<AspectRatio>('9:16');
  // 默认仍为 Seedance 2.0 标准版（老大确认）
  const [selectedModel, setSelectedModel] = useState<SeedanceModelId>('doubao-seedance-2-0-260128');
  const [promptError, setPromptError] = useState('');
  const selectedModelOpt =
    SEEDANCE_MODEL_OPTIONS.find((m) => m.id === selectedModel) ?? SEEDANCE_MODEL_OPTIONS[0];
  const durationOptions = durationOptionsFor(selectedModelOpt.maxDuration);

  /** 切换模型：若当前时长超过新模型上限则压回上限 */
  const handleSelectModel = useCallback((id: SeedanceModelId) => {
    setSelectedModel(id);
    const opt = SEEDANCE_MODEL_OPTIONS.find((m) => m.id === id);
    if (opt) {
      setDuration((prev) => (prev > opt.maxDuration ? opt.maxDuration : prev));
    }
  }, []);

  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentRecord, setCurrentRecord] = useState<VideoRecord | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inlineInputRef = useRef<InlineImageInputRef>(null);

  // 创作历史列表（最近 10 条：仅当前登录用户）
  const [historyRecords, setHistoryRecords] = useState<VideoRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  // 是否已从跳转状态中应用过复用（防止重复执行）
  const reuseAppliedRef = useRef(false);

  // ── 获取自由创作历史（按人隔离）──────────────────────────────────────────
  const fetchHistory = useCallback(async () => {
    if (!user?.id) {
      setHistoryRecords([]);
      setHistoryLoading(false);
      return;
    }
    setHistoryLoading(true);
    const { data } = await supabase
      .from('video_records')
      .select()
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    const freeRecords = ((data as VideoRecord[]) ?? []).filter(
      (r) => (r.config as Record<string, unknown>)?.source === 'free_creation'
    );
    setHistoryRecords(freeRecords.slice(0, 10));
    setHistoryLoading(false);
  }, [user?.id]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // ── 将历史记录填充到编辑器 ────────────────────────────────────────────────
  const applyReuseRecord = useCallback((rec: VideoRecord) => {
    const cfg = rec.config as Record<string, unknown>;
    const free = cfg?.free as Record<string, unknown> | undefined;
    if (!free) return;

    const prompt = (free.prompt as string) ?? '';
    const imageUrls: string[] = rec.product_images ?? [];
    const imageNames: string[] = (free.imageNames as string[]) ?? [];

    const images: InlineImage[] = imageUrls.map((url, i) => ({
      id: `reuse_${Date.now()}_${i}`,
      name: imageNames[i] ?? `image_${i}.jpg`,
      url,
    }));

    inlineInputRef.current?.setContent(prompt, images);
    toast.success('已将历史记录填充到创作框');

    // 同步模型与时长（按时长上限钳制）
    const modelInRec = (free.model as string) || (cfg.model as string);
    const matched = SEEDANCE_MODEL_OPTIONS.find((opt) => opt.id === modelInRec);
    if (matched) setSelectedModel(matched.id);
    const maxDur = matched?.maxDuration ?? 15;
    if (rec.duration) setDuration(Math.min(rec.duration, maxDur));
    if (rec.aspect_ratio) setRatio(rec.aspect_ratio as AspectRatio);
    // 滚动到页面顶部
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // ── 处理从 HistoryPage 跳转传来的复用数据 ────────────────────────────────
  useEffect(() => {
    const state = location.state as { reuseRecord?: VideoRecord } | null;
    if (state?.reuseRecord && !reuseAppliedRef.current) {
      reuseAppliedRef.current = true;
      // 等一帧让编辑器 DOM 挂载完成
      const t = setTimeout(() => {
        applyReuseRecord(state.reuseRecord!);
        // 清除 state，防止页面刷新时重复执行
        window.history.replaceState({}, '');
      }, 80);
      return () => clearTimeout(t);
    }
  }, [location.state, applyReuseRecord]);

  // 进度动画
  const startProgressAnimation = (targetMax = 90) => {
    setProgress(5);
    let cur = 5;
    progressTimerRef.current = setInterval(() => {
      cur += Math.random() * 2 + 0.5;
      if (cur >= targetMax) {
        cur = targetMax;
        if (progressTimerRef.current) clearInterval(progressTimerRef.current);
      }
      setProgress(Math.round(cur));
    }, 1200);
  };

  const stopProgressAnimation = (val: number) => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    setProgress(val);
  };

  useEffect(() => () => {
    if (progressTimerRef.current) clearInterval(progressTimerRef.current);
  }, []);

  // Realtime 订阅
  useEffect(() => {
    if (!currentRecord?.id) return;
    if (currentRecord.status === 'completed' || currentRecord.status === 'failed') return;

    const channel = supabase
      .channel(`free-record-${currentRecord.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'video_records', filter: `id=eq.${currentRecord.id}` },
        (payload) => {
          const updated = payload.new as VideoRecord;
          setCurrentRecord(updated);
          if (updated.status === 'completed') {
            stopProgressAnimation(100);
            setIsGenerating(false);
            toast.success('视频生成成功！');
            fetchHistory();
          } else if (updated.status === 'failed') {
            stopProgressAnimation(0);
            setIsGenerating(false);
            toast.error(`生成失败：${updated.error_message || '请稍后重试'}`);
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [currentRecord?.id, currentRecord?.status, fetchHistory]);

  // 备份轮询：Realtime 失效时兜底，定期拉取当前记录状态（生成已交由服务端定时任务处理）
  useEffect(() => {
    if (!currentRecord?.id) return;
    if (currentRecord.status === 'completed' || currentRecord.status === 'failed') return;
    const timer = setInterval(async () => {
      const { data } = await supabase
        .from('video_records')
        .select()
        .eq('id', currentRecord.id)
        .maybeSingle();
      if (!data) return;
      const updated = data as VideoRecord;
      setCurrentRecord(updated);
      if (updated.status === 'completed') {
        stopProgressAnimation(100);
        setIsGenerating(false);
        toast.success('视频生成成功！');
        fetchHistory();
      } else if (updated.status === 'failed') {
        stopProgressAnimation(0);
        setIsGenerating(false);
        toast.error(`生成失败：${updated.error_message || '请稍后重试'}`);
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [currentRecord?.id, currentRecord?.status, fetchHistory]);

  // 实际执行生成（必须登录；记录绑定当前用户）
  const doGenerate = async () => {
    if (!user?.id) {
      toast.error('请先飞书登录后再生成');
      return;
    }

    const content = inlineInputRef.current?.getContent();
    if (!content?.indexedPrompt.trim()) {
      setPromptError('请输入视频提示词');
      toast.error('请输入视频提示词');
      return;
    }

    setPromptError('');

    try {
      const { indexedPrompt, images, imageNames } = content;

      setIsGenerating(true);
      setProgress(0);

      // 插入 DB 记录：强制绑定当前登录用户，供按人隔离
      const { data: insertData, error: insertError } = await supabase
        .from('video_records')
        .insert({
          user_id: user.id,
          product_name: indexedPrompt.replace(/\[IMAGE_\d+\]/g, '').trim().slice(0, 50) || '自由创作',
          product_images: images,
          video_type: 'showcase',
          duration,
          aspect_ratio: ratio,
          status: 'processing',
          config: {
            source: 'free_creation',
            free: { prompt: indexedPrompt, imageNames, model: selectedModel },
            model: selectedModel,
          },
        })
        .select()
        .maybeSingle();

      if (insertError || !insertData) {
        toast.error('创建任务失败，请重试');
        setIsGenerating(false);
        return;
      }

      setCurrentRecord(insertData as VideoRecord);
      startProgressAnimation(90);

      // 调用 Edge Function
      const { data: fnData, error: fnError } = await supabase.functions.invoke('free-generate', {
        body: {
          recordId: insertData.id,
          prompt: indexedPrompt,
          images,
          imageNames,
          duration,
          ratio,
          model: selectedModel,
        },
      });

      if (fnData?.taskId) {
        console.log('[FreeCreatePage] task_id:', fnData.taskId);
      }

      if (fnError) {
        const errMsg = await fnError?.context?.text?.().catch(() => '');
        const msg = errMsg || fnError.message || '生成失败';
        stopProgressAnimation(0);
        const { data: finalRecord } = await supabase
          .from('video_records')
          .select()
          .eq('id', insertData.id)
          .maybeSingle();
        setCurrentRecord(
          (finalRecord as VideoRecord) ??
            ({ ...insertData, status: 'failed', error_message: msg } as VideoRecord)
        );
        setIsGenerating(false);
        toast.error(`视频生成失败：${msg}`);
        return;
      }

      // 保底同步最终状态
      const { data: finalRecord } = await supabase
        .from('video_records')
        .select()
        .eq('id', insertData.id)
        .maybeSingle();

      if (finalRecord) {
        const rec = finalRecord as VideoRecord;
        setCurrentRecord(rec);
        if (rec.status === 'completed') {
          stopProgressAnimation(100);
          setIsGenerating(false);
          toast.success('视频生成成功！');
        }
      }
    } catch (e) {
      console.error('[FreeCreatePage] doGenerate error:', e);
      const msg = e instanceof Error ? e.message : '生成失败，请重试';
      toast.error(`生成失败：${msg}`);
      setIsGenerating(false);
      stopProgressAnimation(0);
    }
  };

  // 独立服务：无登录、无积分，校验提示词后直接生成
  const handleGenerate = () => {
    try {
      const content = inlineInputRef.current?.getContent();
      if (!content?.indexedPrompt.trim()) {
        setPromptError('请输入视频提示词');
        toast.error('请输入视频提示词');
        return;
      }
      setPromptError('');
      void doGenerate();
    } catch (e) {
      console.error('[FreeCreatePage] handleGenerate error:', e);
      toast.error('操作异常，请刷新页面重试');
    }
  };

  const handleReset = () => {
    stopProgressAnimation(0);
    inlineInputRef.current?.clear();
    setDuration(5);
    setRatio('9:16');
    setPromptError('');
    setCurrentRecord(null);
    setIsGenerating(false);
    // 生成完成后刷新历史
    fetchHistory();
  };

  const showResult = isGenerating || currentRecord !== null;


  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 lg:px-10 py-4 md:py-6">
      {/* 大标题 */}
      <div className="mb-4">
        <div className="flex items-center gap-2.5 mb-1.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center shadow-sm shrink-0 bg-primary">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <span className="text-xs font-semibold text-muted-foreground tracking-widest uppercase block">AI 自由创作</span>
            <h1 className="text-xl md:text-2xl font-light tracking-normal leading-none text-balance">
              <span className="text-primary">自由</span>
              <span className="text-foreground">创作</span>
            </h1>
          </div>
        </div>
        <p className="text-xs text-muted-foreground max-w-xl">
          输入提示词并 @ 引用图片，精确控制视频画面内容，释放无限创意
        </p>
      </div>
      {/* 左右分栏布局 */}
      <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-4 md:gap-5">
        {/* 左侧：表单区 */}
        <div className="space-y-4">
          {/* 提示词输入卡片 */}
          <div className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4 card-shadow">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border">
              <span className="step-badge w-6 h-6 text-xs">1</span>
              <h2 className="text-base font-bold text-foreground tracking-tight">提示词 &amp; 图片引用</h2>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold">
                提示词 <span className="text-destructive">*</span>
              </Label>
              <div className={cn(
                'rounded-lg border bg-muted/30 transition-all duration-300 focus-within:ring-2 focus-within:ring-primary/40',
                promptError ? 'border-destructive' : 'border-border/70 focus-within:border-primary/50'
              )}>
                <InlineImageInput
                  ref={inlineInputRef}
                  placeholder="描述你的视频内容；可直接粘贴图片，或用 @ 引用已上传图片作为参考帧…"
                  onUploadImage={uploadImageToStorage}
                />
              </div>
              {promptError && (
                <p className="text-xs text-destructive">{promptError}</p>
              )}
              <p className="text-xs text-muted-foreground">
                提示：输入 @ 触发图片选择，引用图片作为参考帧
              </p>
            </div>
          </div>

          {/* 参数设置卡片 */}
          <div className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4 card-shadow">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border">
              <span className="step-badge w-6 h-6 text-xs">2</span>
              <h2 className="text-base font-bold text-foreground tracking-tight">参数设置</h2>
            </div>

            {/* 模型选择 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-primary" />
                  <span>生成模型</span>
                </Label>
                <span className="text-[11px] text-muted-foreground truncate max-w-[220px]">
                  {SEEDANCE_MODEL_OPTIONS.find((m) => m.id === selectedModel)?.desc}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {SEEDANCE_MODEL_OPTIONS.map((m) => {
                  const isSelected = selectedModel === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectModel(m.id)}
                      className={cn(
                        'flex flex-col items-start p-2.5 rounded-xl border text-left transition-all duration-200 relative',
                        isSelected
                          ? 'border-primary bg-primary/5 ring-1 ring-primary/40 shadow-sm'
                          : 'border-border/80 bg-card hover:bg-muted/40 hover:border-border'
                      )}
                    >
                      <div className="flex items-start gap-1.5 w-full justify-between mb-1">
                        <span className="text-xs font-bold text-foreground leading-snug">{m.name}</span>
                        <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full border shrink-0 font-medium', m.tagClass)}>
                          {m.tag}
                        </span>
                      </div>
                      {/* 价格单独一行，避免与标题挤在一起被 truncate 裁掉 */}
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
                标价为火山方舟刊例折合（约 720p、输入不含视频），实扣以账单为准；切换模型后时长会按该模型上限调整。
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* 时长 */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">视频时长</Label>
                <Select
                  value={String(duration)}
                  onValueChange={(v) => setDuration(Number(v))}
                >
                  <SelectTrigger className="h-9 text-xs rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {durationOptions.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {d} 秒
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 比例 */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">视频比例</Label>
                <Select
                  value={ratio}
                  onValueChange={(v) => setRatio(v as AspectRatio)}
                >
                  <SelectTrigger className="h-9 text-xs rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="9:16">9:16 竖版</SelectItem>
                    <SelectItem value="1:1">1:1 主图</SelectItem>
                    <SelectItem value="16:9">16:9 横版</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            
            {/* 生成按钮 */}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className={cn(
                'w-full h-10 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-all duration-200',
                isGenerating
                  ? 'bg-muted text-muted-foreground cursor-not-allowed'
                  : 'btn-gradient text-white shadow-sm hover:shadow-md hover:-translate-y-0.5'
              )}
            >
              <Sparkles className="w-4 h-4" />
              {isGenerating ? '生成中…' : '开始生成视频'}
            </button>
          </div>
        </div>

        {/* 右侧：预览区 */}
        <div className="space-y-4">
          <div className="bg-card border border-border rounded-xl p-4 card-shadow">
            {showResult ? (
              <>
                <h2 className="text-base font-bold text-foreground mb-4 tracking-tight flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-primary" />
                  生成预览
                </h2>
                <VideoResult
                  record={currentRecord}
                  progress={progress}
                  onRetry={handleGenerate}
                  onReset={() => {
                    setCurrentRecord(null);
                    setProgress(0);
                  }}
                />
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                  <Video className="w-6 h-6 text-white" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-muted-foreground mb-1">视频预览区</p>
                  <p className="text-xs text-muted-foreground">填写提示词后点击生成</p>
                </div>
              </div>
            )}
          </div>

          {/* 创作技巧 */}
          <div className="rounded-xl border border-border p-4 space-y-3 bg-card card-shadow">
            <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
              创作技巧
            </p>
            <ul className="space-y-2 text-xs text-muted-foreground">
              {[
                '用"镜头慢推"、"特写"等摄像词汇描述运镜',
                '@ 引用图片作为画面参考，精准控制构图',
                '描述光线、色调营造氛围感',
                '加入产品特写镜头提升转化率',
              ].map((tip, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="step-badge shrink-0 mt-0.5" style={{ width: '1rem', height: '1rem', fontSize: '8px' }}>
                    {i + 1}
                  </span>
                  {tip}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      {/* 创作历史区域 */}
      <div className="mt-8 md:mt-10">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-base font-semibold text-foreground text-balance flex items-center gap-2">
              <History className="w-5 h-5 text-primary" />
              <span className="text-primary">创作</span>
              <span className="text-foreground/90">历史</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">最近生成的视频记录</p>
          </div>
          {historyRecords.length > 0 && (
            <button
              type="button"
              onClick={fetchHistory}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors h-8 px-3 rounded-lg border border-border hover:bg-muted font-medium"
            >
              <Clock className="w-3 h-3" />
              刷新
            </button>
          )}
        </div>

        {/* 骨架屏 */}
        {historyLoading && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="w-full aspect-video rounded-xl bg-muted" />
                <Skeleton className="h-3 w-3/4 rounded bg-muted" />
                <Skeleton className="h-3 w-1/2 rounded bg-muted" />
              </div>
            ))}
          </div>
        )}

        {/* 空状态 */}
        {!historyLoading && historyRecords.length === 0 && (
          <div className="bg-card rounded-xl border border-border p-10 text-center card-shadow">
            <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center mx-auto mb-3">
              <Video className="w-6 h-6 text-white" />
            </div>
            <p className="text-xs font-semibold text-muted-foreground mb-1">暂无创作记录</p>
            <p className="text-xs text-muted-foreground">生成第一个视频后，历史记录将显示在这里</p>
          </div>
        )}

        {/* 历史网格 */}
        {!historyLoading && historyRecords.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {historyRecords.map((rec) => {
              const statusMap: Record<string, { label: string; cls: string }> = {
                completed: { label: '已完成', cls: 'badge-success' },
                processing: { label: '生成中', cls: 'badge-info' },
                pending: { label: '等待中', cls: 'bg-muted text-muted-foreground border border-border' },
                failed: { label: '失败', cls: 'bg-destructive/10 text-destructive border border-destructive/20' },
              };
              const st = statusMap[rec.status] ?? statusMap.pending;

              return (
                <div key={rec.id}
                  className="bg-card rounded-xl border border-border overflow-hidden card-shadow hover:border-primary/30 hover:shadow-md transition-all duration-300 flex flex-col h-full">
                  {/* 缩略图 */}
                  <div className="w-full aspect-video bg-muted relative overflow-hidden">
                    {rec.product_images?.[0] ? (
                      <img
                        src={rec.product_images[0]}
                        alt={rec.product_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Video className="w-6 h-6 text-muted-foreground" />
                      </div>
                    )}
                    <span className={cn(
                      'absolute top-2 right-2 text-xs px-2 py-0.5 rounded-full font-medium',
                      st.cls
                    )}>
                      {st.label}
                    </span>
                  </div>

                  {/* 内容 */}
                  <div className="p-3 flex flex-col flex-1">
                    <div className="flex items-center gap-1.5 justify-between mb-1">
                      <p className="text-xs font-bold text-foreground/90 truncate flex-1">{rec.product_name}</p>
                      {(() => {
                        const recCfg = rec.config as Record<string, unknown> | undefined;
                        const recFree = recCfg?.free as Record<string, unknown> | undefined;
                        const recModelId = (recFree?.model as string) || (recCfg?.model as string);
                        const modelOpt = SEEDANCE_MODEL_OPTIONS.find((m) => m.id === recModelId);
                        if (!modelOpt) return null;
                        return (
                          <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full border shrink-0 font-medium', modelOpt.tagClass)}>
                            {modelOpt.tag}
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-xs text-muted-foreground mb-3 line-clamp-2 flex-1">
                      {(rec.config as { prompt?: string })?.prompt ?? '—'}
                    </p>
                    <div className="flex items-center gap-2 mt-auto">
                      {rec.status === 'completed' && rec.video_url && (
                        <a
                          href={rec.video_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 flex items-center justify-center gap-1 text-xs py-1.5 rounded-lg btn-gradient text-white font-semibold transition-all duration-200"
                        >
                          <Video className="w-3 h-3" />
                          预览
                        </a>
                      )}
                      <button
                        type="button"
                        className="flex-1 flex items-center justify-center gap-1 text-xs py-1.5 rounded-lg border border-primary text-primary hover:bg-primary hover:text-white transition-all duration-200 font-semibold"
                        onClick={() => applyReuseRecord(rec)}
                        title="将此记录填充到创作框"
                      >
                        <RotateCcw className="w-3 h-3" />
                        复用
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );

};

export default FreeCreatePage;
