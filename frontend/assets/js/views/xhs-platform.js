/* 小红书平台运营 · 可视化 AI 图文工作流
   左侧步骤 / 中间小红书预览 / 右侧当前节点调整 / 历史作品 / 发布确认 */
import { esc, icon, api, errorDetail, showToast, fmtDateTime, onCleanup } from '../core.js';

const API = '/api/wb/xhs-studio';
const STATUS_TEXT = { generating: '制作中', ready: '待审核', failed: '制作失败', published: '已发布' };
const NODE_HINTS = {
  account: '按账号人设、提示词和图片模板制作',
  topic: '自动选题或业务指定选题',
  models: '确认两款真实机型和图库型号',
  data: '读取真实参数、白底图与价格依据',
  analysis: '选 6–8 项关键参数并翻译差异',
  images: '生成封面与参数对比图',
  copy: '生成或调整标题、正文、话题',
  compose: '组合作品并做发布前预检',
  publish: '业务审核满意后，主动点击发布',
};
const STATUS_ICON = { done: 'check', running: '', failed: 'alert', pending: '' };
let S = null;
let HOST = null;
let alive = true;
let pollTimer = 0;
let loginTimer = 0;
let styleInjected = false;

/* ---------------- 小工具 ---------------- */

function ensureCss() {
  if (styleInjected) return;
  styleInjected = true;
  const l = document.createElement('link');
  l.id = 'xsp-css';
  l.rel = 'stylesheet';
  l.href = '/static/assets/xhs-platform.css';
  document.head.appendChild(l);
}

function account() {
  return (S.accounts || []).find((a) => a.id === S.accountId) || S.accounts[0] || {};
}
function nodeOf(w, key) { return (w.nodes || {})[key] || { status: 'pending', summary: '', error: '' }; }
function runningNode(w) { return Object.keys(w.nodes || {}).find((k) => nodeOf(w, k).status === 'running') || ''; }
function failedNode(w) { return Object.keys(w.nodes || {}).find((k) => nodeOf(w, k).status === 'failed') || ''; }
function statusLabel(s) { return STATUS_TEXT[s] || s || '—'; }
function short(v, n = 38) { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function safeTags(w) { return (w.tags || []).map((t) => String(t).replace(/^#/, '')).filter(Boolean); }
function validateText(w) {
  const title = String(w.title || ''); const body = String(w.body || ''); const tags = safeTags(w);
  const total = body.length + tags.reduce((n, t) => n + t.length + 2, 0) + 2;
  return { titleLen: title.length, bodyLen: body.length, total, tagCount: tags.length };
}
function checkList(checks, opts = {}) {
  return `<ul class="xsp-checks">${(checks || []).map((c) => {
    const tone = c.ok ? 'ok' : (c.key === 'price' && !opts.strict ? 'warn' : 'bad');
    const ic = c.ok ? 'check' : (tone === 'warn' ? 'info' : 'alert');
    return `<li class="xsp-check xsp-check--${tone}">${icon(ic, 'wb-ico--sm')}<div><strong>${esc(c.label)}</strong><span>${esc(c.detail)}</span></div></li>`;
  }).join('')}</ul>`;
}
function mcpInline(m) {
  if (!m) return '发布服务检查中…';
  if (m.ok) return '发布服务已连接 · 账号一致';
  return m.message || '发布服务未就绪';
}

/* ---------------- 入口 ---------------- */

export async function renderXhsPlatform(host, ctx) {
  HOST = host;
  alive = true;
  styleInjected = !!document.getElementById('xsp-css');
  ensureCss();
  S = {
    accounts: [], accountId: '', topics: [], works: [], work: null,
    selectedNode: 'account', tab: 'preview', carousel: 0, mcp: null,
    modal: '', autoFollow: false, busy: '', publishing: false, publishError: '',
    actionError: '', tplDraft: '', modelSide: '', modelQ: '', modelResults: [],
    manual: null, historyOpen: false, login: null,
  };
  host.innerHTML = `<div class="wb-card xsp-loading"><span class="wb-spinner"></span>正在加载小红书平台运营…</div>`;
  host.onclick = onClick;
  host.oninput = onInput;
  host.onchange = onChange;
  host.onkeydown = onKeydown;
  onCleanup(() => {
    alive = false;
    clearTimeout(pollTimer);
    clearTimeout(loginTimer);
    host.onclick = null; host.oninput = null; host.onchange = null; host.onkeydown = null;
  });

  try {
    const accs = await api(`${API}/accounts`);
    S.accounts = accs.items || [];
    S.accountId = accs.default || (S.accounts[0] && S.accounts[0].id) || '';
    const aid = S.accountId;
    const [topics, works] = await Promise.all([
      api(`${API}/topics?account_id=${encodeURIComponent(aid)}`),
      api(`${API}/works?account_id=${encodeURIComponent(aid)}&limit=60`),
    ]);
    S.topics = topics.items || [];
    S.works = works.items || [];
    const wanted = String((ctx && ctx.query && ctx.query.get('work')) || '').trim();
    const pick = wanted || (S.works[0] && S.works[0].id) || '';
    if (pick) {
      try { await loadWork(pick, false); } catch (e) { S.actionError = errorDetail(e, '作品读取失败'); S.work = null; }
    }
    if (!alive) return;
    renderAll();
    refreshMcp().then(() => { if (alive) renderAll(); });
    if (S.work && S.work.status === 'generating') startPoll();
  } catch (e) {
    host.innerHTML = `<div class="wb-card xsp-loading"><strong>小红书平台运营加载失败</strong><p>${esc(errorDetail(e, '接口请求失败'))}</p><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="reload-page">${icon('refresh')} 重新加载</button></div>`;
  }
}

async function loadWork(id, syncHash = true) {
  const w = await api(`${API}/works/${encodeURIComponent(id)}`);
  S.work = w;
  if (w.account_id) S.accountId = w.account_id;
  S.selectedNode = w.status === 'generating'
    ? (runningNode(w) || 'topic')
    : (w.status === 'failed' ? (failedNode(w) || 'topic') : (w.status === 'published' ? 'publish' : 'copy'));
  S.autoFollow = w.status === 'generating';
  S.tab = 'preview';
  S.carousel = 0;
  S.tplDraft = '';
  S.modelSide = '';
  S.modelResults = [];
  S.modal = '';
  S.actionError = '';
  S.publishError = '';
  if (syncHash) history.replaceState(null, '', '#/xhs/platform?work=' + encodeURIComponent(id));
}

async function refreshWorks() {
  try {
    const r = await api(`${API}/works?account_id=${encodeURIComponent(S.accountId)}&limit=60`);
    S.works = r.items || [];
  } catch (_) { /* 列表刷新失败不影响当前作品 */ }
}

async function refreshMcp() {
  if (!S.accountId) return;
  try {
    S.mcp = await api(`${API}/mcp/status?account_id=${encodeURIComponent(S.accountId)}`);
  } catch (e) {
    S.mcp = { ok: false, message: errorDetail(e, '发布服务状态获取失败') };
  }
}

function stopLoginPoll() { clearTimeout(loginTimer); loginTimer = 0; }

async function openLoginModal() {
  S.login = { img: '', loading: true, error: '', needReset: !!(S.mcp && S.mcp.is_logged_in && !S.mcp.account_match) };
  S.modal = 'login';
  renderAll();
  await refreshMcp();
  S.login.needReset = !!(S.mcp && S.mcp.is_logged_in && !S.mcp.account_match);
  S.login.loading = false;
  if (alive) renderAll();
  if (!S.login.needReset) await fetchLoginQr();
}

async function fetchLoginQr() {
  stopLoginPoll();
  S.login = { ...(S.login || {}), img: '', loading: true, error: '', needReset: false };
  renderAll();
  try {
    const r = await api(`${API}/mcp/qrcode`, { timeout: 90000 });
    if (r.is_logged_in) {
      await refreshMcp();
      if (S.mcp && S.mcp.ok) { S.login = null; S.modal = ''; renderAll(); showToast('登录成功', 'ok'); return; }
      S.login.error = '发布服务已经登录，但账号不匹配；请关闭后重新选择「切换账号」。';
    } else if (r.img) {
      S.login.img = r.img;
      startLoginPoll();
    } else {
      S.login.error = '发布服务没有返回二维码，请稍后重试。';
    }
  } catch (e) {
    S.login.error = errorDetail(e, '获取二维码失败');
  }
  S.login.loading = false;
  if (alive) renderAll();
}

async function resetLoginAndQr() {
  stopLoginPoll();
  S.login = { ...(S.login || {}), loading: true, error: '', img: '', needReset: false };
  renderAll();
  try {
    await api(`${API}/mcp/login/reset`, { method: 'POST', timeout: 60000 });
    await fetchLoginQr();
  } catch (e) {
    S.login.loading = false; S.login.needReset = true; S.login.error = errorDetail(e, '清除登录失败');
    if (alive) renderAll();
  }
}

function startLoginPoll() {
  stopLoginPoll();
  const tick = async () => {
    if (!alive || S.modal !== 'login') return;
    try {
      await refreshMcp();
      if (S.mcp && S.mcp.ok) {
        S.login = null; S.modal = ''; stopLoginPoll(); renderAll(); showToast('登录成功，账号已匹配', 'ok', 3000);
        return;
      }
    } catch (_) { /* 下一轮再查 */ }
    loginTimer = setTimeout(tick, 3000);
  };
  loginTimer = setTimeout(tick, 3000);
}

/* ---------------- 渲染 ---------------- */

function renderAll() {
  if (!alive || !HOST) return;
  if (S.work) {
    const okStatus = S.work.status === 'ready' || S.work.status === 'published';
    const sel = S.work.images || [];
    S.carousel = sel.length ? Math.min(S.carousel, sel.length - 1) : 0;
  }
  HOST.innerHTML = `<div class="xsp">${renderHero()}${S.work ? renderWork(S.work) : renderWelcome()}${renderModal()}</div>`;
}

function renderHero() {
  const acc = account();
  const works = S.works.length;
  return `<section class="xsp-hero">
    <div class="xsp-hero-copy">
      <div class="xsp-eyebrow">${icon('spark', 'wb-ico--sm')} 小红书平台运营 · 第一期账号 ${esc(acc.name || '')}</div>
      <h2>让 AI 把一篇参数对比笔记做完，你只管审核和发布</h2>
      <p>选好账号后点「开始制作」：自动选题 → 真实机型与参数 → 对比图 → 标题正文 → 手机预览。每一步都看得见，哪里不满意就改哪里。</p>
    </div>
    <div class="xsp-hero-cta">
      <div class="xsp-hero-account">
        <span class="xsp-avatar">拍</span>
        <div><label for="xspAccount">运营账号</label><select id="xspAccount">${(S.accounts || []).map((a) => `<option value="${esc(a.id)}" ${a.id === S.accountId ? 'selected' : ''}>${esc(a.name)} · ${esc(a.xhs_id || '')}</option>`).join('')}</select></div>
      </div>
      <div class="xsp-hero-btns">
        <button type="button" class="wb-btn wb-btn--primary" data-action="start" data-busy="${S.busy === 'start' ? '1' : ''}" ${S.busy === 'start' ? 'disabled' : ''}>${icon('spark')} ${S.busy === 'start' ? '正在创建…' : '开始制作'}</button>
        <button type="button" class="wb-btn wb-btn--ghost" data-action="manual-open">${icon('doc')} 指定选题</button>
        <button type="button" class="wb-btn wb-btn--ghost" data-action="history-open">${icon('folder')} 历史作品${works ? ` <span class="xsp-count">${works}</span>` : ''}</button>
      </div>
      <div class="xsp-hero-meta"><span class="xsp-mcp-dot ${S.mcp && S.mcp.ok ? 'is-ok' : (S.mcp ? 'is-warn' : 'is-muted')}"></span>${esc(S.mcp ? mcpInline(S.mcp) : '发布服务检查中…')}<span class="xsp-hero-sep">·</span><span>${esc(acc.xhs_id || '')}</span></div>
    </div>
  </section>`;
}

function renderWelcome() {
  const tlist = S.topics.slice(0, 3).map((t) => `<li><strong>${esc(t.title_hint || '同价位参数对比')}</strong><span>${esc(t.left)} × ${esc(t.right)} · ${esc(t.date_label || '')}</span></li>`).join('');
  return `<div class="wb-card xsp-welcome">
    <div class="xsp-welcome-icon">${icon('spark')}</div>
    <h3>还没有作品，从今天的选题开始</h3>
    <p>点一次「开始制作」，AI 会自动选一个当前账号的选题，读图库真实参数、生成对比图和文案；制作完成后先在这里预览，再审核发布。</p>
    <div class="xsp-welcome-actions"><button type="button" class="wb-btn wb-btn--primary" data-action="start">${icon('spark')} 开始制作</button><button type="button" class="wb-btn wb-btn--ghost" data-action="manual-open">${icon('doc')} 指定机型和选题</button></div>
    ${tlist ? `<div class="xsp-welcome-topics"><div class="xsp-welcome-kicker">选题库 · 来自业务素材库</div><ul>${tlist}</ul></div>` : '<div class="xsp-welcome-topics">当前账号没有手机选题，请用「指定选题」手动选机型。</div>'}
  </div>`;
}

function renderWork(w) {
  const acc = account();
  const canPub = w.status === 'ready' && w.validation && w.validation.ok;
  return `<section class="xsp-work">
    <div class="xsp-work-head">
      <div class="xsp-work-headleft">
        <span class="xsp-status xsp-status--${esc(w.status)}"><i></i>${esc(statusLabel(w.status))}</span>
        <span class="xsp-work-title">${esc(w.title || (w.topic && w.topic.title_hint) || '同价位参数对比')}</span>
        <span class="xsp-work-id">${esc(w.id)} · 更新 ${esc(fmtDateTime(w.updated_at, { short: true }))}</span>
      </div>
      <div class="xsp-work-actions">
        ${w.status === 'failed' ? `<button type="button" class="wb-btn wb-btn--warn wb-btn--sm" data-action="retry">${icon('refresh')} 失败重试</button>` : ''}
        ${(w.status === 'ready' || w.status === 'published') ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="video-carry">${icon('video')} 带入图文视频</button>` : ''}
        <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="publish-open" ${w.status === 'generating' ? 'disabled' : ''}>${icon('arrow-up-right')} 发布</button>
      </div>
    </div>
    ${w.error ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><strong>制作卡在这一步</strong><span>${esc(w.error)}</span></div>${w.status === 'failed' ? `<button type="button" class="wb-btn wb-btn--warn wb-btn--sm" data-action="retry">重试</button>` : ''}</div>` : ''}
    ${S.actionError ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><strong>刚才的操作没有完成</strong><span>${esc(S.actionError)}</span></div><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="clear-error">知道了</button></div>` : ''}
    <div class="xsp-grid">
      <aside class="wb-card xsp-flow">${renderFlow(w)}</aside>
      <section class="xsp-center">${renderCenter(w)}</section>
      <aside class="wb-card xsp-adjust">${renderAdjust(w)}</aside>
    </div>
  </section>`;
}

function renderFlow(w) {
  const order = w.node_order || Object.keys(NODE_HINTS);
  const done = order.filter((k) => nodeOf(w, k).status === 'done').length;
  const pct = Math.round((done / order.length) * 100);
  const items = order.map((key, i) => {
    const n = nodeOf(w, key);
    const st = n.status || 'pending';
    const label = (n.label || (w.node_defs || []).find((d) => d.key === key) || {}).label || NODE_HINTS[key] ? ((n.label || (w.node_defs || []).find((d) => d.key === key) || {}).label || key) : key;
    const tip = n.summary || (st === 'running' ? '正在处理…' : NODE_HINTS[key] || '');
    const iconHtml = st === 'done' ? icon('check', 'wb-ico--sm') : st === 'failed' ? icon('alert', 'wb-ico--sm') : st === 'running' ? '<span class="xsp-mini-spin"></span>' : `<span class="xsp-step-num">${i + 1}</span>`;
    return `<button type="button" class="xsp-node is-${st} ${S.selectedNode === key ? 'is-selected' : ''}" data-node="${esc(key)}" title="${esc(tip)}">
      <span class="xsp-node-dot">${iconHtml}</span>
      <span class="xsp-node-text"><strong>${esc(n.label || key)}</strong><small>${esc(st === 'failed' ? (n.error || '失败，可重试') : tip)}</small></span>
    </button>`;
  }).join('');
  return `<div class="xsp-flow-top"><div><h3>制作流程</h3><span>${done} / ${order.length} 步完成</span></div><em>${pct}%</em></div>
    <div class="xsp-progress"><i style="width:${pct}%"></i></div>
    <div class="xsp-flow-list">${items}</div>
    <div class="xsp-flow-foot">${icon('info', 'wb-ico--sm')} 点任一步骤，在右侧调整它。重跑只影响受影响的下游节点。</div>`;
}

function renderCenter(w) {
  if (!w.images || !w.images.length) {
    const rk = runningNode(w) || S.selectedNode;
    return `<div class="wb-card xsp-centercard xsp-stage-empty">
      <span class="wb-spinner"></span>
      <h3>${w.status === 'failed' ? '制作中断' : 'AI 正在制作'}</h3>
      <p>${w.status === 'failed' ? '右侧可以看到失败原因，修好后点「失败重试」即可从断点继续。' : `当前节点：${esc(NODE_HINTS[rk] || rk)}`}</p>
      ${w.status === 'generating' ? '<div class="xsp-estimate">通常 10–30 秒；文案生成等模型调用会稍慢一些</div>' : ''}
    </div>`;
  }
  const tabs = `<div class="xsp-center-head">
    <div class="xsp-tabs">
      <button type="button" class="xsp-tab ${S.tab === 'preview' ? 'is-active' : ''}" data-tab="preview">笔记预览</button>
      <button type="button" class="xsp-tab ${S.tab === 'facts' ? 'is-active' : ''}" data-tab="facts">事实底稿</button>
    </div>
    <span class="xsp-center-meta">${w.images.length} 张图 · 1080×1440（3:4）</span>
  </div>`;
  if (S.tab === 'facts') return `${tabs}<div class="wb-card xsp-facts">${renderFacts(w)}</div>`;
  const imgs = w.images || [];
  const idx = Math.max(0, Math.min(S.carousel || 0, imgs.length - 1));
  const img = imgs[idx];
  const acc = account();
  const tt = validateText(w);
  const dots = imgs.map((_, i) => `<button type="button" class="xsp-dot ${i === idx ? 'is-active' : ''}" data-image-dot="${i}" aria-label="第 ${i + 1} 张图"></button>`).join('');
  const bodyHtml = (w.body || '').trim() ? esc(w.body).replace(/\r?\n/g, '<br>') : '<span class="xsp-placeholder">文案正在生成…</span>';
  const tagsHtml = safeTags(w).map((t) => `<span class="xsp-tag">#${esc(t)}</span>`).join('');
  return `${tabs}
    <div class="xsp-preview-wrap">
      <article class="xsp-phone" aria-label="小红书笔记预览">
        <div class="xsp-phone-status"><span>18:30</span><span class="xsp-phone-signal">▂▄▆ <i></i><i></i><i></i></span></div>
        <header class="xsp-phone-head">
          <span class="xsp-phone-back">${icon('chevron-left', 'wb-ico--sm')}</span>
          <span class="xsp-avatar xsp-avatar--sm">拍</span>
          <div class="xsp-phone-acc"><strong>${esc((w.account && w.account.name) || acc.name || '')}</strong><small>小红书号 ${esc((w.account && w.account.xhs_id) || acc.xhs_id || '')}</small></div>
          <span class="xsp-follow">关注</span>
        </header>
        <div class="xsp-carousel">
          <img src="${esc(img.url)}" alt="笔记图片 ${idx + 1}" />
          <button type="button" class="xsp-car-arrow xsp-car-prev" data-action="img-prev" aria-label="上一张">${icon('chevron-left', 'wb-ico--sm')}</button>
          <button type="button" class="xsp-car-arrow xsp-car-next" data-action="img-next" aria-label="下一张">${icon('chevron-right', 'wb-ico--sm')}</button>
          <span class="xsp-car-count">${idx + 1}/${imgs.length}</span>
        </div>
        <div class="xsp-dots">${dots}</div>
        <div class="xsp-note-body">
          <h3 class="xsp-note-title">${esc(w.title || '标题正在生成…')}</h3>
          <div class="xsp-note-text">${bodyHtml}</div>
          <div class="xsp-note-tags">${tagsHtml}</div>
          <div class="xsp-note-meta"><span>${esc((w.topic && w.topic.source) || '')}</span></div>
          <div class="xsp-note-foot"><span class="xsp-fake-input">说点什么...</span><span>♡</span><span>☆</span><span>💬</span></div>
        </div>
      </article>
      <div class="xsp-preview-side">
        <div class="xsp-preview-tip">${icon('info', 'wb-ico--sm')} 这就是发布后的笔记样式：${imgs.length} 张图、${tt.titleLen}/20 字标题、${tt.total}/1000 字正文+话题。</div>
        ${w.status === 'published' ? renderPublishedBadge(w) : ''}
        ${w.status === 'failed' ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><strong>当前失败</strong><span>${esc(w.error || '')}</span></div></div>` : ''}
      </div>
    </div>`;
}

function renderPublishedBadge(w) {
  const p = w.publish || {};
  return `<div class="xsp-published-card"><div class="xsp-published-title">${icon('check')} 已发布到小红书</div>
    <div class="xsp-published-rows"><span>note_id</span><strong>${esc(p.note_id || '待核对')}</strong><span>可见范围</span><strong>${esc(p.visibility || '')}</strong><span>发布时间</span><strong>${esc(fmtDateTime(p.published_at || ''))}</strong></div>
    ${p.verified ? `<div class="xsp-published-ok">已回读账号主页，按标题匹配到这篇笔记。</div>` : `<div class="xsp-published-warn">发布回执已收到；自动回读${p.verify_note ? '：' + esc(p.verify_note) : '暂未匹配到本次笔记'}，请到小红书账号里确认。</div>`}
    ${p.url ? `<a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(p.url)}" target="_blank" rel="noopener">${icon('external')} 打开笔记</a>` : ''}
  </div>`;
}

function renderFacts(w) {
  const f = w.facts || {};
  const price = f.price || {};
  const models = w.models || {};
  const rows = (w.analysis && w.analysis.rows) || [];
  const sel = new Set((w.analysis && w.analysis.selected) || w.selected_params || []);
  const selectedRows = rows.filter((r) => sel.has(r.name));
  return `<h3 class="xsp-facts-title">${icon('shield')} 事实底稿 · 可核验再发布</h3>
    <p class="xsp-facts-sub">参数来自图库公开规格；价格来自业务素材表并注明了截止日期。这里没有“实测”或编造的体验。</p>
    <div class="xsp-facts-block"><h4>价格（业务口径）</h4>
      ${price.left || price.right ? `<div class="xsp-price-two">
        <div><span>${esc((price.left || {}).display || '主型号')}</span><strong>${esc((price.left || {}).price_text || '未填写')}</strong><small>${esc((price.left || {}).condition || '')}</small></div>
        <div><span>${esc((price.right || {}).display || '对比型号')}</span><strong>${esc((price.right || {}).price_text || '未填写')}</strong><small>${esc((price.right || {}).condition || '')}</small></div>
      </div>` : '<p class="xsp-muted">未填写价格，AI 文案不会编造价格。</p>'}
      <div class="xsp-source-lines">${price.source ? `<span>来源：${esc(price.source)}</span>` : ''}${price.as_of ? `<span>截至：${esc(price.as_of)}</span>` : '<span class="xsp-warn-text">未填写截止日期</span>'}${price.note ? `<span>${esc(price.note)}</span>` : ''}</div>
    </div>
    ${selectedRows.length ? `<div class="xsp-facts-block"><h4>已选入对比的参数（${selectedRows.length} 项）</h4><div class="xsp-mini-table"><div class="xsp-mini-head"><span>参数</span><span>${esc((models.left || {}).name || '主型号')}</span><span>${esc((models.right || {}).name || '对比型号')}</span></div>${selectedRows.map((r) => `<div class="xsp-mini-row"><span>${esc(r.label)}</span><span>${esc(r.left)}</span><span>${esc(r.right)}</span></div>`).join('')}</div></div>` : ''}
    ${(w.analysis && w.analysis.missing_fields || []).length ? `<div class="xsp-facts-block"><h4>图库缺少、未参与对比</h4><p class="xsp-muted">${esc(w.analysis.missing_fields.join('；'))}</p></div>` : ''}
    ${(w.data_notes || []).length ? `<div class="xsp-facts-block"><h4>素材提示</h4><p class="xsp-muted">${esc(w.data_notes.join('；'))}</p></div>` : ''}
    <div class="xsp-facts-block"><h4>来源</h4><div class="xsp-source-lines"><span>${esc(w.topic && w.topic.source || '')}</span><span>${esc(f.source || '图库公开参数')}</span>${(f.extra_facts || []).map((x) => `<span>${esc(x)}</span>`).join('')}</div></div>
    ${(w.revisions || []).length ? `<details class="xsp-revisions"><summary>操作记录（${w.revisions.length}）</summary>${w.revisions.slice(-12).reverse().map((r) => `<div><time>${esc(fmtDateTime(r.at, { short: true }))}</time><span>${esc(r.note)}</span></div>`).join('')}</details>` : ''}`;
}

/* ---------------- 右侧节点调整 ---------------- */

function nodeHeader(key) {
  const labels = { account: '账号定位', topic: '选题', models: '对比机型', data: '数据采集', analysis: '参数差异', images: '图片生成', copy: '文案生成', compose: '合成作品', publish: '审核发布' };
  return `<div class="xsp-adjust-head"><div><span class="xsp-eyebrow">节点调整</span><h3>${esc(labels[key] || key)}</h3></div><span class="xsp-node-badge">${esc(labels[key] || key)}</span></div>`;
}

function renderAdjust(w) {
  const key = S.selectedNode || 'copy';
  const locked = w.status === 'generating';
  if (locked) {
    return `${nodeHeader(key)}<div class="xsp-lock">${icon('clock')} 正在制作中…<p>这个节点正在执行或等待执行，完成后即可修改。左侧和中间预览会实时刷新。</p></div>`;
  }
  if (w.status === 'published') {
    return `${nodeHeader(key)}<div class="xsp-lock">${icon('check')} 这篇作品已经发布。<p>为避免线上内容与后台不一致，已发布作品不能继续改；请新建一条作品。</p></div>${key === 'publish' ? renderPublishNode(w) : ''}`;
  }
  try {
    switch (key) {
      case 'account': return nodeHeader(key) + renderAccountNode(w);
      case 'topic': return nodeHeader(key) + renderTopicNode(w);
      case 'models': return nodeHeader(key) + renderModelsNode(w);
      case 'data': return nodeHeader(key) + renderDataNode(w);
      case 'analysis': return nodeHeader(key) + renderAnalysisNode(w);
      case 'images': return nodeHeader(key) + renderImagesNode(w);
      case 'copy': return nodeHeader(key) + renderCopyNode(w);
      case 'compose': return nodeHeader(key) + renderComposeNode(w);
      case 'publish': return nodeHeader(key) + renderPublishNode(w);
      default: return nodeHeader('copy') + renderCopyNode(w);
    }
  } catch (e) {
    return `${nodeHeader(key)}<div class="xsp-lock">${icon('alert')} 面板渲染异常：${esc(errorDetail(e))}</div>`;
  }
}

function renderAccountNode(w) {
  const a = w.account || {};
  return `<div class="xsp-kv"><span>账号</span><strong>${esc(a.name || '')}</strong><span>小红书号</span><strong>${esc(a.xhs_id || '')}</strong></div>
    <h4 class="xsp-sub">账号定位</h4><p class="xsp-prose">${esc(a.positioning || '')}</p>
    <h4 class="xsp-sub">重点方向</h4><ul class="xsp-bullets">${(a.pillars || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4 class="xsp-sub">内容底线</h4><ul class="xsp-bullets">${(a.voice_rules || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <details class="xsp-details"><summary>查看账号提示词</summary><pre>${esc(a.system_prompt || '使用默认账号提示词')}</pre></details>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 账号人设、提示词、默认模板均按账号独立配置，后续复刻其他 4 个账号互不影响。</p>`;
}

function renderTopicNode(w) {
  const t = w.topic || {};
  const cur = t.id || '';
  const others = (S.topics || []).filter((x) => x.id !== cur);
  return `<div class="xsp-topic-now"><span class="xsp-eyebrow">当前选题</span><strong>${esc(t.title_hint || '同价位参数对比')}</strong><p>${esc(t.angle || '')}</p><div class="xsp-source-lines"><span>${esc(t.source || '')}</span>${t.date_label ? `<span>${esc(t.date_label)}</span>` : ''}</div></div>
    <div class="xsp-btn-row"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="reroll-topic" ${(S.topics.length < 2 && w.mode !== 'manual') ? 'disabled' : ''}>${icon('refresh')} 换一个选题</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="manual-open">${icon('doc')} 指定选题</button></div>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 换题会重新取机型、参数、图片和文案；已经手动改过的文案会被新题覆盖。</p>
    ${others.length ? `<h4 class="xsp-sub">选题库（业务素材表）</h4><div class="xsp-topic-list">${others.map((x) => `<button type="button" class="xsp-topic-item" data-action="pick-topic" data-topic-id="${esc(x.id)}"><strong>${esc(x.title_hint || '')}</strong><small>${esc(x.date_label || '')} · ${esc(x.left || '')} × ${esc(x.right || '')}</small></button>`).join('')}</div>` : ''}`;
}

function modelSearchHtml(side) {
  if (S.modelSide !== side) return '';
  const results = S.modelResults || [];
  return `<div class="xsp-model-search"><div class="xsp-search-line"><input type="text" data-model-query="1" id="xspModelQ" placeholder="搜图库机型，如：小米 15" value="${esc(S.modelQ || '')}" /><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="model-search">搜索</button></div>
    ${results.length ? `<div class="xsp-search-results">${results.map((m) => `<button type="button" data-action="model-pick" data-side="${side}" data-mid="${esc(m.model_id)}" data-name="${esc(m.name)}">${esc(m.name)}<small>${esc(m.brand || '')} · ${esc(m.launch_time || '')}</small></button>`).join('')}</div>` : (S.modelSearched ? '<p class="xsp-muted">图库没搜到，换个关键词试试。</p>' : '<p class="xsp-muted">在图库 1,278 个真实型号里搜索。点中结果后立即更换并重新取数。</p>')}
  </div>`;
}

function renderModelsNode(w) {
  const t = w.topic || {}; const models = w.models || {}; const interactive = w.status !== 'published' && w.status !== 'generating';
  const sideCard = (side, label) => {
    const m = models[side] || {}; const st = t[side] || {};
    return `<div class="xsp-model-card"><div class="xsp-model-head"><span class="xsp-eyebrow">${label}</span><span class="xsp-model-id">图库 ${esc(m.model_id || st.model_id || '')}</span></div>
      <strong>${esc(m.name || st.display || '待解析')}</strong><small>${esc(m.brand || '')} ${m.launch_time ? '· ' + esc(m.launch_time) : ''}</small>
      <div class="xsp-model-facts"><span>${esc(st.condition || '')}</span><span>${esc(st.price_text || '价格未填写')}</span></div>
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="model-open" data-side="${side}" ${interactive ? '' : 'disabled'}>${icon('search')} 更换${label}</button>
      ${modelSearchHtml(side)}
    </div>`;
  };
  return `${sideCard('left', '主型号')}${sideCard('right', '对比型号')}
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 更换机型会从图库重新读取真实参数和白底图；旧价格不会沿用到新机型，请重新填写。</p>
    <div class="xsp-price-form"><h4 class="xsp-sub">价格事实（业务填写）</h4>
      <div class="xsp-price-two"><label>主型号价格<input type="text" id="xspPriceL" value="${esc(t.left && t.left.price_text || '')}" placeholder="如：约 1800–2000 元" /></label><label>对比型号价格<input type="text" id="xspPriceR" value="${esc(t.right && t.right.price_text || '')}" placeholder="如：约 1900–2100 元" /></label></div>
      <label>价格截至<input type="date" id="xspPriceAsOf" value="${esc(t.price_as_of || '')}" /></label>
      <label>价格来源<input type="text" id="xspPriceSource" value="${esc(t.price_source || '')}" placeholder="如：飞书素材表 · 12月22日" /></label>
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="save-price">${icon('check')} 保存价格并重写正文</button>
      <p class="xsp-hint">只保存业务给出的真实价格；没填就留空，AI 不会编价格。</p>
    </div>`;
}

function renderDataNode(w) {
  const f = w.facts || {}; const p = f.price || {}; const m = w.models || {};
  const lp = Object.keys((m.left || {}).params || {}).length; const rp = Object.keys((m.right || {}).params || {}).length;
  return `<div class="xsp-kv"><span>主型号参数</span><strong>${lp} 项</strong><span>对比机型参数</span><strong>${rp} 项</strong><span>白底图</span><strong>${Object.keys(w.model_images || {}).length} 张</strong></div>
    <h4 class="xsp-sub">价格来源</h4><div class="xsp-source-lines">${p.source ? `<span>${esc(p.source)}</span>` : '<span class="xsp-warn-text">未填价格来源</span>'}${p.as_of ? `<span>截至 ${esc(p.as_of)}</span>` : '<span class="xsp-warn-text">未填价格日期</span>'}${p.note ? `<span>${esc(p.note)}</span>` : ''}</div>
    <h4 class="xsp-sub">参数来源</h4><p class="xsp-prose">${esc(f.source || '图库公开参数（model-asset-table）')}。图库实时只读读取；不是手写数据。</p>
    ${(w.data_notes || []).length ? `<div class="xsp-banner xsp-banner--warn">${icon('alert')}<div><span>${esc(w.data_notes.join('；'))}</span></div></div>` : ''}
    <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="regenerate-data">${icon('refresh')} 重新读取图库参数与图片</button>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 参数以图库当前返回为准；没有收录的字段会明确跳过，不会补猜。</p>`;
}

function renderAnalysisNode(w) {
  const a = w.analysis || {}; const rows = a.rows || []; const sel = new Set(a.selected || w.selected_params || []);
  const avail = rows.filter((r) => r.available).length;
  return `<p class="xsp-prose">${esc(a.summary || '')}</p>
    <div class="xsp-param-tools"><span>已选 <strong>${sel.size}</strong> / ${avail} 项</span><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="params-all">全选差异</button></div>
    <div class="xsp-param-list">${rows.map((r) => {
      const checked = sel.has(r.name);
      const tags = `${r.same ? '<em class="xsp-chip">同值</em>' : ''}${r.missing ? '<em class="xsp-chip xsp-chip--warn">缺数据</em>' : ''}`;
      return `<label class="xsp-param-item ${r.missing ? 'is-disabled' : ''}"><input type="checkbox" data-param-check value="${esc(r.name)}" ${checked ? 'checked' : ''} ${r.missing ? 'disabled' : ''} />
        <span class="xsp-param-text"><strong>${esc(r.label)} ${tags}</strong><small title="${esc(r.left + ' ⇄ ' + r.right)}">${esc(short(r.left, 24))} ⇄ ${esc(short(r.right, 24))}</small></span></label>`;
    }).join('')}</div>
    <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="apply-params">${icon('refresh')} 应用选中参数并重新生成</button>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 改参数会重画对比图和重写正文；标题与话题保留。</p>`;
}

function renderImagesNode(w) {
  const d = w.design || {}; const cover = d.cover || {}; const tpls = w.template_labels || { paper: '纸感编辑部', night: '暗夜硬核', mint: '薄荷参数派' };
  const curTpl = S.tplDraft || w.template || d.template || 'paper';
  return `<div class="xsp-tpl-grid">${Object.entries(tpls).map(([k, v]) => `<label class="xsp-tpl"><input type="radio" name="xspTpl" value="${esc(k)}" ${curTpl === k ? 'checked' : ''} /><span class="xsp-tpl-swatch xsp-tpl-swatch--${esc(k)}"></span><span>${esc(v)}</span></label>`).join('')}</div>
    <label class="xsp-field"><span>修改意见 <small>（选填）</small></span><textarea id="xspImgFeedback" rows="2" placeholder="如：深色一点、标题大一点、简洁一点">${esc(d.feedback || '')}</textarea></label>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 页面内可应用：深色/浅色/薄荷、标题大/小、简洁模式。其他意见可以配合换模板。</p>
    ${(d.feedback_applied || []).length ? `<div class="xsp-applied">${icon('check', 'wb-ico--sm')} 已应用：${esc(d.feedback_applied.join('；'))}</div>` : ''}
    <div class="xsp-btn-row"><button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="regenerate-images">${icon('refresh')} 按模板 / 意见重生成图片</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="regenerate-cover">${icon('refresh')} 只重新生成封面</button></div>
    <details class="xsp-details"><summary>封面文字（可改后单独重生成封面）</summary>
      <label class="xsp-field"><span>上方小标签</span><input type="text" id="xspCoverKicker" value="${esc(cover.kicker || '')}" /></label>
      <label class="xsp-field"><span>封面大标题</span><textarea id="xspCoverHeadline" rows="2">${esc(cover.headline || '')}</textarea></label>
      <label class="xsp-field"><span>副标题</span><input type="text" id="xspCoverSubline" value="${esc(cover.subline || '')}" /></label>
    </details>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 只换封面不会改动两张对比图；换模板会重画全部图片。</p>`;
}

function renderCopyNode(w) {
  const tt = validateText(w); const meta = w.copy_meta || {};
  const engine = meta.engine === 'deepseek' ? 'DeepSeek 生成' : (meta.engine === 'rule_fallback' ? '规则模板（LLM 不可用时兜底）' : '');
  return `<div class="xsp-copy-edit">
      <label class="xsp-field"><span>标题 <em id="xspTitleCount">${tt.titleLen} / 20 字</em></span><input type="text" id="xspCopyTitle" value="${esc(w.title || '')}" maxlength="60" /></label>
      <label class="xsp-field"><span>正文 <em id="xspBodyCount">${tt.bodyLen} 字</em></span><textarea id="xspCopyBody" rows="12">${esc(w.body || '')}</textarea></label>
      <label class="xsp-field"><span>话题标签 <em>空格或逗号分隔，不要 # </em></span><input type="text" id="xspCopyTags" value="${esc(safeTags(w).join(' '))}" /></label>
      <div class="xsp-copy-meta"><span id="xspCopyTotal">正文+话题约 ${tt.total} / 1000 字</span>${engine ? `<span>${esc(engine)}</span>` : ''}</div>
      <div class="xsp-btn-row"><button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="save-copy">${icon('check')} 保存修改</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="copy-reload">${icon('refresh')} 还原到上次保存</button></div>
    </div>
    <hr class="xsp-hr" />
    <label class="xsp-field"><span>AI 调整意见 <small>（选填）</small></span><textarea id="xspCopyFeedback" rows="2" placeholder="如：更口语一点、少用 emoji、别写太绝对"></textarea></label>
    <div class="xsp-btn-grid"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="copy-reroll" data-target="all">${icon('spark')} 重新生成全文</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="copy-reroll" data-target="title">只换标题</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="copy-reroll" data-target="body">重写正文</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="copy-reroll" data-target="tags">换话题</button></div>
    ${meta.note ? `<p class="xsp-hint">${icon('info', 'wb-ico--sm')} 上次降级原因：${esc(meta.note)}</p>` : ''}`;
}

function renderComposeNode(w) {
  const v = w.validation || { ok: false, checks: [] };
  return `<p class="xsp-prose">${v.ok ? '发布前预检全部通过，可以进入审核发布。' : '还有预检项未通过，修好后才会允许发布。'}</p>
    ${checkList(v.checks)}
    <div class="xsp-hint">${icon('info', 'wb-ico--sm')} 发布动作必须由你在「审核发布」节点主动触发；系统不会自动发帖。</div>`;
}

function renderPublishNode(w) {
  const m = S.mcp || { ok: false, message: '状态检查中…' };
  const p = w.publish || {};
  const last = p.last_attempt || {};
  const can = w.status === 'ready' && w.validation && w.validation.ok;
  return `<div class="xsp-mcp-card ${m.ok ? 'is-ok' : 'is-warn'}">
      <div class="xsp-mcp-head">${icon(m.ok ? 'check' : 'alert', 'wb-ico--sm')}<strong>${m.ok ? '小红书发布服务已连接' : '发布服务暂未就绪'}</strong><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="refresh-mcp">刷新</button></div>
      <p>${esc(m.message || '')}</p>
      ${m.username ? `<small>当前登录：${esc(m.username)} · 目标账号：${esc(m.expected || account().name || '')}${m.version ? ' · MCP ' + esc(m.version) : ''}</small>` : ''}
      ${m.ok ? '' : `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="login-open" style="margin-top:6px">${icon('refresh')} 扫码登录${esc(m.is_logged_in && !m.account_match ? ' / 切换账号' : '阿拍')}</button>`}
    </div>
    ${w.validation ? checkList(w.validation.checks) : ''}
    ${last.status === 'failed' ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><strong>上一次发布没有收到成功回执</strong><span>${esc(last.error || '请先到小红书确认是否已经发出，再决定是否重试。')}</span></div></div>` : ''}
    ${p.published_at ? renderPublishedBadge(w) : `<button type="button" class="wb-btn wb-btn--primary wb-btn--lg xsp-publish-main" data-action="publish-open" ${can ? '' : 'disabled'}>${icon('arrow-up-right')} 审核满意，去发布</button>
      ${!can ? `<p class="xsp-hint">${icon('info', 'wb-ico--sm')} 预检通过后这里才可以发布；当前状态：${esc(statusLabel(w.status))}</p>` : ''}`}
    <p class="xsp-hint">${icon('shield', 'wb-ico--sm')} 发布前会再次核对：标题 ≤20 字、正文+话题 ≤1000 字、无“实测/上手”等表述、图片齐全、MCP 登录账号与账号一致。发布时声明「含 AI 合成内容」。</p>`;
}

/* ---------------- 弹窗 ---------------- */

function renderModal() {
  if (!S.modal) return '';
  let inner = '';
  if (S.modal === 'history') inner = renderHistoryModal();
  else if (S.modal === 'manual') inner = renderManualModal();
  else if (S.modal === 'publish') inner = renderPublishModal();
  else if (S.modal === 'login') inner = renderLoginModal();
  return `<div class="xsp-modal-backdrop" data-action="modal-backdrop"><div class="xsp-modal xsp-modal--${esc(S.modal)}">${inner}</div></div>`;
}

function renderHistoryModal() {
  const list = S.works || [];
  return `<div class="xsp-modal-head"><h3>${icon('folder')} 历史作品</h3><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="modal-close">关闭</button></div>
    ${list.length ? `<div class="xsp-history-list">${list.map((x) => `<button type="button" class="xsp-history-item ${S.work && S.work.id === x.id ? 'is-current' : ''}" data-action="open-work" data-work-id="${esc(x.id)}">
        <span class="xsp-history-thumb">${x.cover_url ? `<img src="${esc(x.cover_url)}" alt="" loading="lazy" />` : icon('doc')}</span>
        <span class="xsp-history-main"><strong>${esc(x.title || x.topic || '同价位参数对比')}</strong><small>${esc(x.left)} × ${esc(x.right)}</small><small>${esc(x.id)} · ${esc(fmtDateTime(x.updated_at, { short: true }))}</small></span>
        <span class="xsp-status-pill xsp-status-pill--${esc(x.status)}">${esc(statusLabel(x.status))}</span>
      </button>`).join('')}</div>` : '<p class="xsp-muted">还没有历史作品。</p>'}
    <p class="xsp-hint">点任意一条继续预览、修改，或回到「开始制作」新建一条。</p>`;
}

function manualDefault() {
  return { left: null, right: null, queries: { left: '', right: '' }, results: { left: [], right: [] },
    form: { title_hint: '', angle: '', left_condition: '二手', right_condition: '全新', left_price_text: '', right_price_text: '', price_as_of: '', price_source: '', price_note: '' } };
}

function renderManualModal() {
  const m = S.manual || manualDefault();
  const sideBlock = (side, label) => {
    const picked = m[side]; const res = m.results[side] || [];
    return `<div class="xsp-manual-side"><div class="xsp-eyebrow">${label}</div>
      ${picked ? `<div class="xsp-picked">${icon('check', 'wb-ico--sm')}<strong>${esc(picked.name)}</strong><small>图库 ID ${esc(picked.model_id)}</small></div>` : ''}
      <div class="xsp-search-line"><input type="text" data-manual-query="${side}" value="${esc(m.queries[side] || '')}" placeholder="搜机型，如：小米 15 / OPPO Find X9" /><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="manual-search" data-side="${side}">${icon('search')} 搜图库</button></div>
      ${res.length ? `<div class="xsp-search-results">${res.map((x) => `<button type="button" data-action="manual-pick" data-side="${side}" data-mid="${esc(x.model_id)}"><strong>${esc(x.name)}</strong><small>${esc(x.brand || '')} · ${esc(x.launch_time || '')} · #${esc(x.model_id)}</small></button>`).join('')}</div>` : ''}
      <label class="xsp-field"><span>成色 / 版本 <small>（写进对比标题）</small></span><input type="text" data-manual-field="${side}_condition" value="${esc(m.form[side + '_condition'] || '')}" placeholder="${side === 'left' ? '二手 99 新' : '全新'}" /></label>
      <label class="xsp-field"><span>价格 <small>（没有核实就留空）</small></span><input type="text" data-manual-field="${side}_price_text" value="${esc(m.form[side + '_price_text'] || '')}" placeholder="如：约 1800–2000 元" /></label>
    </div>`;
  };
  return `<div class="xsp-modal-head"><div><span class="xsp-eyebrow">业务指定选题</span><h3>选两款真实机型，自己定题</h3></div><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="modal-close">关闭</button></div>
    <p class="xsp-modal-sub">机型从图库真实型号里选。价格来自你填的业务事实；没填就写“未提供”，AI 不会编。参数与白底图仍从图库自动读取。</p>
    <div class="xsp-manual-two">${sideBlock('left', '主型号')}${sideBlock('right', '对比型号')}</div>
    <label class="xsp-field"><span>选题标题 <small>（选填）</small></span><input type="text" data-manual-field="title_hint" value="${esc(m.form.title_hint || '')}" placeholder="如：同预算二手旗舰 vs 全新中端机" /></label>
    <label class="xsp-field"><span>切入角度 <small>（选填）</small></span><textarea rows="2" data-manual-field="angle" placeholder="想让 AI 重点讲什么差异？">${esc(m.form.angle || '')}</textarea></label>
    <div class="xsp-manual-two"><label class="xsp-field"><span>价格截至日期</span><input type="date" data-manual-field="price_as_of" value="${esc(m.form.price_as_of || '')}" /></label><label class="xsp-field"><span>价格来源</span><input type="text" data-manual-field="price_source" value="${esc(m.form.price_source || '')}" placeholder="如：飞书素材表 · 12月24日" /></label></div>
    <div class="xsp-btn-row xsp-modal-actions"><button type="button" class="wb-btn wb-btn--primary" data-action="manual-create" ${(m.left && m.right) ? '' : 'disabled'}>${icon('spark')} 开始制作这条笔记</button><span class="xsp-muted">需要先选好主型号和对比型号</span></div>`;
}

function renderPublishModal() {
  const w = S.work;
  if (!w) return '';
  const v = w.validation || { ok: false, checks: [] };
  const m = S.mcp || { ok: false, message: '状态检查中…' };
  const last = (w.publish || {}).last_attempt || {};
  const prevFail = last.status === 'failed';
  const can = v.ok && m.ok && !S.publishing;
  return `<div class="xsp-modal-head"><div><span class="xsp-eyebrow">发布确认</span><h3>确认发布到 ${esc(account().name || '')}</h3></div><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="modal-close" ${S.publishing ? 'disabled' : ''}>关闭</button></div>
    <div class="xsp-modal-note"><strong>${esc(w.title || '')}</strong><span>${w.images.length} 张图 · 小红书号 ${esc(account().xhs_id || '')} · 账号「${esc(account().name || '')}」</span></div>
    ${checkList(v.checks)}
    <div class="xsp-mcp-card ${m.ok ? 'is-ok' : 'is-warn'}"><div class="xsp-mcp-head">${icon(m.ok ? 'check' : 'alert', 'wb-ico--sm')}<strong>${m.ok ? '账号匹配，可以发布' : '还不能发布'}</strong></div><p>${esc(m.message || '')}</p>${m.username ? `<small>MCP 当前登录：${esc(m.username)} · 目标：${esc(m.expected || account().name || '')}</small>` : ''}${m.ok ? '' : `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="login-open" style="margin-top:6px">${icon('refresh')} ${m.is_logged_in && !m.account_match ? '切换账号（扫码）' : '扫码登录阿拍'}</button>`}</div>
    ${S.publishError ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><strong>发布没有完成</strong><span>${esc(S.publishError)}</span></div></div>` : ''}
    ${prevFail ? `<label class="xsp-confirm-check"><input type="checkbox" id="xspDupCheck" /> 我已登录小红书确认上一次没有发出去，同意继续发布</label>` : ''}
    <label class="xsp-field"><span>可见范围</span><select id="xspPubVis"><option value="公开可见">公开可见（默认）</option><option value="仅自己可见">仅自己可见（先看效果）</option><option value="仅互关好友可见">仅互关好友可见</option></select></label>
    <div class="xsp-ai-note">${icon('shield', 'wb-ico--sm')} 会同时声明「笔记含 AI 合成内容」；发布后系统会回读账号主页并保存结果。</div>
    ${S.publishing ? `<div class="xsp-publishing"><span class="wb-spinner"></span>正在通过小红书 MCP 发布，请不要关闭页面…</div>` : ''}
    <div class="xsp-btn-row xsp-modal-actions"><button type="button" class="wb-btn wb-btn--ghost" data-action="modal-close">再检查一下</button><button type="button" class="wb-btn wb-btn--primary" data-action="publish-confirm" ${can ? '' : 'disabled'}>${icon('arrow-up-right')} 确认发布</button></div>
    <p class="xsp-hint">发布后不能重复点；如果遇到结果不明的超时，请先到小红书确认是否已发出。</p>`;
}

function renderLoginModal() {
  const l = S.login || { img: '', loading: false, error: '', needReset: false };
  const m = S.mcp || {};
  return `<div class="xsp-modal-head"><div><span class="xsp-eyebrow">小红书发布服务</span><h3>扫码登录 ${esc(account().name || '')}</h3></div><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="modal-close">关闭</button></div>
    <p class="xsp-modal-sub">打开小红书 App → 我 → 左上角「扫一扫」，扫下面的二维码。登录后发布服务会绑定到「${esc(account().name || '')}」，页面会自动刷新状态。</p>
    ${m.ok ? `<div class="xsp-banner xsp-banner--ok xsp-banner--warn" style="background:#eefaf4;color:var(--wb-accent-ink)">${icon('check')} 当前 MCP 已登录且账号一致：${esc(m.username || '')}</div>` : ''}
    ${l.needReset ? `<div class="xsp-confirm-check">${icon('alert')}<span>当前发布服务登录的是「${esc(m.username || '')}」，与目标账号「${esc(m.expected || account().name || '')}」不一致。取得新二维码前需要先清除这个 MCP 的登录会话；只影响发布服务，不影响其他地方的小红书登录。</span></div>` : ''}
    ${l.error ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><span>${esc(l.error)}</span></div></div>` : ''}
    ${l.loading ? `<div class="xsp-publishing"><span class="wb-spinner"></span>正在向发布服务获取二维码…</div>` : ''}
    ${l.img ? `<div class="xsp-qr-wrap"><img src="${esc(l.img)}" alt="小红书登录二维码" class="xsp-qr" /><p>二维码有效期约 5 分钟，过期就关闭再打开一次。</p></div>` : ''}
    <div class="xsp-btn-row xsp-modal-actions">
      ${l.needReset ? `<button type="button" class="wb-btn wb-btn--primary" data-action="login-reset-qr" ${l.loading ? 'disabled' : ''}>${icon('refresh')} 清除当前登录并获取二维码</button>` : `<button type="button" class="wb-btn wb-btn--primary" data-action="login-fetch-qr" ${l.loading ? 'disabled' : ''}>${icon('refresh')} ${l.img ? '刷新二维码' : '获取登录二维码'}</button>`}
    </div>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 登录全程只需要这一次扫码；之后发布时不需要再登录。二维码只用于本次绑定，不会保存到作品里。</p>`;
}

/* ---------------- 输入事件 ---------------- */

function updateCopyCounters() {
  const t = document.getElementById('xspCopyTitle'); const b = document.getElementById('xspCopyBody'); const g = document.getElementById('xspCopyTags');
  if (!t || !b || !g) return;
  const tags = g.value.split(/[\s,，#]+/).map((x) => x.trim()).filter(Boolean);
  const total = b.value.length + tags.reduce((n, x) => n + x.length + 2, 0) + 2;
  const tc = document.getElementById('xspTitleCount'); const bc = document.getElementById('xspBodyCount'); const cc = document.getElementById('xspCopyTotal');
  if (tc) tc.textContent = `${t.value.length} / 20 字`;
  if (bc) bc.textContent = `${b.value.length} 字`;
  if (cc) cc.textContent = `正文+话题约 ${total} / 1000 字${total > 1000 ? '（超了）' : ''}`;
}

function onInput(e) {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.id === 'xspCopyTitle' || t.id === 'xspCopyBody' || t.id === 'xspCopyTags') updateCopyCounters();
  if (t.dataset.manualField) S.manual.form[t.dataset.manualField] = t.value;
  if (t.dataset.manualQuery) S.manual.queries[t.dataset.manualQuery] = t.value;
  if (t.dataset.modelQuery) S.modelQ = t.value;
}

function onChange(e) {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.id === 'xspAccount') {
    S.accountId = t.value;
    S.work = null; S.modal = ''; S.selectedNode = 'account';
    S.topics = []; S.works = []; S.mcp = null;
    renderAll();
    Promise.all([
      api(`${API}/topics?account_id=${encodeURIComponent(S.accountId)}`),
      api(`${API}/works?account_id=${encodeURIComponent(S.accountId)}&limit=60`),
    ]).then(async ([tp, ws]) => {
      if (!alive) return;
      S.topics = tp.items || []; S.works = ws.items || [];
      if (S.works[0]) await loadWork(S.works[0].id, false);
      await refreshMcp();
      if (alive) { renderAll(); if (S.work && S.work.status === 'generating') startPoll(); }
    }).catch((err) => { if (alive) { S.actionError = errorDetail(err); renderAll(); } });
    return;
  }
  if (t.name === 'xspTpl') { S.tplDraft = t.value; return; }
}

function onKeydown(e) {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (e.key === 'Escape' && S.modal && !S.publishing) { S.modal = ''; renderAll(); return; }
  if (e.key !== 'Enter') return;
  if (t.dataset.modelQuery) { e.preventDefault(); doModelSearch(); }
  if (t.dataset.manualQuery) { e.preventDefault(); doManualSearch(t.dataset.manualQuery); }
}

/* ---------------- 动作 ---------------- */

function busyStart() { S.busy = 'start'; renderAll(); }

async function doStart() {
  if (S.busy) return;
  S.busy = 'start'; S.actionError = ''; renderAll();
  try {
    const w = await api(`${API}/works`, { method: 'POST', body: { account_id: S.accountId, mode: 'auto' }, timeout: 60000 });
    await loadWork(w.id, true);
    await refreshWorks();
    S.busy = '';
    renderAll();
    startPoll();
  } catch (e) {
    S.busy = ''; S.actionError = errorDetail(e, '创建作品失败'); renderAll();
    showToast(S.actionError, 'error', 5000);
  }
}

async function reloadWork() {
  if (!S.work) return;
  const id = S.work.id;
  try {
    const w = await api(`${API}/works/${encodeURIComponent(id)}`);
    if (S.work && S.work.id === id) { S.work = w; renderAll(); }
    if (S.work && S.work.status === 'generating') startPoll();
  } catch (e) { showToast(errorDetail(e, '刷新失败'), 'error'); }
}

function startPoll() {
  clearTimeout(pollTimer);
  const tick = async () => {
    if (!alive || !S.work) return;
    const wid = S.work.id;
    try {
      const w = await api(`${API}/works/${encodeURIComponent(wid)}`);
      if (!alive || !S.work || S.work.id !== wid) return;
      S.work = w;
      if (w.status === 'generating') {
        if (S.autoFollow) {
          const rk = runningNode(w);
          if (rk) S.selectedNode = rk;
        }
        renderAll();
        pollTimer = setTimeout(tick, 900);
      } else {
        if (w.status === 'ready') showToast('制作完成，先看手机预览，再决定是否发布', 'ok', 3600);
        if (w.status === 'failed') { if (S.autoFollow) { const fk = failedNode(w); if (fk) S.selectedNode = fk; } showToast(w.error || '制作中断', 'error', 5000); }
        await refreshWorks();
        await refreshMcp();
        if (alive) renderAll();
      }
    } catch (e) {
      pollTimer = setTimeout(tick, 2500);
    }
  };
  pollTimer = setTimeout(tick, 600);
}

async function doRegenerate(node, payload = {}) {
  if (!S.work) return;
  S.actionError = ''; S.autoFollow = false;
  const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', body: { node, ...payload }, timeout: 120000 });
  S.work = w;
  S.selectedNode = node === 'cover' ? 'images' : node;
  renderAll();
  startPoll();
}

async function doModelSearch() {
  const q = (S.modelQ || '').trim();
  if (!q) { showToast('输入机型关键词再搜索', 'info'); return; }
  try {
    S.modelSearched = true;
    const r = await api(`${API}/models/search?q=${encodeURIComponent(q)}`);
    S.modelResults = r.items || [];
    renderAll();
  } catch (e) { S.actionError = errorDetail(e); renderAll(); showToast(S.actionError, 'error'); }
}

async function doManualSearch(side) {
  const q = (S.manual.queries[side] || '').trim();
  if (!q) { showToast('输入机型关键词再搜索', 'info'); return; }
  try {
    const r = await api(`${API}/models/search?q=${encodeURIComponent(q)}`);
    S.manual.results[side] = r.items || [];
    renderAll();
  } catch (e) { showToast(errorDetail(e), 'error'); }
}

async function flushCopy() {
  const w = S.work; if (!w) return;
  const t = document.getElementById('xspCopyTitle'); const b = document.getElementById('xspCopyBody'); const g = document.getElementById('xspCopyTags');
  if (!t || !b || !g) return;
  const tags = g.value.split(/[\s,，#]+/).map((x) => x.trim()).filter(Boolean);
  if (t.value === (w.title || '') && b.value === (w.body || '') && JSON.stringify(tags) === JSON.stringify(safeTags(w))) return;
  const saved = await api(`${API}/works/${encodeURIComponent(w.id)}`, { method: 'PATCH', body: { title: t.value, body: b.value, tags }, timeout: 30000 });
  S.work = saved;
}

async function publishConfirm() {
  if (!S.work || S.publishing) return;
  const vis = (document.getElementById('xspPubVis') || {}).value || '公开可见';
  const dup = document.getElementById('xspDupCheck');
  if (dup && !dup.checked) { showToast('请先确认上一次没有发出去', 'info'); return; }
  S.publishing = true; S.publishError = ''; renderAll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/publish`, { method: 'POST', body: { confirm: true, visibility: vis }, timeout: 610000 });
    S.work = w; S.publishing = false; S.modal = ''; S.selectedNode = 'publish';
    await refreshWorks();
    renderAll();
    showToast('发布完成，已保存回执', 'ok', 5000);
  } catch (e) {
    S.publishing = false;
    S.publishError = errorDetail(e, '发布失败');
    try { S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}`); } catch (_) {}
    renderAll();
    showToast(S.publishError, 'error', 5200);
  }
}

async function videoCarry() {
  const w = S.work;
  if (!w || !w.models || !w.images || !w.images.length) { showToast('作品还没生成完，不能带入图文视频', 'info'); return; }
  try {
    const cmp = w.images.find((i) => String(i.key || '').startsWith('compare')) || w.images[0];
    const res = await fetch(cmp.url, { cache: 'no-store' });
    const blob = await res.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = reject; fr.readAsDataURL(blob);
    });
    const summary = [w.title, (w.analysis && w.analysis.summary) || '', w.body || ''].filter(Boolean).join('\n').slice(0, 2800);
    const saved = await api('/api/wb/compare-carry', { method: 'POST', timeout: 60000, body: {
      left_id: w.models.left.model_id, right_id: w.models.right.model_id,
      left: (w.topic.left && w.topic.left.display) || w.models.left.name,
      right: (w.topic.right && w.topic.right.display) || w.models.right.name,
      params: w.selected_params || [], summary, image_data_url: dataUrl,
    }});
    if (!saved || !saved.id) throw new Error('带入记录保存失败');
    showToast('已带入，正在打开图文视频制作', 'ok', 2200);
    location.hash = '#/xhs/video?carry=' + encodeURIComponent(saved.id);
  } catch (e) { S.actionError = errorDetail(e, '带入失败'); renderAll(); showToast(S.actionError, 'error', 5000); }
}

async function onClick(e) {
  try {
    if (e.target && e.target.classList && e.target.classList.contains('xsp-modal-backdrop')) {
      if (S.modal && !S.publishing) { if (S.modal === 'login') stopLoginPoll(); S.modal = ''; renderAll(); }
      return;
    }
    const el = e.target.closest ? e.target.closest('[data-action],[data-node],[data-tab],[data-image-dot]') : null;
    if (!el) return;
    if (el.dataset.node) {
      S.selectedNode = el.dataset.node; S.autoFollow = false; renderAll(); return;
    }
    if (el.dataset.tab) { S.tab = el.dataset.tab; renderAll(); return; }
    if (el.dataset.imageDot != null) { S.carousel = Number(el.dataset.imageDot) || 0; renderAll(); return; }
    const act = el.dataset.action;
    if (act === 'start') { await doStart(); return; }
    if (act === 'reload-page') { location.reload(); return; }
    if (act === 'clear-error') { S.actionError = ''; renderAll(); return; }
    if (act === 'manual-open') { S.manual = manualDefault(); S.modal = 'manual'; renderAll(); return; }
    if (act === 'history-open') { await refreshWorks(); S.modal = 'history'; renderAll(); return; }
    if (act === 'modal-close') { if (!S.publishing) { if (S.modal === 'login') stopLoginPoll(); S.modal = ''; S.publishError = ''; S.login = null; renderAll(); } return; }
    if (act === 'open-work') {
      const id = el.dataset.workId; const w = await api(`${API}/works/${encodeURIComponent(id)}`);
      await loadWork(id, true); S.modal = '';
      S.selectedNode = w.status === 'generating' ? (runningNode(w) || 'topic') : (w.status === 'failed' ? (failedNode(w) || 'topic') : (w.status === 'published' ? 'publish' : 'copy'));
      S.autoFollow = w.status === 'generating';
      renderAll(); if (w.status === 'generating') startPoll(); return;
    }
    if (act === 'img-prev' || act === 'img-next') {
      const w = S.work; const n = (w.images || []).length;
      if (n) S.carousel = ((S.carousel || 0) + (act === 'img-next' ? 1 : -1) + n) % n;
      renderAll(); return;
    }
    if (act === 'refresh-mcp') { await refreshMcp(); renderAll(); return; }
    if (act === 'retry') {
      const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/retry`, { method: 'POST', timeout: 60000 });
      S.work = w; S.autoFollow = true; S.actionError = '';
      S.selectedNode = w.status === 'generating' ? (runningNode(w) || S.selectedNode) : S.selectedNode;
      renderAll(); if (w.status === 'generating') startPoll(); else showToast('已重试', 'info');
      return;
    }
    if (act === 'reroll-topic') { await doRegenerate('topic'); return; }
    if (act === 'pick-topic') {
      const tid = el.dataset.topicId;
      if (tid) { S.autoFollow = false; const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', body: { node: 'topic', topic_id: tid }, timeout: 60000 }); S.work = w; S.selectedNode = 'topic'; renderAll(); startPoll(); }
      return;
    }
    if (act === 'model-open') { S.modelSide = el.dataset.side; S.modelQ = ''; S.modelResults = []; S.modelSearched = false; renderAll(); return; }
    if (act === 'model-search') { await doModelSearch(); return; }
    if (act === 'model-pick') {
      const side = el.dataset.side; const mid = el.dataset.mid;
      S.modelSide = ''; S.modelResults = []; S.autoFollow = false;
      const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', body: { node: 'models', side, model_id: mid }, timeout: 180000 });
      S.work = w; S.selectedNode = 'models'; renderAll(); startPoll(); return;
    }
    if (act === 'save-price') {
      const w = S.work;
      const p = { left_price: (document.getElementById('xspPriceL') || {}).value || '', right_price: (document.getElementById('xspPriceR') || {}).value || '', price_as_of: (document.getElementById('xspPriceAsOf') || {}).value || '', price_source: (document.getElementById('xspPriceSource') || {}).value || '' };
      let saved = await api(`${API}/works/${encodeURIComponent(w.id)}`, { method: 'PATCH', body: p, timeout: 30000 });
      S.work = saved;
      if (saved.title && saved.body) {
        saved = await api(`${API}/works/${encodeURIComponent(w.id)}/regenerate`, { method: 'POST', body: { node: 'copy', target: 'body', feedback: '价格信息已更新，请按新的价格事实重写正文，标题和话题保持。' }, timeout: 60000 });
        S.work = saved; S.autoFollow = false; S.selectedNode = 'copy'; renderAll(); startPoll();
      } else { renderAll(); }
      showToast('价格已保存', 'ok'); return;
    }
    if (act === 'regenerate-data') { await doRegenerate('data'); return; }
    if (act === 'params-all') {
      const boxes = HOST.querySelectorAll('[data-param-check]:not(:disabled)');
      boxes.forEach((b) => { if (!b.closest('.xsp-param-item').querySelector('.xsp-chip')) b.checked = true; });
      return;
    }
    if (act === 'apply-params') {
      const chosen = Array.from(HOST.querySelectorAll('[data-param-check]:checked')).map((x) => x.value).filter(Boolean);
      if (!chosen.length) { showToast('至少选中 1 个参数', 'info'); return; }
      await doRegenerate('analysis', { selected_params: chosen });
      return;
    }
    if (act === 'regenerate-images') {
      const tpl = (HOST.querySelector('input[name="xspTpl"]:checked') || {}).value || S.work.template || 'paper';
      const fb = (document.getElementById('xspImgFeedback') || {}).value || '';
      const cov = coverInputs();
      await doRegenerate('images', { template: tpl, feedback: fb, cover: cov });
      return;
    }
    if (act === 'regenerate-cover') {
      const tpl = (HOST.querySelector('input[name="xspTpl"]:checked') || {}).value || S.work.template || 'paper';
      const fb = (document.getElementById('xspImgFeedback') || {}).value || '';
      const cov = coverInputs();
      await doRegenerate('cover', { template: tpl, feedback: fb, cover: cov });
      return;
    }
    if (act === 'save-copy') {
      await api(`${API}/works/${encodeURIComponent(S.work.id)}`, { method: 'PATCH', body: copyDraft(), timeout: 30000 });
      S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}`); renderAll(); showToast('文案修改已保存', 'ok'); return;
    }
    if (act === 'copy-reload') { S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}`); renderAll(); return; }
    if (act === 'copy-reroll') {
      await flushCopy();
      const target = el.dataset.target || 'all';
      const fb = (document.getElementById('xspCopyFeedback') || {}).value || '';
      S.autoFollow = false;
      const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', body: { node: 'copy', target, feedback: fb }, timeout: 120000 });
      S.work = w; S.selectedNode = 'copy'; renderAll(); startPoll(); return;
    }
    if (act === 'login-open') { await openLoginModal(); return; }
    if (act === 'login-fetch-qr') { await fetchLoginQr(); return; }
    if (act === 'login-reset-qr') { await resetLoginAndQr(); return; }
    if (act === 'publish-open') {
      if (S.work.status === 'generating') return;
      S.publishError = ''; S.modal = 'publish'; renderAll();
      refreshMcp().then(() => { if (alive && S.modal === 'publish') renderAll(); });
      return;
    }
    if (act === 'publish-confirm') { await publishConfirm(); return; }
    if (act === 'video-carry') { await videoCarry(); return; }
    if (act === 'manual-search') { await doManualSearch(el.dataset.side); return; }
    if (act === 'manual-pick') {
      const side = el.dataset.side; const mid = el.dataset.mid;
      const m = (S.manual.results[side] || []).find((x) => x.model_id === mid);
      if (m) { S.manual[side] = m; S.manual.queries[side] = m.name; S.manual.results[side] = []; renderAll(); }
      return;
    }
    if (act === 'manual-create') {
      const m = S.manual;
      if (!m.left || !m.right) { showToast('先选好主型号和对比型号', 'info'); return; }
      if (m.left.model_id === m.right.model_id) { showToast('主型号和对比型号不能相同', 'info'); return; }
      S.modal = ''; S.busy = 'start'; renderAll();
      try {
        const w = await api(`${API}/works`, { method: 'POST', timeout: 60000, body: { account_id: S.accountId, mode: 'manual', manual: { ...m.form, left_model_id: m.left.model_id, right_model_id: m.right.model_id } } });
        await loadWork(w.id, true); await refreshWorks(); S.busy = ''; renderAll(); startPoll();
      } catch (err) { S.busy = ''; S.actionError = errorDetail(err); S.modal = 'manual'; renderAll(); showToast(S.actionError, 'error'); }
      return;
    }
  } catch (err) {
    S.actionError = errorDetail(err, '操作失败');
    try { if (S.work) S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}`); } catch (_) {}
    renderAll(); showToast(S.actionError, 'error', 5000);
  }
}

function copyDraft() {
  const t = (document.getElementById('xspCopyTitle') || {}).value || '';
  const b = (document.getElementById('xspCopyBody') || {}).value || '';
  const g = (document.getElementById('xspCopyTags') || {}).value || '';
  return { title: t, body: b, tags: g.split(/[\s,，#]+/).map((x) => x.trim()).filter(Boolean) };
}

function coverInputs() {
  const k = document.getElementById('xspCoverKicker'); const h = document.getElementById('xspCoverHeadline'); const s = document.getElementById('xspCoverSubline');
  if (!k && !h && !s) return undefined;
  return { kicker: k ? k.value : undefined, headline: h ? h.value : undefined, subline: s ? s.value : undefined };
}
