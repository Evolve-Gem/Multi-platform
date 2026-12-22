
-- 创建视频记录表
CREATE TABLE video_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_name text NOT NULL,
  product_images text[] DEFAULT '{}',
  video_type text NOT NULL CHECK (video_type IN ('oral', 'showcase')),
  duration integer NOT NULL,
  aspect_ratio text NOT NULL DEFAULT '9:16',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  video_url text,
  thumbnail_url text,
  config jsonb DEFAULT '{}',
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 更新时间戳触发器
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER video_records_updated_at
  BEFORE UPDATE ON video_records
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- 开启RLS
ALTER TABLE video_records ENABLE ROW LEVEL SECURITY;

-- 无需登录，允许所有操作
CREATE POLICY "allow_all_video_records" ON video_records
  FOR ALL TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- 添加到realtime
ALTER PUBLICATION supabase_realtime ADD TABLE video_records;

-- 创建product-images存储桶
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
);

-- 存储桶公开访问策略
CREATE POLICY "allow_public_read_product_images" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'product-images');

CREATE POLICY "allow_public_upload_product_images" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'product-images');

CREATE POLICY "allow_public_delete_product_images" ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'product-images');
