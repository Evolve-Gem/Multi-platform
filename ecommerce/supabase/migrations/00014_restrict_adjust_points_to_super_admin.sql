
-- 仅 super_admin 可调用积分调整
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
  v_balance_after integer;
  v_tx_id         uuid;
BEGIN
  -- 仅 super_admin 有权限
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();
  IF v_caller_role <> 'super_admin' THEN
    RETURN jsonb_build_object('success', false, 'error', '仅超级管理员可操作积分');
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
