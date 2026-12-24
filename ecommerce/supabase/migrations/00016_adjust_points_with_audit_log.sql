
-- 重建 admin_adjust_points，在成功后写入审计日志
CREATE OR REPLACE FUNCTION public.admin_adjust_points(
  p_user_id     uuid,
  p_amount      integer,
  p_description text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
AS $$
DECLARE
  v_caller_role   public.user_role;
  v_caller_id     uuid := auth.uid();
  v_balance_after integer;
  v_tx_id         uuid;
  v_target_name   text;
BEGIN
  -- 仅 super_admin
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
  IF v_caller_role <> 'super_admin' THEN
    RETURN jsonb_build_object('success', false, 'error', '仅超级管理员可操作积分');
  END IF;

  IF p_amount = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', '调整数量不能为0');
  END IF;

  -- 取目标用户昵称
  SELECT COALESCE(nickname, phone, email, id::text) INTO v_target_name
  FROM public.profiles WHERE id = p_user_id;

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

  -- 写积分流水
  INSERT INTO public.point_transactions (user_id, type, amount, balance_after, description)
  VALUES (p_user_id, 'admin_adjust'::public.point_tx_type, p_amount, v_balance_after, p_description)
  RETURNING id INTO v_tx_id;

  -- 写审计日志
  INSERT INTO public.admin_audit_logs (operator_id, action, target_id, target_name, detail)
  VALUES (
    v_caller_id,
    'adjust_points',
    p_user_id,
    v_target_name,
    jsonb_build_object(
      'amount',        p_amount,
      'balance_after', v_balance_after,
      'description',   p_description,
      'tx_id',         v_tx_id
    )
  );

  RETURN jsonb_build_object('success', true, 'tx_id', v_tx_id, 'balance_after', v_balance_after);
END;
$$;
