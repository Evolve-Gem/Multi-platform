/**
 * 飞书 OAuth code → Supabase session
 * Token 端点对齐品类运营：authen/v2/oauth/token + user_info
 * 不申请积分；仅认人（open_id → profiles.feishu_openid）
 */
import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TOKEN_URL = 'https://open.feishu.cn/open-apis/authen/v2/oauth/token';
const USER_INFO_URL = 'https://open.feishu.cn/open-apis/authen/v1/user_info';

interface ExchangeBody {
  code?: string;
  redirect_uri?: string;
}

function fakeEmail(openId: string): string {
  // 与秒哒导出约定一致，保证 generateLink 能命中同一用户
  return `feishu_${openId}@feishu.local`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const APP_ID = (Deno.env.get('FEISHU_APP_ID') || Deno.env.get('LARK_APP_ID') || '').trim();
    const APP_SECRET = (Deno.env.get('FEISHU_APP_SECRET') || Deno.env.get('LARK_APP_SECRET') || '').trim();
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
    const configuredRedirect = (
      Deno.env.get('FEISHU_OAUTH_REDIRECT_URI') || ''
    ).trim();

    if (!APP_ID || !APP_SECRET) {
      throw new Error('服务端未配置 FEISHU_APP_ID / FEISHU_APP_SECRET');
    }

    const body = (await req.json()) as ExchangeBody;
    const code = body.code?.trim();
    if (!code) throw new Error('缺少 code 参数');

    const redirectUri = (body.redirect_uri || configuredRedirect).trim();
    if (!redirectUri) throw new Error('缺少 redirect_uri（请配置 FEISHU_OAUTH_REDIRECT_URI 或由前端传入）');

    // ── Step 1: code 换 user_access_token（v2，与品类运营一致）──────────────
    const tokenRes = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: APP_ID,
        client_secret: APP_SECRET,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const tokenPayload = await tokenRes.json() as Record<string, unknown>;
    const accessToken = String(tokenPayload.access_token || '');
    if (!accessToken) {
      const detail =
        (tokenPayload.error_description as string) ||
        (tokenPayload.error as string) ||
        (tokenPayload.msg as string) ||
        JSON.stringify(tokenPayload);
      throw new Error(`换取飞书令牌失败：${detail}`);
    }

    // ── Step 2: 用户信息（open_id）──────────────────────────────────────────
    const userRes = await fetch(USER_INFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    const userPayload = await userRes.json() as {
      code?: number;
      msg?: string;
      data?: { open_id?: string; name?: string; en_name?: string; avatar_url?: string; mobile?: string };
    };
    if (Number(userPayload.code || 0) !== 0) {
      throw new Error(`获取飞书用户信息失败：${userPayload.msg || JSON.stringify(userPayload)}`);
    }
    const feishuUser = userPayload.data || {};
    const openId = feishuUser.open_id || String(tokenPayload.open_id || '');
    if (!openId) throw new Error('飞书用户信息缺少 open_id');

    // ── Step 3: 查找或创建 Supabase 用户 + profile ────────────────────────────
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const email = fakeEmail(openId);
    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('feishu_openid', openId)
      .maybeSingle();

    let userId: string;
    let sessionEmail = email;
    if (existingProfile?.id) {
      userId = existingProfile.id as string;
      await supabaseAdmin
        .from('profiles')
        .update({
          nickname: feishuUser.name || feishuUser.en_name || null,
          avatar: feishuUser.avatar_url ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);
      // 沿用创建时的邮箱（可能是旧秒哒域名），避免 generateLink 对不上
      const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
      if (authUser.user?.email) sessionEmail = authUser.user.email;
    } else {
      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: `${crypto.randomUUID()}Aa1!`,
        email_confirm: true,
        user_metadata: { feishu_openid: openId, name: feishuUser.name || null },
      });
      if (createError || !newUser.user) {
        throw new Error(`创建用户失败: ${createError?.message || 'unknown'}`);
      }
      userId = newUser.user.id;
      await supabaseAdmin
        .from('profiles')
        .update({
          feishu_openid: openId,
          nickname: feishuUser.name || feishuUser.en_name || null,
          avatar: feishuUser.avatar_url ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);
    }

    // ── Step 4: magiclink hashed_token → session ────────────────────────────
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: sessionEmail,
    });
    if (linkError) throw new Error(`生成 session 失败: ${linkError.message}`);

    const hashedToken = (linkData.properties as { hashed_token?: string } | null)?.hashed_token;
    if (!hashedToken) throw new Error('无法获取 hashed_token');

    const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data: sessionData, error: sessionError } = await anonClient.auth.verifyOtp({
      token_hash: hashedToken,
      type: 'magiclink',
    });
    if (sessionError || !sessionData.session) {
      throw new Error(`获取 session 失败: ${sessionError?.message || 'no session'}`);
    }

    try {
      await supabaseAdmin.from('login_logs').insert({
        user_id: userId,
        login_type: 'feishu',
        ip_address: req.headers.get('x-forwarded-for') ?? null,
      });
    } catch {
      // 登录日志失败不阻断登录
    }

    return new Response(
      JSON.stringify({
        access_token: sessionData.session.access_token,
        refresh_token: sessionData.session.refresh_token,
        user: {
          open_id: openId,
          displayName: feishuUser.name || feishuUser.en_name || openId,
        },
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[feishu-auth]', msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
