
-- product_templates 表：存储飞书同步的产品型号模板
CREATE TABLE IF NOT EXISTS public.product_templates (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_name         text NOT NULL,
  image_url          text,
  image_storage_url  text,
  selling_points     text,
  external_id        text UNIQUE,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER product_templates_updated_at
  BEFORE UPDATE ON public.product_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.product_templates ENABLE ROW LEVEL SECURITY;

-- 认证用户可读取活跃的产品模板
CREATE POLICY "select_product_templates" ON public.product_templates
  FOR SELECT TO authenticated
  USING (is_active = true);

CREATE POLICY "anon_select_product_templates" ON public.product_templates
  FOR SELECT TO anon
  USING (is_active = true);

-- 管理员可管理
CREATE POLICY "admin_all_product_templates" ON public.product_templates
  FOR ALL TO authenticated
  USING (public.is_admin_user());
