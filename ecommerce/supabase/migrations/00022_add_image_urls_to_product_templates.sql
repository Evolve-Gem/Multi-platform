-- 为 product_templates 添加多图片存储字段
ALTER TABLE public.product_templates ADD COLUMN IF NOT EXISTS image_urls jsonb DEFAULT '[]'::jsonb;

-- 更新现有记录：将单张图片转为数组
UPDATE public.product_templates
SET image_urls = CASE
  WHEN image_storage_url IS NOT NULL AND image_storage_url <> ''
  THEN jsonb_build_array(image_storage_url)
  WHEN image_url IS NOT NULL AND image_url <> ''
  THEN jsonb_build_array(image_url)
  ELSE '[]'::jsonb
END
WHERE image_urls = '[]'::jsonb AND (image_storage_url IS NOT NULL OR image_url IS NOT NULL);