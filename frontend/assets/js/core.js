/* 多平台运营工作台 · 核心工具（原生 ES Module，无第三方依赖） */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* 费用/成本展示开关（2026-12-16 起前端暂不展示费用，等正式运营后再打开）。
   false：概览不显示费用 KPI / 费用区块 / 费用列 / 数据源费用列；任务页不显示费用 KPI / 费用列 / 费用明细与口径；
          小红书详情不显示生产成本卡与历史费用徽标。
   true ：恢复全部费用展示。后端 /api/wb/overview 的 costs、/api/wb/tasks 的 costs、xhs job 的 cost 字段一直保留，不受影响。 */
export const SHOW_COST = false;

/* ---------------- 文本 / 格式化 ---------------- */

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function icon(name, cls = '') {
  return `<svg class="wb-ico${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#wb-i-${name}"></use></svg>`;
}

export function nl2br(text) {
  return esc(text).replace(/\r?\n/g, '<br>');
}

/** 轻量富文本：先转义，再把 **加粗** 转成 <strong>，保留换行 */
export function rich(text) {
  return esc(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\r?\n/g, '<br>');
}

export function fmtDateTime(value, { short = false, seconds = false } = {}) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const p = (n) => String(n).padStart(2, '0');
  const base = short
    ? `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
    : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  return seconds ? `${base}:${p(d.getSeconds())}` : base;
}

export function fmtTimeOnly(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function fmtDuration(sec) {
  if (sec == null || Number.isNaN(Number(sec))) return '—';
  const n = Number(sec);
  if (n < 60) return `${n.toFixed(1)} 秒`;
  const m = Math.floor(n / 60);
  const s = Math.round(n % 60);
  return `${m} 分 ${s} 秒`;
}

export function fmtMs(ms) {
  if (ms == null || Number.isNaN(Number(ms))) return '';
  const n = Number(ms);
  if (n < 1000) return `${Math.round(n)} ms`;
  return `${(n / 1000).toFixed(1)} 秒`;
}

export function fmtCny(n) {
  if (n == null || n === '' || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  // 小额（< ¥0.10）保留最多 4 位小数（去尾零），避免逐项显示四舍五入后与合计差 1 分
  if (v !== 0 && Math.abs(v) < 0.1) {
    return `¥${v.toFixed(4).replace(/(\.\d{2}\d*?)0+$/, '$1')}`;
  }
  return `¥${v.toFixed(2)}`;
}

export function fmtBytes(bytes) {
  if (bytes == null || Number.isNaN(Number(bytes))) return '—';
  const n = Number(bytes);
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function fmtSrtTime(sec) {
  const n = Math.max(0, Number(sec) || 0);
  const m = Math.floor(n / 60);
  const s = Math.floor(n % 60);
  const ms = Math.round((n - Math.floor(n)) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ms}`;
}

export function hexToRgba(hex, alpha = 0.14) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return `rgba(15, 122, 102, ${alpha})`;
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* ---------------- 徽标 ---------------- */

const PLATFORM_STYLE = {
  xhs: ['rose', '小红书'],
  bili: ['blue', 'B站'],
  gallery: ['violet', '图库'],
};

export function platformBadge(platform, label) {
  const [cls, def] = PLATFORM_STYLE[platform] || ['muted', platform || '其他'];
  return `<span class="wb-badge wb-badge--${cls}">${esc(label || def)}</span>`;
}

export function statusBadge(status, label) {
  const text = label || ({ completed: '已完成', running: '生成中', queued: '排队中', failed: '失败' }[status] || status || '未知');
  switch (status) {
    case 'completed': return `<span class="wb-badge wb-badge--ok">${icon('check')}${esc(text)}</span>`;
    case 'running': return `<span class="wb-badge wb-badge--run"><span class="wb-dot wb-dot--pulse" style="width:5px;height:5px;box-shadow:none"></span>${esc(text)}</span>`;
    case 'queued': return `<span class="wb-badge wb-badge--muted">${icon('clock')}${esc(text)}</span>`;
    case 'failed': return `<span class="wb-badge wb-badge--err">${icon('alert')}${esc(text)}</span>`;
    default: return `<span class="wb-badge wb-badge--muted">${esc(text)}</span>`;
  }
}

export function reviewBadge(status, label) {
  const text = label || ({ pending: '待审核', approved: '已通过', hold: '待定', rejected: '已退回', none: '未记录' }[status] || status || '未记录');
  const cls = { pending: 'warn', approved: 'ok', hold: 'info', rejected: 'err', none: 'muted' }[status] || 'muted';
  return `<span class="wb-badge wb-badge--${cls}">${esc(text)}</span>`;
}

export function reviewIcon(status) {
  return { pending: 'clock', approved: 'check', hold: 'info', rejected: 'x', none: 'clock' }[status] || 'clock';
}

/* ---------------- 请求封装 ---------------- */

export function errorDetail(error, fallback = '请求失败') {
  if (!error) return fallback;
  if (error.userMessage) return error.userMessage;
  if (error.timeout || error.name === 'AbortError') return '请求超时，请稍后重试';
  const detail = error.detail || '';
  const status = error.status;
  if (status) {
    if (status === 404) {
      return detail && detail !== 'Not Found' ? `${detail}（HTTP 404）` : '接口不存在（HTTP 404）';
    }
    if (status === 409) return detail || '当前状态冲突，请稍后重试';
    if (status === 422) return detail || '请求参数有误（HTTP 422）';
    if (status === 429) return '请求过于频繁，请稍后再试（HTTP 429）';
    if (status >= 500) return `服务暂时不可用（HTTP ${status}）${detail && detail !== 'Not Found' ? '：' + detail : ''}`;
    return detail || `请求失败（HTTP ${status}）`;
  }
  const msg = error.message || '';
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg)) {
    return '无法连接工作台网关，请确认服务正在运行后重试';
  }
  return msg || fallback;
}

export async function api(path, { method = 'GET', body, timeout = 30000, headers } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const opts = { method, signal: ctrl.signal, cache: 'no-store', headers: { ...(headers || {}) } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, opts);
    } catch (e) {
      if (e.name === 'AbortError') { const err = new Error('请求超时'); err.timeout = true; throw err; }
      const err = new Error('网络连接失败'); err.network = true; throw err;
    }
    const ct = res.headers.get('content-type') || '';
    let data = null;
    let text = '';
    if (ct.includes('application/json')) {
      try { data = await res.json(); } catch { data = null; }
    } else {
      try { text = await res.text(); } catch { text = ''; }
    }
    if (!res.ok) {
      let detail = '';
      if (data && typeof data === 'object') {
        if (typeof data.detail === 'string') detail = data.detail;
        else if (Array.isArray(data.detail)) detail = data.detail.map((d) => d.msg || JSON.stringify(d)).join('；');
        else if (typeof data.message === 'string') detail = data.message;
        else detail = JSON.stringify(data).slice(0, 300);
      } else {
        detail = (text || '').slice(0, 300);
      }
      const err = new Error(detail || `HTTP ${res.status}`);
      err.status = res.status;
      err.detail = detail;
      throw err;
    }
    return data !== null ? data : text;
  } catch (e) {
    if (e.name === 'AbortError') { const err = new Error('请求超时'); err.timeout = true; throw err; }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 通用 HTML 片段 ---------------- */

export function errorBlock(message, { retry = true, retryLabel = '重试', title = '加载失败', extra = '' } = {}) {
  return `<div class="wb-error" role="alert">
    <span class="wb-empty-icon">${icon('alert')}</span>
    <strong>${esc(title)}</strong>
    <p>${esc(message || '请求失败，请稍后重试')}</p>
    ${extra}
    ${retry ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-retry>${icon('refresh')} ${esc(retryLabel)}</button>` : ''}
  </div>`;
}

export function emptyBlock({ iconName = 'folder', title = '暂无数据', desc = '', action = '' } = {}) {
  return `<div class="wb-empty">
    <span class="wb-empty-icon">${icon(iconName)}</span>
    <strong>${esc(title)}</strong>
    ${desc ? `<p>${desc}</p>` : ''}
    ${action}
  </div>`;
}

export function loadingBlock(text = '正在加载…') {
  return `<div class="wb-loading-row"><span class="wb-spinner"></span><span>${esc(text)}</span></div>`;
}

export function skelCard(height = 120) {
  return `<div class="wb-card"><div class="wb-skel wb-skel-line" style="width:34%;margin-bottom:12px"></div><div class="wb-skel" style="height:${height}px"></div></div>`;
}

/* ---------------- Toast ---------------- */

export function showToast(message, type = 'info', ms = 3400) {
  const host = document.getElementById('wbToasts');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `wb-toast wb-toast--${type === 'error' ? 'err' : type === 'ok' || type === 'success' ? 'ok' : 'info'}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const ico = type === 'error' ? 'alert' : (type === 'ok' || type === 'success' ? 'check' : 'info');
  el.innerHTML = `${icon(ico)}<span>${esc(message)}</span>`;
  host.appendChild(el);
  const remove = () => { el.classList.add('is-out'); setTimeout(() => el.remove(), 230); };
  const timer = setTimeout(remove, Math.max(1600, ms));
  el.addEventListener('click', () => { clearTimeout(timer); remove(); });
  while (host.children.length > 3) host.firstElementChild.remove();
}

/* ---------------- 路由切换清理 ---------------- */

const cleanups = [];
export function onCleanup(fn) { if (typeof fn === 'function') cleanups.push(fn); }
export function runCleanups() {
  while (cleanups.length) {
    const fn = cleanups.pop();
    try { fn(); } catch (e) { /* 清理失败不阻断路由 */ }
  }
}

/* ---------------- 健康检查 store ---------------- */

const healthState = { data: null, error: null, at: 0, loading: null, listeners: new Set() };

export function getHealthState() { return healthState; }

export function subscribeHealth(fn) {
  healthState.listeners.add(fn);
  return () => healthState.listeners.delete(fn);
}

export async function refreshHealth() {
  if (healthState.loading) return healthState.loading;
  healthState.loading = (async () => {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      let res;
      try { res = await fetch('/api/wb/health', { cache: 'no-store', signal: ctrl.signal }); }
      finally { clearTimeout(timer); }
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (!res.ok || !data) { const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err; }
      healthState.data = data;
      healthState.error = null;
    } catch (e) {
      healthState.error = e;
    } finally {
      healthState.at = Date.now();
      healthState.loading = null;
      healthState.listeners.forEach((fn) => { try { fn(healthState); } catch { /* ignore */ } });
    }
    return healthState;
  })();
  return healthState.loading;
}

export function healthChecks() {
  const d = healthState.data;
  if (!d || !d.checks) return [];
  return Object.entries(d.checks).map(([key, c]) => ({ key, ok: !!c.ok, label: c.label || key, detail: c.detail || '', ms: c.ms }));
}

export async function getLegacyBase() {
  if (!healthState.data) {
    try { await refreshHealth(); } catch { /* fall through */ }
  }
  return healthState.data?.urls?.legacy_embed || 'http://127.0.0.1:9999/?embed=1';
}

/** 将 legacy_embed 与 hash 路由拼成完整 iframe 地址 */
export function legacyUrl(base, hashPath) {
  const clean = String(base || 'http://127.0.0.1:9999/?embed=1').replace(/#.*$/, '');
  const hash = String(hashPath || '').startsWith('#') ? hashPath : `#${hashPath || '/overview'}`;
  return `${clean}${hash}`;
}

/* ---------------- 遮罩层：单图预览 / 成片播放 ---------------- */

let overlayEl = null;
let overlayKey = null;

export function closeOverlay() {
  if (overlayKey) { document.removeEventListener('keydown', overlayKey, true); overlayKey = null; }
  if (overlayEl) {
    const v = overlayEl.querySelector('video');
    if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* ignore */ } }
    overlayEl.remove();
    overlayEl = null;
  }
}

function mountOverlay(html) {
  closeOverlay();
  const root = document.getElementById('wbOverlayRoot');
  if (!root) return null;
  const el = document.createElement('div');
  el.className = 'wb-overlay';
  el.innerHTML = html;
  root.appendChild(el);
  overlayEl = el;
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.closest('[data-overlay-close]')) closeOverlay();
  });
  overlayKey = (e) => { if (e.key === 'Escape') closeOverlay(); };
  document.addEventListener('keydown', overlayKey, true);
  return el;
}

export function openLightbox({ title = '图片预览', src, downloadUrl = '', filename = '', note = '' }) {
  if (!src) { showToast('图片地址为空，无法预览', 'error'); return; }
  const dl = downloadUrl || src;
  mountOverlay(`<div class="wb-overlay-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="wb-overlay-head">
      <div class="wb-overlay-title">${esc(title)}</div>
      <button type="button" class="wb-overlay-close" data-overlay-close aria-label="关闭预览">${icon('x')}</button>
    </div>
    <div class="wb-overlay-body"><img src="${esc(src)}" alt="${esc(title)}" onerror="this.parentElement.innerHTML='<div class=&quot;wb-overlay-err&quot;>图片加载失败，请检查图片地址或稍后重试。</div>'"></div>
    <div class="wb-overlay-foot">
      ${note ? `<span>${esc(note)}</span>` : ''}<span class="wb-spacer"></span>
      <a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(dl)}" target="_blank" rel="noopener">${icon('external')} 新窗口查看</a>
      <a class="wb-btn wb-btn--primary wb-btn--sm" href="${esc(dl)}" download="${esc(filename || '')}">${icon('download')} 下载原图</a>
    </div>
  </div>`);
}

export function openVideoModal({ title = '成片预览', src, poster = '', downloadUrl = '', note = '', downloadName = '' }) {
  if (!src) { showToast('该任务暂无可播放的成片', 'info'); return; }
  const el = mountOverlay(`<div class="wb-overlay-card" style="width:min(860px,94vw)" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="wb-overlay-head">
      <div class="wb-overlay-title">${esc(title)}</div>
      <button type="button" class="wb-overlay-close" data-overlay-close aria-label="关闭播放器">${icon('x')}</button>
    </div>
    <div class="wb-overlay-body"><video controls autoplay playsinline ${poster ? `poster="${esc(poster)}"` : ''} src="${esc(src)}"></video></div>
    <div class="wb-overlay-foot">
      <span>${esc(note || '成片仅在工作台内预览，未对外发布')}</span><span class="wb-spacer"></span>
      <a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(src)}" target="_blank" rel="noopener">${icon('external')} 新窗口打开</a>
      ${downloadUrl ? `<a class="wb-btn wb-btn--primary wb-btn--sm" href="${esc(downloadUrl)}" download="${esc(downloadName || '')}">${icon('download')} 下载成片</a>` : ''}
    </div>
  </div>`);
  if (el) {
    const v = el.querySelector('video');
    if (v) {
      v.addEventListener('error', () => {
        const body = el.querySelector('.wb-overlay-body');
        if (body) body.innerHTML = '<div class="wb-overlay-err">成片加载失败：视频文件可能尚未生成或暂时不可访问。<br>请关闭后重试，或到任务详情查看生成状态。</div>';
      });
    }
  }
}

/* ---------------- 音频试听（角色卡「试听」按钮，全局单例） ---------------- */

let audioEl = null;
let audioBtn = null;

export function toggleAudio(btn, url) {
  if (!url) { showToast('该声音暂无样音文件', 'info'); return; }
  if (audioEl && audioBtn === btn && !audioEl.paused) {
    audioEl.pause();
    btn.innerHTML = btn.dataset.audioLabel || '试听';
    btn.classList.remove('is-playing');
    return;
  }
  if (audioEl) { try { audioEl.pause(); } catch { /* ignore */ } }
  if (audioBtn && audioBtn !== btn && audioBtn.dataset.audioLabel) {
    audioBtn.innerHTML = audioBtn.dataset.audioLabel;
    audioBtn.classList.remove('is-playing');
  }
  if (!btn.dataset.audioLabel) btn.dataset.audioLabel = btn.innerHTML;
  audioEl = new Audio(url);
  audioEl.preload = 'auto';
  audioBtn = btn;
  const reset = () => {
    if (audioBtn === btn) {
      btn.innerHTML = btn.dataset.audioLabel || '试听';
      btn.classList.remove('is-playing');
    }
  };
  btn.innerHTML = '■ 停止试听';
  btn.classList.add('is-playing');
  audioEl.addEventListener('ended', reset);
  audioEl.addEventListener('error', () => { reset(); showToast('样音加载失败，请检查音频文件是否可访问', 'error'); });
  const p = audioEl.play();
  if (p && typeof p.catch === 'function') {
    p.catch(() => { reset(); showToast('浏览器未能播放样音，请再点一次试听', 'info'); });
  }
}

/* ---------------- 页面滚动复位 ---------------- */

export function scrollContentTop() {
  const c = document.getElementById('wbContent');
  if (c) c.scrollTop = 0;
}
