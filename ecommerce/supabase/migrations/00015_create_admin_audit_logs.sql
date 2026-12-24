
-- 审计日志表
CREATE TABLE public.admin_audit_logs (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id  uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  action       text        NOT NULL,
  target_id    uuid,
  target_name  text,
  detail       jsonb       NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- 索引：按操作人、时间查询
CREATE INDEX idx_admin_audit_logs_operator ON public.admin_audit_logs(operator_id);
CREATE INDEX idx_admin_audit_logs_created  ON public.admin_audit_logs(created_at DESC);

-- RLS：仅 super_admin 可读；写入由 SECURITY DEFINER 函数完成，不需要直接 INSERT 权限
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_read_audit_logs()
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'super_admin'
  );
$$;

CREATE POLICY "super_admin_read_audit_logs"
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (can_read_audit_logs());
