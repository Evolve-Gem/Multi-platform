/* 原 9999 工作台 iframe 外壳：加载态 / 失败重试 / hash 深链 / 刷新 */
import { esc, icon, getLegacyBase, legacyUrl } from './core.js';

const stripHash = (u) => String(u || '').split('#')[0];

export function createFrameShell({ title = '原工作台', key = '' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'wb-frame-shell';
  if (key) wrap.dataset.frameKey = key;
  wrap.innerHTML = `<div class="wb-frame-bar">
      <span class="wb-frame-badge"><span class="wb-dot wb-dot--ok"></span>原工作台嵌入</span>
      <span class="wb-frame-title">${esc(title)}</span>
      <span class="wb-frame-status"><span class="wb-dot wb-dot--muted"></span><span class="wb-frame-status-text">未加载</span></span>
      <a class="wb-frame-open" target="_blank" rel="noopener" href="#">${icon('external')} 在新窗口打开</a>
    </div>
    <div class="wb-frame-body">
      <iframe title="${esc(title)}" loading="eager"></iframe>
      <div class="wb-frame-loading">
        <span class="wb-spinner"></span>
        <span class="wb-frame-loading-text">正在加载原工作台页面…</span>
        <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm wb-frame-retry" hidden>${icon('refresh')} 重新加载</button>
      </div>
    </div>`;

  const iframe = wrap.querySelector('iframe');
  const loading = wrap.querySelector('.wb-frame-loading');
  const loadingText = wrap.querySelector('.wb-frame-loading-text');
  const retryBtn = wrap.querySelector('.wb-frame-retry');
  const statusDot = wrap.querySelector('.wb-frame-status .wb-dot');
  const statusText = wrap.querySelector('.wb-frame-status-text');
  const openLink = wrap.querySelector('.wb-frame-open');

  let timer = null;
  let currentUrl = '';
  let resolveLoad = null;

  function setStatus(kind, text) {
    statusDot.className = `wb-dot wb-dot--${kind}`;
    statusText.textContent = text;
  }
  function finish() {
    if (resolveLoad) { const fn = resolveLoad; resolveLoad = null; fn(); }
  }
  function settleOnLoad() {
    if (!iframe.dataset.loading) return;
    iframe.dataset.loading = '';
    clearTimeout(timer);
    loading.hidden = true;
    retryBtn.hidden = true;
    setStatus('ok', '已连接');
    finish();
  }

  iframe.addEventListener('load', settleOnLoad);
  retryBtn.addEventListener('click', () => { if (currentUrl) reload(); });

  function load(url, { force = false } = {}) {
    if (!url) return Promise.resolve();
    openLink.href = url;
    if (!force && iframe.dataset.url === url) return Promise.resolve();
    const sameDoc = !!iframe.dataset.url && stripHash(iframe.dataset.url) === stripHash(url) && !force;
    currentUrl = url;
    iframe.dataset.url = url;
    retryBtn.hidden = true;
    clearTimeout(timer);

    if (sameDoc) {
      /* 同文档只改 hash：原 SPA 监听 hashchange 后自行切换视图，不会触发 iframe load */
      loading.hidden = true;
      setStatus('ok', '已连接');
      iframe.src = url;
      return new Promise((resolve) => setTimeout(resolve, 350));
    }

    iframe.dataset.loading = '1';
    loading.hidden = false;
    loadingText.textContent = '正在加载原工作台页面…';
    setStatus('muted', '加载中…');
    return new Promise((resolve) => {
      resolveLoad = resolve;
      timer = setTimeout(() => {
        if (iframe.dataset.loading) {
          loadingText.textContent = '加载较慢…请确认 9999 原工作台服务正常，或点击重试';
          retryBtn.hidden = false;
          setStatus('warn', '加载较慢');
          iframe.dataset.loading = '';
          finish();
        }
      }, 14000);
      iframe.src = url;
    });
  }

  function reload() {
    if (!currentUrl) return Promise.resolve();
    const [base, hash] = currentUrl.split('#');
    const sep = base.includes('?') ? '&' : '?';
    const fresh = `${base}${sep}_wb=${Date.now()}${hash ? '#' + hash : ''}`;
    return load(fresh, { force: true });
  }

  return { el: wrap, iframe, load, reload, get url() { return currentUrl; } };
}

/** 根据 hash 路由生成原工作台嵌入地址（base 取自 /api/wb/health 的 urls.legacy_embed） */
export async function legacyUrlFor(hashPath) {
  const base = await getLegacyBase();
  return legacyUrl(base, hashPath);
}
