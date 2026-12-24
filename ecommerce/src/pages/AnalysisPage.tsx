import React, { useState, useCallback } from 'react';
import { BarChart3, Play, RotateCcw, Coins, Brain, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import VideoUploader from '@/components/VideoUploader';
import AnalysisProgress from '@/components/AnalysisProgress';
import AnalysisResultView from '@/components/AnalysisResult';
import InsufficientPointsModal from '@/components/common/InsufficientPointsModal';
import { supabase } from '@/db/supabase';
import { usePermission } from '@/utils/permission';
import { useAuth } from '@/contexts/AuthContext';
import { POINTS_COST } from '@/types/types';
import type { AnalysisStatus, AnalysisResult, AiModel, TargetPlatform } from '@/types/analysis';

const DEFAULT_STATUS: AnalysisStatus = {
  step: 1,
  stepName: '提取音频 → 语音识别口播文稿',
  progress: 0,
  status: 'pending',
};

const AnalysisPage: React.FC = () => {
  const { checkPoints } = usePermission();
  const { refreshProfile } = useAuth();
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [model, setModel] = useState<AiModel>('qwen');
  const [platform, setPlatform] = useState<TargetPlatform>('seedance');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [status, setStatus] = useState<AnalysisStatus>(DEFAULT_STATUS);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [insufficientModal, setInsufficientModal] = useState({ open: false, current: 0, required: 0 });
  const [confirmOpen, setConfirmOpen] = useState(false);

  const onFileSelect = useCallback((file: File) => {
    setVideoFile(file);
    setVideoUrl('');
    setResult(null);
  }, []);

  const onUrlChange = useCallback((url: string) => {
    setVideoUrl(url);
    setVideoFile(null);
    setResult(null);
  }, []);

  const onClear = useCallback(() => {
    setVideoFile(null);
    setVideoUrl('');
    setResult(null);
  }, []);

  const hasVideo = videoFile !== null || videoUrl.trim().length > 0;

  // 权限检查入口
  const startAnalysis = useCallback(() => {
    if (!hasVideo) {
      toast.error('请先上传视频或输入视频链接');
      return;
    }
    const requiredPoints = POINTS_COST.ANALYSIS;
    const check = checkPoints(requiredPoints);
    if (check === null) return; // 未登录已跳转

    if (!check.enough) {
      setInsufficientModal({ open: true, current: check.current, required: check.required });
      return;
    }

    setConfirmOpen(true);
  }, [hasVideo, checkPoints]);

  // 确认后执行分析
  const doAnalysis = useCallback(async () => {
    setConfirmOpen(false);
    const requiredPoints = POINTS_COST.ANALYSIS;

    // 扣除积分
    const { data: deductData, error: deductError } = await supabase.functions.invoke('points-deduct', {
      body: {
        user_id:     (await supabase.auth.getUser()).data.user?.id,
        amount:      requiredPoints,
        type:        'consume',
        description: '爆款视频分析',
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
    await refreshProfile();

    setIsAnalyzing(true);
    setResult(null);
    setStatus({ ...DEFAULT_STATUS, status: 'processing' });

    try {
      let finalVideoUrl = videoUrl;
      if (videoFile) {
        setStatus({ step: 1, stepName: '上传视频...', progress: 5, status: 'processing' });
        const fileExt = videoFile.name.split('.').pop() || 'mp4';
        const fileName = `${Date.now()}_analysis.${fileExt}`;
        const { data, error } = await supabase.storage
          .from('video-uploads')
          .upload(fileName, videoFile, {
            contentType: videoFile.type,
            upsert: true,
          });
        if (error) throw new Error(`视频上传失败: ${error.message}`);
        const { data: urlData } = supabase.storage.from('video-uploads').getPublicUrl(data.path);
        finalVideoUrl = urlData.publicUrl;
      }

      setStatus({ step: 1, stepName: '提取音频 → 语音识别口播文稿', progress: 15, status: 'processing' });
      await new Promise((r) => setTimeout(r, 600));

      setStatus({ step: 2, stepName: '视频视觉分析 → 六维度结构化拆解', progress: 40, status: 'processing' });
      await new Promise((r) => setTimeout(r, 600));

      setStatus({ step: 3, stepName: '组装提示词 + 识别爆款模式', progress: 70, status: 'processing' });

      const { data, error } = await supabase.functions.invoke<AnalysisResult>('analyze-video', {
        body: { videoUrl: finalVideoUrl, model, platform },
      });

      if (error) {
        const errMsg = await error?.context?.text?.().catch(() => '');
        throw new Error(errMsg || error.message || '分析失败');
      }
      if (!data) throw new Error('分析返回结果为空');
      if ('error' in data) {
        const errData = data as Record<string, unknown>;
        throw new Error(String(errData.details || errData.error || '分析失败'));
      }

      setStatus({ step: 3, stepName: '分析完成', progress: 100, status: 'completed' });
      setResult(data);
      toast.success('爆款分析完成');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '分析失败，请稍后重试';
      setStatus({ step: 1, stepName: '分析失败', progress: 0, status: 'failed' });
      toast.error(msg);
      console.error('[AnalysisPage] 分析错误:', msg);
    } finally {
      setIsAnalyzing(false);
    }
  }, [hasVideo, model, platform, videoFile, videoUrl, checkPoints, refreshProfile]);

  const reset = useCallback(() => {
    setVideoFile(null);
    setVideoUrl('');
    setResult(null);
    setStatus(DEFAULT_STATUS);
    setIsAnalyzing(false);
  }, []);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
      {/* 页面标题 */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
          <BarChart3 className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-foreground">爆款分析</h1>
          <p className="text-sm text-muted-foreground">
            上传电商短视频，AI 自动拆解运镜、构图、光线与口播文稿
          </p>
        </div>
      </div>

      {/* 视频上传区域 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">视频源</CardTitle>
        </CardHeader>
        <CardContent>
          <VideoUploader
            onFileSelect={onFileSelect}
            onUrlChange={onUrlChange}
            videoUrl={videoUrl}
            videoFile={videoFile}
            onClear={onClear}
          />
        </CardContent>
      </Card>

      {/* 分析配置 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">分析配置</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* AI 模型 */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5 text-sm">
                <Brain className="w-3.5 h-3.5 text-muted-foreground" />
                AI 模型
              </Label>
              <Select value={model} onValueChange={(v) => setModel(v as AiModel)} disabled={isAnalyzing}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="qwen">千问 (Qwen3.5-Omni)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 目标平台 */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5 text-sm">
                <Target className="w-3.5 h-3.5 text-muted-foreground" />
                目标平台
              </Label>
              <Select value={platform} onValueChange={(v) => setPlatform(v as TargetPlatform)} disabled={isAnalyzing}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="seedance">Seedance（默认）</SelectItem>
                  <SelectItem value="kling">可灵</SelectItem>
                  <SelectItem value="jimeng">即梦</SelectItem>
                  <SelectItem value="runway">Runway</SelectItem>
                </SelectContent>
              </Select>
            </div>

          </div>
        </CardContent>
      </Card>

      {/* 开始分析按钮 */}
      <div className="flex gap-3 justify-center">
        <Button
          size="lg"
          className="gap-2 px-8"
          onClick={startAnalysis}
          disabled={isAnalyzing || !hasVideo}
        >
          <Play className="w-4 h-4" />
          {isAnalyzing ? '分析中...' : '开始分析'}
        </Button>
        {result && (
          <Button variant="outline" size="lg" className="gap-2" onClick={reset}>
            <RotateCcw className="w-4 h-4" />
            重新分析
          </Button>
        )}
      </div>

      {/* 分析进度 */}
      {isAnalyzing && (
        <Card>
          <CardContent className="p-5">
            <AnalysisProgress status={status} />
          </CardContent>
        </Card>
      )}

      {/* 分析结果 */}
      {result && !isAnalyzing && (
        <AnalysisResultView result={result} />
      )}

      {/* 积分不足弹窗 */}
      <InsufficientPointsModal
        isOpen={insufficientModal.open}
        onClose={() => setInsufficientModal({ open: false, current: 0, required: 0 })}
        currentPoints={insufficientModal.current}
        requiredPoints={insufficientModal.required}
      />

      {/* 分析确认弹窗 */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-[calc(100%-2rem)] md:max-w-sm shadow-xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-primary" />确认开始分析
            </h3>
            <div className="rounded-xl bg-muted/50 p-4 text-sm space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">分析类型</span>
                <span className="font-medium">爆款视频拆解</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">扣除积分</span>
                <span className="font-bold text-primary flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5" />{POINTS_COST.ANALYSIS.toLocaleString()}
                </span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">确认后将立即扣除积分并开始分析，分析失败会自动退还积分。</p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="flex-1 h-10 rounded-xl border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition-all"
              >取消</button>
              <button
                type="button"
                onClick={doAnalysis}
                className="flex-1 h-10 rounded-xl btn-gradient text-white text-sm font-semibold shadow-sm hover:shadow-md transition-all"
              >确认分析</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AnalysisPage;
