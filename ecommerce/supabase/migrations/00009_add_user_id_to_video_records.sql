-- 1. 添加 user_id 列（新记录自动填充当前用户）
ALTER TABLE video_records
  ADD COLUMN user_id uuid REFERENCES profiles(id) ON DELETE SET NULL DEFAULT auth.uid();

-- 2. 为已有记录补充索引
CREATE INDEX idx_video_records_user_id ON video_records(user_id);

-- 3. 开启 RLS
ALTER TABLE video_records ENABLE ROW LEVEL SECURITY;

-- 4. 辅助函数：判断是否为管理员
CREATE OR REPLACE FUNCTION is_admin_user()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- 5. SELECT 策略：管理员看全部，普通用户只看自己的
CREATE POLICY "select_video_records" ON video_records
FOR SELECT
USING (
  is_admin_user() OR user_id = auth.uid()
);

-- 6. INSERT 策略：已登录用户可插入（user_id 由 DEFAULT auth.uid() 自动填充）
CREATE POLICY "insert_video_records" ON video_records
FOR INSERT
WITH CHECK (
  auth.uid() IS NOT NULL AND user_id = auth.uid()
);

-- 7. UPDATE 策略：Edge Function（service role 绕过 RLS）负责更新状态，普通用户不需要
-- 8. DELETE 策略：只能删除自己的记录
CREATE POLICY "delete_video_records" ON video_records
FOR DELETE
USING (
  is_admin_user() OR user_id = auth.uid()
);