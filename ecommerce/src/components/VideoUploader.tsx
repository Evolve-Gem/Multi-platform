import React, { useCallback, useState } from 'react';
import { Upload, Link2, Film, AlertCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

interface VideoUploaderProps {
  onFileSelect: (file: File) => void;
  onUrlChange: (url: string) => void;
  videoUrl: string;
  videoFile: File | null;
  onClear: () => void;
}

const ACCEPTED_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];
const MAX_SIZE_MB = 10;

const VideoUploader: React.FC<VideoUploaderProps> = ({
  onFileSelect,
  onUrlChange,
  videoUrl,
  videoFile,
  onClear,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [inputMode, setInputMode] = useState<'file' | 'url'>('file');
  const [urlInput, setUrlInput] = useState('');

  const handleFile = useCallback(
    (file: File) => {
      if (!ACCEPTED_TYPES.includes(file.type)) {
        toast.error('视频格式错误，请上传 MP4/MOV/WebM 格式');
        return;
      }
      if (file.size > MAX_SIZE_MB * 1024 * 1024) {
        toast.error(`视频大小超标，最大支持 ${MAX_SIZE_MB}MB`);
        return;
      }
      onFileSelect(file);
      toast.success('视频上传成功');
    },
    [onFileSelect]
  );

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const onFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const hasVideo = videoFile !== null || videoUrl.trim().length > 0;
  const videoSrc = videoFile ? URL.createObjectURL(videoFile) : videoUrl;

  return (
    <div className="space-y-4">
      {/* 输入方式切换 */}
      <div className="flex gap-2">
        <Button
          type="button"
          variant={inputMode === 'file' ? 'default' : 'ghost'}
          size="sm"
          className="gap-2"
          onClick={() => setInputMode('file')}
        >
          <Upload className="w-4 h-4" />
          上传视频
        </Button>
        <Button
          type="button"
          variant={inputMode === 'url' ? 'default' : 'ghost'}
          size="sm"
          className="gap-2"
          onClick={() => setInputMode('url')}
        >
          <Link2 className="w-4 h-4" />
          视频链接
        </Button>
      </div>

      {inputMode === 'file' ? (
        <div
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={`
            relative border-2 border-dashed rounded-xl p-8 text-center transition-colors
            ${isDragging ? 'border-primary bg-primary/5' : 'border-border bg-card'}
            ${hasVideo ? 'hidden' : ''}
          `}
        >
          <div className="flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
              <Film className="w-6 h-6 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">
                拖拽视频到此处，或
                <label className="text-primary cursor-pointer hover:underline mx-1">
                  点击上传
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm"
                    className="hidden"
                    onChange={onFileInputChange}
                  />
                </label>
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                支持 MP4 / MOV / WebM，文件需小于 {MAX_SIZE_MB}MB
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className={`space-y-2 ${hasVideo ? 'hidden' : ''}`}>
          <Input
            placeholder="请输入视频链接 URL"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              onUrlChange(e.target.value);
            }}
          />
          <p className="text-xs text-muted-foreground">
            支持输入公网可访问的视频链接，建议视频时长 3 分钟以内
          </p>
        </div>
      )}

      {/* 视频预览 */}
      {hasVideo && (
        <div className="relative rounded-xl overflow-hidden bg-black">
          <video
            src={videoSrc}
            controls
            className="w-full max-h-[320px] object-contain"
          />
          <button
            type="button"
            onClick={onClear}
            className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          {videoFile && (
            <div className="absolute bottom-2 left-2 bg-black/60 text-white text-xs px-2 py-1 rounded">
              {videoFile.name} ({(videoFile.size / 1024 / 1024).toFixed(2)}MB)
            </div>
          )}
        </div>
      )}

      {/* 提示 */}
      {!hasVideo && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>请上传电商短视频，AI 将自动分析其视听语言与口播文稿</span>
        </div>
      )}
    </div>
  );
};

export default VideoUploader;
