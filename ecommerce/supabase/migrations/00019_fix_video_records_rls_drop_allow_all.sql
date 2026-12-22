-- 删除允许 anon 无限制访问的遗留策略
DROP POLICY "allow_all_video_records" ON video_records;
