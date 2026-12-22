
-- image_records 表：存储图片生成记录
CREATE TABLE IF NOT EXISTS public.image_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  mode          text NOT NULL CHECK (mode IN ('text2img', 'img2img')),
  prompt        text NOT NULL,
  ref_image_url text,
  image_url     text,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  points_cost   integer NOT NULL DEFAULT 0,
  error_message text,
  size          text NOT NULL DEFAULT '1024x1024',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER image_records_updated_at
  BEFORE UPDATE ON public.image_records
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.image_records ENABLE ROW LEVEL SECURITY;

-- 普通用户只能查/删自己的记录
CREATE POLICY "select_image_records" ON public.image_records
  FOR SELECT TO authenticated, anon
  USING (user_id = auth.uid() OR user_id IS NULL);

CREATE POLICY "insert_image_records" ON public.image_records
  FOR INSERT TO authenticated, anon
  WITH CHECK (true);

CREATE POLICY "delete_image_records" ON public.image_records
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- 管理员可查所有
CREATE POLICY "admin_all_image_records" ON public.image_records
  FOR ALL TO authenticated
  USING (public.is_admin_user());

-- 创建 image-outputs 存储桶（公开）
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('image-outputs', 'image-outputs', true, 20971520,
        ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = true;

CREATE POLICY "allow_public_read_image_outputs" ON storage.objects
  FOR SELECT TO public USING (bucket_id = 'image-outputs');

CREATE POLICY "allow_service_upload_image_outputs" ON storage.objects
  FOR INSERT TO authenticated, anon WITH CHECK (bucket_id = 'image-outputs');
