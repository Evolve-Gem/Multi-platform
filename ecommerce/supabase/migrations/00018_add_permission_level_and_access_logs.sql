
-- 1. 添加 permission_level 字段
ALTER TABLE profiles ADD COLUMN permission_level VARCHAR(20) NOT NULL DEFAULT 'user';

-- 2. 同步现有数据：根据 role 回填 permission_level
UPDATE profiles SET permission_level = CASE
  WHEN role IN ('admin', 'super_admin') THEN 'admin'
  WHEN role = 'monitor' THEN 'monitor'
  ELSE 'user'
END;

-- 3. 特定手机号设置为 admin
UPDATE profiles SET permission_level = 'admin' WHERE phone IN ('+8618921994556', '18921994556', '8618921994556');

-- 4. 同步触发器：role 变更时自动更新 permission_level
CREATE OR REPLACE FUNCTION sync_permission_level()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  NEW.permission_level := CASE
    WHEN NEW.role IN ('admin', 'super_admin') THEN 'admin'
    WHEN NEW.role = 'monitor' THEN 'monitor'
    ELSE 'user'
  END;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_permission_level
BEFORE INSERT OR UPDATE OF role ON profiles
FOR EACH ROW EXECUTE FUNCTION sync_permission_level();

-- 5. 创建访问日志表
CREATE TABLE access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action VARCHAR(50) NOT NULL,
  resource_type VARCHAR(50) NOT NULL,
  resource_id UUID,
  ip_address VARCHAR(50),
  user_agent TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. 索引
CREATE INDEX idx_access_logs_user_id ON access_logs(user_id);
CREATE INDEX idx_access_logs_created_at ON access_logs(created_at);
CREATE INDEX idx_access_logs_action ON access_logs(action);

-- 7. RLS
ALTER TABLE access_logs ENABLE ROW LEVEL SECURITY;

-- 帮助函数：判断当前用户是否为管理员
CREATE OR REPLACE FUNCTION can_admin_read_access_logs()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  );
$$;

-- 管理员可读取所有日志
CREATE POLICY "access_logs_admin_read" ON access_logs
FOR SELECT TO authenticated
USING (can_admin_read_access_logs());

-- 认证用户可插入自己的日志
CREATE POLICY "access_logs_self_insert" ON access_logs
FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());
