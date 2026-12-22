
-- 第一步：仅扩展枚举，需要在单独事务中提交
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'super_admin';
