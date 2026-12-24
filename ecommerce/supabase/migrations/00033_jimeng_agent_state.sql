-- Agent 跑双 Skill：会话阶段与 agent 状态；任务支持积分闸暂停

ALTER TABLE public.jimeng_sessions
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS workspace_dir text,
  ADD COLUMN IF NOT EXISTS agent_state jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.jimeng_sessions.stage IS 'Skill 当前阶段，如 cp1/cp2/s5/s9/idle/done';
COMMENT ON COLUMN public.jimeng_sessions.agent_state IS 'Agent 可恢复状态（不含 token）';

-- 允许任务在跑的过程中回到 pending_approval（Skill 积分闸）
ALTER TABLE public.jimeng_jobs
  DROP CONSTRAINT IF EXISTS jimeng_jobs_status_check;

ALTER TABLE public.jimeng_jobs
  ADD CONSTRAINT jimeng_jobs_status_check
  CHECK (status IN (
    'pending_approval', 'queued', 'running',
    'completed', 'failed', 'cancelled', 'waiting_user'
  ));

ALTER TABLE public.jimeng_jobs
  ADD COLUMN IF NOT EXISTS resume_token text;

CREATE INDEX IF NOT EXISTS jimeng_jobs_session_status_idx
  ON public.jimeng_jobs (session_id, status, created_at DESC);
