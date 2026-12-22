-- 更新清理存储过程，默认保留 15 天视频
CREATE OR REPLACE FUNCTION clean_expired_and_orphan_videos(retention_days integer DEFAULT 15)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_expired_records_count integer := 0;
    v_deleted_objects_count integer := 0;
    v_freed_bytes bigint := 0;
    v_orphan_count integer := 0;
    v_expired_files_count integer := 0;
    v_interval interval;
BEGIN
    v_interval := (retention_days || ' days')::interval;

    -- 允许在当前事务中对 storage.objects 进行直接删除
    PERFORM set_config('storage.allow_delete_query', 'true', true);

    -- 1. 更新超过保留天数且为 completed 状态的视频记录为 expired
    UPDATE public.video_records
    SET status = 'expired',
        updated_at = NOW()
    WHERE created_at < NOW() - v_interval
      AND status = 'completed';
    GET DIAGNOSTICS v_expired_records_count = ROW_COUNT;

    -- 2. 统计并删除超过保留天数的 video-outputs 存储对象，以及无对应有效记录的孤立视频文件
    WITH target_objects AS (
        SELECT id, COALESCE((metadata->>'size')::bigint, 0) AS obj_size,
               CASE WHEN created_at < NOW() - v_interval THEN 1 ELSE 0 END AS is_old
        FROM storage.objects o
        WHERE o.bucket_id = 'video-outputs'
          AND (
              -- 条件 A: 创建时间超过保留天数
              o.created_at < NOW() - v_interval
              -- 条件 B: 孤立文件（在 video_records 中不存在引用，或者引用的记录状态不是 completed）
              OR NOT EXISTS (
                  SELECT 1 
                  FROM public.video_records r
                  WHERE r.status = 'completed'
                    AND r.video_url IS NOT NULL
                    AND (r.video_url LIKE '%' || o.name OR o.name LIKE '%' || SPLIT_PART(r.video_url, '/', -1))
              )
          )
    ),
    deleted AS (
        DELETE FROM storage.objects
        WHERE id IN (SELECT id FROM target_objects)
        RETURNING id, COALESCE((metadata->>'size')::bigint, 0) AS deleted_size,
                  CASE WHEN created_at < NOW() - v_interval THEN 1 ELSE 0 END AS is_old
    )
    SELECT 
        COUNT(*),
        COALESCE(SUM(deleted_size), 0),
        COUNT(*) FILTER (WHERE is_old = 1),
        COUNT(*) FILTER (WHERE is_old = 0)
    INTO v_deleted_objects_count, v_freed_bytes, v_expired_files_count, v_orphan_count
    FROM deleted;

    RETURN jsonb_build_object(
        'success', true,
        'retention_days', retention_days,
        'expired_records_updated', v_expired_records_count,
        'total_objects_deleted', v_deleted_objects_count,
        'expired_objects_deleted', v_expired_files_count,
        'orphan_objects_deleted', v_orphan_count,
        'freed_mb', ROUND(v_freed_bytes / 1024.0 / 1024.0, 2),
        'freed_gb', ROUND(v_freed_bytes / 1024.0 / 1024.0 / 1024.0, 3)
    );
END;
$$;