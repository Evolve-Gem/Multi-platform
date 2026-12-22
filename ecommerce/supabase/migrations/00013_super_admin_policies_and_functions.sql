
-- 1. 更新 is_admin_user：super_admin 也算
CREATE OR REPLACE FUNCTION public.is_admin_user()
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
      AND role IN ('admin', 'monitor', 'super_admin')
  );
$$;

-- 2. 仅超级管理员
CREATE OR REPLACE FUNCTION public.is_super_admin()
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'super_admin'
  );
$$;

-- 3. 目标用户角色权重（用于 UPDATE 策略）
CREATE OR REPLACE FUNCTION public.target_user_role_weight(p_id uuid)
  RETURNS integer
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
  SELECT CASE role
    WHEN 'super_admin' THEN 3
    WHEN 'admin'       THEN 2
    WHEN 'monitor'     THEN 1
    ELSE 0
  END
  FROM profiles WHERE id = p_id;
$$;

-- 4. 删除旧的 profiles 完整策略
DROP POLICY IF EXISTS "admins_full_profiles" ON public.profiles;

-- 5. super_admin 全局访问（不能操作其他 super_admin）
CREATE POLICY "super_admins_full_profiles" ON public.profiles
  FOR ALL
  TO authenticated
  USING (
    is_super_admin()
    AND (
      target_user_role_weight(id) < 3
      OR id = auth.uid()
    )
  );

-- 6. admin 管理权重 < 2 的用户（user/monitor），无法碰 admin/super_admin
CREATE POLICY "admins_manage_lower_profiles" ON public.profiles
  FOR ALL
  TO authenticated
  USING (
    get_user_role(auth.uid()) = 'admin'
    AND target_user_role_weight(id) < 2
  );

-- 7. admin/monitor 可以 SELECT 所有用户（查看不操作）
CREATE POLICY "admins_view_all_profiles" ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('admin', 'monitor')
  );

-- 8. login_logs / usage_logs 兼容 super_admin
DROP POLICY IF EXISTS "admins_full_login_logs" ON public.login_logs;
CREATE POLICY "admins_full_login_logs" ON public.login_logs
  FOR ALL
  TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('admin', 'super_admin')
  );

DROP POLICY IF EXISTS "admins_full_usage_logs" ON public.usage_logs;
CREATE POLICY "admins_full_usage_logs" ON public.usage_logs
  FOR ALL
  TO authenticated
  USING (
    get_user_role(auth.uid()) IN ('admin', 'super_admin')
  );

-- 9. point_transactions：admin/super_admin/monitor 查看所有
DROP POLICY IF EXISTS "管理员查看所有流水" ON public.point_transactions;
CREATE POLICY "管理员查看所有流水" ON public.point_transactions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'super_admin', 'monitor')
    )
    OR user_id = auth.uid()
  );

-- 10. recharge_orders：admin/super_admin/monitor 查看所有
DROP POLICY IF EXISTS "管理员查看所有订单" ON public.recharge_orders;
CREATE POLICY "管理员查看所有订单" ON public.recharge_orders
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'super_admin', 'monitor')
    )
    OR user_id = auth.uid()
  );

-- 11. video_records 兼容 super_admin（is_admin_user 已更新）
DROP POLICY IF EXISTS "select_video_records" ON public.video_records;
CREATE POLICY "select_video_records" ON public.video_records
  FOR SELECT
  TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

DROP POLICY IF EXISTS "delete_video_records" ON public.video_records;
CREATE POLICY "delete_video_records" ON public.video_records
  FOR DELETE
  TO authenticated
  USING (is_admin_user() OR user_id = auth.uid());

-- 12. admin_adjust_points：加入角色权限校验
CREATE OR REPLACE FUNCTION public.admin_adjust_points(
  p_user_id uuid,
  p_amount integer,
  p_description text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
AS $$
DECLARE
  v_caller_role   public.user_role;
  v_target_weight integer;
  v_balance_after integer;
  v_tx_id         uuid;
BEGIN
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();
  IF v_caller_role NOT IN ('admin', 'super_admin') THEN
    RETURN jsonb_build_object('success', false, 'error', '权限不足');
  END IF;

  -- admin 不能调整 admin/super_admin 积分
  IF v_caller_role = 'admin' THEN
    SELECT CASE role
      WHEN 'super_admin' THEN 3
      WHEN 'admin'       THEN 2
      ELSE 0
    END INTO v_target_weight
    FROM public.profiles WHERE id = p_user_id;
    IF v_target_weight >= 2 THEN
      RETURN jsonb_build_object('success', false, 'error', '不能调整管理员积分');
    END IF;
  END IF;

  IF p_amount = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', '调整数量不能为0');
  END IF;

  IF p_amount < 0 THEN
    UPDATE public.profiles
    SET points         = points + p_amount,
        total_consumed = total_consumed + (-p_amount),
        updated_at     = now()
    WHERE id = p_user_id AND points + p_amount >= 0
    RETURNING points INTO v_balance_after;
  ELSE
    UPDATE public.profiles
    SET points     = points + p_amount,
        updated_at = now()
    WHERE id = p_user_id
    RETURNING points INTO v_balance_after;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', CASE WHEN p_amount < 0 THEN '积分不足' ELSE '用户不存在' END
    );
  END IF;

  INSERT INTO public.point_transactions (user_id, type, amount, balance_after, description)
  VALUES (p_user_id, 'admin_adjust'::public.point_tx_type, p_amount, v_balance_after, p_description)
  RETURNING id INTO v_tx_id;

  RETURN jsonb_build_object('success', true, 'tx_id', v_tx_id, 'balance_after', v_balance_after);
END;
$$;
