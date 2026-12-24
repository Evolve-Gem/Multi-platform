-- poll-video-tasks / 过期清理依赖 bucket: video-outputs（此前仅有 videos，未建此桶）
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'video-outputs',
  'video-outputs',
  true,
  209715200,
  ARRAY['video/mp4', 'video/webm', 'video/quicktime']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "allow_public_read_video_outputs" ON storage.objects;
CREATE POLICY "allow_public_read_video_outputs" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'video-outputs');

DROP POLICY IF EXISTS "allow_service_upload_video_outputs" ON storage.objects;
CREATE POLICY "allow_service_upload_video_outputs" ON storage.objects
  FOR INSERT TO authenticated, anon, service_role
  WITH CHECK (bucket_id = 'video-outputs');

DROP POLICY IF EXISTS "allow_service_update_video_outputs" ON storage.objects;
CREATE POLICY "allow_service_update_video_outputs" ON storage.objects
  FOR UPDATE TO authenticated, anon, service_role
  USING (bucket_id = 'video-outputs')
  WITH CHECK (bucket_id = 'video-outputs');
