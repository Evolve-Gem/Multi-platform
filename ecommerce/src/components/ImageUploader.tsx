import React, { useRef, useCallback } from 'react';
import { Upload, X, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/db/supabase';
import type { UploadedImage } from '@/types/index';
import { cn } from '@/lib/utils';

const MAX_FILE_SIZE_MB = 10;
const COMPRESS_TARGET_MB = 1;
const DEFAULT_MAX_FILES = 5;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface ImageUploaderProps {
  images: UploadedImage[];
  onChange: (images: UploadedImage[]) => void;
  error?: string;
  maxFiles?: number;
}

// 压缩图片到目标大小（MB）以内
async function compressImage(file: File, targetMB: number): Promise<File> {
  const targetBytes = targetMB * 1024 * 1024;
  if (file.size <= targetBytes) return file;

  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let quality = 0.8;
      let scale = 1;
      // 如果超过1080p，等比缩小
      const maxDim = 1080;
      if (img.width > maxDim || img.height > maxDim) {
        scale = Math.min(maxDim / img.width, maxDim / img.height);
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('canvas error')); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const tryCompress = (q: number) => {
        canvas.toBlob(
          (blob) => {
            if (!blob) { reject(new Error('压缩失败')); return; }
            if (blob.size <= targetBytes || q <= 0.1) {
              const compressed = new File([blob], file.name.replace(/\.[^.]+$/, '.webp'), {
                type: 'image/webp',
              });
              URL.revokeObjectURL(url);
              resolve(compressed);
            } else {
              tryCompress(q - 0.1);
            }
          },
          'image/webp',
          q
        );
      };
      tryCompress(quality);
    };
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = url;
  });
}

// 生成唯一文件名（仅英文字母和数字）
function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_').slice(0, 40);
}

const ImageUploader: React.FC<ImageUploaderProps> = ({ images, onChange, error, maxFiles = DEFAULT_MAX_FILES }) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const uploadToStorage = useCallback(
    async (imgObj: UploadedImage): Promise<string> => {
      // 已有永久地址的外部图片无需上传
      if (!imgObj.file && imgObj.storageUrl) {
        return imgObj.storageUrl;
      }

      const { file } = imgObj;
      if (!file) throw new Error('没有可上传的文件');
      let uploadFile = file;

      // 超过1MB时自动压缩
      if (file.size > COMPRESS_TARGET_MB * 1024 * 1024) {
        toast.info('图片较大，正在自动压缩...');
        uploadFile = await compressImage(file, COMPRESS_TARGET_MB);
        const compressedKB = (uploadFile.size / 1024).toFixed(1);
        toast.success(`压缩完成，文件大小：${compressedKB} KB`);
      }

      const ext = uploadFile.type === 'image/webp' ? 'webp' : file.name.split('.').pop() || 'jpg';
      const baseName = sanitizeFilename(file.name.replace(/\.[^.]+$/, ''));
      const path = `products/${Date.now()}_${baseName}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('product-images')
        .upload(path, uploadFile, { contentType: uploadFile.type, upsert: false });

      if (uploadError) throw new Error(uploadError.message);

      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(path);
      return urlData.publicUrl;
    },
    []
  );

  const processFiles = useCallback(
    async (files: FileList | File[]) => {
      const fileArr = Array.from(files);
      const remaining = maxFiles - images.length;
      if (remaining <= 0) {
        toast.error(`最多上传 ${maxFiles} 张图片`);
        return;
      }
      const toProcess = fileArr.slice(0, remaining);

      // 验证格式和大小
      const valid: File[] = [];
      for (const f of toProcess) {
        if (!ALLOWED_TYPES.includes(f.type)) {
          toast.error(`「${f.name}」图片格式错误，请重新上传`);
          continue;
        }
        if (f.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
          toast.error(`「${f.name}」图片大小超标，请重新上传`);
          continue;
        }
        valid.push(f);
      }
      if (valid.length === 0) return;

      // 创建预览对象
      const newImgs: UploadedImage[] = valid.map((f) => ({
        id: `${Date.now()}_${Math.random()}`,
        file: f,
        preview: URL.createObjectURL(f),
        uploading: true,
      }));

      onChange([...images, ...newImgs]);

      // 逐个上传
      const uploaded = [...images, ...newImgs];
      for (let i = 0; i < newImgs.length; i++) {
        const idx = images.length + i;
        try {
          const storageUrl = await uploadToStorage(newImgs[i]);
          uploaded[idx] = { ...uploaded[idx], uploading: false, storageUrl };
          onChange([...uploaded]);
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : '上传失败';
          uploaded[idx] = { ...uploaded[idx], uploading: false, error: errMsg };
          onChange([...uploaded]);
          toast.error(`「${newImgs[i].file?.name || '图片'}」上传失败：${errMsg}`);
        }
      }
    },
    [images, onChange, uploadToStorage, maxFiles]
  );

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) processFiles(e.target.files);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files) processFiles(e.dataTransfer.files);
  };

  const handleRemove = (id: string) => {
    const updated = images.filter((img) => img.id !== id);
    onChange(updated);
  };

  const handleReplace = (id: string) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      if (!ALLOWED_TYPES.includes(file.type)) {
        toast.error('图片格式错误，请重新上传');
        return;
      }
      if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
        toast.error('图片大小超标，请重新上传');
        return;
      }
      const idx = images.findIndex((img) => img.id === id);
      if (idx === -1) return;
      const newImg: UploadedImage = {
        id,
        file,
        preview: URL.createObjectURL(file),
        uploading: true,
      };
      const updated = [...images];
      updated[idx] = newImg;
      onChange(updated);
      try {
        const storageUrl = await uploadToStorage(newImg);
        updated[idx] = { ...newImg, uploading: false, storageUrl };
        onChange([...updated]);
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : '上传失败';
        updated[idx] = { ...newImg, uploading: false, error: errMsg };
        onChange([...updated]);
        toast.error(`替换失败：${errMsg}`);
      }
    };
    input.click();
  };

  return (
    <div className="space-y-3">
      {/* 上传区域 */}
      {images.length < maxFiles && (
        <div
          role="button"
          tabIndex={0}
          className={cn(
            'border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors duration-150',
            error
              ? 'border-destructive bg-destructive/5'
              : 'border-border hover:border-primary hover:bg-accent'
          )}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
          onDrop={handleDrop}
          onDragOver={(e) => e.preventDefault()}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={handleFileInput}
          />
          <div className="flex flex-col items-center gap-2">
            <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
              <Upload className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">点击或拖拽上传图片</p>
              <p className="text-xs text-muted-foreground mt-1">
                支持 JPG / PNG / WebP，单张不超过 10MB，最多 {maxFiles} 张
              </p>
              <p className="text-xs text-muted-foreground">
                超过 1MB 将自动压缩
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 已上传图片预览 */}
      {images.length > 0 && (
        <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
          {images.map((img) => (
            <div
              key={img.id}
              className="relative aspect-square rounded-md overflow-hidden border border-border bg-muted group"
            >
              <img
                src={img.preview}
                alt="产品图"
                className="w-full h-full object-cover"
              />
              {/* 上传中遮罩 */}
              {img.uploading && (
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                </div>
              )}
              {/* 错误遮罩 */}
              {img.error && !img.uploading && (
                <div className="absolute inset-0 bg-destructive/70 flex items-center justify-center">
                  <p className="text-white text-xs text-center px-1">上传失败</p>
                </div>
              )}
              {/* 操作按钮 */}
              {!img.uploading && (
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleReplace(img.id)}
                    className="w-7 h-7 rounded-full bg-white/90 flex items-center justify-center hover:bg-white"
                    title="替换"
                  >
                    <RefreshCw className="w-3 h-3 text-foreground" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(img.id)}
                    className="w-7 h-7 rounded-full bg-white/90 flex items-center justify-center hover:bg-white"
                    title="删除"
                  >
                    <X className="w-3 h-3 text-foreground" />
                  </button>
                </div>
              )}
            </div>
          ))}
          {/* 补充上传按钮 */}
          {images.length < maxFiles && (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="aspect-square rounded-md border-2 border-dashed border-border hover:border-primary hover:bg-accent flex items-center justify-center transition-colors"
            >
              <ImageIcon className="w-5 h-5 text-muted-foreground" />
            </button>
          )}
        </div>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
};

export default ImageUploader;
