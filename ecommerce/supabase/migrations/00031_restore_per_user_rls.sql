-- 恢复按人隔离：撤销 00029 的 allow_all，普通用户只能读写自己的记录
-- admin / monitor / super_admin 仍可通过 is_admin_user() 看全部

DROP POLICY IF EXISTS "allow_all_video_records" ON public.video_records;
DROP POLICY IF EXISTS "select_video_records" ON public.video_records;
DROP POLICY IF EXISTS "insert_video_records" ON public.video_records;
DROP POLICY IF EXISTS "delete_video_records" ON public.video_records;

CREATE POLICY "select_video_records" ON public.video_records
  FOR SELECT
  TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

CREATE POLICY "insert_video_records" ON public.video_records
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());

CREATE POLICY "delete_video_records" ON public.video_records
  FOR DELETE
  TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

DROP POLICY IF EXISTS "allow_all_image_records" ON public.image_records;
DROP POLICY IF EXISTS "select_image_records" ON public.image_records;
DROP POLICY IF EXISTS "insert_image_records" ON public.image_records;
DROP POLICY IF EXISTS "delete_image_records" ON public.image_records;
DROP POLICY IF EXISTS "admin_all_image_records" ON public.image_records;

CREATE POLICY "select_image_records" ON public.image_records
  FOR SELECT
  TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

CREATE POLICY "insert_image_records" ON public.image_records
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());

CREATE POLICY "delete_image_records" ON public.image_records
  FOR DELETE
  TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());
