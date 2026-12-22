
-- 月度视频生成统计 RPC（仅 super_admin / admin 可调用）
CREATE OR REPLACE FUNCTION public.get_monthly_video_stats(p_year int, p_month int)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
AS $$
DECLARE
  v_role          public.user_role;
  v_start         timestamptz;
  v_end           timestamptz;
  v_days          int;
  v_total         int;
  v_avg_per_day   numeric;
  v_per_user      jsonb;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('admin', 'super_admin') THEN
    RETURN jsonb_build_object('error', '权限不足');
  END IF;

  v_start := make_timestamptz(p_year, p_month, 1, 0, 0, 0, 'UTC');
  v_end   := v_start + interval '1 month';
  v_days  := EXTRACT(DAY FROM (v_end - v_start))::int;

  -- 只统计已完成的视频
  SELECT COUNT(*) INTO v_total
  FROM public.video_records
  WHERE created_at >= v_start AND created_at < v_end AND status = 'completed';

  v_avg_per_day := ROUND(v_total::numeric / v_days, 2);

  -- 每人生成数量及人均每天
  SELECT jsonb_agg(
    jsonb_build_object(
      'user_id',           u.user_id,
      'nickname',          p.nickname,
      'phone',             p.phone,
      'email',             p.email,
      'total',             u.total,
      'avg_per_day',       ROUND(u.total::numeric / v_days, 2)
    ) ORDER BY u.total DESC
  ) INTO v_per_user
  FROM (
    SELECT user_id, COUNT(*) AS total
    FROM public.video_records
    WHERE created_at >= v_start AND created_at < v_end AND status = 'completed'
    GROUP BY user_id
  ) u
  LEFT JOIN public.profiles p ON p.id = u.user_id;

  RETURN jsonb_build_object(
    'year',          p_year,
    'month',         p_month,
    'days',          v_days,
    'total',         v_total,
    'avg_per_day',   v_avg_per_day,
    'per_user',      COALESCE(v_per_user, '[]'::jsonb)
  );
END;
$$;
