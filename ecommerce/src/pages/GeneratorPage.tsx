import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Sparkles, Smartphone, Coins, Package, RefreshCw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import ImageUploader from '@/components/ImageUploader';
import OralConfigPanel from '@/components/OralConfigPanel';
import ShowcaseConfigPanel from '@/components/ShowcaseConfigPanel';
import VideoResult from '@/components/VideoResult';
import FoldablePhoneGenerator from '@/components/FoldablePhoneGenerator';
import InsufficientPointsModal from '@/components/common/InsufficientPointsModal';
import { supabase } from '@/db/supabase';
import { usePermission } from '@/utils/permission';
import { useAuth } from '@/contexts/AuthContext';
import { POINTS_COST } from '@/types/types';
import type {
  VideoFormData,
  VideoType,
  AspectRatio,
  UploadedImage,
  VideoRecord,
  SceneCategory,
  ProductTemplate,
} from '@/types/index';
import { SCENE_CATEGORIES } from '@/types/index';
import { cn } from '@/lib/utils';

// 视频时长：4-15秒全部整数
const DURATION_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 4);

const defaultFormData: VideoFormData = {
  productName: '',
  productImages: [],
  duration: 6,
  videoType: 'showcase',
  aspectRatio: '9:16',
  oralConfig: {
    scriptMode: 'custom',
    scriptContent: '',
    oralStyle: 'hard_promo',
    sceneCategory: 'natural',
    sceneId: '夜晚海边沙滩',
    subtitle: {
      enabled: false,
      style: 'style1',
      fontColor: '#FFFFFF',
      position: 'bottom',
    },
  },
  showcaseConfig: {
    displayStyle: 'minimal_premium',
    effectStyle: 'fade',
    bgMusic: true,
  },
};

// 产品品类自动识别
function extractProductInfo(name: string): { category: string; attrs: string[] } {
  const rules: { keywords: string[]; category: string; attrs: string[] }[] = [
    { keywords: ['手机', '手表', '耳机', '平板', '电脑', '相机'], category: '数码电子', attrs: ['高清图', '参数展示', '使用场景'] },
    { keywords: ['连衣裙', '上衣', '裤子', '外套', '鞋', '包'], category: '服饰鞋包', attrs: ['上身效果', '面料细节', '搭配建议'] },
    { keywords: ['口红', '粉底', '护肤', '面膜', '精华', '香水'], category: '美妆护肤', attrs: ['使用前后', '质地展示', '成分说明'] },
    { keywords: ['零食', '饮料', '咖啡', '茶叶', '坚果'], category: '食品饮料', attrs: ['食材展示', '制作过程', '口感描述'] },
    { keywords: ['沙发', '桌子', '椅子', '床', '灯具', '收纳'], category: '家居家具', attrs: ['实景摆放', '尺寸标注', '材质细节'] },
  ];
  for (const rule of rules) {
    if (rule.keywords.some((k) => name.includes(k))) {
      return { category: rule.category, attrs: rule.attrs };
    }
  }
  return { category: '通用商品', attrs: ['产品正面', '使用场景', '细节展示'] };
}

const GeneratorPage: React.FC = () => {
  const navigate = useNavigate();
  const { checkPoints } = usePermission();
  const { refreshProfile } = useAuth();
  const [mode, setMode] = useState<'standard' | 'foldable'>('standard');
  const [foldableImages, setFoldableImages] = useState<UploadedImage[]>([]);
  const [formData, setFormData] = useState<VideoFormData>(defaultFormData);
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentRecord, setCurrentRecord] = useState<VideoRecord | null>(null);
  const [productInfo, setProductInfo] = useState<{ category: string; attrs: string[] } | null>(null);
  const [templates, setTemplates] = useState<ProductTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [sellingPoints, setSellingPoints] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  // 积分不足弹窗
  const [insufficientModal, setInsufficientModal] = useState({ open: false, current: 0, required: 0 });
  // 生成确认弹窗
  const [confirmModal, setConfirmModal] = useState({ open: false, requiredPoints: 0 });
  // 用于平滑视觉进度（Realtime 状态驱动）
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const updateForm = (partial: Partial<VideoFormData>) =>
    setFormData((prev) => ({ ...prev, ...partial }));

  // 产品名称变化时自动提取信息
  const handleProductNameChange = (val: string) => {
    updateForm({ productName: val });
    if (val.trim().length >= 2) {
      setProductInfo(extractProductInfo(val));
    } else {
      setProductInfo(null);
    }
    if (errors.productName) setErrors((e) => ({ ...e, productName: '' }));
  };

  // 表单验证
  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!formData.productName.trim()) newErrors.productName = '请输入产品名称';
    if (images.length === 0) newErrors.images = '请至少上传一张产品主图';
    if (images.length > 5) newErrors.images = '最多上传 5 张产品主图';
    if (images.some((i) => i.uploading)) newErrors.images = '图片上传中，请稍候';
    if (images.some((i) => i.error)) newErrors.images = '存在上传失败的图片，请重新上传';
    if (!formData.duration) newErrors.duration = '请选择视频时长';
    if (formData.videoType === 'oral') {
      // 口播稿为可选项，不做必填验证
    }
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      toast.error('请完善必填项');
      return false;
    }
    return true;
  };

  // 启动视觉进度动画（Seedance 生成中，用时间平滑模拟0-90%，完成后跳100%）
  const startProgressAnimation = (targetMax: number = 90) => {
    setProgress(5);
    let current = 5;
    progressTimerRef.current = setInterval(() => {
      current += Math.random() * 2 + 0.5;
      if (current >= targetMax) {
        current = targetMax;
        if (progressTimerRef.current) clearInterval(progressTimerRef.current);
      }
      setProgress(Math.round(current));
    }, 1200);
  };

  const stopProgressAnimation = (finalValue: number) => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    setProgress(finalValue);
  };

  // Realtime 订阅当前记录状态变化
  useEffect(() => {
    if (!currentRecord?.id) return;
    // 已是终态则不需订阅
    if (currentRecord.status === 'completed' || currentRecord.status === 'failed') return;

    const channel = supabase
      .channel(`video-record-${currentRecord.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'video_records',
          filter: `id=eq.${currentRecord.id}`,
        },
        (payload) => {
          const updated = payload.new as VideoRecord;
          setCurrentRecord(updated);

          if (updated.status === 'completed') {
            stopProgressAnimation(100);
            setIsGenerating(false);
            toast.success('视频生成成功！');
          } else if (updated.status === 'failed') {
            stopProgressAnimation(0);
            setIsGenerating(false);
            toast.error(`生成失败：${updated.error_message || '请稍后重试'}`);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentRecord?.id, currentRecord?.status]);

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
      } else if (updated.status === 'failed') {
        stopProgressAnimation(0);
        setIsGenerating(false);
        toast.error(`生成失败：${updated.error_message || '请稍后重试'}`);
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [currentRecord?.id, currentRecord?.status]);

  // 清理定时器
  useEffect(() => {
    return () => {
      if (progressTimerRef.current) clearInterval(progressTimerRef.current);
    };
  }, []);

  // 加载飞书同步的产品型号模板
  const loadTemplates = useCallback(async () => {
    const { data, error } = await supabase
      .from('product_templates')
      .select('id, model_name, image_url, image_storage_url, image_urls, selling_points')
      .eq('is_active', true)
      .order('model_name');
    if (error) {
      console.warn('[GeneratorPage] 加载型号模板失败:', error.message);
      return;
    }
    setTemplates((data as ProductTemplate[]) || []);
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  // 运营一键同步飞书型号
  const syncProducts = useCallback(async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke('sync-feishu-products', { body: {} });
      if (error) throw error;
      toast.success(`同步成功：新增 ${data.inserted ?? 0}，更新 ${data.updated ?? 0}`);
      await loadTemplates();
    } catch (e) {
      const msg = e instanceof Error ? e.message : '同步失败';
      toast.error(msg);
    } finally {
      setSyncing(false);
    }
  }, [loadTemplates]);

  // 选中型号后自动填充
  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (templateId === 'manual') {
      setSellingPoints('');
      return;
    }
    const t = templates.find((item) => item.id === templateId);
    if (!t) return;

    if (t.model_name) {
      handleProductNameChange(t.model_name);
    }
    if (t.selling_points) {
      setSellingPoints(t.selling_points);
      updateForm({
        oralConfig: { ...formData.oralConfig, scriptContent: t.selling_points },
      });
    }
    // 使用模板中的所有图片（飞书多附件）
    const templateImages: string[] = [];
    if (Array.isArray(t.image_urls) && t.image_urls.length > 0) {
      templateImages.push(...t.image_urls);
    } else if (t.image_storage_url || t.image_url) {
      templateImages.push(t.image_storage_url || t.image_url || '');
    }
    if (templateImages.length > 0) {
      setImages(
        templateImages.map((url, idx) => ({
          id: `template_${t.id}_${idx}`,
          preview: url,
          storageUrl: url,
          uploading: false,
        }))
      );
    }
  };

  // 提交生成（第一步：权限检查 + 确认弹窗）
  const handleGenerate = useCallback(() => {
    try {
      // 1. 登录检查（未登录自动跳 /login）
      const requiredPoints = formData.duration * POINTS_COST.VIDEO_PER_SECOND;
      const check = checkPoints(requiredPoints);
      if (check === null) return; // 未登录，已跳转

      // 2. 积分检查
      if (!check.enough) {
        setInsufficientModal({ open: true, current: check.current, required: check.required });
        return;
      }

      // 3. 表单验证
      if (!validate()) return;

      // 4. 打开确认弹窗
      setConfirmModal({ open: true, requiredPoints });
    } catch (e) {
      console.error('[GeneratorPage] handleGenerate error:', e);
      toast.error('操作异常，请刷新页面重试');
    }
  }, [formData.duration, checkPoints]);

  // 确认后实际执行生成 + 扣分
  const doGenerate = async () => {
    setConfirmModal({ open: false, requiredPoints: 0 });
    if (!validate()) return;

    const requiredPoints = formData.duration * POINTS_COST.VIDEO_PER_SECOND;

    try {
      // 先扣除积分（原子操作）
      const userId = (await supabase.auth.getUser()).data.user?.id;
      if (!userId) {
        toast.error('用户未登录');
        return;
      }

      const { data: deductData, error: deductError } = await supabase.functions.invoke('points-deduct', {
        body: {
          user_id:     userId,
          amount:      requiredPoints,
          type:        'consume',
          description: `视频生成：${formData.productName}（${formData.duration}秒）`,
        },
      });
      if (deductError) {
        const msg = await deductError?.context?.text?.().catch(() => '');
        toast.error(msg || '积分扣除失败，请重试');
        return;
      }
      const dr = deductData as { success: boolean; error?: string };
      if (!dr.success) {
        if (dr.error?.includes('积分不足')) {
          const check = checkPoints(requiredPoints);
          if (check) setInsufficientModal({ open: true, current: check.current, required: check.required });
        } else {
          toast.error(dr.error || '积分扣除失败');
        }
        return;
      }
      // 刷新个人积分显示
      await refreshProfile();

      // 视频生成接口最多支持 5 张图片，超过时随机抽取 5 张
      const allStorageUrls = images
        .map((img) => img.storageUrl || img.preview)
        .filter(Boolean);
      if (allStorageUrls.length === 0) {
        toast.error('至少需要 1 张产品图片');
        return;
      }
      const shuffled = [...allStorageUrls].sort(() => Math.random() - 0.5);
      const storageUrls = shuffled.slice(0, 5);
      const config =
        formData.videoType === 'oral'
          ? { oral: formData.oralConfig }
          : { showcase: formData.showcaseConfig };

      setIsGenerating(true);
      setProgress(0);

      // 插入 DB 记录（processing 状态）
      const { data: insertData, error: insertError } = await supabase
        .from('video_records')
        .insert({
          user_id: userId,
          product_name: formData.productName,
          product_images: storageUrls,
          video_type: formData.videoType,
          duration: formData.duration,
          aspect_ratio: formData.aspectRatio,
          status: 'processing',
          config,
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
      const { data: fnData, error: fnError } = await supabase.functions.invoke('generate-video', {
        body: {
          recordId: insertData.id,
          productName: formData.productName,
          sellingPoints,
          imageUrls: storageUrls,
          videoType: formData.videoType,
          duration: formData.duration,
          ratio: formData.aspectRatio,
          scriptContent:
            formData.videoType === 'oral' ? formData.oralConfig.scriptContent : undefined,
          sceneCategory:
            formData.videoType === 'oral' ? formData.oralConfig.sceneCategory : undefined,
          sceneId:
            formData.videoType === 'oral' ? formData.oralConfig.sceneId : undefined,
          displayStyle:
            formData.videoType === 'showcase'
              ? formData.showcaseConfig.displayStyle
              : undefined,
        },
      });

      if (fnData?.taskId) {
        console.log('[GeneratorPage] task_id:', fnData.taskId);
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
        setCurrentRecord((finalRecord as VideoRecord) ?? { ...insertData, status: 'failed', error_message: msg } as VideoRecord);
        setIsGenerating(false);
        toast.error(`视频生成失败：${msg}`);
        return;
      }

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
      console.error('[GeneratorPage] doGenerate error:', e);
      const msg = e instanceof Error ? e.message : '生成失败，请重试';
      toast.error(`生成失败：${msg}`);
      setIsGenerating(false);
      stopProgressAnimation(0);
    }
  };

  const handleReset = () => {
    stopProgressAnimation(0);
    setFormData(defaultFormData);
    setImages([]);
    setErrors({});
    setCurrentRecord(null);
    setProductInfo(null);
    setSelectedTemplateId('');
    setSellingPoints('');
  };

  const showResult = isGenerating || currentRecord !== null;
  const requiredPoints = formData.duration * POINTS_COST.VIDEO_PER_SECOND;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 lg:px-10 py-4 md:py-6">
      {/* 标题区 */}
      <div className="mb-4 relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 mb-1.5">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shadow-sm shrink-0 bg-[#b8a99a]">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-muted-foreground tracking-widest uppercase">AI 视频生成</span>
                <h1 className="text-xl md:text-2xl font-light tracking-normal leading-none text-balance">
                  <span className="text-primary">电商视频</span>
                  <span className="text-foreground">生成工具</span>
                </h1>
              </div>
            </div>
            <p className="text-xs text-muted-foreground max-w-xl">
              输入产品信息，一键生成口播带货或产品展示视频，快速提升电商转化率
            </p>
          </div>

          {/* 模式切换 */}
          <div className="flex gap-1.5 p-1 bg-muted rounded-xl border border-border w-fit shrink-0">
            <button
              type="button"
              onClick={() => setMode('standard')}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-all duration-200',
                mode === 'standard'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Sparkles className="w-3.5 h-3.5" />
              通用生成
            </button>
            <button
              type="button"
              onClick={() => setMode('foldable')}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-all duration-200',
                mode === 'foldable'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Smartphone className="w-3.5 h-3.5" />
              折叠屏手机
            </button>
          </div>
        </div>
      </div>
      {/* 折叠屏专属流程 */}
      {mode === 'foldable' && (
        <FoldablePhoneGenerator
          images={foldableImages}
          onImagesChange={setFoldableImages}
        />
      )}
      {/* 标准通用流程 */}
      {mode === 'standard' && (
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4 md:gap-5">
        {/* 左侧：表单区 */}
        <div className="space-y-4">
          {/* 产品信息卡片 */}
          <div className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4 card-shadow">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border">
              <span className="step-badge w-6 h-6 text-xs">1</span>
              <h2 className="text-base font-semibold text-foreground">产品信息</h2>
            </div>

            {/* 选型号 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold flex items-center gap-1">
                  <Package className="w-3 h-3" />
                  选择产品型号
                </Label>
                <button
                  type="button"
                  onClick={syncProducts}
                  disabled={syncing}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RefreshCw className={cn('w-3 h-3', syncing && 'animate-spin')} />
                  {syncing ? '同步中...' : '立即同步'}
                </button>
              </div>
              <Select value={selectedTemplateId} onValueChange={handleTemplateChange}>
                <SelectTrigger className="h-9 text-xs rounded-lg">
                  <SelectValue placeholder={templates.length > 0 ? '从飞书表格中选择型号...' : '暂无型号，请先同步'} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">手动填写</SelectItem>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.model_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                选择后会自动填充产品图片、卖点和名称
              </p>
            </div>

            {/* 产品名称 */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold">
                产品名称 <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  value={formData.productName}
                  onChange={(e) => handleProductNameChange(e.target.value)}
                  maxLength={30}
                  placeholder="例如：索尼WH-1000XM5降噪耳机"
                  className={cn(
                    'h-9 text-sm rounded-lg px-3 transition-all duration-300 focus:ring-2',
                    errors.productName ? 'border-destructive focus-visible:ring-destructive' : 'focus:border-primary/50'
                  )}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  {formData.productName.length}/30
                </span>
              </div>
              {errors.productName && (
                <p className="text-xs text-destructive">{errors.productName}</p>
              )}
              {productInfo && (
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  <span className="text-xs text-muted-foreground">识别为：</span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium badge-primary">
                    {productInfo.category}
                  </span>
                  {productInfo.attrs.map((a) => (
                    <span key={a} className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium badge-secondary">
                      {a}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* 卖点文案 */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold">
                卖点文案
              </Label>
              <Textarea
                value={sellingPoints}
                onChange={(e) => {
                  setSellingPoints(e.target.value);
                  updateForm({
                    oralConfig: { ...formData.oralConfig, scriptContent: e.target.value },
                  });
                }}
                placeholder="选择型号后自动填入，也可手动编辑..."
                className="min-h-[80px] text-sm rounded-lg resize-none"
              />
              <p className="text-xs text-muted-foreground">
                口播模式下会自动填入口播稿；展示模式下会作为视频生成提示词
              </p>
            </div>

            {/* 产品主图 */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold">
                产品主图 <span className="text-destructive">*</span>
              </Label>
              <ImageUploader
                images={images}
                onChange={setImages}
                error={errors.images}
              />
            </div>
          </div>

          {/* 视频配置卡片 */}
          <div className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4 card-shadow">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border">
              <span className="step-badge w-6 h-6 text-xs">2</span>
              <h2 className="text-base font-semibold text-foreground">视频配置</h2>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  视频时长 <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={String(formData.duration)}
                  onValueChange={(v) => {
                    updateForm({ duration: Number(v) });
                    setErrors((e) => ({ ...e, duration: '' }));
                  }}
                >
                  <SelectTrigger className={cn('h-9 text-xs rounded-lg', errors.duration && 'border-destructive')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DURATION_OPTIONS.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {d} 秒
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.duration && (
                  <p className="text-xs text-destructive">{errors.duration}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">视频比例</Label>
                <Select
                  value={formData.aspectRatio}
                  onValueChange={(v) => updateForm({ aspectRatio: v as AspectRatio })}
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

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  视频类型 <span className="text-destructive">*</span>
                </Label>
                <div className="flex rounded-lg border border-border overflow-hidden h-9 bg-muted">
                  {(['oral', 'showcase'] as VideoType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => updateForm({ videoType: type })}
                      className={cn(
                        'flex-1 text-xs font-semibold transition-all duration-200',
                        formData.videoType === type
                          ? 'bg-primary text-white'
                          : 'bg-transparent text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {type === 'oral' ? '口播' : '展示'}
                    </button>
                  ))}
                </div>
              </div>

              {formData.videoType === 'oral' && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">场景类型</Label>
                  <Select
                    value={formData.oralConfig.sceneCategory}
                    onValueChange={(v) =>
                      updateForm({
                        oralConfig: { ...formData.oralConfig, sceneCategory: v as SceneCategory | 'all' },
                      })
                    }
                  >
                    <SelectTrigger className="h-9 text-xs rounded-lg">
                      <SelectValue placeholder="随机" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">🎲 随机</SelectItem>
                      {Object.entries(SCENE_CATEGORIES).map(([key, value]) => (
                        <SelectItem key={key} value={key}>
                          {value.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </div>

          {/* 专属配置卡片 */}
          <div className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4 card-shadow transition-all duration-200">
            <div className="flex items-center gap-2.5 pb-3 border-b border-border">
              <span className="step-badge w-6 h-6 text-xs">3</span>
              <h2 className="text-base font-semibold text-foreground">
                {formData.videoType === 'oral' ? '口播带货配置' : '产品展示配置'}
              </h2>
            </div>

            {formData.videoType === 'oral' ? (
              <OralConfigPanel
                config={formData.oralConfig}
                onChange={(c) => updateForm({ oralConfig: c })}
                productName={formData.productName}
                onGenerateScript={() => {}}
                generatingScript={false}
              />
            ) : (
              <ShowcaseConfigPanel
                config={formData.showcaseConfig}
                onChange={(c) => updateForm({ showcaseConfig: c })}
              />
            )}
            {errors.script && (
              <p className="text-xs text-destructive">{errors.script}</p>
            )}
          </div>
        </div>

        {/* 右侧：预览/生成区 */}
        <div className="space-y-4">
          {!showResult && (
            <div className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4 card-shadow">
              <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                生成视频
              </h2>

              <div className="space-y-2 text-xs rounded-lg bg-muted p-3 border border-border">
                {[
                  { label: '产品名称', value: formData.productName || '未填写' },
                  { label: '已上传图片', value: `${images.length} 张` },
                  { label: '视频时长', value: `${formData.duration} 秒` },
                  { label: '视频类型', value: formData.videoType === 'oral' ? '口播带货' : '产品展示' },
                  { label: '视频比例', value: formData.aspectRatio },
                ].map(({ label, value }) => (
                  <div key={label} className="flex justify-between items-center">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="text-foreground font-semibold truncate max-w-[140px] text-right">{value}</span>
                  </div>
                ))}
                {/* 预计消耗 */}
                <div className="border-t border-border pt-2 flex justify-between items-center">
                  <span className="text-muted-foreground flex items-center gap-1">
                    <Coins className="w-3 h-3 text-primary" />预计消耗
                  </span>
                  <span className="text-primary font-bold">{requiredPoints.toLocaleString()} 积分</span>
                </div>
              </div>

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
              >一键生成视频</button>

              <p className="text-xs text-muted-foreground text-center">
                预计 {formData.duration * 3}–{formData.duration * 5} 秒完成
              </p>
            </div>
          )}

          {showResult && (
            <div className="bg-card border border-border rounded-xl p-4 card-shadow">
              <VideoResult
                record={currentRecord}
                progress={progress}
                onRetry={handleGenerate}
                onReset={handleReset}
              />
            </div>
          )}

          {!showResult && (
            <div className="rounded-xl border border-border p-4 space-y-3 bg-card">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 tracking-wide uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
                使用说明
              </p>
              <ul className="space-y-2 text-xs text-muted-foreground">
                {[
                  '完善产品名称，系统自动识别品类',
                  '上传产品主图（最多5张）',
                  '选择视频时长与比例',
                  '配置口播稿或展示风格',
                  '点击生成，约30-75秒完成',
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
          )}
        </div>
      </div>
      )}

      {/* 积分不足弹窗 */}
      <InsufficientPointsModal
        isOpen={insufficientModal.open}
        onClose={() => setInsufficientModal({ open: false, current: 0, required: 0 })}
        currentPoints={insufficientModal.current}
        requiredPoints={insufficientModal.required}
      />

      {/* 生成确认弹窗 */}
      <Dialog open={confirmModal.open} onOpenChange={(open) => setConfirmModal({ open, requiredPoints: open ? confirmModal.requiredPoints : 0 })}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />确认生成视频
            </DialogTitle>
          </DialogHeader>
          <div className="rounded-xl bg-muted/50 p-4 text-sm space-y-2">
            <div className="flex justify-between">
              <span className="text-muted-foreground">视频时长</span>
              <span className="font-medium">{formData.duration} 秒</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">扣除积分</span>
              <span className="font-bold text-primary flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" />{confirmModal.requiredPoints.toLocaleString()}
              </span>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">确认后将立即扣除积分并开始生成，生成失败会自动退还积分。</p>
          <DialogFooter className="flex-col md:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmModal({ open: false, requiredPoints: 0 })}
              className="flex-1 h-10 rounded-xl border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition-all"
            >取消</button>
            <button
              type="button"
              onClick={doGenerate}
              className="flex-1 h-10 rounded-xl btn-gradient text-white text-sm font-semibold shadow-sm hover:shadow-md transition-all"
            >确认生成</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );

};

export default GeneratorPage;
