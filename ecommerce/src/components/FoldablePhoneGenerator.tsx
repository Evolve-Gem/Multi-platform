import React, { useState, useCallback, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import ImageUploader from '@/components/ImageUploader';
import VideoResult from '@/components/VideoResult';
import { supabase } from '@/db/supabase';
import type { UploadedImage, VideoRecord } from '@/types/index';
import { toast } from 'sonner';

// =========================================================
// 数据定义
// =========================================================

const PHONE_MODELS = [
  '华为 Mate X6',
  '华为 Mate XT',
  '华为 Mate X5',
  '荣耀 Magic V3',
  '荣耀 Magic V Flip',
  '三星 Z Fold6',
  '三星 Z Flip6',
  'vivo X Fold3',
  '其他',
] as const;

type PhoneModel = (typeof PHONE_MODELS)[number];

const MODEL_COLORS: Record<PhoneModel, string[]> = {
  '华为 Mate X6': ['星云灰', '曜石黑', '寰宇红', '星云白'],
  '华为 Mate XT': ['瑞红', '玄黑', '幻影紫'],
  '华为 Mate X5': ['羽砂黑', '羽砂白', '羽砂金', '青山黛'],
  '荣耀 Magic V3': ['丝路敦煌', '绒黑色', '祁连雪'],
  '荣耀 Magic V Flip': ['山茶白', '鸢尾黑', '香槟粉'],
  '三星 Z Fold6': ['浅野粉', '钛银色', '钛灰色', '钛蓝色'],
  '三星 Z Flip6': ['薄荷绿', '蜜桃粉', '星夜银', '青薄荷'],
  'vivo X Fold3': ['薄翼黑', '轻羽白'],
  '其他': ['黑色', '白色', '银色'],
};

const MODEL_FEATURES: Record<PhoneModel, string[]> = {
  '华为 Mate X6': ['分布式玄武架构', '天工铰链', '卫星通信', '鸿蒙系统'],
  '华为 Mate XT': ['三折叠设计', '超薄机身', '天工铰链'],
  '华为 Mate X5': ['双旋水滴铰链', '灵犀通信', '昆仑玻璃'],
  '荣耀 Magic V3': ['荣耀鲁班铰链', '荣耀金刚巨犀玻璃', '零风险调光护眼屏'],
  '荣耀 Magic V Flip': ['零风险调光护眼屏', '单反级写真相机'],
  '三星 Z Fold6': ['大屏多任务', 'S Pen支持', 'Galaxy AI'],
  '三星 Z Flip6': ['立式自由拍摄', 'Galaxy AI', '大视野外屏'],
  'vivo X Fold3': ['蓝海续航系统', '铠羽架构', '超轻薄设计'],
  '其他': ['轻薄设计', '大屏体验'],
};

const DISPLAY_ANGLES = ['正面展开', '侧面展开', '俯视展开', '45度展开', '合盖展示'] as const;

const LIGHT_STYLES = [
  { id: '纯净白光', desc: '纯净白背景，柔和均匀的白色灯光，突出产品本身' },
  { id: '暖调温馨', desc: '暖色调背景，营造温馨氛围' },
  { id: '冷调科技', desc: '冷色调背景，蓝色科技感灯光' },
  { id: '自然光影', desc: '自然光环境，真实感强' },
  { id: '戏剧对比', desc: '强烈明暗对比，突出产品轮廓' },
  { id: '渐变光晕', desc: '渐变背景，柔和光晕效果' },
] as const;

// =========================================================
// 提示词映射
// =========================================================

const FEATURE_EN_MAP: Record<string, string> = {
  '分布式玄武架构': 'innovative distributed architecture design',
  '天工铰链': 'precision hinge mechanism in action',
  '卫星通信': 'satellite communication antenna design',
  '鸿蒙系统': 'HarmonyOS interface on large display',
  '三折叠设计': 'unique tri-fold mechanism',
  '超薄机身': 'ultra-thin body profile',
  '双旋水滴铰链': 'dual-rotation water-drop hinge',
  '灵犀通信': 'Lingxi communication module',
  '昆仑玻璃': 'Kunlun Glass durability demonstration',
  '荣耀鲁班铰链': 'Luban hinge precision engineering',
  '荣耀金刚巨犀玻璃': 'diamond-grade glass protection',
  '零风险调光护眼屏': 'eye-protection display technology',
  '单反级写真相机': 'professional camera lens system',
  '大屏多任务': 'multi-tasking on large display',
  'S Pen支持': 'S Pen precision input',
  'Galaxy AI': 'Galaxy AI features on screen',
  '立式自由拍摄': 'hands-free camera mode',
  '大视野外屏': 'large cover display',
  '蓝海续航系统': 'long-lasting battery technology',
  '铠羽架构': 'armor-grade structural design',
  '超轻薄设计': 'ultra-lightweight construction',
  '轻薄设计': 'slim and lightweight design',
  '大屏体验': 'immersive large display experience',
};

const LIGHT_EN_MAP: Record<string, string> = {
  '纯净白光': 'pure white background with soft even lighting',
  '暖调温馨': 'warm tones creating cozy atmosphere',
  '冷调科技': 'cool blue tones with tech-inspired lighting',
  '自然光影': 'natural lighting environment',
  '戏剧对比': 'dramatic high-contrast lighting',
  '渐变光晕': 'gradient background with soft glow effects',
};

const COLOR_EN_MAP: Record<string, string> = {
  '星云灰': 'nebula gray metallic finish',
  '曜石黑': 'obsidian black glossy finish',
  '寰宇红': 'cosmic red premium finish',
  '星云白': 'nebula white elegant finish',
  '瑞红': 'auspicious red finish',
  '玄黑': 'mysterious black matte finish',
  '幻影紫': 'phantom purple iridescent finish',
  '羽砂黑': 'feather-sand black texture',
  '羽砂白': 'feather-sand white texture',
  '羽砂金': 'feather-sand gold premium',
  '青山黛': 'dark green elegant finish',
  '丝路敦煌': 'Dunhuang silk road inspired design',
  '绒黑色': 'velvet black soft-touch finish',
  '祁连雪': 'Qilian snow white finish',
  '山茶白': 'camellia white elegant finish',
  '鸢尾黑': 'iris black sophisticated finish',
  '香槟粉': 'champagne pink premium finish',
  '浅野粉': 'light pink soft finish',
  '钛银色': 'titanium silver metallic',
  '钛灰色': 'titanium gray metallic',
  '钛蓝色': 'titanium blue metallic',
  '薄荷绿': 'mint green fresh finish',
  '蜜桃粉': 'peach pink sweet finish',
  '星夜银': 'starry night silver',
  '青薄荷': 'fresh mint green',
  '薄翼黑': 'thin-wing black ultra-light',
  '轻羽白': 'light-feather white',
  '黑色': 'classic black finish',
  '白色': 'classic white finish',
  '银色': 'classic silver finish',
};

const ANGLE_EN_MAP: Record<string, string> = {
  '正面展开': 'front',
  '侧面展开': 'side',
  '俯视展开': 'top-down',
  '45度展开': '45-degree',
  '合盖展示': 'closed',
};

// =========================================================
// 提示词生成
// =========================================================

function buildFoldablePrompt(
  model: string,
  color: string,
  angles: string[],
  features: string[],
  lightStyle: string,
): string {
  const colorEn = COLOR_EN_MAP[color] ?? color;
  const lightEn = LIGHT_EN_MAP[lightStyle] ?? lightStyle;
  const featureEn = FEATURE_EN_MAP[features[0]] ?? features[0];
  const angle1En = ANGLE_EN_MAP[angles[0]] ?? angles[0];

  const shots = [
    `Close-up shot of ${model} ${colorEn} foldable phone lying on elegant surface, ${lightEn}, professional product photography, 3 seconds`,
    `${angle1En} view of ${model} ${colorEn} unfolding smoothly, mechanical precision, ${lightEn}, smooth motion, 3 seconds`,
    `Close-up of ${featureEn}, ${model} ${colorEn}, detailed product shot, ${lightEn}, 3 seconds`,
    `${model} ${colorEn} fully unfolded showing large display, ${lightEn}, product showcase, 3 seconds`,
    `${model} ${colorEn} foldable phone hero shot, ${lightEn}, elegant product photography, 3 seconds`,
  ];

  return shots.join('\n\n');
}

// =========================================================
// 步骤指示器
// =========================================================
const STEP_LABELS = ['型号', '配色', '类型', '角度', '卖点', '光影', '生成'];

const StepIndicator: React.FC<{ currentStep: number }> = ({ currentStep }) => (
  <div className="flex items-center gap-1 md:gap-2 mb-6 overflow-x-auto pb-1">
    {STEP_LABELS.map((label, i) => {
      const step = i + 1;
      const done = step < currentStep;
      const active = step === currentStep;
      return (
        <React.Fragment key={step}>
          <div className="flex flex-col items-center gap-1 shrink-0">
            <div
              className={cn(
                'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors',
                done && 'bg-primary text-primary-foreground',
                active && 'bg-primary text-primary-foreground ring-2 ring-primary/30',
                !done && !active && 'bg-muted text-muted-foreground',
              )}
            >
              {done ? <Check className="w-3.5 h-3.5" /> : step}
            </div>
            <span
              className={cn(
                'text-[10px] whitespace-nowrap',
                active ? 'text-primary font-medium' : 'text-muted-foreground',
              )}
            >
              {label}
            </span>
          </div>
          {i < STEP_LABELS.length - 1 && (
            <div
              className={cn(
                'h-0.5 flex-1 mt-[-14px] transition-colors min-w-[12px]',
                done ? 'bg-primary' : 'bg-border',
              )}
            />
          )}
        </React.Fragment>
      );
    })}
  </div>
);

// =========================================================
// 单选卡片
// =========================================================
const SelectCard: React.FC<{
  label: string;
  desc?: string;
  selected: boolean;
  onClick: () => void;
}> = ({ label, desc, selected, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'w-full text-left rounded-lg border px-3 py-2.5 text-sm transition-all',
      selected
        ? 'border-primary bg-primary/5 text-foreground font-medium'
        : 'border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground',
    )}
  >
    <span className="font-medium text-foreground">{label}</span>
    {desc && <p className="text-xs text-muted-foreground mt-0.5 text-pretty">{desc}</p>}
  </button>
);

// =========================================================
// 主组件
// =========================================================

interface FoldableState {
  model: PhoneModel | '';
  color: string;
  angles: string[];
  features: string[];
  lightStyle: string;
}

interface FoldablePhoneGeneratorProps {
  images: UploadedImage[];
  onImagesChange: (imgs: UploadedImage[]) => void;
  imageError?: string;
}

const FoldablePhoneGenerator: React.FC<FoldablePhoneGeneratorProps> = ({
  images,
  onImagesChange,
  imageError,
}) => {
  const [step, setStep] = useState(1);
  const [state, setState] = useState<FoldableState>({
    model: '',
    color: '',
    angles: [],
    features: [],
    lightStyle: '',
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentRecord, setCurrentRecord] = useState<VideoRecord | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const update = (patch: Partial<FoldableState>) =>
    setState((prev) => ({ ...prev, ...patch }));

  // 切换多选项
  const toggleMulti = (field: 'angles' | 'features', value: string, maxSelect?: number) => {
    setState((prev) => {
      const cur = prev[field];
      if (cur.includes(value)) return { ...prev, [field]: cur.filter((v) => v !== value) };
      if (maxSelect && cur.length >= maxSelect) return prev;
      return { ...prev, [field]: [...cur, value] };
    });
  };

  // 步骤验证
  const canProceed = (): boolean => {
    if (step === 1) return !!state.model;
    if (step === 2) return !!state.color;
    if (step === 3) return true; // 固定选中
    if (step === 4) return state.angles.length > 0;
    if (step === 5) return state.features.length > 0;
    if (step === 6) return !!state.lightStyle;
    return true;
  };

  // 进度动画
  const startProgress = () => {
    setProgress(5);
    let cur = 5;
    progressTimerRef.current = setInterval(() => {
      cur += Math.random() * 2 + 0.5;
      if (cur >= 90) { cur = 90; if (progressTimerRef.current) clearInterval(progressTimerRef.current); }
      setProgress(Math.round(cur));
    }, 1200);
  };
  const stopProgress = (val: number) => {
    if (progressTimerRef.current) { clearInterval(progressTimerRef.current); progressTimerRef.current = null; }
    setProgress(val);
  };

  useEffect(() => () => { if (progressTimerRef.current) clearInterval(progressTimerRef.current); }, []);

  // Realtime 订阅
  useEffect(() => {
    if (!currentRecord?.id) return;
    if (currentRecord.status === 'completed' || currentRecord.status === 'failed') return;
    const channel = supabase
      .channel(`foldable-record-${currentRecord.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'video_records', filter: `id=eq.${currentRecord.id}` }, (payload) => {
        const updated = payload.new as VideoRecord;
        setCurrentRecord(updated);
        if (updated.status === 'completed') { stopProgress(100); setIsGenerating(false); toast.success('视频生成成功！'); }
        else if (updated.status === 'failed') { stopProgress(0); setIsGenerating(false); toast.error(`生成失败：${updated.error_message || '请稍后重试'}`); }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [currentRecord?.id, currentRecord?.status]);

  // 生成视频
  const handleGenerate = useCallback(async () => {
    if (images.length === 0) { toast.error('请先上传产品主图'); return; }
    if (images.some((i) => i.uploading)) { toast.error('图片上传中，请稍候'); return; }

    const prompt = buildFoldablePrompt(state.model, state.color, state.angles, state.features, state.lightStyle);
    const storageUrls = images.map((img) => img.storageUrl || img.preview);

    setIsGenerating(true);
    setProgress(0);

    const { data: insertData, error: insertError } = await supabase
      .from('video_records')
      .insert({
        product_name: `${state.model} ${state.color}`,
        product_images: storageUrls,
        video_type: 'showcase',
        duration: 15,
        aspect_ratio: '9:16',
        status: 'processing',
        config: { foldable: { model: state.model, color: state.color, angles: state.angles, features: state.features, lightStyle: state.lightStyle } },
      })
      .select()
      .maybeSingle();

    if (insertError || !insertData) { toast.error('创建任务失败，请重试'); setIsGenerating(false); return; }

    setCurrentRecord(insertData as VideoRecord);
    startProgress();

    const { data: fnData, error: fnError } = await supabase.functions.invoke('generate-video', {
      body: {
        recordId: insertData.id,
        productName: `${state.model} ${state.color}`,
        imageUrls: storageUrls,
        videoType: 'showcase',
        duration: 15,
        ratio: '9:16',
        customPrompt: prompt,
      },
    });

    if (fnData?.taskId) console.log('[FoldablePhoneGenerator] task_id:', fnData.taskId);

    if (fnError) {
      const errMsg = await fnError?.context?.text?.().catch(() => '');
      const msg = errMsg || fnError.message || '生成失败';
      stopProgress(0);
      const { data: finalRecord } = await supabase.from('video_records').select().eq('id', insertData.id).maybeSingle();
      setCurrentRecord((finalRecord as VideoRecord) ?? { ...insertData, status: 'failed', error_message: msg } as VideoRecord);
      setIsGenerating(false);
      toast.error(`视频生成失败：${msg}`);
      return;
    }

    const { data: finalRecord } = await supabase.from('video_records').select().eq('id', insertData.id).maybeSingle();
    if (finalRecord) {
      const rec = finalRecord as VideoRecord;
      setCurrentRecord(rec);
      if (rec.status === 'completed') { stopProgress(100); setIsGenerating(false); toast.success('视频生成成功！'); }
    }
  }, [state, images]);

  const handleReset = () => {
    stopProgress(0);
    setState({ model: '', color: '', angles: [], features: [], lightStyle: '' });
    setCurrentRecord(null);
    setIsGenerating(false);
    setStep(1);
    onImagesChange([]);
  };

  const prompt = state.model && state.color && state.angles.length > 0 && state.features.length > 0 && state.lightStyle
    ? buildFoldablePrompt(state.model, state.color, state.angles, state.features, state.lightStyle)
    : '';

  const showResult = isGenerating || currentRecord !== null;

  // 当型号切换时清空下游选项
  const handleModelSelect = (m: PhoneModel) => {
    update({ model: m, color: '', features: [] });
    setStep(2);
  };

  return (
    <div className="space-y-4">
      {!showResult && <StepIndicator currentStep={step} />}

      {/* 结果展示 */}
      {showResult && (
        <div className="bg-card rounded-xl border border-border p-5 card-shadow">
          <VideoResult
            record={currentRecord}
            progress={progress}
            onRetry={handleGenerate}
            onReset={handleReset}
          />
        </div>
      )}

      {/* 步骤内容 */}
      {!showResult && (
        <div className="bg-card rounded-xl border border-border p-5 card-shadow space-y-4">
          {/* 步骤标题 */}
          <h3 className="text-sm font-semibold text-foreground">
            {step === 1 && '第 1 步：选择手机型号'}
            {step === 2 && '第 2 步：选择配色'}
            {step === 3 && '第 3 步：视频类型'}
            {step === 4 && '第 4 步：选择展示角度（可多选）'}
            {step === 5 && `第 5 步：选择核心卖点（最多选 2 个）`}
            {step === 6 && '第 6 步：选择光影风格'}
            {step === 7 && '第 7 步：确认并生成视频'}
          </h3>

          {/* Step 1 - 型号 */}
          {step === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {PHONE_MODELS.map((m) => (
                <SelectCard
                  key={m}
                  label={m}
                  selected={state.model === m}
                  onClick={() => handleModelSelect(m)}
                />
              ))}
            </div>
          )}

          {/* Step 2 - 配色 */}
          {step === 2 && state.model && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {MODEL_COLORS[state.model as PhoneModel].map((c) => (
                <SelectCard
                  key={c}
                  label={c}
                  selected={state.color === c}
                  onClick={() => update({ color: c })}
                />
              ))}
            </div>
          )}

          {/* Step 3 - 视频类型（固定） */}
          {step === 3 && (
            <div className="space-y-3">
              <SelectCard
                label="完整展示型"
                desc="5个分镜，每镜3秒，共15秒。完整呈现手机展开过程与核心卖点。"
                selected
                onClick={() => {}}
              />
              <p className="text-xs text-muted-foreground">折叠屏视频固定使用完整展示型，全方位呈现折叠屏魅力。</p>
            </div>
          )}

          {/* Step 4 - 展示角度 */}
          {step === 4 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {DISPLAY_ANGLES.map((angle) => (
                <label
                  key={angle}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border px-3 py-2.5 cursor-pointer transition-all',
                    state.angles.includes(angle)
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:border-primary/50',
                  )}
                >
                  <Checkbox
                    checked={state.angles.includes(angle)}
                    onCheckedChange={() => toggleMulti('angles', angle)}
                  />
                  <span className="text-sm text-foreground">{angle}</span>
                </label>
              ))}
            </div>
          )}

          {/* Step 5 - 核心卖点 */}
          {step === 5 && state.model && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                已选 {state.features.length} / 2 个
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {MODEL_FEATURES[state.model as PhoneModel].map((feat) => {
                  const selected = state.features.includes(feat);
                  const disabled = !selected && state.features.length >= 2;
                  return (
                    <label
                      key={feat}
                      className={cn(
                        'flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-all',
                        selected ? 'border-primary bg-primary/5' : 'border-border',
                        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:border-primary/50',
                      )}
                    >
                      <Checkbox
                        checked={selected}
                        disabled={disabled}
                        onCheckedChange={() => !disabled && toggleMulti('features', feat, 2)}
                      />
                      <span className="text-sm text-foreground">{feat}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 6 - 光影风格 */}
          {step === 6 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {LIGHT_STYLES.map(({ id, desc }) => (
                <SelectCard
                  key={id}
                  label={id}
                  desc={desc}
                  selected={state.lightStyle === id}
                  onClick={() => update({ lightStyle: id })}
                />
              ))}
            </div>
          )}

          {/* Step 7 - 预览 + 图片 + 生成 */}
          {step === 7 && (
            <div className="space-y-4">
              {/* 选择摘要 */}
              <div className="rounded-lg bg-muted p-3 space-y-1.5 text-sm">
                {[
                  ['机型', state.model],
                  ['配色', state.color],
                  ['视频类型', '完整展示型（15秒）'],
                  ['展示角度', state.angles.join('、')],
                  ['核心卖点', state.features.join('、')],
                  ['光影风格', state.lightStyle],
                ].map(([k, v]) => (
                  <div key={k} className="flex gap-2 min-w-0">
                    <span className="text-muted-foreground shrink-0">{k}：</span>
                    <span className="text-foreground font-medium truncate">{v}</span>
                  </div>
                ))}
              </div>

              {/* 提示词预览 */}
              {prompt && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">生成的提示词预览</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        navigator.clipboard.writeText(prompt);
                        toast.success('提示词已复制');
                      }}
                    >
                      <Copy className="w-3 h-3" />
                      复制
                    </Button>
                  </div>
                  <pre className="text-xs text-muted-foreground bg-muted rounded-md p-3 whitespace-pre-wrap break-words max-h-36 overflow-y-auto">
                    {prompt}
                  </pre>
                </div>
              )}

              {/* 产品图片 */}
              <div className="space-y-1.5">
                <Label className="text-sm font-medium">
                  产品主图 <span className="text-destructive">*</span>
                </Label>
                <ImageUploader images={images} onChange={onImagesChange} error={imageError} />
              </div>

              {/* 生成按钮 */}
              <Button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating || images.length === 0}
                className="w-full gap-2 h-11 text-base font-semibold"
              >
                <Sparkles className="w-4 h-4" />
                一键生成折叠屏视频
              </Button>
              <p className="text-xs text-muted-foreground text-center">15秒视频，预计生成 45–75 秒</p>
            </div>
          )}

          {/* 导航按钮 */}
          <div className="flex justify-between pt-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1}
              className="gap-1 text-muted-foreground"
            >
              <ChevronLeft className="w-4 h-4" />
              上一步
            </Button>

            {step < 7 ? (
              <Button
                size="sm"
                onClick={() => setStep((s) => s + 1)}
                disabled={!canProceed()}
                className="gap-1"
              >
                下一步
                <ChevronRight className="w-4 h-4" />
              </Button>
            ) : (
              <div className="flex gap-2">
                {state.features.length > 0 && (
                  <div className="flex gap-1 items-center">
                    {state.features.map((f) => (
                      <Badge key={f} variant="secondary" className="text-xs">{f}</Badge>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default FoldablePhoneGenerator;
