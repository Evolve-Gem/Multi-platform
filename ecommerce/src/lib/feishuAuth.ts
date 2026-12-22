/**
 * 飞书网页 OAuth（仅认人）
 * - 前端拼授权 URL（App ID 可公开）
 * - 回调页拿 code，交给 Edge Function 换 session
 * - iframe 嵌入时必须整页（top）跳转，否则回调页 frame-ancestors 会把框打挂
 */

const AUTHORIZE_URL = 'https://accounts.feishu.cn/open-apis/authen/v1/authorize';
const STATE_KEY = 'ecommerce_feishu_oauth_state';
const EMBED_FLAG_KEY = 'ecommerce_feishu_from_embed';
const DEFAULT_SCOPES = 'contact:user.base:readonly';

export function feishuAuthEnabled(): boolean {
  const v = (import.meta.env.VITE_FEISHU_AUTH_ENABLED as string | undefined)?.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

export function feishuAppId(): string {
  return ((import.meta.env.VITE_FEISHU_APP_ID as string | undefined) || '').trim();
}

/** 电商专用回调（与工作台 /auth/feishu/callback 并存，不互相覆盖） */
export function feishuRedirectUri(): string {
  return (
    (import.meta.env.VITE_FEISHU_OAUTH_REDIRECT_URI as string | undefined)?.trim() ||
    `${window.location.origin}/ecommerce/auth/feishu/callback`
  );
}

export function feishuScopes(): string {
  return (
    (import.meta.env.VITE_FEISHU_OAUTH_SCOPES as string | undefined)?.trim() || DEFAULT_SCOPES
  );
}

export function isEmbedded(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      new URLSearchParams(window.location.search).get('embed') === '1' ||
      window.self !== window.top
    );
  } catch {
    // 跨域访问 parent 会抛错，视为嵌入
    return true;
  }
}

function newState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 用 localStorage：iframe 里点登录再 top 跳转时，sessionStorage 不共享 */
export function saveOAuthState(state: string): void {
  localStorage.setItem(STATE_KEY, state);
}

export function consumeOAuthState(state: string | null): boolean {
  const saved = localStorage.getItem(STATE_KEY);
  localStorage.removeItem(STATE_KEY);
  return Boolean(state && saved && state === saved);
}

export function markFeishuLoginFromEmbed(fromEmbed: boolean): void {
  if (fromEmbed) localStorage.setItem(EMBED_FLAG_KEY, '1');
  else localStorage.removeItem(EMBED_FLAG_KEY);
}

export function consumeFeishuLoginFromEmbed(): boolean {
  const v = localStorage.getItem(EMBED_FLAG_KEY) === '1';
  localStorage.removeItem(EMBED_FLAG_KEY);
  return v;
}

/** 生成飞书授权页 URL；未配置 App ID 时抛错（调用方 toast） */
export function buildFeishuAuthorizeUrl(): string {
  const clientId = feishuAppId();
  if (!clientId) {
    throw new Error('未配置 VITE_FEISHU_APP_ID，飞书登录暂不可用。');
  }
  const state = newState();
  saveOAuthState(state);
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: feishuRedirectUri(),
    scope: feishuScopes(),
    state,
    prompt: 'consent',
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * 发起飞书登录：
 * - 工作台 iframe 内：整页 top 跳转（避免回调页无法嵌入）
 * - 独立打开：当前页跳转
 */
export function startFeishuLogin(): void {
  const embedded = isEmbedded();
  markFeishuLoginFromEmbed(embedded);
  const url = buildFeishuAuthorizeUrl();
  if (embedded) {
    try {
      window.top!.location.href = url;
      return;
    } catch {
      // top 不可写时退回当前页
    }
  }
  window.location.href = url;
}
