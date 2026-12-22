import React, { useEffect, useRef } from 'react';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { CheckCircle2, XCircle, Download, Eye, Loader2, RefreshCw, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { downloadFile } from '@/lib/utils';
import type { VideoRecord } from '@/types/index';

interface VideoResultProps {
  record: VideoRecord | null;
  progress: number;
  onRetry: () => void;
  onReset: () => void;
}

const VideoResult: React.FC<VideoResultProps> = ({ record, progress, onRetry, onReset }) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (record?.status === 'completed' && record.video_url && videoRef.current) {
      videoRef.current.load();
    }
  }, [record?.video_url, record?.status]);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => {
      toast.success(`${label}已复制`);
    }).catch(() => {
      toast.error('复制失败，请手动复制');
    });
  };

  if (!record) return null;

  // 从数据库记录中读取 task_id
  const taskId = record.task_id ?? null;

  return (
    <div className="space-y-4">
      {/* 处理中状态 */}
      {record.status === 'processing' && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-primary animate-spin shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground">生成中，请稍候...</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                正在调用 Seedance 多模态模型生成视频
              </p>
            </div>
            <span className="text-sm font-semibold text-primary shrink-0">{progress}%</span>
          </div>
          <Progress value={progress} className="h-2" />
          <div className="grid grid-cols-4 gap-1">
            {[25, 50, 75, 100].map((step) => (
              <div
                key={step}
                className={`h-1 rounded-full transition-colors duration-500 ${
                  progress >= step ? 'bg-primary' : 'bg-muted'
                }`}
              />
            ))}
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>分析图片</span>
            <span>生成脚本</span>
            <span>渲染视频</span>
            <span>完成</span>
          </div>
          {/* 任务 ID 显示 */}
          {taskId && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border">
              <span className="text-xs text-muted-foreground shrink-0">任务ID:</span>
              <span className="text-xs font-mono text-foreground flex-1 min-w-0 truncate">{taskId}</span>
              <button
                type="button"
                onClick={() => copyToClipboard(taskId, '任务ID')}
                className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                title="复制任务ID"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 成功状态 */}
      {record.status === 'completed' && record.video_url && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-success">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <p className="text-sm font-medium">视频生成成功！</p>
          </div>

          {/* 任务 ID + 视频链接 */}
          <div className="space-y-2">
            {taskId && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border">
                <span className="text-xs text-muted-foreground shrink-0">任务ID:</span>
                <span className="text-xs font-mono text-foreground flex-1 min-w-0 truncate">{taskId}</span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(taskId, '任务ID')}
                  className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                  title="复制任务ID"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border">
              <span className="text-xs text-muted-foreground shrink-0">视频链接:</span>
              <span className="text-xs font-mono text-foreground flex-1 min-w-0 truncate">{record.video_url}</span>
              <button
                type="button"
                onClick={() => copyToClipboard(record.video_url!, '视频链接')}
                className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                title="复制视频链接"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 视频预览 */}
          <div className="rounded-lg overflow-hidden bg-black aspect-video relative">
            <video
              ref={videoRef}
              src={record.video_url}
              controls
              className="w-full h-full"
              poster={record.thumbnail_url || undefined}
            >
              您的浏览器不支持视频播放
            </video>
          </div>

          {/* 操作按钮 */}
          <div className="flex gap-3">
            <a
              href={record.video_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1"
            >
              <Button variant="outline" className="w-full gap-2">
                <Eye className="w-4 h-4" />
                预览
              </Button>
            </a>
            <Button
              className="w-full gap-2 bg-primary text-primary-foreground"
              onClick={async () => {
                try {
                  await downloadFile(record.video_url!, `video_${record.product_name}.mp4`);
                  toast.success('视频下载已开始');
                } catch {
                  toast.error('视频下载失败，请重试');
                }
              }}
            >
              <Download className="w-4 h-4" />
              下载视频
            </Button>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReset}
            className="w-full text-muted-foreground gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            生成新视频
          </Button>
        </div>
      )}

      {/* 失败状态 */}
      {record.status === 'failed' && (
        <div className="space-y-3">
          <div className="flex items-start gap-2">
            <XCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-destructive">视频生成失败</p>
              {record.error_message && (
                <p className="text-xs text-muted-foreground mt-1 break-words">{record.error_message}</p>
              )}
            </div>
          </div>
          {/* 失败时也显示任务 ID 便于排查 */}
          {taskId && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/60 border border-border">
              <span className="text-xs text-muted-foreground shrink-0">任务ID:</span>
              <span className="text-xs font-mono text-foreground flex-1 min-w-0 truncate">{taskId}</span>
              <button
                type="button"
                onClick={() => copyToClipboard(taskId, '任务ID')}
                className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                title="复制任务ID"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="flex gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onRetry}
              className="flex-1 gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              重新生成
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={onReset}
              className="flex-1"
            >
              重新填写
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoResult;
