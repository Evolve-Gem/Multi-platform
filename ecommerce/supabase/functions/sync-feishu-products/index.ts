import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface FeishuField {
  type: string;
  value?: unknown;
  link?: string;
  text?: string;
  file_token?: string;
  name?: string;
  url?: string;
  tmp_url?: string;
}

interface FeishuRecord {
  record_id: string;
  fields: Record<string, FeishuField | FeishuField[] | string>;
}

interface FeishuRecordsResponse {
  code: number;
  msg: string;
  data?: {
    items?: FeishuRecord[];
    total?: number;
    has_more?: boolean;
    page_token?: string;
  };
}

async function getTenantAccessToken(appId: string, appSecret: string): Promise<string> {
  const res = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
  });
  const raw = await res.text();
  let data: { code?: number; msg?: string; tenant_access_token?: string } = {};
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`飞书 token 接口返回异常: ${raw.slice(0, 200)}`);
  }
  if (data.code !== 0 || !data.tenant_access_token) {
    throw new Error(`飞书 token 获取失败: ${data.msg || res.statusText}`);
  }
  return data.tenant_access_token;
}

async function fetchAllRecords(
  token: string,
  appToken: string,
  tableId: string
): Promise<FeishuRecord[]> {
  const records: FeishuRecord[] = [];
  let pageToken: string | undefined;

  while (true) {
    const params = new URLSearchParams();
    params.set('page_size', '500');
    if (pageToken) params.set('page_token', pageToken);

    const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records?${params.toString()}`;
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    const raw = await res.text();
    // 调试：打印第一条记录的字段结构
    let data: FeishuRecordsResponse = {};
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(`飞书表格接口返回异常: ${raw.slice(0, 200)}`);
    }

    if (data.code !== 0) {
      throw new Error(`飞书表格读取失败: ${data.msg}`);
    }

    const items = data.data?.items ?? [];
    if (items.length > 0 && records.length === 0) {
      console.log('[飞书字段示例]', JSON.stringify(items[0].fields).slice(0, 1500));
    }
    records.push(...items);

    if (!data.data?.has_more || !data.data?.page_token) break;
    pageToken = data.data.page_token;
  }

  return records;
}

function extractText(field: FeishuField | FeishuField[] | string | undefined): string {
  if (!field) return '';
  if (typeof field === 'string') return field;
  if (Array.isArray(field)) {
    return field.map(extractText).filter(Boolean).join(', ');
  }
  if (field.type === 'text' && typeof field.text === 'string') return field.text;
  if (field.type === 'url' && typeof field.link === 'string') return field.link;
  if (field.type === 'url' && typeof field.text === 'string') return field.text;
  if (typeof field.value === 'string') return field.value;
  return '';
}

function extractImageUrl(field: FeishuField | FeishuField[] | string | undefined): string {
  const urls = extractImageUrls(field);
  return urls[0] || '';
}

function extractImageUrls(field: FeishuField | FeishuField[] | string | undefined): string[] {
  if (!field) return [];
  if (typeof field === 'string') return [field];
  if (Array.isArray(field)) {
    return field.map(extractImageUrl).filter(Boolean);
  }
  if (field.type === 'url' && typeof field.link === 'string') return [field.link];
  if (field.type === 'url' && typeof field.url === 'string') return [field.url];
  // 飞书附件/图片字段：type 可能是 image/jpeg 等，直接使用 url 下载
  if (field.type?.startsWith('image/') || field.type === 'file' || field.type === 'attachment') {
    if (typeof field.url === 'string') return [field.url];
    if (typeof field.tmp_url === 'string') return [field.tmp_url];
  }
  if (typeof field.value === 'string') return [field.value];
  return [];
}

function extractFileToken(field: FeishuField | FeishuField[] | string | undefined): string | null {
  if (!field) return null;
  if (typeof field === 'string') return null;
  if (Array.isArray(field)) {
    const first = field[0];
    if (first) return extractFileToken(first);
    return null;
  }
  if (field.file_token) return field.file_token;
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const appId = Deno.env.get('FEISHU_APP_ID');
    const appSecret = Deno.env.get('FEISHU_APP_SECRET');
    const appToken = Deno.env.get('FEISHU_APP_TOKEN');
    const tableId = Deno.env.get('FEISHU_TABLE_ID');

    if (!appId || !appSecret || !appToken || !tableId) {
      return new Response(
        JSON.stringify({ error: '飞书凭证未配置' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const token = await getTenantAccessToken(appId, appSecret);
    const records = await fetchAllRecords(token, appToken, tableId);

    let inserted = 0;
    let updated = 0;
    let failed = 0;
    const imageWarnings: string[] = [];

    for (const rec of records) {
      const fields = rec.fields;
      const modelName = extractText(fields['机型名称']);
      const sellingPoints = extractText(fields['核心卖点']);
      const imageUrls = extractImageUrls(fields['机型图片']);
      const imageStorageUrls: string[] = [];

      if (!modelName) {
        failed++;
        continue;
      }

      // 将所有图片下载并转存到 Supabase Storage
      for (let idx = 0; idx < imageUrls.length; idx++) {
        const imageUrl = imageUrls[idx];
        try {
          const imgRes = await fetch(imageUrl, {
            headers: { 'Authorization': `Bearer ${token}` },
          });
          console.log(`[图片下载] ${rec.record_id}[${idx}] status=${imgRes.status}, content-type=${imgRes.headers.get('content-type')}`);
          if (imgRes.ok) {
            const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
            const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
            const filePath = `feishu/${rec.record_id}_${idx}.${ext}`;
            const buf = await imgRes.arrayBuffer();
            const { data: upData, error: upErr } = await supabase.storage
              .from('product-images')
              .upload(filePath, buf, { contentType, upsert: true });

            if (!upErr && upData) {
              const { data: pubData } = supabase.storage.from('product-images').getPublicUrl(filePath);
              imageStorageUrls.push(pubData.publicUrl);
              console.log(`[图片转存成功] ${rec.record_id}[${idx}] -> ${pubData.publicUrl}`);
            } else {
              const warn = `[图片转存失败] ${rec.record_id}[${idx}]: ${upErr?.message || '未知错误'}`;
              console.warn(warn);
              imageWarnings.push(warn);
            }
          } else {
            const warn = `[图片下载失败] ${rec.record_id}[${idx}]: HTTP ${imgRes.status}`;
            console.warn(warn);
            imageWarnings.push(warn);
          }
        } catch (e) {
          const warn = `[图片下载异常] ${rec.record_id}[${idx}]: ${e instanceof Error ? e.message : String(e)}`;
          console.warn(warn);
          imageWarnings.push(warn);
        }
      }

      const firstImageUrl = imageUrls[0] || '';
      const firstStorageUrl = imageStorageUrls[0] || firstImageUrl;

      const { data: existing } = await supabase
        .from('product_templates')
        .select('id')
        .eq('external_id', rec.record_id)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from('product_templates')
          .update({
            model_name: modelName,
            selling_points: sellingPoints,
            image_url: firstImageUrl,
            image_storage_url: firstStorageUrl,
            image_urls: imageStorageUrls.length > 0 ? imageStorageUrls : (imageUrls.length > 0 ? imageUrls : []),
            is_active: true,
          })
          .eq('id', existing.id);
        if (!error) updated++;
      } else {
        const { error } = await supabase
          .from('product_templates')
          .insert({
            external_id: rec.record_id,
            model_name: modelName,
            selling_points: sellingPoints,
            image_url: firstImageUrl,
            image_storage_url: firstStorageUrl,
            image_urls: imageStorageUrls.length > 0 ? imageStorageUrls : (imageUrls.length > 0 ? imageUrls : []),
            is_active: true,
          });
        if (!error) inserted++;
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        total: records.length,
        inserted,
        updated,
        failed,
        imageWarnings,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    console.error('[sync-feishu-products] 错误:', message);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
