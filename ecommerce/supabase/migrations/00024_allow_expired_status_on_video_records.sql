-- 修改 video_records_status_check 约束，允许 'expired' 状态
ALTER TABLE public.video_records DROP CONSTRAINT IF EXISTS video_records_status_check;
ALTER TABLE public.video_records ADD CONSTRAINT video_records_status_check 
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'expired'));