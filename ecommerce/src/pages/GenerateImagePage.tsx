import React, { useState, useCallback, useRef } from 'react';
import {
  ImageIcon,
  Upload,
  X,
  Wand2,
  Download,
  RefreshCw,
  Sparkles,
  Image,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';
import { supabase } from '@/db/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { cn, downloadFile } from '@/lib/utils';
import type { ImageGenMode, ImageSize, ImageRecord } from '@/types/index';

// 积分消耗
const POINTS_COST = {
  text2img: 100,
  img2img: 200,
};

// 尺寸选项（最小需满足 3686400 像素）
const SIZE_OPTIONS: { value: ImageSize; label: string; desc: string }[] = [
  { value: '1440x2560', label: '9:16 竖版', desc: '1440 × 2560' },
  { value: '1920x1920', label: '1:1 方形', desc: '1920 × 1920' },
  { value: '2560x1440', label: '16:9 横版', desc: '2560 × 1440' },
  { value: '2048x2048', label: '1:1 高清方形', desc: '2048 × 2048' },
];

// 提示词示例
const PROMPT_EXAMPLES = {
  text2img: [
    '一只可爱的柴犬坐在樱花树下，阳光透过花瓣洒落，温暖写实风格',
    '电商产品拍摄，高端护肤品，白色简洁背景，专业布光，高清细节',
    '未来科技感城市夜景，霓虹灯倒影，赛博朋克风格，超高清',
  ],
  img2img: [
    '将产品背景替换为清晨海边，保留产品原貌，唯美自然光',
    '产品图艺术化处理，水彩插画风格，温暖色调',
    '参考图风格迁移，转为日系小清新摄影风格',
  ],
};

const GenerateImagePage: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();

  // 生成参数
  const [mode, setMode] = useState<ImageGenMode>('text2img');
  const [prompt, setPrompt] = useState('');
  const [size, setSize] = useState<ImageSize>('1440x2560');

  // 参考图（图生图）
  const [refImageFile, setRefImageFile] = useState<File | null>(null);
  const [refImagePreview, setRefImagePreview] = useState('');
  const [refImageUrl, setRefImageUrl] = useState('');
  const [uploadingRef, setUploadingRef] = useState(false);
  const refInputRef = useRef<HTMLInputElement>(null);

  // 生成状态
  const [isGenerating, setIsGenerating] = useState(false);
  const [resultRecord, setResultRecord] = useState<ImageRecord | null>(null);

  const points = profile?.points ?? 0;
  const requiredPoints = POINTS_COST[mode];

  // 上传参考图
  const handleRefImageChange = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('请上传图片文件（JPG / PNG / WebP）');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('图片不超过 10MB');
      return;
    }
    setRefImageFile(file);
    setRefImagePreview(URL.createObjectURL(file));
    setRefImageUrl('');

    // 上传到 Storage
    setUploadingRef(true);
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `ref/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from('product-images').upload(path, file, {
        contentType: file.type,
        upsert: true,
      });
      if (error) throw error;
      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(path);
      setRefImageUrl(urlData.publicUrl);
      toast.success('参考图上传成功');
    } catch {
      toast.error('参考图上传失败，请重试');
      setRefImageFile(null);
      setRefImagePreview('');
    } finally {
      setUploadingRef(false);
    }
  }, []);

  const clearRefImage = useCallback(() => {
    setRefImageFile(null);
    setRefImagePreview('');
    setRefImageUrl('');
    if (refInputRef.current) refInputRef.current.value = '';
  }, []);

  // 执行生成
  const handleGenerate = useCallback(async () => {
    if (!prompt.trim()) {
      toast.error('请填写提示词');
      return;
    }
    if (mode === 'img2img' && !refImageUrl) {
      toast.error('请先上传参考图');
      return;
    }
    if (!user) {
      toast.error('请先登录后使用');
      return;
    }
    if (points < requiredPoints) {
      toast.error(`积分不足，需要 ${requiredPoints} 积分，当前 ${points} 积分`);
      return;
    }

    setIsGenerating(true);
    setResultRecord(null);

    try {
      // 1. 扣积分
      const { data: deductData, error: deductErr } = await supabase.functions.invoke('points-deduct', {
        body: {
          user_id: user.id,
          amount: requiredPoints,
          type: 'consume',
          description: `图片生成（${mode === 'text2img' ? '文生图' : '图生图'}）`,
        },
      });
      if (deductErr || !(deductData as { success: boolean })?.success) {
        const msg = (deductData as { error?: string })?.error || '积分扣除失败';
        toast.error(msg);
        setIsGenerating(false);
        return;
      }
      await refreshProfile();

      // 2. 插入 DB 记录
      const { data: insertData, error: insertErr } = await supabase
        .from('image_records')
        .insert({
          user_id: user.id,
          mode,
          prompt: prompt.trim(),
          ref_image_url: mode === 'img2img' ? refImageUrl : null,
          status: 'pending',
          points_cost: requiredPoints,
          size,
        })
        .select()
        .maybeSingle();

      if (insertErr || !insertData) {
        toast.error('创建任务失败，请重试');
        setIsGenerating(false);
        return;
      }

      const record = insertData as ImageRecord;
      setResultRecord({ ...record, status: 'processing' });

      // 3. 调用 Edge Function
      const { data: fnData, error: fnErr } = await supabase.functions.invoke('generate-image', {
        body: {
          recordId: record.id,
          mode,
          prompt: prompt.trim(),
          refImageUrl: mode === 'img2img' ? refImageUrl : undefined,
          size,
        },
      });

      if (fnErr) {
        const msg = typeof fnErr?.context?.text === 'function'
          ? await fnErr.context.text().catch(() => '')
          : '';
        throw new Error(msg || fnErr.message || '生成失败');
      }

      const result = fnData as { success?: boolean; imageUrl?: string; error?: string };
      if (!result?.success || !result.imageUrl) {
        throw new Error(result?.error || '生成失败，未获取到图片');
      }

      // 4. 更新结果
      setResultRecord({
        ...record,
        status: 'completed',
        image_url: result.imageUrl,
      });
      toast.success('图片生成成功！');
    } catch (err) {
      const message = err instanceof Error ? err.message : '生成失败';
      toast.error(message);
      setResultRecord((prev) => prev ? { ...prev, status: 'failed', error_message: message } : null);
    } finally {
      setIsGenerating(false);
    }
  }, [mode, prompt, refImageUrl, size, user, points, requiredPoints, refreshProfile]);

  const handleReset = useCallback(() => {
    setResultRecord(null);
  }, []);

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-6 space-y-6">
      {/* 页面标题 */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
          <Sparkles className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-foreground text-balance">图片生成</h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Seedream 模型驱动，文生图 100 积分，图生图 200 积分
          </p>
        </div>
        {user && (
          <div className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/5 border border-primary/20">
            <span className="text-xs text-muted-foreground">积分</span>
            <span className="text-sm font-semibold text-primary">{points.toLocaleString()}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 左侧：参数配置 */}
        <div className="space-y-5">
          {/* 模式切换 */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">生成模式</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { value: 'text2img', label: '文生图', desc: '用文字描述生成图片', icon: <Wand2 className="w-5 h-5" />, cost: 100 },
                    { value: 'img2img', label: '图生图', desc: '参考图 + 提示词', icon: <Image className="w-5 h-5" />, cost: 200 },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setMode(item.value)}
                    className={cn(
                      'flex flex-col items-start gap-2 p-4 rounded-xl border-2 text-left transition-all duration-200',
                      mode === item.value
                        ? 'border-primary bg-primary/5'
                        : 'border-border bg-card hover:border-primary/40 hover:bg-muted/50'
                    )}
                  >
                    <div className={cn('p-2 rounded-lg', mode === item.value ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                      {item.icon}
                    </div>
                    <div>
                      <p className={cn('text-sm font-semibold', mode === item.value ? 'text-primary' : 'text-foreground')}>
                        {item.label}
                      </p>
                      <p className="text-xs text-muted-foreground text-pretty">{item.desc}</p>
                      <p className={cn('text-xs font-medium mt-1', mode === item.value ? 'text-primary' : 'text-muted-foreground')}>
                        {item.cost} 积分
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* 参考图（图生图） */}
          {mode === 'img2img' && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">参考图</CardTitle>
              </CardHeader>
              <CardContent>
                {refImagePreview ? (
                  <div className="relative rounded-xl overflow-hidden bg-muted aspect-square">
                    <img
                      src={refImagePreview}
                      alt="参考图预览"
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={clearRefImage}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    {uploadingRef && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                        <Loader2 className="w-6 h-6 text-white animate-spin" />
                      </div>
                    )}
                    {!uploadingRef && refImageUrl && (
                      <div className="absolute bottom-2 left-2 bg-black/60 text-white text-xs px-2 py-1 rounded flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        已上传
                      </div>
                    )}
                  </div>
                ) : (
                  <label className="flex flex-col items-center gap-3 p-8 rounded-xl border-2 border-dashed border-border bg-card hover:border-primary/40 hover:bg-muted/30 transition-colors cursor-pointer">
                    <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
                      <Upload className="w-6 h-6 text-muted-foreground" />
                    </div>
                    <div className="text-center">
                      <p className="text-sm font-medium text-foreground">点击上传参考图</p>
                      <p className="text-xs text-muted-foreground mt-1">支持 JPG / PNG / WebP，最大 10MB</p>
                    </div>
                    <input
                      ref={refInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleRefImageChange(f);
                      }}
                    />
                  </label>
                )}
              </CardContent>
            </Card>
          )}

          {/* 图片尺寸 */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">图片尺寸</CardTitle>
            </CardHeader>
            <CardContent>
              <Select value={size} onValueChange={(v) => setSize(v as ImageSize)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SIZE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <span className="font-medium">{opt.label}</span>
                      <span className="ml-2 text-muted-foreground text-xs">{opt.desc}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardContent>
          </Card>
        </div>

        {/* 右侧：提示词 + 结果 */}
        <div className="space-y-5">
          {/* 提示词输入 */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">提示词</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                placeholder={`描述你想生成的图片内容...\n例如：${PROMPT_EXAMPLES[mode][0]}`}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={5}
                className="resize-none text-sm"
                disabled={isGenerating}
              />
              {/* 示例提示词 */}
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">快速填入示例</Label>
                <div className="space-y-1.5">
                  {PROMPT_EXAMPLES[mode].map((ex, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setPrompt(ex)}
                      className="w-full text-left text-xs px-3 py-2 rounded-lg bg-muted hover:bg-muted/70 text-muted-foreground hover:text-foreground transition-colors text-pretty"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 生成按钮 */}
          <Button
            className="w-full h-12 text-base font-semibold gap-2"
            onClick={handleGenerate}
            disabled={isGenerating || (mode === 'img2img' && uploadingRef)}
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                生成中…
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5" />
                生成图片（{requiredPoints} 积分）
              </>
            )}
          </Button>

          {/* 生成结果 */}
          {resultRecord && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">生成结果</CardTitle>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    重新生成
                  </button>
                </div>
              </CardHeader>
              <CardContent>
                {resultRecord.status === 'processing' && (
                  <div className="flex flex-col items-center gap-3 py-10">
                    <Loader2 className="w-8 h-8 text-primary animate-spin" />
                    <p className="text-sm text-muted-foreground">图片生成中，请稍候…</p>
                  </div>
                )}
                {resultRecord.status === 'completed' && resultRecord.image_url && (
                  <div className="space-y-3">
                    <div className="rounded-xl overflow-hidden bg-muted">
                      <img
                        src={resultRecord.image_url}
                        alt="生成结果"
                        className="w-full object-contain max-h-[480px]"
                      />
                    </div>
                    <Button
                      variant="outline"
                      className="w-full gap-2"
                      onClick={async () => {
                        try {
                          await downloadFile(
                            resultRecord.image_url!,
                            `seedream_${Date.now()}.jpg`
                          );
                          toast.success('图片下载已开始');
                        } catch {
                          toast.error('下载失败，请重试');
                        }
                      }}
                    >
                      <Download className="w-4 h-4" />
                      下载图片
                    </Button>
                  </div>
                )}
                {resultRecord.status === 'failed' && (
                  <div className="flex flex-col items-center gap-3 py-8 text-center">
                    <AlertCircle className="w-8 h-8 text-destructive" />
                    <div>
                      <p className="text-sm font-medium text-foreground">生成失败</p>
                      <p className="text-xs text-muted-foreground mt-1 text-pretty">
                        {resultRecord.error_message || '请检查提示词后重试'}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={handleReset} className="gap-2">
                      <RefreshCw className="w-4 h-4" />
                      重试
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};

export default GenerateImagePage;
