
-- ── 枚举类型 ────────────────────────────────────────────────────────────────
CREATE TYPE public.user_role   AS ENUM ('user', 'admin');
CREATE TYPE public.user_status AS ENUM ('active', 'banned');

-- ── profiles 表 ─────────────────────────────────────────────────────────────
CREATE TABLE public.profiles (
  id              uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email           text,
  phone           text,
  feishu_openid   text,
  nickname        text,
  avatar          text,
  role            public.user_role   NOT NULL DEFAULT 'user',
  status          public.user_status NOT NULL DEFAULT 'active',
  daily_limit     integer NOT NULL DEFAULT 10,
  used_today      integer NOT NULL DEFAULT 0,
  last_reset_date date,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ── login_logs 表 ────────────────────────────────────────────────────────────
CREATE TABLE public.login_logs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  login_type text NOT NULL,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.login_logs ENABLE ROW LEVEL SECURITY;

-- ── usage_logs 表 ────────────────────────────────────────────────────────────
CREATE TABLE public.usage_logs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.usage_logs ENABLE ROW LEVEL SECURITY;

-- ── 触发器：新用户注册自动同步 profiles ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, phone, role)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.phone,
    'user'::public.user_role
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ── 安全辅助函数（防止 RLS 递归）────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_user_role(uid uuid)
RETURNS public.user_role
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = uid;
$$;

-- ── profiles RLS 策略 ────────────────────────────────────────────────────────
CREATE POLICY "admins_full_profiles" ON public.profiles
  FOR ALL TO authenticated
  USING (public.get_user_role(auth.uid()) = 'admin'::public.user_role);

CREATE POLICY "users_view_own_profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "users_update_own_profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (role IS NOT DISTINCT FROM public.get_user_role(auth.uid()));

-- ── login_logs RLS ───────────────────────────────────────────────────────────
CREATE POLICY "admins_full_login_logs" ON public.login_logs
  FOR ALL TO authenticated
  USING (public.get_user_role(auth.uid()) = 'admin'::public.user_role);

CREATE POLICY "users_view_own_login_logs" ON public.login_logs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- ── usage_logs RLS ───────────────────────────────────────────────────────────
CREATE POLICY "admins_full_usage_logs" ON public.usage_logs
  FOR ALL TO authenticated
  USING (public.get_user_role(auth.uid()) = 'admin'::public.user_role);

CREATE POLICY "users_insert_own_usage" ON public.usage_logs
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "users_view_own_usage" ON public.usage_logs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- ── 公共视图 ─────────────────────────────────────────────────────────────────
CREATE VIEW public.public_profiles AS
  SELECT id, nickname, avatar, role FROM public.profiles;
