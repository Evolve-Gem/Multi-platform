/* 小红书平台运营 · 可视化 AI 图文工作流
   左侧步骤 / 中间小红书预览 / 右侧当前节点调整 / 历史作品 / 发布确认 */
import { esc, icon, api, errorDetail, showToast, fmtDateTime, onCleanup } from '../core.js';

const API = '/api/wb/xhs-studio';
const OPS = '/api/wb/xhs-ops';
const STATUS_TEXT = { generating: '制作中', ready: '待审核', failed: '制作失败', published: '已发布', needs_update: '待重做', awaiting_topic: '选题中' };
const NODE_HINTS = {
  topic: '选热点 / 灵感 / 飞书素材库 / 指定机型，确认后再开始制作',
  models: '确认两款真实机型和图库型号',
  data: '读取真实参数、白底图与价格依据',
  analysis: '选 6–8 项关键参数并翻译差异',
  images: '业务描述风格，Seedream 出候选，真实手机白底图 + 参数叠字',
  copy: '生成或调整标题、正文、话题',
  compose: '组合作品并做发布前预检',
  publish: '业务审核满意后，主动点击发布',
};
const STYLE_PRESETS = [
  { label: '奶油手账', text: '奶油手账风，奶油白底、撕纸便签、纸胶带、手绘箭头，暖色拼贴，清新有生活感' },
  { label: '极简杂志', text: '极简杂志风，大量留白、细线框、低饱和莫兰迪色，像时尚杂志编辑页' },
  { label: '复古胶片', text: '复古胶片风，暖黄胶片颗粒、摄影暗房感、旧报纸排版，怀旧小报' },
  { label: '暗夜科技', text: '暗夜科技风，深蓝黑底、薄荷与橙色霓虹光、玻璃拟态、几何电路线条' },
];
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
function firstStaleNode(w) { return (w.node_order || Object.keys(w.nodes || {})).find((k) => nodeOf(w, k).status === 'stale') || 'topic'; }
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
    accounts: [], business: [], accountId: '', topics: [], works: [], work: null, ideas: [], modelOptions: [],
    selectedNode: 'topic', tab: 'preview', carousel: 0,
    modal: '', autoFollow: false, busy: '', publishing: false, publishError: '', dupCheck: false,
    actionError: '', tplDraft: '', modelSide: '', modelQ: '', modelResults: [],
    styleText: '', styleBusy: false, styleError: '',
    ideas: [], modelOptions: [], ideaBusy: '', topicError: '',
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
    if (!alive) return;
    S.accounts = accs.items || [];
    S.business = accs.business || [];
    const linkAcc = String((ctx && ctx.query && ctx.query.get('account')) || '').trim();
    S.accountId = (linkAcc && S.accounts.some((a) => a.id === linkAcc))
      ? linkAcc : (accs.default || (S.accounts[0] && S.accounts[0].id) || '');
    const wanted = String((ctx && ctx.query && ctx.query.get('work')) || '').trim();
    const curAcc = S.accounts.find((a) => a.id === S.accountId);
    if (!wanted && curAcc && curAcc.kind === 'business' && curAcc.workflow !== 'phone_compare') {
      localStorage.setItem('xscAccount', curAcc.id);
      location.hash = '#/xhs/studio?account=' + encodeURIComponent(curAcc.id);
      return;
    }
    if (wanted) {
      try { await loadWork(wanted, false); } catch (e) { S.actionError = errorDetail(e, '作品读取失败'); S.work = null; }
    } else if (S.accountId) {
      await loadAccountScope(S.accountId);
    }
    if (!alive) return;
    renderAll();
    if (S.work && S.work.status === 'generating') startPoll();
  } catch (e) {
    host.innerHTML = `<div class="wb-card xsp-loading"><strong>小红书平台运营加载失败</strong><p>${esc(errorDetail(e, '接口请求失败'))}</p><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="reload-page">${icon('refresh')} 重新加载</button></div>`;
  }
}

async function loadScopeData(id) {
  const [tp, ws, cr] = await Promise.all([
    api(`${API}/topics?account_id=${encodeURIComponent(id)}`),
    api(`${API}/works?account_id=${encodeURIComponent(id)}&limit=60`),
    api(`${OPS}/creative?account_id=${encodeURIComponent(id)}`).catch(() => ({ ideas: [], model_options: [], sources: [] })),
  ]);
  if (!alive || S.accountId !== id) return false;
  S.topics = tp.items || []; S.works = ws.items || [];
  S.ideas = cr.ideas || []; S.modelOptions = cr.model_options || []; S.creative = cr;
  return true;
}

async function loadWork(id, syncHash = true, skipScope = false) {
  const w = await api(`${API}/works/${encodeURIComponent(id)}`);
  if (!S || !alive) return;
  const aid = w.account_id || '';
  if (aid && !S.accounts.some((a) => a.id === aid)) {
    try { await refreshAccounts(); } catch (_) {}
  }
  const switched = !!aid && aid !== S.accountId;
  S.work = w;
  if (aid) S.accountId = aid;
  if (!skipScope) await loadScopeData(aid || S.accountId);
  S.selectedNode = w.status === 'generating'
    ? (runningNode(w) || 'topic')
    : (w.status === 'failed' ? (failedNode(w) || 'topic') : 'topic');
  S.autoFollow = w.status === 'generating';
  S.tab = 'preview';
  S.carousel = 0;
  S.tplDraft = '';
  S.styleText = (w.design && w.design.ai_style_prompt) || '';
  S.styleBusy = false;
  S.styleError = '';
  S.ideaBusy = ''; S.topicError = '';
  S.modelSide = '';
  S.modelResults = [];
  S.modal = '';
  S.actionError = '';
  S.publishError = '';
  S.dupCheck = false;
  if (syncHash) history.replaceState(null, '', '#/xhs/platform?work=' + encodeURIComponent(id));
}

async function refreshWorks() {
  try {
    const r = await api(`${API}/works?account_id=${encodeURIComponent(S.accountId)}&limit=60`);
    S.works = r.items || [];
  } catch (_) { /* 列表刷新失败不影响当前作品 */ }
}

async function refreshAccounts() {
  try {
    const r = await api(`${API}/accounts`);
    S.accounts = r.items || [];
    S.business = r.business || [];
  } catch (_) { /* 账号列表刷新失败不阻断当前作品 */ }
}

async function switchAccount(id) {
  if (!id || id === S.accountId) return;
  const target = (S.accounts || []).find((a) => a.id === id);
  if (target && target.kind === 'business' && target.workflow !== 'phone_compare') {
    localStorage.setItem('xscAccount', id);
    location.hash = '#/xhs/studio?account=' + encodeURIComponent(id);
    return;
  }
  stopLoginPoll();
  clearTimeout(pollTimer);
  S.accountId = id; S.work = null; S.modal = ''; S.selectedNode = 'topic';
  S.topics = []; S.works = []; S.ideas = []; S.login = null; S.actionError = '';
  renderAll();
  // 切换“看哪个账号”绝不切共享 MCP 登录态：发布时才在独占锁内读取并核对目标账号。
  await loadAccountScope(id);
}

async function loadAccountScope(id) {
  try {
    const ok = await loadScopeData(id);
    if (!ok) return;
    if (S.works[0]) await loadWork(S.works[0].id, false, true);
    else { S.work = null; S.selectedNode = 'topic'; }
    if (alive) { renderAll(); if (S.work && S.work.status === 'generating') startPoll(); }
  } catch (e) {
    if (!alive) return;
    S.actionError = errorDetail(e, '账号数据读取失败');
    renderAll();
  }
}

function stopLoginPoll() { clearTimeout(loginTimer); loginTimer = 0; }

function scanKey(scan) {
  return [scan && scan.status, scan && scan.message, scan && scan.account_id, scan && scan.img ? 1 : 0].join('|');
}

async function openAccountScan(intent = 'login') {
  stopLoginPoll();
  S.login = { intent: intent === 'new' ? 'new' : 'login', scan: { status: 'generating', message: '正在准备二维码…' }, lastKey: '' };
  S.modal = 'login';
  if (S.work) S.selectedNode = 'account';
  renderAll();
  await startAccountScan(false);
}

async function startAccountScan(force = false) {
  stopLoginPoll();
  if (!S.login) S.login = { intent: 'login' };
  S.login.scan = { status: 'generating', message: force ? '正在重新生成二维码（约 6–10 秒）…' : '正在生成二维码（约 6–10 秒）…' };
  S.login.lastKey = '';
  renderAll();
  try {
    const r = await api(`${API}/accounts/scan/start`, { method: 'POST', body: { force: !!force }, timeout: 30000 });
    if (!alive || !S.login || S.modal !== 'login') return;
    S.login.scan = r.scan || { status: 'error', message: '没有返回扫码状态' };
    S.login.lastKey = scanKey(S.login.scan);
    renderAll();
    if (['generating', 'waiting', 'detected'].includes(S.login.scan.status)) startLoginPoll();
  } catch (e) {
    if (!S.login) return;
    S.login.scan = { status: 'error', message: errorDetail(e, '获取二维码失败') };
    if (alive) renderAll();
  }
}

function startLoginPoll() {
  stopLoginPoll();
  const tick = async () => {
    if (!alive || S.modal !== 'login' || !S.login) return;
    try {
      const r = await api(`${API}/accounts/scan/current`, { timeout: 15000 });
      if (!alive || S.modal !== 'login' || !S.login) return;
      const scan = r.scan;
      if (!scan) { S.login.scan = { status: 'error', message: '扫码状态已丢失，请重新生成二维码' }; S.login.lastKey = ''; renderAll(); return; }
      S.login.scan = scan;
      const k = scanKey(scan);
      if (k !== S.login.lastKey) { S.login.lastKey = k; renderAll(); }
      if (scan.status === 'ready') { await finishAccountLogin(scan); return; }
      if (['error', 'expired', 'cancelled'].includes(scan.status)) return;
    } catch (_) { /* 下一轮再查 */ }
    loginTimer = setTimeout(tick, 450);
  };
  loginTimer = setTimeout(tick, 400);
}

async function finishAccountLogin(scan) {
  stopLoginPoll();
  S.login = null; S.modal = ''; S.publishError = '';
  await refreshAccounts();
  const id = String(scan.account_id || '');
  if (id) {
    const changed = id !== S.accountId;
    S.accountId = id;
    if (changed) {
      S.work = null; S.topics = []; S.works = [];
      renderAll();
      await loadAccountScope(id);
    } else {
      await refreshWorks();
      S.selectedNode = 'account';
      renderAll();
    }
  } else { renderAll(); }
  if (scan.message) showToast(scan.message, 'ok', 4000);
}

async function closeLoginModal() {
  const sc = (S.login && S.login.scan) || {};
  if (sc.status === 'detected') { showToast('账号资料正在同步，请稍等…', 'info'); return; }
  stopLoginPoll();
  if (sc.status === 'generating' || sc.status === 'waiting') {
    try { await api(`${API}/accounts/scan/cancel`, { method: 'POST', timeout: 30000 }); } catch (_) {}
    await refreshAccounts();
  }
  S.login = null; S.modal = '';
  if (alive) renderAll();
}

/* ---------------- 渲染 ---------------- */

function renderAll() {
  if (!alive || !HOST) return;
  const acc = account();
  if (S.work) {
    const sel = S.work.images || [];
    S.carousel = sel.length ? Math.min(S.carousel, sel.length - 1) : 0;
  }
  const body = S.work ? renderWork(S.work) : (acc.workflow === 'phone_compare' ? renderWelcome() : renderWorkflowPending(acc));
  HOST.innerHTML = `<div class="xsp">${renderHero()}${body}${renderModal()}</div>`;
}

function renderHero() {
  const acc = account();
  const works = S.works.length;
  const canMake = acc.workflow === 'phone_compare';
  const isBusiness = acc.kind === 'business';
  const title = canMake ? '把一篇参数对比笔记从选题做到可审核' : '这个账号使用专属内容工作室';
  const sub = canMake
    ? '选择本次要制作的账号：先选热点或选题，再让 AI 读图库真实参数、生成 Seedream 风格图和文案；每一步都看得见，哪里不满意就改哪里。'
    : '这个账号不套用手机参数对比流程，请进入它自己的工作室：选题、内容骨架/脚本、配图/配音、排版/成片和审核发布都在那里。';
  const opts = (S.accounts || []).map((a) => `<option value="${esc(a.id)}" ${a.id === S.accountId ? 'selected' : ''}>${esc(a.name)}${a.role_label ? ' · ' + esc(a.role_label) : ''}${a.workflow === 'phone_compare' ? '' : (a.kind === 'business' ? ' · 专属工作室' : ' · 历史账号')}</option>`).join('');
  return `<section class="xsp-hero">
    <div class="xsp-hero-copy">
      <div class="xsp-eyebrow">${icon('spark', 'wb-ico--sm')} 小红书运营 · 内容工作流 · ${esc(acc.role_label || '')} ${esc(acc.name || '')}</div>
      <h2>${title}</h2>
      <p>${sub}</p>
    </div>
    <div class="xsp-hero-cta">
      <div class="xsp-hero-account">
        <span class="xsp-avatar">${esc((acc.name || "小").slice(0, 1))}</span>
        <div><label for="xspAccount">运营账号（先选账号，再看对应选题与作品）</label><select id="xspAccount">${opts}</select></div>
      </div>
      <div class="xsp-hero-btns">
        ${canMake ? `<button type="button" class="wb-btn wb-btn--primary" data-action="start" data-busy="${S.busy === 'start' ? '1' : ''}" ${S.busy === 'start' ? 'disabled' : ''}>${icon('spark')} ${S.busy === 'start' ? '正在创建…' : '开始制作'}</button>
        <button type="button" class="wb-btn wb-btn--ghost" data-action="manual-open">${icon('doc')} 指定选题</button>` : `<a class="wb-btn wb-btn--primary" href="#/xhs/studio?account=${encodeURIComponent(S.accountId)}">${icon('spark')} 进入专属工作室</a><a class="wb-btn wb-btn--ghost" href="#/xhs/trends?account=${encodeURIComponent(S.accountId)}">${icon('topics')} 热点中心</a><a class="wb-btn wb-btn--ghost" href="#/xhs/accounts">${icon('user')} 账号管理</a>`}
        <button type="button" class="wb-btn wb-btn--ghost" data-action="history-open">${icon('folder')} 历史作品${works ? ` <span class="xsp-count">${works}</span>` : ''}</button>
      </div>
      <div class="xsp-hero-meta"><span class="xsp-mcp-dot ${acc.logged_in ? 'is-ok' : 'is-warn'}"></span>${acc.logged_in ? '已绑定真实登录账号' : '未绑定真实账号 · 到「账号管理」扫码'}<span class="xsp-hero-sep">·</span><span>${esc(acc.xhs_id || '账号待绑定')}</span></div>
    </div>
  </section>`;
}

function renderWorkflowPending(acc) {
  return `<div class="wb-card xsp-welcome xsp-pending-wf">
    <div class="xsp-welcome-icon">${icon('spark')}</div>
    <h3>${esc(acc.name || '')} 使用自己的专属工作室</h3>
    <p>这个账号不套用手机参数对比流程。请进入专属工作室：选题、内容骨架/脚本、配图/配音、排版/成片和审核发布都在那里完成。</p>
    <div class="xsp-welcome-actions">
      <a class="wb-btn wb-btn--primary" href="#/xhs/studio?account=${encodeURIComponent(S.accountId)}">${icon('spark')} 进入专属工作室</a>
      <a class="wb-btn wb-btn--ghost" href="#/xhs/trends?account=${encodeURIComponent(S.accountId)}">${icon('topics')} 去看这块赛道的热点</a>
      <a class="wb-btn wb-btn--ghost" href="#/xhs/dashboard?account=${encodeURIComponent(S.accountId)}">${icon('overview')} 看该账号数据</a>
      <a class="wb-btn wb-btn--ghost" href="#/xhs/accounts">${icon('user')} 编辑账号配置</a>
    </div>
    <p class="xsp-muted">已有专属制作流程，点上面的按钮进入；历史作品数据仍保留在看板和热点中心。</p>
  </div>`;
}

function renderWelcome() {
  const tlist = S.topics.slice(0, 3).map((t) => `<li><strong>${esc(t.title_hint || '同价位参数对比')}</strong><span>${esc(t.left)} × ${esc(t.right)} · ${esc(t.date_label || '')}</span></li>`).join('');
  return `<div class="wb-card xsp-welcome">
    <div class="xsp-welcome-icon">${icon('spark')}</div>
    <h3>还没有作品，从今天的选题开始</h3>
    <p>点一次「开始制作」，AI 会自动选一个当前账号的选题，读图库真实参数、生成 Seedream 风格图、封面和文案；制作完成后先在这里预览，再审核发布。</p>
    <div class="xsp-welcome-actions"><button type="button" class="wb-btn wb-btn--primary" data-action="start">${icon('spark')} 开始制作</button><button type="button" class="wb-btn wb-btn--ghost" data-action="manual-open">${icon('doc')} 指定机型和选题</button><a class="wb-btn wb-btn--ghost" href="#/xhs/trends?account=${encodeURIComponent(S.accountId)}">${icon('topics')} 去热点中心选题</a></div>
    ${tlist ? `<div class="xsp-welcome-topics"><div class="xsp-welcome-kicker">飞书业务素材库 · 已有选题</div><ul>${tlist}</ul></div>` : '<div class="xsp-welcome-topics">这个账号暂时没有飞书业务素材库选题，可以从热点中心生成选题，或用「指定选题」手动选机型。</div>'}
    <p class="xsp-muted">账号资料、扫码登录和配置编辑都在左侧「账号管理」；工作流里不再有「账号定位」节点。</p>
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
        ${(w.status !== 'generating' && w.status !== 'published' && w.status !== 'awaiting_topic') ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="restart-confirm">${icon('refresh')} 清除旧稿重做</button>` : ''}
        ${(w.status === 'ready' || w.status === 'published') ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="video-carry">${icon('video')} 带入图文视频</button>` : ''}
        <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="goto-publish" ${(w.status === 'generating' || w.status === 'awaiting_topic') ? 'disabled' : ''}>${icon('arrow-up-right')} 审核发布</button>
      </div>
    </div>
    ${w.status === 'awaiting_topic' ? `<div class="xsp-banner xsp-banner--info">${icon('doc')}<div><strong>热点选题已带入，还没开始制作</strong><span>确认右侧推荐机型后点「开始制作」，系统才开始自动生成；没点之前不会消耗模型。</span></div><button type="button" class="wb-btn wb-btn--warn wb-btn--sm" data-action="start-draft">${icon('spark')} 开始制作</button></div>` : ''}
    ${w.status === 'needs_update' ? `<div class="xsp-banner xsp-banner--warn">${icon('clock')}<div><strong>上游已修改，后续步骤还留着旧结果</strong><span>已按你的修改更新上游节点；下面的下游还没有重新生成。点「继续生成后续」才继续。</span></div><button type="button" class="wb-btn wb-btn--warn wb-btn--sm" data-action="run-stale">${icon('refresh')} 继续生成后续</button></div>` : ''}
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
    const tip = n.summary || (st === 'running' ? '正在处理…' : NODE_HINTS[key] || '');
    const iconHtml = st === 'done' ? icon('check', 'wb-ico--sm') : st === 'failed' ? icon('alert', 'wb-ico--sm') : st === 'running' ? '<span class="xsp-mini-spin"></span>' : st === 'stale' ? icon('refresh', 'wb-ico--sm') : `<span class="xsp-step-num">${i + 1}</span>`;
    return `<button type="button" class="xsp-node is-${st} ${S.selectedNode === key ? 'is-selected' : ''}" data-node="${esc(key)}" title="${esc(tip)}">
      <span class="xsp-node-dot">${iconHtml}</span>
      <span class="xsp-node-text"><strong>${esc(n.label || key)}</strong><small>${esc(st === 'failed' ? (n.error || '失败，可重试') : tip)}</small></span>
    </button>`;
  }).join('');
  return `<div class="xsp-flow-top"><div><h3>制作流程</h3><span>${done} / ${order.length} 步完成</span></div><em>${pct}%</em></div>
    <div class="xsp-progress"><i style="width:${pct}%"></i></div>
    <div class="xsp-flow-list">${items}</div>
    <div class="xsp-flow-foot">${icon('info', 'wb-ico--sm')} 点任一步骤可调整。改上游只标“待重做”，点顶部「继续生成后续」才真正生成。</div>`;
}

function renderCenter(w) {
  if (w.status === 'awaiting_topic') {
    return `<div class="wb-card xsp-centercard xsp-stage-empty xsp-stage-draft"><span class="xsp-draft-mark">${icon('doc')}</span><h3>选题已带入，等你确认后开始制作</h3><p>${esc((w.topic && w.topic.title_hint) || '尚未命名选题')} · ${esc((w.topic && w.topic.angle) || '')}</p><p class="xsp-hint">右侧可以修改推荐机型，再点「开始制作」；未点之前不会消耗模型或填写正文。</p></div>`;
  }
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
          <img src="${esc(img.url + '?v=' + encodeURIComponent(String(img.rev || 0)))}" alt="笔记图片 ${idx + 1}" />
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
  const labels = { topic: '选题', models: '对比机型', data: '数据采集', analysis: '参数差异', images: '图片生成', copy: '文案生成', compose: '合成作品', publish: '审核发布' };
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
  if (nodeOf(w, key).status === 'stale') {
    return `${nodeHeader(key)}<div class="xsp-lock">${icon('clock')} 这个节点待重做<p>上游内容已经修改，下面还是旧结果。请先点顶部的「继续生成后续」，再按新内容修改这一步。</p><button type="button" class="wb-btn wb-btn--warn wb-btn--sm" data-action="run-stale">${icon('refresh')} 继续生成后续</button></div>`;
  }
  if (w.status === 'awaiting_topic' && key !== 'topic') {
    return `${nodeHeader(key)}<div class="xsp-lock">${icon('clock')} 先确认选题并开始制作<p>这条作品来自热点中心的待确认选题，还没有开始生成。请先回到「选题」节点，确认推荐机型后点「开始制作」。</p><button type="button" class="wb-btn wb-btn--warn wb-btn--sm" data-action="goto-topic">${icon('doc')} 回到选题</button></div>`;
  }
  try {
    switch (key) {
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

function renderManagedAccounts() {
  const list = S.accounts || [];
  const current = account();
  const logged = !!current.logged_in;
  const items = list.map((a) => {
    const avatar = a.profile && a.profile.avatar;
    const initial = (a.name || '小').slice(0, 1);
    return `<button type="button" class="xsp-account-item ${a.id === S.accountId ? 'is-current' : ''}" data-action="select-account" data-account-id="${esc(a.id)}">
      <span class="xsp-account-ava">${avatar ? `<img src="${esc(avatar)}" alt="" loading="lazy" />` : esc(initial)}</span>
      <span class="xsp-account-main"><strong>${esc(a.name || '')}</strong><small>${esc(a.xhs_id || '未取到小红书号')}${a.location ? ' · ' + esc(a.location) : ''}</small></span>
      <span class="xsp-login-pill ${a.logged_in ? 'is-ok' : 'is-off'}">${a.logged_in ? '已登录' : '未登录'}</span>
    </button>`;
  }).join('');
  return `<div class="xsp-managed-head"><h4 class="xsp-sub">托管账号</h4><button type="button" class="xsp-add-account" data-action="account-add" title="扫码新增托管账号">＋ 新增账号</button></div>
    <div class="xsp-account-list">${items}</div>
    <div class="xsp-account-login-row">
      <span class="xsp-account-login-state ${logged ? 'is-ok' : 'is-off'}">${icon(logged ? 'check' : 'alert', 'wb-ico--sm')} ${logged ? '当前账号已登录（登录态已保存）' : '当前账号还没扫码登录'}</span>
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="account-login">${icon('refresh')} ${logged ? '重新扫码' : '扫码登录'}</button>
    </div>`;
}

function renderAccountNode(w) {
  const cur = (S.accounts || []).find((a) => a.id === S.accountId) || w.account || {};
  const a = { ...(w.account || {}), ...cur };
  const pf = cur.profile || {};
  const stats = Object.entries(pf.interactions || {}).map(([k, v]) => `${k}${v}`).join(' · ');
  const synced = cur.login_verified_at || cur.login_saved_at || '';
  return `${renderManagedAccounts()}
    <div class="xsp-account-divider"></div>
    <div class="xsp-kv"><span>当前账号</span><strong>${esc(cur.name || a.name || '')}</strong><span>小红书号</span><strong>${esc(cur.xhs_id || a.xhs_id || '')}</strong><span>所在地</span><strong>${esc(cur.location || a.location || '—')}</strong></div>
    <h4 class="xsp-sub">账号定位</h4><p class="xsp-prose">${esc(cur.positioning || a.positioning || '')}</p>
    ${pf.desc ? `<h4 class="xsp-sub">主页简介（扫码同步）</h4><p class="xsp-prose xsp-profile-bio">${esc(pf.desc)}</p>` : ''}
    ${stats || synced ? `<div class="xsp-profile-meta"><span>${pf.nickname ? esc(pf.nickname) + ' · ' : ''}${stats ? esc(stats) : ''}</span>${synced ? `<small>上次同步 ${esc(fmtDateTime(synced, { short: true }))}</small>` : ''}</div>` : ''}
    <h4 class="xsp-sub">重点方向</h4><ul class="xsp-bullets">${(a.pillars || []).length ? (a.pillars || []).map((x) => `<li>${esc(x)}</li>`).join('') : '<li class="xsp-muted">新账号暂无配置，可用下方「指定选题」手动做手机图文。</li>'}</ul>
    <h4 class="xsp-sub">内容底线</h4><ul class="xsp-bullets">${(a.voice_rules || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <details class="xsp-details"><summary>查看账号提示词</summary><pre>${esc(a.system_prompt || '使用默认账号提示词')}</pre></details>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 扫码后自动读取这个账号的昵称、小红书号、主页简介、所在地、头像和互动数据；同号自动更新，新号自动加入托管账号并保存它自己的登录态。切换账号时按需恢复，不用重复扫码。</p>`;
}

function topicRefHtml(t) {
  const refs = (t.source_refs || []).slice(0, 6).map((r) => r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noreferrer">${esc(r.title || '参考来源')} ↗</a>` : esc(r.title || '参考来源')).join(' · ');
  return refs ? `<div class="xsp-topic-refs"><span>参考来源：</span>${refs}</div>` : '';
}

function topicIdeaList(compact = false) {
  const ideas = (S.ideas || []).slice(0, compact ? 3 : 5);
  if (!ideas.length) return '';
  return ideas.map((i) => `<div class="xsp-topic-idea"><div><strong>${esc(i.title || '未命名候选')}</strong>${i.angle ? `<p>${esc(i.angle)}</p>` : ''}${i.reason ? `<small>推荐理由：${esc(i.reason.slice(0, 160))}</small>` : ''}</div>
    <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="topic-use-idea" data-idea-id="${esc(i.id)}">带入工作流</button></div>`).join('');
}

function renderTopicNode(w) {
  const t = w.topic || {};
  const acc = account();
  const cur = t.id || '';
  const awaiting = w.status === 'awaiting_topic';
  const others = (S.topics || []).filter((x) => x.id !== cur);
  const links = `<div class="xsp-topic-entry-grid">
    <a class="xsp-topic-entry" href="#/xhs/trends?account=${encodeURIComponent(S.accountId)}&window=24h"><b>今日热点推荐</b><small>看该赛道近 24 小时样本</small></a>
    <a class="xsp-topic-entry" href="#/xhs/trends?account=${encodeURIComponent(S.accountId)}&tab=authors"><b>热门笔记和对标博主</b><small>看榜单、作者与代表作品</small></a>
    <button type="button" class="xsp-topic-entry" data-action="topic-ai" ${S.ideaBusy ? 'disabled' : ''}><b>${S.ideaBusy ? 'AI 正在生成候选…' : 'AI 推荐选题'}</b><small>结合账号定位与热点参考</small></button>
    <button type="button" class="xsp-topic-entry" data-action="manual-open"><b>手动指定选题</b><small>自己指定两款真实机型</small></button>
    <button type="button" class="xsp-topic-entry" data-action="topic-focus-seed"><b>飞书业务素材库</b><small>看已落盘的选题库</small></button>
    <a class="xsp-topic-entry" href="#/xhs/trends?account=${encodeURIComponent(S.accountId)}"><b>从热点中心带入的选题</b><small>选热点 → AI 生成候选 → 带入</small></a>
  </div>`;
  const ideasBlock = (S.ideas || []).length ? `<h4 class="xsp-sub">已保存的 AI 候选选题</h4><div class="xsp-topic-ideas">${topicIdeaList(awaiting)}</div>` : `<p class="xsp-hint">${icon('info', 'wb-ico--sm')} 还没有 AI 候选选题。点「AI 推荐选题」会结合该赛道热榜（或选题篮里的参考）生成 3–5 个候选；也可在热点中心挑选来源后生成。</p>`;
  if (awaiting) {
    const no = S.modelOptions || [];
    const lid = (t.left && t.left.model_id) || '';
    const rid = (t.right && t.right.model_id) || '';
    const sel = (id, val) => `<option value="">请选择</option>${no.map((m) => `<option value="${esc(m.model_id)}" ${m.model_id === val ? 'selected' : ''}>${esc(m.name)}（图库 ${esc(m.model_id)}）</option>`).join('')}`;
    return `<div class="xsp-topic-now xsp-topic-now--draft"><span class="xsp-eyebrow">已从热点中心带入 · 待确认</span><strong>${esc(t.title_hint || '未命名选题')}</strong><p>${esc(t.angle || '')}</p>
      ${t.reason ? `<p class="xsp-topic-reason"><b>推荐理由：</b>${esc(t.reason)}</p>` : ''}${t.outline ? `<p class="xsp-topic-reason"><b>内容概要：</b>${esc(t.outline)}</p>` : ''}
      <div class="xsp-source-lines"><span>${esc(t.source || '热点中心 · AI 候选选题')}</span></div>${topicRefHtml(t)}</div>
      <div class="xsp-draft-models"><h4 class="xsp-sub">AI 推荐的真实对比机型（可人工修改）</h4>
        <label>主型号<select id="xspDraftLeft">${sel('left', lid)}</select></label>
        <label>对比型号<select id="xspDraftRight">${sel('right', rid)}</select></label>
        <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="save-draft-models">保存推荐机型</button></div>
      <div class="xsp-btn-row"><button type="button" class="wb-btn wb-btn--primary" data-action="start-draft">${icon('spark')} 开始制作</button>
        <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/trends?account=${encodeURIComponent(S.accountId)}">${icon('topics')} 回热点中心换选题</a></div>
      <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 选题确认后点「开始制作」：系统才自动跑机型 → 图库数据 → 参数差异 → Seedream 风格图 → 文案 → 预检；之后仍可在节点里调整。</p>
      ${ideasBlock}
      <div class="xsp-topic-seed-anchor" id="xspTopicSeed"></div>`;
  }
  return `<div class="xsp-topic-now"><span class="xsp-eyebrow">当前选题</span><strong>${esc(t.title_hint || '尚未选择选题')}</strong><p>${esc(t.angle || '')}</p>
      <div class="xsp-source-lines"><span>${esc(t.source || '')}</span>${t.date_label ? `<span>${esc(t.date_label)}</span>` : ''}</div>${topicRefHtml(t)}</div>
    <div class="xsp-btn-row"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="reroll-topic" ${(S.topics.length < 2 && w.mode !== 'manual') ? 'disabled' : ''}>${icon('refresh')} 换一个选题</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="manual-open">${icon('doc')} 指定选题</button></div>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 换题或选素材库只会把下游标「待重做」，旧结果先保留；点「继续生成后续」才重跑。</p>
    ${links}
    ${S.topicError ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><strong>AI 选题没生成</strong><span>${esc(S.topicError)}</span></div></div>` : ''}
    ${ideasBlock}
    <h4 class="xsp-sub" id="xspTopicSeedTitle">飞书业务素材库（${others.length}）</h4>
    ${others.length ? `<div class="xsp-topic-list" id="xspTopicSeed">${others.map((x) => `<button type="button" class="xsp-topic-item" data-action="pick-topic" data-topic-id="${esc(x.id)}"><strong>${esc(x.title_hint || '')}</strong><small>${esc(x.date_label || '')} · ${esc(x.left || '')} × ${esc(x.right || '')}</small></button>`).join('')}</div>` : '<div class="xsp-topic-seed-empty" id="xspTopicSeed">这个账号暂无飞书业务素材库选题。</div>'}`;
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
  const d = w.design || {}; const cover = d.cover || {};
  const tpls = w.template_labels || { paper: '纸感编辑部', night: '暗夜硬核', mint: '薄荷参数派' };
  const mode = d.style_mode === 'ai' ? 'ai' : 'template';
  const selected = d.ai_style || {};
  const busy = !!S.styleBusy;
  const promptText = (typeof S.styleText === 'string') ? S.styleText : (d.ai_style_prompt || '');
  const cands = Array.isArray(w.style_candidates) ? w.style_candidates : [];
  const run = w.style_last_run || {};
  const curTpl = mode === 'ai' ? '' : (S.tplDraft || w.template || d.template || 'paper');
  const presets = STYLE_PRESETS.map((p) => `<button type="button" class="xsp-style-preset" data-action="style-preset" data-style-text="${esc(p.text)}">${esc(p.label)}</button>`).join('');
  const candHtml = cands.map((c) => {
    const sel = mode === 'ai' && selected.id === c.id;
    return `<div class="xsp-cand ${sel ? 'is-selected' : ''}">
      <img src="${esc((c.url || '') + '?v=' + encodeURIComponent(String(c.id || '')))}" alt="${esc(c.label || '风格候选')}" loading="lazy" />
      <div class="xsp-cand-top"><strong>${esc(c.label || '候选')}</strong><span>${esc(c.width || '')}×${esc(c.height || '')}</span></div>
      <small title="${esc(c.style_text || '')}">${esc(short(c.style_text || '', 24))}</small>
      <button type="button" class="wb-btn wb-btn--${sel ? 'soft' : 'ghost'} wb-btn--sm" data-action="style-select" data-style-id="${esc(c.id)}" ${busy ? 'disabled' : ''}>${sel ? '已选用 · 点击重画' : '用这个风格'}</button>
    </div>`;
  }).join('');
  return `<div class="xsp-style-head"><span class="xsp-eyebrow">${icon('spark', 'wb-ico--sm')} AI 风格图 · Seedream 5.5</span>${mode === 'ai' ? '<span class="xsp-login-pill is-ok">当前使用 AI 风格</span>' : ''}</div>
    <p class="xsp-prose">① 写一句你想要的风格 → ② Seedream 生成 2 张背景候选 → ③ 选一张后重画。<b>AI 只画风格背景；手机用图库真实白底图，参数、价格、来源由程序叠字</b>，不会让模型编数字。</p>
    <label class="xsp-field"><span>想要什么图片风格 <small>（必填，可自己写）</small></span><textarea id="xspStyleText" rows="3" placeholder="如：奶油手账风，暖色拼贴，纸胶带和便签，暖白底…" ${busy ? 'disabled' : ''}>${esc(promptText)}</textarea></label>
    <div class="xsp-style-presets">${presets}</div>
    <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="style-generate" ${busy ? 'disabled' : ''}>${busy ? '<span class="xsp-mini-spin"></span>' : icon('spark')} ${busy ? 'Seedream 正在生成 2 张候选（约 20–40 秒）…' : '用 Seedream 生成 2 张风格候选'}</button>
    ${S.styleError ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><span>${esc(S.styleError)}</span></div></div>` : ''}
    ${run.errors && run.errors.length ? `<p class="xsp-hint">${icon('info', 'wb-ico--sm')} 本次成功 ${esc(run.succeeded)} / ${esc(run.requested)} 张。${esc(run.errors[0])}</p>` : ''}
    ${cands.length ? `<div class="xsp-cand-grid">${candHtml}</div>` : '<p class="xsp-muted">还没有风格候选。写一句描述再点生成。</p>'}
    ${mode === 'ai' && selected.id ? `<div class="xsp-applied">${icon('check', 'wb-ico--sm')} 当前使用：${esc(selected.label || selected.id)} · ${esc(selected.style_text || '')}</div>` : ''}
    <details class="xsp-details"><summary>固定模板（兜底 / 不调用模型，可直接改动）</summary>
      <div class="xsp-tpl-grid">${Object.entries(tpls).map(([k, v]) => `<label class="xsp-tpl"><input type="radio" name="xspTpl" value="${esc(k)}" ${curTpl === k ? 'checked' : ''} /><span class="xsp-tpl-swatch xsp-tpl-swatch--${esc(k)}"></span><span>${esc(v)}</span></label>`).join('')}</div>
      <label class="xsp-field"><span>修改意见 <small>（选填）</small></span><textarea id="xspImgFeedback" rows="2" placeholder="如：深色一点、标题大一点、简洁一点">${esc(d.feedback || '')}</textarea></label>
      <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 选固定模板会离开 AI 风格；这里可应用深色/浅色/薄荷、大字/小字、简洁模式。</p>
      ${(d.feedback_applied || []).length ? `<div class="xsp-applied">${icon('check', 'wb-ico--sm')} 已应用：${esc(d.feedback_applied.join('；'))}</div>` : ''}
      <div class="xsp-btn-row"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="regenerate-images">${icon('refresh')} 用所选固定模板重画图片</button></div>
    </details>
    <details class="xsp-details"><summary>封面文字（可改后单独重生成封面）</summary>
      <label class="xsp-field"><span>上方小标签</span><input type="text" id="xspCoverKicker" value="${esc(cover.kicker || '')}" /></label>
      <label class="xsp-field"><span>封面大标题</span><textarea id="xspCoverHeadline" rows="2">${esc(cover.headline || '')}</textarea></label>
      <label class="xsp-field"><span>副标题</span><input type="text" id="xspCoverSubline" value="${esc(cover.subline || '')}" /></label>
      <div class="xsp-btn-row"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="regenerate-cover">${icon('refresh')} 只重新生成封面</button></div>
    </details>
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 只换封面不会改动两张对比图；换 AI 风格或模板会重画全部图片。AI 背景由 Seedream 生成，文字、参数与真实手机图始终由程序叠字。</p>`;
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
  const acc = account();
  const logged = !!acc.logged_in;
  const p = w.publish || {};
  const last = p.last_attempt || {};
  const ready = w.status === 'ready' && w.validation && w.validation.ok;
  const pendingAck = last.status === 'failed';
  const can = ready && logged && !S.publishing && (!pendingAck || S.dupCheck);
  return `<div class="xsp-publish-account ${logged ? 'is-ok' : 'is-off'}">${icon(logged ? 'check' : 'alert', 'wb-ico--sm')}<span>发布账号：<strong>${esc(acc.name || '')}</strong>（${esc(acc.xhs_id || '')}）${logged ? ' · 已登录' : ' · 未登录'}</span></div>
    ${!logged ? `<div class="xsp-banner xsp-banner--warn">${icon('info')}<div><span>请到左侧「账号管理」为这个账号扫码绑定真实登录账号。</span></div></div>` : ''}
    ${w.validation ? checkList(w.validation.checks) : ''}
    ${pendingAck ? `<div class="xsp-banner xsp-banner--warn">${icon('alert')}<div><strong>上一次发布没有收到成功回执</strong><span>${esc(last.error || '请先到小红书确认是否已经发出，再决定是否重试。')}</span></div></div>
      <label class="xsp-confirm-check"><input type="checkbox" id="xspDupCheck" ${S.dupCheck ? 'checked' : ''} /> 我已登录小红书确认上一次没有发出去，同意再发布</label>` : ''}
    ${S.publishError ? `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><strong>发布没有完成</strong><span>${esc(S.publishError)}</span></div></div>` : ''}
    ${p.published_at ? renderPublishedBadge(w) : `<button type="button" class="wb-btn wb-btn--primary wb-btn--lg xsp-publish-main" data-action="publish-confirm" ${can ? '' : 'disabled'}>${icon('arrow-up-right')} ${S.publishing ? '正在发布，请稍候…' : '确认发布'}</button>
      ${!ready ? `<p class="xsp-hint">${icon('info', 'wb-ico--sm')} 预检通过后这里才可以发布；当前状态：${esc(statusLabel(w.status))}</p>` : ''}
      ${!logged ? '<p class="xsp-hint">登录与绑定都在左侧「账号管理」；工作流的「审核发布」只负责预检和确认发布。</p>' : ''}`}
    <p class="xsp-hint">${icon('shield', 'wb-ico--sm')} 点击「确认发布」即按当前账号公开发布，并声明「笔记含 AI 合成内容」；成功后回读账号主页并保存回执。</p>`;
}

/* ---------------- 弹窗 ---------------- */

function renderModal() {
  if (!S.modal) return '';
  let inner = '';
  if (S.modal === 'history') inner = renderHistoryModal();
  else if (S.modal === 'manual') inner = renderManualModal();
  else if (S.modal === 'restart') inner = renderRestartModal();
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

function renderRestartModal() {
  const w = S.work;
  if (!w) return '';
  return `<div class="xsp-modal-head"><div><span class="xsp-eyebrow">清除旧稿</span><h3>清除这篇旧稿，重新生成？</h3></div><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="modal-close">关闭</button></div>
    <div class="xsp-modal-note"><strong>${esc(w.title || '')}</strong><span>${w.images.length} 张图 · ${esc(w.id)}</span></div>
    <p class="xsp-modal-sub">旧稿会移入归档（不再出现在历史作品里），然后按同一个账号、同一个选题重新生成一条新作品。原文件不会物理删除。</p>
    <div class="xsp-btn-row xsp-modal-actions"><button type="button" class="wb-btn wb-btn--ghost" data-action="modal-close">先不清除</button><button type="button" class="wb-btn wb-btn--primary" data-action="restart-work">${icon('refresh')} 确认清除并重新生成</button></div>`;
}

function renderLoginModal() {
  const l = S.login || {};
  const scan = l.scan || { status: 'generating', message: '正在准备二维码…' };
  const isNew = l.intent === 'new';
  const title = isNew ? '新增托管账号 · 扫码登录' : '扫码登录 · ' + (account().name || '');
  let body = '';
  if (scan.status === 'generating') {
    body = `<div class="xsp-publishing"><span class="wb-spinner"></span>${esc(scan.message || '正在生成二维码（约 6–10 秒）…')}</div>`;
  } else if (scan.status === 'waiting') {
    body = `<div class="xsp-qr-wrap"><img src="${esc(scan.img || '')}" alt="小红书登录二维码" class="xsp-qr" /><p>二维码约 4 分钟内有效；扫完会立即提示，不用重复刷新。</p></div>`;
  } else if (scan.status === 'detected') {
    body = `<div class="xsp-publishing"><span class="wb-spinner"></span>${esc(scan.message || '扫码成功，正在获取账号资料…')}</div>`;
  } else if (scan.status === 'ready') {
    body = `<div class="xsp-banner xsp-banner--bad" style="background:#eefaf4;color:var(--wb-accent-ink)">${icon('check')}<div><span>${esc(scan.message || '扫码登录成功')}</span></div></div>`;
  } else {
    body = `<div class="xsp-banner xsp-banner--bad">${icon('alert')}<div><span>${esc(scan.message || '二维码获取失败，请重试')}</span></div></div>`;
  }
  const canRefresh = ['waiting', 'error', 'expired', 'cancelled'].includes(scan.status);
  return `<div class="xsp-modal-head"><div><span class="xsp-eyebrow">小红书发布服务 · 账号定位</span><h3>${esc(title)}</h3></div><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="modal-close">关闭</button></div>
    <p class="xsp-modal-sub">打开小红书 App → 我 → 左上角「扫一扫」${isNew ? '，用要新托管的账号扫码。' : '，用当前账号的小红书扫码。'}扫码后会自动读取这个账号的主页资料（昵称、小红书号、简介、所在地、头像和互动数据）。</p>
    ${body}
    ${canRefresh ? `<div class="xsp-btn-row xsp-modal-actions"><button type="button" class="wb-btn wb-btn--primary" data-action="scan-refresh">${icon('refresh')} 重新生成二维码</button></div>` : ''}
    <p class="xsp-hint">${icon('info', 'wb-ico--sm')} 扫码成功会立刻提示；随后后台读取账号资料（约 10 秒）。同一个账号扫码会自动更新资料，不会重复添加；新账号自动加入托管账号。</p>`;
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
  if (t.id === 'xspStyleText') S.styleText = t.value;
}

function onChange(e) {
  const t = e.target;
  if (!t) return;
  if (t.id === 'xspAccount') { switchAccount(t.value); return; }
  if (t.name === 'xspTpl') { S.tplDraft = t.value; return; }
  if (t.id === 'xspDupCheck') { S.dupCheck = !!t.checked; renderAll(); return; }
}

function onKeydown(e) {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (e.key === 'Escape' && S.modal && !S.publishing) {
    if (S.modal === 'login') closeLoginModal();
    else { S.modal = ''; renderAll(); }
    return;
  }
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
  if (w.status === 'generating') startPoll();
  else if (w.status === 'needs_update') showToast('已更新上游，后续步骤待重做；点「继续生成后续」才继续', 'info', 3800);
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

async function refreshIdeas() {
  try {
    const r = await api(`${OPS}/creative?account_id=${encodeURIComponent(S.accountId)}`);
    if (!alive || !S) return;
    S.ideas = r.ideas || []; S.modelOptions = r.model_options || []; S.creative = r;
  } catch (_) { /* 选题候选不是阻断项 */ }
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
  const last = (S.work.publish || {}).last_attempt || {};
  if (last.status === 'failed' && !S.dupCheck) { showToast('请先确认上一次没有发出去', 'info'); return; }
  const acc = account();
  if (!acc.logged_in) { showToast('请到左侧「账号管理」为这个账号扫码绑定真实登录账号', 'info'); return; }
  const vis = acc.publish_visibility || '公开可见';
  S.publishing = true; S.publishError = ''; renderAll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/publish`, { method: 'POST', body: { confirm: true, visibility: vis }, timeout: 610000 });
    S.work = w; S.publishing = false; S.dupCheck = false; S.selectedNode = 'publish';
    await refreshWorks();
    await refreshAccounts();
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
      if (S.modal === 'login') await closeLoginModal();
      else if (S.modal && !S.publishing) { S.modal = ''; renderAll(); }
      return;
    }
    if (S.styleBusy) { showToast('Seedream 正在生成风格候选，请稍候…', 'info', 1800); return; }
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
    if (act === 'style-preset') { S.styleText = el.dataset.styleText || ''; renderAll(); return; }
    if (act === 'style-generate') {
      const ta = document.getElementById('xspStyleText');
      const txt = (ta ? ta.value : (S.styleText || '')).trim();
      if (!txt) { showToast('先写一句你想要的图片风格', 'info'); return; }
      S.styleText = txt; S.styleBusy = true; S.styleError = ''; S.autoFollow = false; renderAll();
      try {
        const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/style/generate`, { method: 'POST', body: { style_text: txt, count: 2 }, timeout: 300000 });
        if (!alive) return;
        S.work = w; S.styleBusy = false; renderAll();
        const run = w.style_last_run || {};
        if (run.errors && run.errors.length) showToast(`生成成功 ${run.succeeded}/${run.requested} 张（其余失败在右侧）`, 'info', 5000);
        else showToast('Seedream 风格候选已生成，挑一张“用这个风格”', 'ok', 3600);
      } catch (e) {
        if (!alive) return;
        S.styleBusy = false; S.styleError = errorDetail(e, 'Seedream 风格候选生成失败'); renderAll(); showToast(S.styleError, 'error', 5200);
      }
      return;
    }
    if (act === 'style-select') {
      const sid = el.dataset.styleId || ''; if (!sid) return;
      S.styleBusy = true; S.styleError = ''; renderAll();
      try {
        const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/style/select`, { method: 'POST', body: { style_id: sid }, timeout: 60000 });
        if (!alive) return;
        S.work = w; S.styleBusy = false; S.selectedNode = 'images'; S.autoFollow = false; renderAll();
        if (w.status === 'generating') startPoll();
        showToast('已选用这张 AI 风格，正在重画封面和对比页', 'ok', 3000);
      } catch (e) {
        if (!alive) return;
        S.styleBusy = false; S.styleError = errorDetail(e, '切换 AI 风格失败'); renderAll(); showToast(S.styleError, 'error', 5000);
      }
      return;
    }
    if (act === 'manual-open') { S.manual = manualDefault(); S.modal = 'manual'; renderAll(); return; }
    if (act === 'history-open') { await refreshWorks(); S.modal = 'history'; renderAll(); return; }
    if (act === 'modal-close') {
      if (S.modal === 'login') { await closeLoginModal(); return; }
      if (!S.publishing) { S.modal = ''; S.publishError = ''; renderAll(); }
      return;
    }
    if (act === 'select-account') { await switchAccount(el.dataset.accountId || ''); return; }
    if (act === 'account-add') { await openAccountScan('new'); return; }
    if (act === 'account-login') { await openAccountScan('login'); return; }
    if (act === 'scan-refresh') { await startAccountScan(true); return; }
    if (act === 'goto-publish') { S.selectedNode = 'publish'; S.autoFollow = false; renderAll(); return; }
    if (act === 'restart-confirm') { if (S.work) { S.modal = 'restart'; renderAll(); } return; }
    if (act === 'restart-work') {
      if (!S.work || S.busy === 'restart') return;
      S.busy = 'restart'; S.actionError = '';
      try {
        const res = await api(`${API}/works/${encodeURIComponent(S.work.id)}/restart`, { method: 'POST', timeout: 60000 });
        S.modal = ''; S.busy = ''; S.dupCheck = false; S.publishError = '';
        if (res && res.work) {
          await loadWork(res.work.id, true);
          S.selectedNode = 'topic'; S.autoFollow = true;
          await refreshWorks(); renderAll(); startPoll();
          showToast('旧稿已清除，正在重新生成新稿', 'ok', 3000);
        }
      } catch (err) { S.busy = ''; S.modal = ''; S.actionError = errorDetail(err, '清除旧稿失败'); renderAll(); showToast(S.actionError, 'error'); }
      return;
    }
    if (act === 'open-work') {
      const id = el.dataset.workId;
      await loadWork(id, true); S.modal = '';
      renderAll(); if (S.work && S.work.status === 'generating') startPoll(); return;
    }
    if (act === 'img-prev' || act === 'img-next') {
      const w = S.work; const n = (w.images || []).length;
      if (n) S.carousel = ((S.carousel || 0) + (act === 'img-next' ? 1 : -1) + n) % n;
      renderAll(); return;
    }
    if (act === 'retry') {
      const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/retry`, { method: 'POST', timeout: 60000 });
      S.work = w; S.autoFollow = true; S.actionError = '';
      S.selectedNode = w.status === 'generating' ? (runningNode(w) || S.selectedNode) : S.selectedNode;
      renderAll(); if (w.status === 'generating') startPoll(); else showToast('已重试', 'info');
      return;
    }
    if (act === 'run-stale') {
      const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/continue`, { method: 'POST', timeout: 60000 });
      S.work = w; S.autoFollow = true; S.actionError = ''; S.dupCheck = false;
      const rk = runningNode(w); if (rk) S.selectedNode = rk;
      renderAll();
      if (w.status === 'generating') startPoll();
      return;
    }
    if (act === 'goto-topic') { S.selectedNode = 'topic'; S.autoFollow = false; renderAll(); return; }
    if (act === 'topic-focus-seed') { const el2 = document.getElementById('xspTopicSeedTitle'); if (el2) el2.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (act === 'topic-ai') {
      if (S.ideaBusy) return;
      S.ideaBusy = '1'; S.topicError = ''; renderAll();
      try {
        const r = await api(`${OPS}/creative/generate`, { method: 'POST', body: { account_id: S.accountId }, timeout: 240000 });
        await refreshIdeas();
        showToast(`已生成 ${r.ideas?.length || 0} 个候选选题`, 'ok', 3600);
      } catch (e) { S.topicError = errorDetail(e, 'AI 选题生成失败'); }
      finally { S.ideaBusy = ''; if (alive && S) renderAll(); }
      return;
    }
    if (act === 'topic-use-idea') {
      const r = await api(`${OPS}/creative/ideas/${encodeURIComponent(el.dataset.ideaId || '')}/to-workflow`, { method: 'POST', timeout: 60000 });
      if (r && r.route && String(r.route).startsWith('#/xhs/studio')) { location.hash = r.route; return; }
      if (r && r.work_id) { await loadWork(r.work_id, true); S.selectedNode = 'topic'; renderAll(); showToast('选题已带入，可确认推荐机型后开始制作', 'ok', 3600); }
      return;
    }
    if (act === 'save-draft-models') {
      const lid = (document.getElementById('xspDraftLeft') || {}).value || '';
      const rid = (document.getElementById('xspDraftRight') || {}).value || '';
      const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/draft-models`, { method: 'POST', body: { left_model_id: lid, right_model_id: rid }, timeout: 60000 });
      S.work = w; renderAll(); showToast('推荐机型已更新', 'ok'); return;
    }
    if (act === 'start-draft') {
      if (S.busy === 'start-draft') return;
      S.busy = 'start-draft'; S.actionError = ''; renderAll();
      try {
        // 如果业务刚在右侧改了推荐机型但没点“保存推荐机型”，开始前先自动落盘再开始。
        const ls = (document.getElementById('xspDraftLeft') || {}).value || '';
        const rs = (document.getElementById('xspDraftRight') || {}).value || '';
        const ct = S.work.topic || {};
        if (ls && rs && (ls !== (ct.left || {}).model_id || rs !== (ct.right || {}).model_id)) {
          S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}/draft-models`, { method: 'POST', body: { left_model_id: ls, right_model_id: rs }, timeout: 60000 });
        }
        const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/start-draft`, { method: 'POST', timeout: 60000 });
        S.work = w; S.autoFollow = true; S.busy = '';
        if (w.status === 'generating') { const rk = runningNode(w); if (rk) S.selectedNode = rk; }
        renderAll(); if (w.status === 'generating') startPoll();
      } catch (e) { S.busy = ''; S.actionError = errorDetail(e, '开始制作失败'); renderAll(); showToast(S.actionError, 'error', 5000); }
      return;
    }
    if (act === 'reroll-topic') { await doRegenerate('topic'); return; }
    if (act === 'pick-topic') {
      const tid = el.dataset.topicId;
      if (tid) await doRegenerate('topic', { topic_id: tid });
      return;
    }
    if (act === 'model-open') { S.modelSide = el.dataset.side; S.modelQ = ''; S.modelResults = []; S.modelSearched = false; renderAll(); return; }
    if (act === 'model-search') { await doModelSearch(); return; }
    if (act === 'model-pick') {
      const side = el.dataset.side; const mid = el.dataset.mid;
      S.modelSide = ''; S.modelResults = []; S.autoFollow = false;
      await doRegenerate('models', { side, model_id: mid });
      return;
    }
    if (act === 'save-price') {
      const w = S.work;
      const p = { left_price: (document.getElementById('xspPriceL') || {}).value || '', right_price: (document.getElementById('xspPriceR') || {}).value || '', price_as_of: (document.getElementById('xspPriceAsOf') || {}).value || '', price_source: (document.getElementById('xspPriceSource') || {}).value || '' };
      let saved = await api(`${API}/works/${encodeURIComponent(w.id)}`, { method: 'PATCH', body: p, timeout: 30000 });
      S.work = saved;
      if (saved.status === 'ready' && saved.title && saved.body) {
        saved = await api(`${API}/works/${encodeURIComponent(w.id)}/regenerate`, { method: 'POST', body: { node: 'copy', target: 'body', feedback: '价格信息已更新，请按新的价格事实重写正文，标题和话题保持。' }, timeout: 60000 });
        S.work = saved; S.autoFollow = false; S.selectedNode = 'copy'; renderAll();
        if (saved.status === 'generating') startPoll();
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
      const picked = HOST.querySelector('input[name="xspTpl"]:checked');
      if (!picked) { showToast('先在「固定模板」里选一个模板，再应用', 'info'); return; }
      const fb = (document.getElementById('xspImgFeedback') || {}).value || '';
      const cov = coverInputs();
      await doRegenerate('images', { template: picked.value, feedback: fb, cover: cov });
      return;
    }
    if (act === 'regenerate-cover') {
      const fb = (document.getElementById('xspImgFeedback') || {}).value || '';
      const cov = coverInputs();
      await doRegenerate('cover', { feedback: fb, cover: cov });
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
      S.work = w; S.selectedNode = 'copy'; renderAll();
      if (w.status === 'generating') startPoll();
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
