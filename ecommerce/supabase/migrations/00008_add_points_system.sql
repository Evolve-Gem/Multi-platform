
-- ── 1. 给 profiles 添加积分字段 ───────────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN points integer NOT NULL DEFAULT 300,
  ADD COLUMN total_recharged integer NOT NULL DEFAULT 0,
  ADD COLUMN total_consumed integer NOT NULL DEFAULT 0;

-- ── 2. 积分流水类型 ──────────────────────────────────────────────────────────
CREATE TYPE public.point_tx_type AS ENUM (
  'consume', 'recharge', 'gift', 'admin_adjust', 'check_in', 'refund'
);

-- ── 3. 积分流水表 ────────────────────────────────────────────────────────────
CREATE TABLE public.point_transactions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type          public.point_tx_type NOT NULL,
  amount        integer NOT NULL,
  balance_after integer NOT NULL,
  description   text NOT NULL DEFAULT '',
  related_id    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.point_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "用户查看自己的流水" ON public.point_transactions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- 管理员可读所有流水（通过 service role key 的 Edge Function 写入，无需 insert policy）
CREATE POLICY "管理员查看所有流水" ON public.point_transactions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- ── 4. 充值订单状态 ──────────────────────────────────────────────────────────
CREATE TYPE public.recharge_status AS ENUM (
  'pending', 'paid', 'failed', 'refunded'
);

-- ── 5. 充值订单表 ────────────────────────────────────────────────────────────
CREATE TABLE public.recharge_orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no         text UNIQUE NOT NULL,
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  package_name     text NOT NULL,
  points           integer NOT NULL,
  amount           integer NOT NULL,  -- 单位：分
  status           public.recharge_status NOT NULL DEFAULT 'pending',
  payment_method   text NOT NULL DEFAULT 'wechat',
  wechat_pay_url   text,
  transaction_id   text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  paid_at          timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.recharge_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "用户查看自己的订单" ON public.recharge_orders
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "管理员查看所有订单" ON public.recharge_orders
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- ── 6. 签到记录表 ────────────────────────────────────────────────────────────
CREATE TABLE public.check_in_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  check_in_date date NOT NULL,
  points_earned integer NOT NULL DEFAULT 50,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, check_in_date)
);
ALTER TABLE public.check_in_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "用户查看自己的签到" ON public.check_in_records
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- ── 7. 给已有用户补充新用户注册赠送积分的流水记录 ──────────────────────────
INSERT INTO public.point_transactions (user_id, type, amount, balance_after, description)
SELECT id, 'gift'::public.point_tx_type, 300, 300, '新用户注册赠送'
FROM public.profiles
WHERE created_at IS NOT NULL;

-- ── 8. profiles 触发器：新用户注册自动赠送300积分并写流水 ──────────────────
CREATE OR REPLACE FUNCTION public.on_new_user_gift_points()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  -- 在同一事务中写入流水
  INSERT INTO public.point_transactions (user_id, type, amount, balance_after, description)
  VALUES (NEW.id, 'gift'::public.point_tx_type, 300, 300, '新用户注册赠送');
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_new_user_gift_points
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.on_new_user_gift_points();

-- ── 9. 原子积分操作 RPC（Edge Function 调用） ─────────────────────────────
CREATE OR REPLACE FUNCTION public.deduct_points(
  p_user_id     uuid,
  p_amount      integer,
  p_type        public.point_tx_type,
  p_description text,
  p_related_id  text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_balance_after integer;
  v_tx_id         uuid;
BEGIN
  IF p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', '扣除数量必须大于0');
  END IF;
  -- 原子扣除（仅当余额足够时成功）
  UPDATE public.profiles
  SET points          = points - p_amount,
      total_consumed  = total_consumed + p_amount,
      updated_at      = now()
  WHERE id = p_user_id
    AND points >= p_amount
  RETURNING points INTO v_balance_after;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', '积分不足');
  END IF;

  INSERT INTO public.point_transactions (user_id, type, amount, balance_after, description, related_id)
  VALUES (p_user_id, p_type, -p_amount, v_balance_after, p_description, p_related_id)
  RETURNING id INTO v_tx_id;

  RETURN jsonb_build_object('success', true, 'tx_id', v_tx_id, 'balance_after', v_balance_after);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_points(
  p_user_id     uuid,
  p_amount      integer,
  p_type        public.point_tx_type,
  p_description text,
  p_related_id  text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_balance_after integer;
  v_tx_id         uuid;
BEGIN
  IF p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', '增加数量必须大于0');
  END IF;

  UPDATE public.profiles
  SET points         = points + p_amount,
      total_recharged = CASE WHEN p_type = 'recharge' THEN total_recharged + p_amount ELSE total_recharged END,
      updated_at     = now()
  WHERE id = p_user_id
  RETURNING points INTO v_balance_after;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', '用户不存在');
  END IF;

  INSERT INTO public.point_transactions (user_id, type, amount, balance_after, description, related_id)
  VALUES (p_user_id, p_type, p_amount, v_balance_after, p_description, p_related_id)
  RETURNING id INTO v_tx_id;

  RETURN jsonb_build_object('success', true, 'tx_id', v_tx_id, 'balance_after', v_balance_after);
END;
$$;

-- admin_adjust 支持正负数
CREATE OR REPLACE FUNCTION public.admin_adjust_points(
  p_user_id     uuid,
  p_amount      integer,   -- 正数增加，负数减少
  p_description text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_balance_after integer;
  v_tx_id         uuid;
BEGIN
  IF p_amount = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', '调整数量不能为0');
  END IF;

  IF p_amount < 0 THEN
    -- 扣减需检查余额
    UPDATE public.profiles
    SET points      = points + p_amount,  -- p_amount 为负
        total_consumed = total_consumed + (-p_amount),
        updated_at  = now()
    WHERE id = p_user_id
      AND points + p_amount >= 0
    RETURNING points INTO v_balance_after;
  ELSE
    UPDATE public.profiles
    SET points     = points + p_amount,
        updated_at = now()
    WHERE id = p_user_id
    RETURNING points INTO v_balance_after;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', CASE WHEN p_amount < 0 THEN '积分不足' ELSE '用户不存在' END);
  END IF;

  INSERT INTO public.point_transactions (user_id, type, amount, balance_after, description)
  VALUES (p_user_id, 'admin_adjust'::public.point_tx_type, p_amount, v_balance_after, p_description)
  RETURNING id INTO v_tx_id;

  RETURN jsonb_build_object('success', true, 'tx_id', v_tx_id, 'balance_after', v_balance_after);
END;
$$;

-- ── 10. 统计视图（管理员）──────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.admin_stats AS
SELECT
  (SELECT COUNT(*) FROM public.profiles)                                          AS total_users,
  (SELECT COUNT(*) FROM public.profiles WHERE created_at::date = CURRENT_DATE)   AS today_new_users,
  (SELECT COALESCE(SUM(-amount), 0) FROM public.point_transactions WHERE type = 'consume') AS total_consumed,
  (SELECT COALESCE(SUM(amount), 0)  FROM public.point_transactions WHERE type = 'recharge') AS total_recharged_points,
  (SELECT COALESCE(SUM(amount), 0)  FROM public.recharge_orders WHERE status = 'paid')     AS total_paid_amount,
  (SELECT COALESCE(SUM(-amount), 0) FROM public.point_transactions
   WHERE type = 'consume' AND created_at::date = CURRENT_DATE)                    AS today_consumed;
