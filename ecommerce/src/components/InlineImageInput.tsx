/**
 * InlineImageInput — 支持内联图片引用的富文本输入组件
 *
 * 功能：
 * - contentEditable div，可在任意光标位置插入图片缩略图
 * - 输入 @ 弹出已上传图片选择器
 * - 点击「插入图片」按钮选文件 → 上传 → 插入光标处
 * - 图片缩略图 40×40，带删除按钮
 * - 导出：indexedPrompt（含 [IMAGE_N] 占位符）+ images URL 数组 + imageNames 数组
 */
import React, {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useCallback,
  useEffect,
} from 'react';
import { Camera, Loader2, ImagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

// ─── 类型 ─────────────────────────────────────────────────────────────────────
export interface InlineImage {
  /** 本地唯一 ID（用于 DOM data-image-id） */
  id: string;
  /** 文件名 */
  name: string;
  /** 预览 URL（uploadURL 上传后可选覆盖为 storageUrl） */
  url: string;
  /** 上传中标志 */
  uploading?: boolean;
}

export interface InlineImageContent {
  /** 含 [IMAGE_N] 占位符的纯文本提示词 */
  indexedPrompt: string;
  /** 与 [IMAGE_N] 对应、按出现顺序排列的图片 URL */
  images: string[];
  /** 与 images 对应的文件名 */
  imageNames: string[];
}

export interface InlineImageInputRef {
  getContent: () => InlineImageContent;
  clear: () => void;
  focus: () => void;
  /** 外部主动插入一张图片到光标位置 */
  insertImage: (img: InlineImage) => void;
  /**
   * 用索引提示词 + 图片数组重建编辑器内容（复用历史记录场景）
   * indexedPrompt 中的 [IMAGE_N] 会替换为对应图片 chip
   */
  setContent: (indexedPrompt: string, images: InlineImage[]) => void;
}

interface InlineImageInputProps {
  /** 上传回调：接收 File，返回 InlineImage（含最终 storageUrl） */
  onUploadImage: (file: File) => Promise<InlineImage>;
  placeholder?: string;
  hasError?: boolean;
  /** 最多图片数量（不含重复引用数，仅限唯一图片） */
  maxImages?: number;
  disabled?: boolean;
}

// ─── 常量 ─────────────────────────────────────────────────────────────────────
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_SIZE_MB = 10;

// ─── 辅助：生成唯一 ID ────────────────────────────────────────────────────────
const uid = () => `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

// ─── 辅助：保存 / 恢复光标 ────────────────────────────────────────────────────
function saveRange(): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  return sel.getRangeAt(0).cloneRange();
}

function restoreRange(range: Range | null) {
  if (!range) return;
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
}

/** 将光标移到目标节点之后 */
function moveCursorAfter(node: Node) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.setStartAfter(node);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

// ─── 辅助：解析 DOM → InlineImageContent ─────────────────────────────────────
function parseEditorContent(container: HTMLElement): InlineImageContent {
  const orderedImages: InlineImage[] = [];
  const parts: string[] = [];

  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;

    // 图片 chip
    if (el.dataset.imageId) {
      const idx = orderedImages.length;
      orderedImages.push({
        id: el.dataset.imageId,
        name: el.dataset.imageName ?? '',
        url: el.dataset.imageUrl ?? '',
      });
      parts.push(`[IMAGE_${idx}]`);
      return;
    }

    // 换行
    if (el.tagName === 'BR') {
      parts.push('\n');
      return;
    }

    // div（Chrome 换行包裹）
    if (el.tagName === 'DIV') {
      // 第一个 div 前加换行（除非已有）
      if (parts.length > 0 && parts[parts.length - 1] !== '\n') {
        parts.push('\n');
      }
      el.childNodes.forEach(walk);
      return;
    }

    // 其他元素递归
    el.childNodes.forEach(walk);
  }

  container.childNodes.forEach(walk);

  return {
    indexedPrompt: parts.join('').trim(),
    images: orderedImages.map((i) => i.url),
    imageNames: orderedImages.map((i) => i.name),
  };
}

// ─── 辅助：构建图片 chip HTML 字符串（用于初始化时不需要，仅 DOM 操作） ──────
function buildImageChipElement(img: InlineImage): HTMLSpanElement {
  const span = document.createElement('span');
  span.contentEditable = 'false';
  span.dataset.imageId = img.id;
  span.dataset.imageName = img.name;
  span.dataset.imageUrl = img.url;
  span.className =
    'inline-image-chip inline-flex items-center gap-1 align-middle mx-0.5 ' +
    'bg-[#9CAF88]/15 dark:bg-[#9CAF88]/20 text-[#5E7A4A] dark:text-[#9CAF88] ' +
    'px-1.5 py-0.5 rounded text-xs font-medium select-none cursor-default ' +
    'border border-[#9CAF88]/30 dark:border-[#9CAF88]/40';

  // 缩略图
  const img_el = document.createElement('img');
  img_el.src = img.url;
  img_el.alt = img.name;
  img_el.className = 'w-6 h-6 rounded object-cover shrink-0 inline-block';
  img_el.draggable = false;
  span.appendChild(img_el);

  // 名称
  const nameEl = document.createElement('span');
  // 截断文件名
  const shortName = img.name.length > 16 ? img.name.slice(0, 14) + '…' : img.name;
  nameEl.textContent = shortName;
  nameEl.className = 'max-w-[80px] truncate';
  span.appendChild(nameEl);

  // 删除按钮
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.deleteChip = img.id;
  btn.className =
    'w-4 h-4 rounded-full flex items-center justify-center ' +
    'hover:bg-[#9CAF88]/25 dark:hover:bg-[#9CAF88]/30 text-[#5E7A4A] dark:text-[#9CAF88] ' +
    'transition-colors shrink-0 delete-chip-btn';
  btn.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  span.appendChild(btn);

  return span;
}

// ─── 主组件 ──────────────────────────────────────────────────────────────────
const InlineImageInput = forwardRef<InlineImageInputRef, InlineImageInputProps>(
  (
    {
      onUploadImage,
      placeholder = '输入视频提示词，输入 @ 可引用上传的图片...',
      hasError = false,
      maxImages = 9,
      disabled = false,
    },
    ref
  ) => {
    const editorRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    // 图片池：已上传（或上传中）的图片
    const [imagePool, setImagePool] = useState<InlineImage[]>([]);
    // 用 ref 同步 imagePool 最新值，供 handleInput 中读取（避免闭包陈旧）
    const imagePoolRef = useRef<InlineImage[]>([]);
    // @ 选择器
    const [atPickerOpen, setAtPickerOpen] = useState(false);
    const [atPickerPos, setAtPickerPos] = useState({ x: 0, y: 0 });
    // 文字计数（仅统计纯文字长度）
    const [textLen, setTextLen] = useState(0);
    // 保存 @ 前光标（用于删除 @ 并插入图片）
    const atRangeRef = useRef<Range | null>(null);
    // 保存上次光标（用于「插入图片」按钮点击后恢复）
    const savedRangeRef = useRef<Range | null>(null);
    // 上传中图片 id 集合（用于更新 chip）
    const uploadingIds = useRef<Set<string>>(new Set());

    // imagePool state 变更时同步到 ref
    useEffect(() => {
      imagePoolRef.current = imagePool;
    }, [imagePool]);

    // ── 更新文字计数 ──────────────────────────────────────────────────────────
    const updateTextLen = useCallback(() => {
      if (!editorRef.current) return;
      const { indexedPrompt } = parseEditorContent(editorRef.current);
      // 计数时去掉 [IMAGE_N] 占位符
      const stripped = indexedPrompt.replace(/\[IMAGE_\d+\]/g, '').length;
      setTextLen(stripped);
    }, []);

    // ── 插入图片到光标 ────────────────────────────────────────────────────────
    const insertImageAtRange = useCallback(
      (img: InlineImage, range: Range | null) => {
        const editor = editorRef.current;
        if (!editor) return;

        editor.focus();

        const chip = buildImageChipElement(img);

        if (range) {
          restoreRange(range);
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0) {
            const r = sel.getRangeAt(0);
            r.deleteContents();
            r.insertNode(chip);
            // 插入一个零宽空格以便光标跟随
            const zws = document.createTextNode('\u200B');
            chip.after(zws);
            moveCursorAfter(zws);
          } else {
            editor.appendChild(chip);
            moveCursorAfter(chip);
          }
        } else {
          // 追加到末尾
          editor.appendChild(chip);
          moveCursorAfter(chip);
        }

        updateTextLen();
      },
      [updateTextLen]
    );

    // ── 公开 ref 方法 ─────────────────────────────────────────────────────────
    useImperativeHandle(ref, () => ({
      getContent: () => {
        if (!editorRef.current) {
          return { indexedPrompt: '', images: [], imageNames: [] };
        }
        return parseEditorContent(editorRef.current);
      },
      clear: () => {
        if (editorRef.current) editorRef.current.innerHTML = '';
        setImagePool([]);
        setTextLen(0);
      },
      focus: () => editorRef.current?.focus(),
      insertImage: (img: InlineImage) => {
        insertImageAtRange(img, savedRangeRef.current);
      },
      /**
       * 用 indexedPrompt + images 重建编辑器内容
       * 文本中的 [IMAGE_N] 占位符替换为对应图片 chip
       */
      setContent: (indexedPrompt: string, images: InlineImage[]) => {
        const editor = editorRef.current;
        if (!editor) return;

        // 清空当前内容
        editor.innerHTML = '';

        // 按 [IMAGE_N] 切割，交替插入文本节点和图片 chip
        const parts = indexedPrompt.split(/(\[IMAGE_\d+\])/);
        const insertedImages: InlineImage[] = [];

        parts.forEach((part) => {
          const m = part.match(/^\[IMAGE_(\d+)\]$/);
          if (m) {
            const idx = parseInt(m[1], 10);
            const src = images[idx];
            if (src) {
              const newId = uid();
              const chipImg: InlineImage = { ...src, id: newId };
              insertedImages.push(chipImg);
              const chip = buildImageChipElement(chipImg);
              editor.appendChild(chip);
              // 零宽空格让光标可落在 chip 之后
              editor.appendChild(document.createTextNode('\u200B'));
            }
          } else if (part) {
            editor.appendChild(document.createTextNode(part));
          }
        });

        // 更新图片池（供 @ picker 使用）——去重 URL，保留唯一来源图
        const seen = new Set<string>();
        const poolImages = images
          .filter((img) => {
            if (seen.has(img.url)) return false;
            seen.add(img.url);
            return true;
          })
          .map((img) => ({ ...img, id: uid() }));
        setImagePool(poolImages);
        imagePoolRef.current = poolImages;

        // 将光标移到末尾
        const lastChild = editor.lastChild;
        if (lastChild) moveCursorAfter(lastChild);
        editor.focus();

        // 更新文字计数
        const { indexedPrompt: parsed } = parseEditorContent(editor);
        const stripped = parsed.replace(/\[IMAGE_\d+\]/g, '').length;
        setTextLen(stripped);
      },
    }));

    // ── 更新 chip 的 URL（上传完成后） ───────────────────────────────────────
    const updateChipUrl = useCallback((id: string, url: string) => {
      const editor = editorRef.current;
      if (!editor) return;
      const chip = editor.querySelector<HTMLElement>(`[data-image-id="${id}"]`);
      if (!chip) return;
      chip.dataset.imageUrl = url;
      const imgEl = chip.querySelector('img');
      if (imgEl) imgEl.src = url;
      // 移除 uploading overlay
      const overlay = chip.querySelector('[data-uploading]');
      overlay?.remove();
    }, []);

    // ── 上传图片 ──────────────────────────────────────────────────────────────
    const uploadAndInsert = useCallback(
      async (file: File, targetRange: Range | null) => {
        if (!ALLOWED_TYPES.includes(file.type)) {
          toast.error('仅支持 JPG / PNG / WebP 格式');
          return;
        }
        if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
          toast.error('图片不超过 10MB');
          return;
        }
        const uniqueInPool = imagePool.filter((i) => !i.uploading).length;
        if (uniqueInPool >= maxImages) {
          toast.error(`最多插入 ${maxImages} 张不同图片`);
          return;
        }

        const tempId = uid();
        const previewUrl = URL.createObjectURL(file);
        const tempImg: InlineImage = {
          id: tempId,
          name: file.name,
          url: previewUrl,
          uploading: true,
        };

        uploadingIds.current.add(tempId);
        setImagePool((prev) => [...prev, tempImg]);
        insertImageAtRange(tempImg, targetRange);

        try {
          const finalImg = await onUploadImage(file);
          // 用最终 URL 更新 chip 和 pool（id 保持 tempId）
          updateChipUrl(tempId, finalImg.url);
          setImagePool((prev) =>
            prev.map((p) =>
              p.id === tempId ? { ...p, url: finalImg.url, uploading: false } : p
            )
          );
        } catch (e) {
          const msg = e instanceof Error ? e.message : '上传失败';
          toast.error(`图片上传失败：${msg}`);
          // 移除 chip
          const editor = editorRef.current;
          if (editor) {
            const chip = editor.querySelector(`[data-image-id="${tempId}"]`);
            chip?.remove();
          }
          setImagePool((prev) => prev.filter((p) => p.id !== tempId));
        } finally {
          uploadingIds.current.delete(tempId);
          updateTextLen();
        }
      },
      [imagePool, maxImages, onUploadImage, insertImageAtRange, updateChipUrl, updateTextLen]
    );

    // ── 「插入图片」按钮点击 ──────────────────────────────────────────────────
    const handleInsertBtnClick = () => {
      // 保存当前光标
      savedRangeRef.current = saveRange();
      fileInputRef.current?.click();
    };

    const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      e.target.value = '';
      uploadAndInsert(file, savedRangeRef.current);
    };

    // ── @ picker：从图片池选择 ────────────────────────────────────────────────
    const handleAtPickerSelect = (img: InlineImage) => {
      setAtPickerOpen(false);
      const editor = editorRef.current;
      if (!editor || !atRangeRef.current) return;

      // 删除刚才键入的 @
      const range = atRangeRef.current.cloneRange();
      range.setStart(range.startContainer, range.startOffset - 1);
      range.deleteContents();

      // 创建已有图片的副本 chip（同一图片可多次引用）
      const newId = uid();
      const chipImg: InlineImage = { ...img, id: newId };
      insertImageAtRange(chipImg, range);
      atRangeRef.current = null;
    };

    // ── 事件：onInput ─────────────────────────────────────────────────────────
    const handleInput = () => {
      updateTextLen();

      // 检测 @ 触发：用 imagePoolRef.current 避免闭包陈旧
      const currentPool = imagePoolRef.current.filter((i) => !i.uploading);
      if (currentPool.length === 0) {
        setAtPickerOpen(false);
        return;
      }

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) {
        setAtPickerOpen(false);
        return;
      }
      const range = sel.getRangeAt(0);
      const node = range.startContainer;

      if (node.nodeType !== Node.TEXT_NODE) {
        setAtPickerOpen(false);
        return;
      }

      const text = node.textContent ?? '';
      const offset = range.startOffset;

      if (offset > 0 && text[offset - 1] === '@') {
        // 计算弹出位置：对 collapsed range，getClientRects() 在部分浏览器返回空
        // 用临时空 range 取光标所在字符的位置
        const editorEl = editorRef.current;
        if (!editorEl) return;
        const editorRect = editorEl.getBoundingClientRect();

        let caretX = 0;
        let caretY = 0;
        try {
          // 尝试取 @ 字符的 rect（选中 @ 这一字符）
          const charRange = document.createRange();
          charRange.setStart(node, offset - 1);
          charRange.setEnd(node, offset);
          const rect = charRange.getBoundingClientRect();
          if (rect.width > 0 || rect.height > 0) {
            caretX = rect.left - editorRect.left;
            caretY = rect.bottom - editorRect.top + 4;
          } else {
            // fallback：用 range.getBoundingClientRect
            const fallback = range.getBoundingClientRect();
            caretX = fallback.left - editorRect.left;
            caretY = fallback.bottom - editorRect.top + 4;
          }
        } catch {
          caretX = 8;
          caretY = 40;
        }

        setAtPickerPos({ x: caretX, y: caretY });
        atRangeRef.current = range.cloneRange();
        setAtPickerOpen(true);
      } else {
        // 用户输入了 @ 之外的其他字符，关闭 picker
        if (atPickerOpen) setAtPickerOpen(false);
      }
    };

    // ── 事件：onKeyDown ───────────────────────────────────────────────────────
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Escape 关闭 @ picker
      if (e.key === 'Escape') {
        setAtPickerOpen(false);
        return;
      }

      // Enter 时阻止 contentEditable 创建 <div>，改为插入 \n
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        document.execCommand('insertText', false, '\n');
        return;
      }
    };

    // ── 事件：onPaste（优先粘贴图片；否则只插入纯文本） ─────────────────────
    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imageFiles: File[] = [];
      for (const item of items) {
        if (!item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (!file) continue;
        // 截图常无文件名，补一个
        const named =
          file.name && file.name !== 'image.png'
            ? file
            : new File([file], `paste-${Date.now()}.${file.type.split('/')[1] || 'png'}`, {
                type: file.type,
              });
        imageFiles.push(named);
      }

      if (imageFiles.length > 0) {
        e.preventDefault();
        const range = saveRange();
        // 多图按序插入；uploadAndInsert 内部会拦格式/数量
        void (async () => {
          for (const f of imageFiles) {
            await uploadAndInsert(f, range);
          }
        })();
        return;
      }

      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
    };

    // ── 保存光标（每次点击/键盘操作更新，不干扰 @ picker 状态） ────────────
    const handleMouseUp = () => {
      savedRangeRef.current = saveRange();
    };
    // NOTE: handleKeyUp 只保存光标，不关闭 picker。
    // @ picker 的关闭由以下四个地方负责：
    //   1. handleKeyDown (Escape)
    //   2. handleInput (输入了非 @ 字符)
    //   3. handleAtPickerSelect (选择后)
    //   4. 点击外部 mousedown 监听器
    const handleKeyUp = () => {
      savedRangeRef.current = saveRange();
    };

    // ── 删除 chip（事件委托） ─────────────────────────────────────────────────
    const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      const btn = target.closest('[data-delete-chip]') as HTMLElement | null;
      if (!btn) return;
      const chipId = btn.dataset.deleteChip;
      if (!chipId) return;
      const chip = editorRef.current?.querySelector(`[data-image-id="${chipId}"]`);
      chip?.remove();
      updateTextLen();
    };

    // ── 点击外部关闭 @ picker ─────────────────────────────────────────────────
    useEffect(() => {
      if (!atPickerOpen) return;
      const close = (e: MouseEvent) => {
        if (!(e.target as HTMLElement).closest('[data-at-picker]')) {
          setAtPickerOpen(false);
        }
      };
      document.addEventListener('mousedown', close);
      return () => document.removeEventListener('mousedown', close);
    }, [atPickerOpen]);

    // ── 可用图片池（排除上传中的） ───────────────────────────────────────────
    const readyPool = imagePool.filter((i) => !i.uploading);

    return (
      <div className="space-y-2">
        {/* 编辑区容器 */}
        <div className="relative">
          <div
            ref={editorRef}
            contentEditable={!disabled}
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-placeholder={placeholder}
            data-placeholder={placeholder}
            spellCheck={false}
            className={cn(
              'relative min-h-[160px] max-h-[300px] overflow-y-auto',
              'rounded-md border bg-background px-3 py-2 text-sm leading-relaxed',
              'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-0',
              'text-foreground whitespace-pre-wrap break-words',
              // placeholder via CSS
              'inline-editor',
              hasError && 'border-destructive focus:ring-destructive',
              !hasError && 'border-input',
              disabled && 'opacity-50 cursor-not-allowed'
            )}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
            onMouseUp={handleMouseUp}
            onPaste={handlePaste}
            onClick={handleEditorClick}
          />

          {/* 字数统计 */}
          <span className="absolute bottom-2 right-3 text-[11px] text-muted-foreground pointer-events-none select-none">
            {textLen} 字
          </span>

          {/* @ picker 浮层 */}
          {atPickerOpen && readyPool.length > 0 && (
            <div
              data-at-picker
              style={{ left: atPickerPos.x, top: atPickerPos.y }}
              className="absolute z-50 bg-popover border border-border rounded-lg shadow-lg p-2 w-[240px]"
            >
              <p className="text-xs text-muted-foreground mb-1.5 px-1">选择要引用的图片</p>
              <div className="grid grid-cols-3 gap-1.5 max-h-[140px] overflow-y-auto">
                {readyPool.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => handleAtPickerSelect(img)}
                    className="flex flex-col items-center gap-1 p-1 rounded hover:bg-accent transition-colors group"
                    title={img.name}
                  >
                    <div className="w-14 h-14 rounded overflow-hidden border border-border bg-muted">
                      <img
                        src={img.url}
                        alt={img.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span className="text-[10px] text-muted-foreground truncate w-full text-center">
                      {img.name.length > 8 ? img.name.slice(0, 7) + '…' : img.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 工具栏 */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 h-8 text-xs"
            onClick={handleInsertBtnClick}
            disabled={disabled || imagePool.filter((i) => !i.uploading).length >= maxImages}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            插入图片
          </Button>

          {imagePool.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {imagePool.map((img) => (
                <div
                  key={img.id}
                  className="flex items-center gap-1 bg-muted rounded px-2 py-1 text-xs text-muted-foreground max-w-[120px]"
                  title={img.name}
                >
                  {img.uploading ? (
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  ) : (
                    <Camera className="w-3 h-3 shrink-0 text-primary" />
                  )}
                  <span className="truncate">
                    {img.name.length > 10 ? img.name.slice(0, 9) + '…' : img.name}
                  </span>
                </div>
              ))}
            </div>
          )}

          {imagePool.length === 0 && (
            <p className="text-xs text-muted-foreground">
              输入 @ 可快速引用已上传图片
            </p>
          )}

          <span className="ml-auto text-xs text-muted-foreground shrink-0">
            {imagePool.filter((i) => !i.uploading).length}/{maxImages} 张
          </span>
        </div>

        {/* 隐藏的文件输入 */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileInputChange}
        />
      </div>
    );
  }
);

InlineImageInput.displayName = 'InlineImageInput';
export default InlineImageInput;
