
INSERT INTO storage.buckets (id, name, public)
VALUES ('generated-audio', 'generated-audio', true);

CREATE POLICY "public_read_generated_audio"
ON storage.objects FOR SELECT
TO public
USING (bucket_id = 'generated-audio');

CREATE POLICY "public_upload_generated_audio"
ON storage.objects FOR INSERT
TO public
WITH CHECK (bucket_id = 'generated-audio');
