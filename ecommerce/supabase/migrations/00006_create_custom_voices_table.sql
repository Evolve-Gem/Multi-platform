
CREATE TABLE custom_voices (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL,
  voice_id        text        NOT NULL,
  voice_name      text        NOT NULL,
  target_model    text        NOT NULL DEFAULT 'qwen3-tts-vc-2026-01-22',
  audio_file_name text,
  audio_duration  float,
  status          text        NOT NULL DEFAULT 'active',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- 自动更新 updated_at 触发器
CREATE OR REPLACE FUNCTION update_custom_voices_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_custom_voices_updated_at
BEFORE UPDATE ON custom_voices
FOR EACH ROW EXECUTE FUNCTION update_custom_voices_updated_at();

-- 索引：按 user_id 查询
CREATE INDEX idx_custom_voices_user_id ON custom_voices (user_id);
-- 索引：按 status 过滤
CREATE INDEX idx_custom_voices_status ON custom_voices (status);
