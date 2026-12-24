CREATE POLICY "allow_public_read_video_uploads" ON storage.objects FOR SELECT TO public USING (bucket_id = 'video-uploads');
CREATE POLICY "allow_public_insert_video_uploads" ON storage.objects FOR INSERT TO public WITH CHECK (bucket_id = 'video-uploads');
CREATE POLICY "allow_public_delete_video_uploads" ON storage.objects FOR DELETE TO public USING (bucket_id = 'video-uploads');