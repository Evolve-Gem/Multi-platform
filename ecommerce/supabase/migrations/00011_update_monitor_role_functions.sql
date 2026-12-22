
-- 更新 is_admin_user：monitor 也能通过视频记录 SELECT/DELETE 策略
CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'monitor')
  );
$$;

-- 更新 profiles 辅助函数：monitor 也可读所有 profiles（仅需要 SELECT）
CREATE OR REPLACE FUNCTION public.can_read_all_profiles()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'monitor')
  );
$$;
