-- 独立服务：无登录即可读写视频/图片记录（本地与内网部署用）
-- 恢复与 00001 同类的 allow_all，覆盖后续按用户鉴权的策略

DROP POLICY IF EXISTS "select_video_records" ON public.video_records;
DROP POLICY IF EXISTS "insert_video_records" ON public.video_records;
DROP POLICY IF EXISTS "delete_video_records" ON public.video_records;
DROP POLICY IF EXISTS "allow_all_video_records" ON public.video_records;

CREATE POLICY "allow_all_video_records" ON public.video_records
  FOR ALL TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "select_image_records" ON public.image_records;
DROP POLICY IF EXISTS "insert_image_records" ON public.image_records;
DROP POLICY IF EXISTS "delete_image_records" ON public.image_records;
DROP POLICY IF EXISTS "admin_all_image_records" ON public.image_records;
DROP POLICY IF EXISTS "allow_all_image_records" ON public.image_records;

CREATE POLICY "allow_all_image_records" ON public.image_records
  FOR ALL TO anon, authenticated
  USING (true)
  WITH CHECK (true);
