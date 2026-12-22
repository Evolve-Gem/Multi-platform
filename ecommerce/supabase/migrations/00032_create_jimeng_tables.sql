-- 即梦 P1：会话 / 消息 / 出片任务（本地联调；生产未开即梦路由）
-- 状态机：pending_approval → queued → running → completed|failed|cancelled
-- 生成必须先 pending_approval，用户批准后才入队，Worker 只跑 queued

CREATE TABLE IF NOT EXISTS public.jimeng_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  skill             text NOT NULL DEFAULT 'drama' CHECK (skill IN ('canvas', 'drama')),
  title             text NOT NULL DEFAULT '即梦会话',
  canvas_project_id text,
  canvas_web_url    text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS jimeng_sessions_user_id_idx
  ON public.jimeng_sessions (user_id, updated_at DESC);

CREATE TRIGGER jimeng_sessions_updated_at
  BEFORE UPDATE ON public.jimeng_sessions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE IF NOT EXISTS public.jimeng_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES public.jimeng_sessions(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content     text NOT NULL,
  job_id      uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS jimeng_messages_session_id_idx
  ON public.jimeng_messages (session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.jimeng_jobs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      uuid NOT NULL REFERENCES public.jimeng_sessions(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status          text NOT NULL DEFAULT 'pending_approval'
                  CHECK (status IN (
                    'pending_approval', 'queued', 'running',
                    'completed', 'failed', 'cancelled'
                  )),
  skill           text NOT NULL CHECK (skill IN ('canvas', 'drama')),
  intent          text NOT NULL DEFAULT 't2i',
  prompt          text NOT NULL,
  cli_tool        text NOT NULL DEFAULT 'dreamina-canvas'
                  CHECK (cli_tool IN ('dreamina-canvas', 'jimeng-novel')),
  credit_ceiling  integer,
  credit_quote    jsonb,
  project_id      text,
  web_url         text,
  submit_id       text,
  result_json     jsonb,
  error_message   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS jimeng_jobs_user_status_idx
  ON public.jimeng_jobs (user_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS jimeng_jobs_queued_idx
  ON public.jimeng_jobs (status, created_at ASC)
  WHERE status = 'queued';

CREATE TRIGGER jimeng_jobs_updated_at
  BEFORE UPDATE ON public.jimeng_jobs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- 消息可挂任务（延后加 FK，避免建表顺序问题）
ALTER TABLE public.jimeng_messages
  DROP CONSTRAINT IF EXISTS jimeng_messages_job_id_fkey;
ALTER TABLE public.jimeng_messages
  ADD CONSTRAINT jimeng_messages_job_id_fkey
  FOREIGN KEY (job_id) REFERENCES public.jimeng_jobs(id) ON DELETE SET NULL;

ALTER TABLE public.jimeng_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jimeng_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jimeng_jobs ENABLE ROW LEVEL SECURITY;

-- 与 00031 一致：按人隔离；无 UPDATE 策略（状态由 service role / Worker 写）
DROP POLICY IF EXISTS "select_jimeng_sessions" ON public.jimeng_sessions;
DROP POLICY IF EXISTS "insert_jimeng_sessions" ON public.jimeng_sessions;
DROP POLICY IF EXISTS "delete_jimeng_sessions" ON public.jimeng_sessions;

CREATE POLICY "select_jimeng_sessions" ON public.jimeng_sessions
  FOR SELECT TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

CREATE POLICY "insert_jimeng_sessions" ON public.jimeng_sessions
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());

CREATE POLICY "delete_jimeng_sessions" ON public.jimeng_sessions
  FOR DELETE TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

DROP POLICY IF EXISTS "select_jimeng_messages" ON public.jimeng_messages;
DROP POLICY IF EXISTS "insert_jimeng_messages" ON public.jimeng_messages;
DROP POLICY IF EXISTS "delete_jimeng_messages" ON public.jimeng_messages;

CREATE POLICY "select_jimeng_messages" ON public.jimeng_messages
  FOR SELECT TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

CREATE POLICY "insert_jimeng_messages" ON public.jimeng_messages
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());

CREATE POLICY "delete_jimeng_messages" ON public.jimeng_messages
  FOR DELETE TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

DROP POLICY IF EXISTS "select_jimeng_jobs" ON public.jimeng_jobs;
DROP POLICY IF EXISTS "insert_jimeng_jobs" ON public.jimeng_jobs;
DROP POLICY IF EXISTS "delete_jimeng_jobs" ON public.jimeng_jobs;

CREATE POLICY "select_jimeng_jobs" ON public.jimeng_jobs
  FOR SELECT TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

CREATE POLICY "insert_jimeng_jobs" ON public.jimeng_jobs
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());

CREATE POLICY "delete_jimeng_jobs" ON public.jimeng_jobs
  FOR DELETE TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

ALTER PUBLICATION supabase_realtime ADD TABLE public.jimeng_sessions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.jimeng_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.jimeng_jobs;
