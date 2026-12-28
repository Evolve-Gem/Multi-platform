/* 小红书四账号专属工作室 · 选题 → 制作 → 局部重做 → 预览 → 审核发布
   与参数对比号（xhs-platform.js）并列；切换五个账号时复用同一个入口。 */
import { esc, icon, api, errorDetail, showToast, fmtDateTime, onCleanup, fmtDuration } from '../core.js';

const API = '/api/wb/xhs-creator';
const OPS = '/api/wb/xhs-ops';
const STATUS_TEXT = {
  generating: '制作中', ready: '待审核', failed: '制作失败', published: '已发布',
  needs_update: '待重做', awaiting_topic: '选题确认中', queued: '排队中',
};
const NODE_STATE_TEXT = { done: '完成', running: '进行中', failed: '失败', pending: '未开始', stale: '待重做' };
const ORIGIN_TEXT = { feishu: '飞书业务素材', editorial: '编辑策划', manual: '手动选题', xhs_ops_idea: 'AI 候选选题' };

let S = null;
let HOST = null;
let alive = true;
let pollTimer = 0;
let publishPollTimer = 0;
let styleInjected = false;

function ensureCss() {
  if (styleInjected || document.getElementById('xsc-css')) { styleInjected = true; return; }
  styleInjected = true;
  const l = document.createElement('link');
  l.id = 'xsc-css';
  l.rel = 'stylesheet';
  l.href = '/static/assets/xhs-creator.css';
  document.head.appendChild(l);
}

function account() { return (S.accounts || []).find((a) => a.id === S.accountId) || {}; }
function nodeOf(w, key) { return (w && w.nodes && w.nodes[key]) || { status: 'pending', summary: '', error: '', label: key }; }
function statusLabel(s) { return STATUS_TEXT[s] || s || '—'; }
function nodeStateLabel(s) { return NODE_STATE_TEXT[s] || s || '—'; }
function fb(key) { return (S.feedback && S.feedback[key]) || ''; }
function short(v, n = 44) { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function safeTags(w) { return Array.isArray(w && w.tags) ? w.tags : []; }
function accCanEdit(w) { return w && !['generating', 'published'].includes(w.status); }
function isOfficial() { return S.work && S.work.workflow === 'official_video'; }
function nodeIcon(state) {
  if (state === 'done') return icon('check', 'wb-ico--sm');
  if (state === 'failed') return icon('alert', 'wb-ico--sm');
  if (state === 'running') return '<span class="wb-spinner xsc-spin"></span>';
  if (state === 'stale') return icon('info', 'wb-ico--sm');
  return icon('chevron-right', 'wb-ico--sm');
}
function stateClass(state) { return ['done', 'running', 'failed', 'pending', 'stale'].includes(state) ? state : 'pending'; }

/* ---------------- 入口 ---------------- */

export async function renderXhsStudio(host, ctx) {
  HOST = host;
  alive = true;
  styleInjected = !!document.getElementById('xsc-css');
  ensureCss();
  S = {
    meta: null, accounts: [], workflows: {}, voices: {}, accountId: '',
    topics: [], works: [], ideas: [], phoneModels: [], hotPairs: [], hotMeta: null, modelSearchQuery: '', modelSearchResults: [], modelSearchBusy: false, creative: null, work: null,
    selectedNode: '', carousel: 0, showNew: false,
    busy: '', ideaBusy: '', feedback: {}, copyDraft: null,
    manual: { title: '', angle: '', outline: '' },
    newTopicLoading: false, publishing: false, publishStartedAt: 0, publishError: '', confirmPublish: false, dupCheck: false,
  };
  host.onclick = onClick;
  host.oninput = onInput;
  host.onchange = onChange;
  onCleanup(() => {
    alive = false;
    clearTimeout(pollTimer);
    stopPublishPoll();
    host.onclick = null; host.oninput = null; host.onchange = null;
  });
  host.innerHTML = `<div class="wb-card xsc-loading"><span class="wb-spinner"></span>正在加载专属工作室…</div>`;
  try {
    const meta = await api(`${API}/meta`, { timeout: 30000 });
    if (!alive) return;
    S.meta = meta;
    S.accounts = meta.accounts || [];
    S.workflows = meta.workflows || {};
    S.voices = meta.voices || {};
    const qa = String((ctx.query && ctx.query.get('account')) || '').trim();
    const wanted = String((ctx.query && ctx.query.get('work')) || '').trim();
    const saved = localStorage.getItem('xscAccount') || '';
    let aid = qa || saved || 'official';
    const qacc = S.accounts.find((a) => a.id === aid);
    if (qacc && !qacc.creator) {
      // 参数号走原来的手机参数对比工作流
      localStorage.setItem('xscAccount', qacc.id);
      location.hash = '#/xhs/platform?account=' + encodeURIComponent(qacc.id);
      return;
    }
    if (!qacc || !qacc.creator) aid = 'official';
    S.accountId = aid;
    localStorage.setItem('xscAccount', aid);
    if (wanted) {
      await loadScopeData(aid);
      if (!alive) return;
      await loadWork(wanted, false);
    } else {
      await loadScopeData(aid);
      if (!alive) return;
      if (S.works[0]) await loadWork(S.works[0].id, false);
    }
    if (!alive) return;
    renderAll();
    if (S.work && S.work.status === 'generating') startPoll();
  } catch (e) {
    host.innerHTML = `<div class="wb-card xsc-loading"><strong>专属工作室加载失败</strong><p>${esc(errorDetail(e, '接口请求失败'))}</p><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="reload">${icon('refresh')} 重新加载</button></div>`;
  }
}

async function loadScopeData(id) {
  const acc = (S.accounts || []).find((a) => a.id === id) || {};
  const needPhone = acc.workflow === 'phone_compare';
  const [tp, ws, cr, pm] = await Promise.all([
    api(`${API}/topics?account_id=${encodeURIComponent(id)}`),
    api(`${API}/works?account_id=${encodeURIComponent(id)}&limit=80`),
    api(`${OPS}/creative?account_id=${encodeURIComponent(id)}`).catch(() => ({ ideas: [], sources: [] })),
    needPhone ? api(`${API}/phone-models`, { timeout: 30000 }).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
  ]);
  if (!alive || S.accountId !== id) return false;
  S.topics = tp.items || [];
  S.works = ws.items || [];
  S.ideas = cr.ideas || [];
  S.creative = cr;
  if (needPhone) {
    S.phoneModels = pm.items || [];
    S.hotPairs = pm.hot_pairs || [];
    S.hotMeta = pm.hot_meta || null;
  }
  return true;
}

function defaultNode(w) {
  if (!w) return 'topic';
  if (w.status === 'awaiting_topic') return 'topic';
  if (w.status === 'failed') {
    return Object.keys(w.nodes || {}).find((k) => nodeOf(w, k).status === 'failed') || 'topic';
  }
  if (w.status === 'generating') {
    return Object.keys(w.nodes || {}).find((k) => nodeOf(w, k).status === 'running') || 'topic';
  }
  if (w.status === 'published') return 'publish';
  return 'compose';
}

async function loadWork(id, syncHash = true) {
  const w = await api(`${API}/works/${encodeURIComponent(id)}`, { timeout: 30000 });
  if (!alive || !S) return;
  const aid = w.account_id || '';
  if (aid && aid !== S.accountId) {
    S.accountId = aid;
    localStorage.setItem('xscAccount', aid);
    await loadScopeData(aid);
    if (!alive) return;
  }
  S.work = w;
  S.showNew = false;
  S.copyDraft = null;
  S.feedback = {};
  S.carousel = 0;
  S.confirmPublish = false;
  S.publishError = '';
  S.dupCheck = false;
  S.publishStartedAt = 0;
  S.modelSearchQuery = '';
  S.modelSearchResults = [];
  S.modelSearchBusy = false;
  S.selectedNode = defaultNode(w);
  if (syncHash && w.id) {
    history.replaceState(null, '', `#/xhs/studio?account=${encodeURIComponent(aid)}&work=${encodeURIComponent(w.id)}`);
  }
  stopPublishPoll();
  if (publishAttemptInfo(w).active) startPublishPoll();
}

function resetCopyDraft(w) {
  S.copyDraft = w ? { workId: w.id, title: w.title || '', body: w.body || '', tags: safeTags(w).join(' ') } : null;
}

function startPoll() {
  clearTimeout(pollTimer);
  const tick = async () => {
    if (!alive || !S || !S.work) return;
    const wid = S.work.id;
    try {
      const w = await api(`${API}/works/${encodeURIComponent(wid)}`, { timeout: 20000 });
      if (!alive || !S || !S.work || S.work.id !== wid) return;
      const was = S.work;
      S.work = w;
      S.works = (S.works || []).map((x) => x.id === w.id
        ? { ...x, title: w.title || x.title, status: w.status, updated_at: w.updated_at, cover_url: (w.pages && w.pages[0] && w.pages[0].url) || x.cover_url }
        : x);
      if (was.status === 'generating' && w.status !== 'generating') {
        await loadScopeData(w.account_id);
        S.copyDraft = null;
        if (w.status === 'ready') showToast('作品已生成，可以预览/修改/审核了', 'ok', 3600);
        else if (w.status === 'failed') showToast('制作中断：' + (w.error || '节点失败'), 'error', 4200);
        renderAll();
        return;
      }
      const selectedState = nodeOf(w, S.selectedNode).status;
      if (w.status === 'generating' && selectedState === 'done') {
        const running = Object.keys(w.nodes || {}).find((k) => nodeOf(w, k).status === 'running')
          || Object.keys(w.nodes || {}).find((k) => nodeOf(w, k).status === 'pending');
        if (running) S.selectedNode = running;
      }
      renderAll();
      if (w.status === 'generating') pollTimer = setTimeout(tick, 1300);
    } catch (_) {
      if (alive) pollTimer = setTimeout(tick, 2600);
    }
  };
  pollTimer = setTimeout(tick, 900);
}

/* ---------------- 渲染 ---------------- */

function renderAll() {
  if (!alive || !HOST || !S) return;
  const acc = account();
  const body = S.showNew ? renderLauncher(true) : (S.work ? renderWorkspace() : renderLauncher(false));
  HOST.innerHTML = `<div class="xsc">${renderHero(acc)}${body}</div>`;
  updateCopyCounters();
}

function renderHero(acc) {
  const tabs = (S.accounts || []).map((a) => {
    const active = a.id === S.accountId;
    const wf = S.workflows[a.workflow] || {};
    const label = a.creator ? (wf.label || a.workflow_label || '专属工作室') : '参数对比图文';
    const login = a.logged_in ? '<i class="xsc-login-dot is-ok" title="已绑定真实登录"></i>' : '<i class="xsc-login-dot" title="未绑定真实登录"></i>';
    return `<button type="button" class="xsc-tab ${active ? 'is-active' : ''} ${a.creator ? '' : 'is-external'}" data-action="select-account" data-account-id="${esc(a.id)}">
      <span class="xsc-tab-top">${login}<b>${esc(a.name || a.id)}</b></span>
      <small>${esc(a.role_label || '')}${a.role_label ? ' · ' : ''}${esc(label)}</small>
    </button>`;
  }).join('');
  const wf = S.workflows[acc.workflow] || {};
  const caps = (wf.capabilities || []).slice(0, 6).map((c) => `<span class="xsc-cap">${esc(c)}</span>`).join('');
  const snapshot = (S.meta && S.meta.library_snapshot) || {};
  return `<section class="xsc-hero">
    <div class="xsc-hero-top">
      <div>
        <div class="xsc-eyebrow">小红书运营 / 专属内容工作室</div>
        <h2>五个账号，各做各的内容</h2>
        <p>选账号 → 选题 → 制作 → 可改可重做 → 预览 → 审核发布。五个账号都在这一个工作室里；参数对比旧页只保留作历史与手动选机型入口。</p>
      </div>
      <div class="xsc-hero-actions">
        <button type="button" class="wb-btn wb-btn--primary" data-action="new-work">${icon('plus')} 新建作品</button>
        <button type="button" class="wb-btn wb-btn--ghost xsc-ghost-light" data-action="reload">${icon('refresh')} 刷新</button>
      </div>
    </div>
    <div class="xsc-tabs">${tabs}</div>
    <div class="xsc-account-line">
      <strong>${esc(acc.name || '')}</strong>
      <span>${esc(acc.role_label || '')}</span>
      <span class="xsc-hero-tagline">${esc(wf.tagline || acc.workflow_tagline || '')}</span>
      <span class="xsc-login-pill ${acc.logged_in ? 'is-ok' : 'is-off'}">${acc.logged_in ? '已绑定真实登录' : '未绑定真实登录 · 可制作，发布前需绑定'}</span>
    </div>
    <div class="xsc-caps">${caps}${snapshot.note ? `<span class="xsc-cap xsc-cap--muted">飞书素材：${esc(snapshot.fetched_from || '只读快照')}</span>` : ''}</div>
  </section>`;
}

function renderLauncher(openedFromWork) {
  const acc = account();
  const wf = S.workflows[acc.workflow] || {};
  const topics = S.topics || [];
  const topicCards = topics.length ? topics.map((t) => {
    const origin = ORIGIN_TEXT[t.origin] || t.origin || '选题';
    const models = (t.models || []).filter((m) => m && (m.name || m.model_id)).map((m) => `<span class="xsc-mini-tag">${esc(m.name || '')}${m.condition ? ' · ' + esc(m.condition) : ''}${m.price_text ? ' · ' + esc(m.price_text) : ''}</span>`).join('');
    return `<article class="xsc-topic-card">
      <div class="xsc-topic-meta">
        <span class="xsc-origin xsc-origin--${esc(t.origin || 'other')}">${esc(origin)}</span>
        ${t.date_label ? `<span>${esc(t.date_label)}</span>` : ''}
        ${t.suggested_format ? `<span>版式建议：${esc(t.suggested_format)}</span>` : ''}
      </div>
      <h4>${esc(t.title || '')}</h4>
      ${t.angle ? `<p>${esc(short(t.angle, 140))}</p>` : ''}
      ${models ? `<div class="xsc-mini-tags">${models}</div>` : ''}
      ${t.outline ? `<details class="xsc-details"><summary>编辑提示 / 知识边界</summary><div class="xsc-pre">${esc(t.outline)}</div></details>` : ''}
      ${t.material ? `<details class="xsc-details"><summary>飞书业务素材原文（${String(t.material).length} 字，制作时会作为事实依据）</summary><div class="xsc-pre xsc-pre--material">${esc(t.material)}</div></details>` : ''}
      ${t.review_note ? `<p class="xsc-topic-warn">${icon('info', 'wb-ico--sm')} ${esc(t.review_note)}</p>` : ''}
      <div class="xsc-topic-actions">
        <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="start-work" data-mode="draft" data-topic-id="${esc(t.id)}" ${S.busy ? 'disabled' : ''}>${icon('doc')} 用这个选题（先确认）</button>
        <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="start-work" data-mode="auto" data-topic-id="${esc(t.id)}" ${S.busy ? 'disabled' : ''}>${icon('spark')} ${wf.kind === 'video' ? '直接做视频' : '直接生成图文'}</button>
      </div>
    </article>`;
  }).join('') : `<div class="xsc-empty">这个账号还没有可选选题；可以在右侧手动填写，或去热点中心生成 AI 候选。</div>`;

  const ideas = (S.ideas || []).slice(-8).reverse().map((i) => {
    const im = i.models || {};
    const ml = im.left || {}, mr = im.right || {};
    const hasPair = !!(ml.model_id && mr.model_id);
    const canUse = S.accountId !== 'apai' || hasPair;
    const catalog = {};
    (S.phoneModels || []).forEach((x) => { catalog[String(x.model_id)] = x; });
    const qA = ml.model_id ? catalog[String(ml.model_id)] : null;
    const qB = mr.model_id ? catalog[String(mr.model_id)] : null;
    const pair = hasPair
      ? `<div class="xsc-mini-tags"><span class="xsc-mini-tag">将对比：${esc(ml.display || ml.name || ml.model_id)} × ${esc(mr.display || mr.name || mr.model_id)}</span></div>`
      : (S.accountId === 'apai' ? '<small>未带真实机型：到热点中心改选或重新生成候选后再带入</small>' : '');
    const weak = (qA && qA.suitable === false) || (qB && qB.suitable === false);
    return `<div class="xsc-idea">
      <div><strong>${esc(i.title || '')}</strong>
        ${i.angle ? `<p>${esc(short(i.angle, 100))}</p>` : ''}
        ${pair}
        ${weak ? '<small>其中一台图库参数偏少，逐条对比会缺项；建议先换机型或重新生成候选。</small>' : ''}
        ${i.reason ? `<small>${esc(short(i.reason, 120))}</small>` : ''}
        <small>${esc(i.engine === 'rule_fallback' ? '规则兜底' : (i.engine === 'hot_pair' ? '热机配对' : 'DeepSeek'))}${i.make_method || i.format ? ' · ' + esc(i.make_method || i.format) : ''}</small>
      </div>
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="idea-use" data-idea-id="${esc(i.id)}" ${S.busy || !canUse ? 'disabled' : ''}>带入草稿</button>
    </div>`;
  }).join('');

  return `<div class="xsc-launch">
    ${openedFromWork ? `<div class="xsc-launch-back"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="close-new">${icon('chevron-left')} 返回当前作品</button><span>正在为「${esc(acc.name)}」新建一条内容</span></div>` : ''}
    <div class="xsc-launch-head wb-card">
      <div>
        <div class="xsc-eyebrow">${esc(wf.label || '专属工作室')} · ${esc(wf.output || '')}</div>
        <h3>${openedFromWork || !S.work ? '从选题开始，做一条能直接发的小红书内容' : '选择今天的选题'}</h3>
        <p>${esc(wf.intro || '')}</p>
        <p class="xsc-muted">${esc(acc.positioning || '')}</p>
      </div>
      <div class="xsc-launch-head-side">
        <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/trends?account=${encodeURIComponent(acc.id)}">${icon('topics')} 去热点中心选题</a>
        <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/accounts">${icon('user')} 账号管理 / 绑定</a>
      </div>
    </div>
    <div class="xsc-launch-grid">
      <section class="wb-card xsc-topics">
        <div class="xsc-section-head">
          <div><h3>飞书业务素材与编辑选题</h3><p>取自飞书《【小红书】素材库》对应账号 Sheet 的只读快照；带原文素材的选题会把原文作为事实依据，避免编数据。</p></div>
          <span class="xsc-count">${topics.length} 个</span>
        </div>
        <div class="xsc-topic-list">${topicCards}</div>
      </section>
      <aside class="xsc-launch-side">
        <section class="wb-card xsc-side-card">
          <div class="xsc-section-head"><div><h3>AI 推荐选题</h3><p>阿拍会先看最近热点里被提到的热机（不是只翻历史机型），再结合账号定位和参考生成 3–5 个候选。</p></div></div>
          <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm xsc-wide-btn" data-action="idea-generate" ${S.ideaBusy ? 'disabled' : ''}>${S.ideaBusy ? 'AI 正在想选题…' : icon('spark') + ' AI 生成候选选题'}</button>
          ${ideas ? `<div class="xsc-ideas">${ideas}</div>` : '<p class="xsc-hint">还没有 AI 候选；点上面的按钮生成，或去热点中心把笔记/话题加入选题篮后再生成。</p>'}
        </section>
        <section class="wb-card xsc-side-card">
          <div class="xsc-section-head"><div><h3>手动选题</h3><p>运营人员自己的想法也可以直接进入同一套工作流。</p></div></div>
          ${S.accountId === 'apai'
            ? `<p class="xsc-hint">参数对比号需要两款真实图库机型：请在上方飞书 3C 选题或 AI 候选里选择（都带真实机型与价格口径）。</p>
               <p class="xsc-hint">需要自己指定两款机型，或查看旧版参数对比历史：<a href="#/xhs/platform?account=apai">打开旧版参数对比页（仅历史与手动选机型）</a>。</p>`
            : `<label class="xsc-field"><span>标题 / 主题（必填，≤60字）</span><input id="xscManualTitle" maxlength="60" value="${esc(S.manual.title || '')}" placeholder="例如：宿舍窗边怎么拍出片"></label>
          <label class="xsc-field"><span>切入角度（可选）</span><textarea id="xscManualAngle" rows="2" placeholder="写给谁看？从什么角度讲？不承诺什么？">${esc(S.manual.angle || '')}</textarea></label>
          <label class="xsc-field"><span>提纲 / 事实边界（可选）</span><textarea id="xscManualOutline" rows="3" placeholder="要点、可用事实、不能编的内容">${esc(S.manual.outline || '')}</textarea></label>
          <div class="xsc-actions">
            <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="manual-start" data-mode="draft" ${S.busy ? 'disabled' : ''}>${icon('doc')} 存为草稿</button>
            <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="manual-start" data-mode="auto" ${S.busy ? 'disabled' : ''}>${icon('spark')} 直接开始</button>
          </div>
          <p class="xsc-hint">存为草稿只锁题、不调用模型；直接开始会立刻调用文案 / 生图（官方号还有配音与视频生成）。</p>`}
        </section>
        <section class="wb-card xsc-side-card xsc-side-note">
          <h3>${icon('info')} 这套流程怎么用</h3>
          <ol>
            <li><b>快：</b>选题卡上点「直接生成」，自动跑完整条链路。</li>
            <li><b>稳：</b>点「用这个选题」先进待确认，改好角度再开始。</li>
            <li><b>改：</b>成片后可在右侧改标题/正文、按反馈重写脚本或卡片、重抽单张图/单个 AI 镜头。</li>
            <li><b>审：</b>预检通过后，由运营人员点发布；开发/验收不会替你对外发布。</li>
          </ol>
        </section>
      </aside>
    </div>
  </div>`;
}

function renderWorkspace() {
  const w = S.work;
  const acc = account();
  return `<div class="xsc-layout">
    ${renderFlow(w)}
    <section class="xsc-center">
      ${renderPreview(w, acc)}
      ${renderNotePreview(w)}
    </section>
    <aside class="wb-card xsc-adjust">${renderAdjust(w)}</aside>
  </div>`;
}

function renderFlow(w) {
  const defs = w.node_defs || w.node_order || [];
  const nodes = defs.map((n) => {
    const st = nodeOf(w, n.key);
    const active = S.selectedNode === n.key;
    return `<button type="button" class="xsc-node is-${stateClass(st.status)} ${active ? 'is-active' : ''}" data-action="select-node" data-node="${esc(n.key)}">
      <span class="xsc-node-ic">${nodeIcon(st.status)}</span>
      <span class="xsc-node-text"><strong>${esc(n.label || st.label || n.key)}</strong><small>${esc(short(st.summary || n.hint || '', 46))}</small></span>
    </button>`;
  }).join('');
  const history = (S.works || []).map((x) => {
    const active = S.work && S.work.id === x.id;
    return `<button type="button" class="xsc-history-item ${active ? 'is-active' : ''}" data-action="open-work" data-work-id="${esc(x.id)}">
      <span class="xsc-history-thumb">${x.cover_url ? `<img src="${esc(x.cover_url)}" alt="" loading="lazy">` : icon(x.kind === 'video' ? 'video' : 'doc')}</span>
      <span class="xsc-history-text"><strong>${esc(short(x.title || '未命名作品', 30))}</strong><small>${esc(statusLabel(x.status))} · ${esc(fmtDateTime(x.updated_at, { short: true }))}</small></span>
    </button>`;
  }).join('');
  const mayNeedContinue = ['needs_update', 'failed'].includes(w.status);
  const actions = w.status === 'awaiting_topic'
    ? `<button type="button" class="wb-btn wb-btn--primary xsc-wide-btn" data-action="start-draft" ${S.busy ? 'disabled' : ''}>${icon('spark')} 开始制作</button><p class="xsc-hint">开始后会调用模型/配音/生图；官方号视频约 3–8 分钟。</p>`
    : mayNeedContinue
      ? `<button type="button" class="wb-btn wb-btn--primary xsc-wide-btn" data-action="continue-work" ${S.busy ? 'disabled' : ''}>${icon('play')} 继续生成后续</button><p class="xsc-hint">只跑待重做/失败的节点，已满意且上游未变的部分会复用。</p>`
      : w.status === 'generating'
        ? `<div class="xsc-running"><span class="wb-spinner"></span> 正在制作，可点节点看进度</div>`
        : w.status === 'published'
          ? `<div class="xsc-published-tip">${icon('check')} 已发布 · 已锁定</div>`
          : '';
  return `<aside class="wb-card xsc-flow">
    <div class="xsc-flow-head"><span>制作流程</span><span class="xsc-pill is-${w.status}">${statusLabel(w.status)}</span></div>
    <div class="xsc-work-title" title="${esc((w.topic || {}).title || '')}">${esc((w.topic || {}).title || w.title || '')}</div>
    <div class="xsc-nodes">${nodes}</div>
    ${actions ? `<div class="xsc-flow-actions">${actions}</div>` : ''}
    <div class="xsc-history-head"><span>历史作品</span><span>${(S.works || []).length}</span></div>
    <div class="xsc-history">${history || '<div class="xsc-empty xsc-empty--sm">这个账号还没有作品</div>'}</div>
  </aside>`;
}

function renderPreview(w, acc) {
  let media = '';
  if (w.kind === 'video') {
    const v = w.video || {};
    if (v.url && v.ready !== false) {
      media = `<video class="xsc-media" controls preload="metadata" poster="${esc(v.poster_url || '')}" src="${esc(v.url)}"></video>`;
    } else {
      media = `<div class="xsc-media xsc-media--empty"><span>${icon('video')}</span><strong>成片还没生成</strong><small>${esc(nodeOf(w, 'compose').summary || '完成脚本/配音/画面后会自动合成')}</small></div>`;
    }
  } else {
    const pages = w.pages || [];
    if (pages.length) {
      const i = Math.max(0, Math.min(S.carousel || 0, pages.length - 1));
      S.carousel = i;
      const p = pages[i];
      media = `<div class="xsc-media-stack">
        <img class="xsc-media-bg" src="${esc(p.url)}" alt="" aria-hidden="true">
        <img class="xsc-media xsc-media--fit" src="${esc(p.url)}" alt="${esc(p.label || '')}" data-action="next-page">
      </div>`;
    } else {
      media = `<div class="xsc-media xsc-media--empty"><span>${icon('doc')}</span><strong>图文还没生成</strong><small>${esc(nodeOf(w, 'compose').summary || '完成内容骨架和图片素材后会自动排版')}</small></div>`;
    }
  }
  const pages = w.pages || [];
  const dots = w.kind !== 'video' && pages.length
    ? `<div class="xsc-dots">${pages.map((p, i) => `<button type="button" class="${i === S.carousel ? 'is-active' : ''}" data-action="set-page" data-page="${i}" title="${esc(p.label || '')}">${i + 1}</button>`).join('')}</div>`
    : '';
  return `<div class="xsc-phone-wrap">
    <div class="xsc-phone">
      <div class="xsc-phone-status"><span>9:41</span><span class="xsc-island"></span><span class="xsc-phone-sig">5G ▮▮▮</span></div>
      <div class="xsc-phone-screen">
        <div class="xsc-phone-top"><span>小红书 · 笔记预览</span><span>${w.kind === 'video' ? '视频 / 9:16' : '图文 / 3:4'}</span></div>
        <div class="xsc-phone-media">${media}${dots}</div>
        <div class="xsc-phone-foot"><span class="xsc-avatar">${esc((acc.name || '阿').slice(0, 1))}</span><span>${esc(acc.name || '')}</span><span class="xsc-phone-meta">${w.pages && w.pages.length ? w.pages.length + ' 页' : (w.video && w.video.duration ? w.video.duration + 's' : '')}</span></div>
      </div>
      <div class="xsc-homebar"></div>
    </div>
    <div class="xsc-preview-note">${w.kind === 'video' ? '成片 1080×1920（9:16）/ H.264 + AAC / 30fps；封面取首帧，发布时由平台自动取帧。' : '每页 1080×1440（3:4）；发布前可在右侧改标题/正文/话题，再审核。'}</div>
  </div>`;
}

function renderNotePreview(w) {
  const revs = (w.revisions || []).slice(-4).reverse().map((r) => `<li><b>${esc(r.node)}</b> ${esc(short(r.note, 76))} <span>${esc(fmtDateTime(r.at, { short: true }))}</span></li>`).join('');
  const warns = (w.warnings || []).length
    ? `<div class="xsc-warn-list">${w.warnings.map((x) => `<div>${icon('info', 'wb-ico--sm')} ${esc(x)}</div>`).join('')}</div>` : '';
  return `<div class="wb-card xsc-note">
    <div class="xsc-note-head"><h3>${esc(w.title || '（还没有标题）')}</h3><span class="xsc-title-count">${String(w.title || '').length}/20</span></div>
    <div class="xsc-note-body">${esc(w.body || '').replace(/\n/g, '<br>')}</div>
    <div class="xsc-note-tags">${safeTags(w).map((t) => `<span>#${esc(t)}</span>`).join('')}</div>
    ${warns}
    ${revs ? `<details class="xsc-details xsc-revs"><summary>制作记录（最近 4 条）</summary><ul>${revs}</ul></details>` : ''}
  </div>`;
}

/* ---------------- 右侧节点面板 ---------------- */

function nodeHeader(w, key) {
  const n = nodeOf(w, key);
  const st = n.status;
  return `<div class="xsc-node-head">
    <div><div class="xsc-eyebrow">节点 · ${esc(nodeStateLabel(st))}</div><h3>${esc(n.label || key)}</h3></div>
    <span class="xsc-pill is-${stateClass(st)}">${esc(nodeStateLabel(st))}</span>
  </div>
  ${n.summary ? `<p class="xsc-node-summary">${esc(n.summary)}</p>` : ''}
  ${n.error ? `<div class="xsc-error">${icon('alert', 'wb-ico--sm')} ${esc(n.error)}</div>` : ''}
  ${st === 'stale' ? `<div class="xsc-stale">${icon('info', 'wb-ico--sm')} 上游已修改，旧结果保留。点左下角「继续生成后续」会从待重做节点继续。</div>` : ''}`;
}

function feedbackBox(key, placeholder, buttonsHtml) {
  const w = S.work;
  const dis = !w || ['generating', 'published'].includes(w.status);
  return `<div class="xsc-feedback-box">
    <label class="xsc-field"><span>调整意见（可选，会传给 AI）</span><textarea data-feedback="${esc(key)}" rows="3" placeholder="${esc(placeholder)}" ${dis ? 'disabled' : ''}>${esc(fb(key))}</textarea></label>
    <div class="xsc-actions">${buttonsHtml}</div>
  </div>`;
}

function btnRegen(label, node, opts = {}) {
  const w = S.work;
  const dis = !w || ['generating', 'published'].includes(w.status) || S.busy;
  const attrs = Object.entries(opts).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button type="button" class="wb-btn ${opts.primary ? 'wb-btn--primary' : 'wb-btn--ghost'} wb-btn--sm" data-action="regen" data-node="${esc(node)}"${attrs} ${dis ? 'disabled' : ''}>${esc(label)}</button>`;
}

function renderAdjust(w) {
  const key = S.selectedNode || defaultNode(w);
  if (w.status === 'published' && key !== 'publish') {
    return `${nodeHeader(w, key)}<div class="xsc-lock">${icon('check')} 这条作品已经发布，为避免线上与后台不一致，不能再改。需要的话请新建一条。</div>`;
  }
  let inner = '';
  switch (key) {
    case 'topic': inner = renderTopicNode(w); break;
    case 'script': inner = renderScriptNode(w); break;
    case 'voice': inner = renderVoiceNode(w); break;
    case 'plan':
    case 'brief':
    case 'angle': inner = renderPlanNode(w, key); break;
    case 'models':
    case 'data':
    case 'analysis': inner = renderPhoneNode(w, key); break;
    case 'scenes': inner = renderScenesNode(w); break;
    case 'images': inner = renderImagesNode(w); break;
    case 'copy': inner = renderCopyNode(w); break;
    case 'compose': inner = renderComposeNode(w); break;
    case 'publish': inner = renderPublishNode(w); break;
    default: inner = renderTopicNode(w);
  }
  return nodeHeader(w, key) + inner;
}

function renderTopicNode(w) {
  const t = w.topic || {};
  const acc = account();
  const origin = ORIGIN_TEXT[t.origin] || t.origin || '选题';
  const material = String(t.material || '');
  const models = (t.models || []).map((m) => `<div class="xsc-model-row"><b>${esc(m.side || '') === 'A' ? 'A' : (m.side === 'B' ? 'B' : '')}</b><span>${esc(m.name || '')}</span>${m.condition ? `<em>${esc(m.condition)}</em>` : ''}${m.price_text ? `<strong>${esc(m.price_text)}</strong>` : ''}${m.model_id ? `<small>图库 ${esc(m.model_id)}</small>` : '<small>图库未收录 → 仅用文字信息，不伪造图</small>'}</div>`).join('');
  const refs = (w.source_refs || []).map((r) => r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(short(r.title || r.url, 40))}</a>` : `<span>${esc(short(r.title || '', 40))}</span>`).join(' ');
  const awaiting = w.status === 'awaiting_topic';
  const canEdit = accCanEdit(w);
  let html = `<div class="xsc-topic-now">
    <div class="xsc-topic-meta"><span class="xsc-origin xsc-origin--${esc(t.origin || 'other')}">${esc(origin)}</span>${t.date_label ? `<span>${esc(t.date_label)}</span>` : ''}${t.category ? `<span>${esc(t.category)}</span>` : ''}</div>
    <label class="xsc-field"><span>标题 / 主题（可改，≤60字）</span><input data-topic-field="title" maxlength="60" value="${esc(t.title || '')}" ${canEdit ? '' : 'disabled'}></label>
    <label class="xsc-field"><span>切入角度</span><textarea data-topic-field="angle" rows="3" ${canEdit ? '' : 'disabled'}>${esc(t.angle || '')}</textarea></label>
    <label class="xsc-field"><span>提纲 / 事实边界</span><textarea data-topic-field="outline" rows="3" ${canEdit ? '' : 'disabled'}>${esc(t.outline || '')}</textarea></label>
    <div class="xsc-actions">
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="save-topic" ${canEdit ? '' : 'disabled'}>${icon('check')} 保存选题${awaiting ? '' : '（标后续待重做）'}</button>
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="new-work">${icon('plus')} 换一条新选题</button>
    </div>
    ${awaiting ? `<div class="xsc-start-box"><p>确认选题后点「开始制作」。${S.work.workflow === 'official_video' ? '官方号会自动写脚本、配角、生成关键帧与 Seedance 镜头并合成成片，约 3–8 分钟。' : '会先做内容骨架，再生成配图、文案并排版。'}</p><button type="button" class="wb-btn wb-btn--primary" data-action="start-draft" ${S.busy ? 'disabled' : ''}>${icon('spark')} 开始制作</button></div>` : ''}
    ${t.source ? `<p class="xsc-source-note">${icon('info', 'wb-ico--sm')} 来源：${esc(t.source)}${t.material_source ? ' · ' + esc(t.material_source) : ''}</p>` : ''}
    ${t.review_note ? `<p class="xsc-topic-warn">${icon('info', 'wb-ico--sm')} ${esc(t.review_note)}</p>` : ''}
    ${refs ? `<div class="xsc-refs">参考：${refs}</div>` : ''}
    ${models ? `<div class="xsc-models"><h4>真实机型（图库白底图 + 素材表价格）</h4>${models}</div>` : ''}
    ${material ? `<details class="xsc-details"><summary>飞书业务素材原文（${material.length} 字）</summary><div class="xsc-pre xsc-pre--material">${esc(material)}</div></details>` : ''}
  </div>`;
  if (!awaiting) {
    html += `<p class="xsc-hint">修改选题后，下游节点会标为「待重做」；旧结果保留，点左下角「继续生成后续」才会重新生成。想完全换题，建议「换一条新选题」新建，保留这条历史。</p>`;
  }
  return html;
}

function renderScriptNode(w) {
  const plan = w.plan || {};
  const scenes = (plan.scenes || []).map((s, i) => `<div class="xsc-scene">
      <div class="xsc-scene-top"><b>${String(i + 1).padStart(2, '0')}</b><span class="xsc-type ${s.type === 'ai' ? 'is-ai' : 'is-card'}">${s.type === 'ai' ? 'AI 画面' : '知识卡'}</span><strong>${esc(s.headline || '')}</strong></div>
      <p>${esc(s.narration || '')}</p>
      ${s.subline ? `<small>${esc(s.subline)}</small>` : ''}
      ${(s.card_items || []).length ? `<div class="xsc-mini-tags">${s.card_items.map((x) => `<span class="xsc-mini-tag">${esc(x)}</span>`).join('')}</div>` : ''}
      ${s.visual_prompt ? `<details class="xsc-details"><summary>Seedream 提示词</summary><div class="xsc-pre">${esc(s.visual_prompt)}</div></details>` : ''}
    </div>`).join('');
  return `<p class="xsc-hint">DeepSeek 写 6–7 场分镜、口播和画面提示词；改动脚本后需「继续生成后续」会重新配音/生画面。可以只反馈要改的地方。</p>
    <div class="xsc-scenes">${scenes || '<div class="xsc-empty">还没有脚本</div>'}</div>
    ${feedbackBox('script', '例如：开头更抓人一点；第 4 场换成“系统为什么主动降频”的类比；把口播改短。', btnRegen('按反馈重写脚本', 'script', { primary: true }))}`;
}

function renderVoiceNode(w) {
  const voices = Object.entries(S.voices || {});
  const curKey = w.voice && w.voice.key ? w.voice.key : ((w.plan || {}).voice_key || "");
  const curSpeed = (w.voice && w.voice.speed) || (w.plan || {}).voice_speed || 1.05;
  const timing = w.timing || {};
  const scenes = (timing.scenes || []).map((s, i) => `<div class="xsc-timing-row"><b>${String(i + 1).padStart(2, '0')}</b><span>${esc(short(s.text, 38))}</span><em>${Number(s.duration || 0).toFixed(1)}s</em></div>`).join('');
  const options = voices.map(([k, v]) => `<option value="${esc(k)}" ${k === curKey ? 'selected' : ''}>${esc(v.label || k)}</option>`).join('');
  const dis = !w || ['generating', 'published'].includes(w.status) || S.busy;
  return `<p class="xsc-hint">Seed TTS 3.0 逐场合成口播并生成字幕时间轴。换声音/语速只需重配，缓存命中不重复计费；重新配音后要「继续生成后续」重合成视频。</p>
    <label class="xsc-field"><span>声音</span><select id="xscVoiceKey" ${dis ? 'disabled' : ''}>${options}</select></label>
    <label class="xsc-field"><span>语速（0.8–1.35）</span><input id="xscVoiceSpeed" type="number" step="0.01" min="0.8" max="1.35" value="${esc(curSpeed)}" ${dis ? 'disabled' : ''}></label>
    <div class="xsc-timing">${scenes || '<div class="xsc-empty">还没有配音时间轴</div>'}</div>
    <div class="xsc-kv"><span>总时长</span><b>${timing.total_duration ? Number(timing.total_duration).toFixed(2) + 's' : '—'}</b><span>字幕条数</span><b>${(timing.cues || []).length}</b><span>引擎</span><b>${esc((w.voice || {}).label || 'Seed TTS 3.0')}</b></div>
    <div class="xsc-feedback-box"><div class="xsc-actions">
      <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="regen-voice" ${dis ? 'disabled' : ''}>${icon('volume')} 重新配音</button>
      ${w.status === 'needs_update' ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="continue-work" ${S.busy ? 'disabled' : ''}>${icon('play')} 继续生成后续（重合成）</button>` : ''}
    </div></div>`;
}

function renderPlanNode(w, key) {
  const plan = w.plan || {};
  const aid = S.accountId;
  let body = '';
  if (aid === 'mom') {
    const f = plan.family || {};
    const opts = plan.options || [];
    const cards = plan.cards || [];
    body = `<div class="xsc-family">
        <div class="xsc-family-title">${icon('shield')} 家庭需求四件套（先定这个，再写文案）</div>
        <div class="xsc-family-grid">
          <div><span>给谁用</span><b>${esc(f.user || '—')}</b></div>
          <div><span>预算</span><b>${esc(f.budget || '—')}</b></div>
          <div><span>主要用途</span><b>${esc(f.usage || '—')}</b></div>
          <div><span>谁决定买</span><b>${esc(f.buyer || '—')}</b></div>
        </div>
        ${(f.priorities || []).length ? `<div class="xsc-mini-tags">${f.priorities.map((x) => `<span class="xsc-mini-tag">${esc(x)}</span>`).join('')}</div>` : ''}
        ${f.reason ? `<p class="xsc-family-reason">${esc(f.reason)}</p>` : ''}
      </div>
      ${plan.decision && (plan.decision.conclusion || plan.decision.cautions || []).length ? `<div class="xsc-decision"><b>${esc(plan.decision.conclusion || '')}</b>${plan.decision.if_a ? `<div>A：${esc(plan.decision.if_a)}</div>` : ''}${plan.decision.if_b ? `<div>B：${esc(plan.decision.if_b)}</div>` : ''}${(plan.decision.cautions || []).map((x) => `<small>${esc(x)}</small>`).join('')}</div>` : ''}
      ${opts.length ? `<div class="xsc-plan-products">${opts.map((o) => `<div><b>${esc(o.side || '')} · ${esc(o.name || '')}</b><small>${esc(o.tag || '')} ${esc(o.price || '')}</small><p>优点：${esc((o.pros || []).join('；'))}</p><p>限制：${esc((o.cons || []).join('；'))}</p></div>`).join('')}</div>` : ''}
      <div class="xsc-plan-cards">${cards.map((c, i) => planCardHtml(c, i, key)).join('')}</div>`;
  } else if (aid === 'story') {
    const cards = plan.cards || [];
    const disc = plan.discussion || {};
    body = `<div class="xsc-format-row"><span class="xsc-origin">版式：${esc(plan.format === 'chat' ? '聊天对话' : (plan.format === 'memo' ? '备忘录' : '极简大字报'))}</span><span>${esc((plan.cover || {}).kicker || '')}</span></div>
      <h4>${esc((plan.cover || {}).headline || '')}</h4>
      <p class="xsc-hint">${esc((plan.cover || {}).subline || '')}</p>
      <div class="xsc-plan-cards">${cards.map((c, i) => planCardHtml(c, i, key, true)).join('')}</div>
      <div class="xsc-decision"><b>评论区问题</b><div>${esc(disc.question || '')}</div>${(disc.options || []).map((x, i) => `<small>${'ABC'[i] || i} · ${esc(x)}</small>`).join('')}</div>`;
  } else {
    const c = plan.cover || {};
    body = `<div class="xsc-cover-preview"><span class="xsc-origin">封面文案</span><h4>${esc(c.headline || '')}</h4><p>${esc(c.subline || '')}</p><small>${esc(c.kicker || '')}${c.highlight ? ' · 高亮：' + esc(c.highlight) : ''}</small><details class="xsc-details"><summary>Seedream 封面插画提示词</summary><div class="xsc-pre">${esc(c.ai_prompt || '')}</div></details></div>
      ${(plan.products || []).length ? `<div class="xsc-plan-products">${plan.products.map((p) => `<div><b>${esc(p.side || '')} · ${esc(p.name || '')}</b><small>${esc(p.condition || '')} ${esc(p.price || '')} ${p.model_id ? ' · 图库 ' + esc(p.model_id) : ' · 图库未收录'}</small><p>优点：${esc((p.pros || []).join('；'))}</p><p>注意：${esc((p.cons || []).join('；'))}</p></div>`).join('')}</div>` : ''}
      <div class="xsc-plan-cards">${(plan.cards || []).map((c2, i) => planCardHtml(c2, i, key)).join('')}</div>`;
  }
  const targets = [`<option value="all">整份重做（会标后续待重做）</option>`, `<option value="cover">封面文案</option>`]
    .concat((plan.cards || []).map((c, i) => `<option value="card-${i + 1}">卡片 ${i + 1}：${esc(short(c.heading || '', 12))}</option>`))
    .concat(aid === 'story' ? ['<option value="discussion">评论区问题</option>'] : []).join('');
  const dis = !w || ['generating', 'published'].includes(w.status) || S.busy;
  const tips = aid === 'mom'
    ? '反馈可以写“给谁用改成孩子，预算 2000 元，用途是上下学联络和定位”，或只改某张卡片的文案。'
    : aid === 'story'
      ? '反馈可以写“第 2 张改成室友对话，语气更阴阳怪气一点”“讨论问题换成更让人站队的”。'
      : '反馈可以写“卡片 2 改成三条完整对比”“封面标题更具体、点出 2300 元档”。';
  return `<p class="xsc-hint">${esc((S.workflows[account().workflow] || {}).intro || '')}</p>
    ${body}
    <div class="xsc-feedback-box">
      <label class="xsc-field"><span>改哪部分</span><select id="xscPlanTarget" ${dis ? 'disabled' : ''}>${targets}</select></label>
      <label class="xsc-field"><span>调整意见（可选）</span><textarea data-feedback="${esc(key)}" rows="3" placeholder="${esc(tips)}" ${dis ? 'disabled' : ''}>${esc(fb(key))}</textarea></label>
      <div class="xsc-actions">
        <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="regen-plan" data-node="${esc(key)}" ${dis ? 'disabled' : ''}>${icon('spark')} 按反馈重做所选</button>
        ${btnRegen('只重做封面文案', key, { target: 'cover' })}
      </div>
      <p class="xsc-hint">只重做某张卡片会立刻重排版，保留现有标题正文；整份重做会标下游待重做，确认后再点「继续生成后续」。</p>
    </div>`;
}

function planCardHtml(c, i, key, isStory = false) {
  const msgs = (c.messages || []).map((m) => `<div class="xsc-mini-msg"><b>${esc(m.who || '')}</b>${esc(m.text || '')}</div>`).join('');
  return `<div class="xsc-plan-card">
    <div class="xsc-plan-card-head"><b>${String(i + 1).padStart(2, '0')} · ${esc(c.heading || '（无标题）')}</b><span>${esc(c.kind || '')}</span><button type="button" class="xsc-linklike" data-action="regen-plan-one" data-node="${esc(key)}" data-target="card-${i + 1}" ${S.busy || !accCanEdit(S.work) ? 'disabled' : ''}>重做这张</button></div>
    ${c.lead ? `<p>${esc(c.lead)}</p>` : ''}
    ${c.text ? `<p>${esc(c.text)}</p>` : ''}
    ${(c.items || []).length ? `<ul>${c.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${msgs ? `<div class="xsc-mini-msgs">${msgs}</div>` : ''}
  </div>`;
}

function renderPhoneNode(w, key) {
  const models = (w.topic || {}).models || [];
  const rows = (w.analysis || {}).rows || [];
  const dis = !accCanEdit(w) || S.busy;
  if (key === 'models') {
    const base = S.phoneModels || [];
    const searchResults = S.modelSearchResults || [];
    const catalog = [];
    const seenIds = new Set();
    [...base, ...searchResults].forEach((o) => {
      const id = String(o.model_id || '');
      if (!id || seenIds.has(id)) return;
      seenIds.add(id); catalog.push(o);
    });
    const hotTop = base.filter((o) => o.hot && o.suitable !== false).slice(0, 6);
    const optionHtml = (side) => {
      const cur = models.find((m) => m.side === side) || {};
      const curId = String(cur.model_id || '');
      let html = '';
      if (curId && !catalog.some((o) => String(o.model_id) === curId)) {
        html += `<option value="${esc(curId)}" selected>${esc(cur.name || curId)}（当前）</option>`;
      }
      catalog.forEach((o) => {
        const flags = [];
        if (o.hot) flags.push(o.used_recently ? '热·已做过' : '热');
        else if (o.used_recently) flags.push('近30天用过');
        const label = `${flags.length ? '[' + flags.join('·') + '] ' : ''}${o.display || o.name || o.model_id}${o.price_text ? ' · ' + o.price_text : ''}${o.suitable === false ? ' · 图库参数偏少' : ''}`;
        html += `<option value="${esc(String(o.model_id))}" ${String(o.model_id) === curId ? 'selected' : ''} ${o.suitable === false ? 'disabled' : ''}>${esc(label)}</option>`;
      });
      if (!html) html = `<option value="${esc(curId)}">${esc(cur.name || '机型列表加载中')}</option>`;
      return html;
    };
    const hotHtml = hotTop.length
      ? `<div class="xsc-hot-models">
          <div class="xsc-hot-head"><b>最近热点里的热机</b><small>五赛道近7天热点标题里被提到 + 图库有完整参数；近30天做过的会标出来并排后</small></div>
          <div class="xsc-hot-chips">${hotTop.map((o) => `<span class="xsc-hot-chip ${o.used_recently ? 'is-used' : ''}">${o.used_recently ? '做过 · ' : ''}${esc(o.display || o.name)}<em>${Number(o.mentions_7d || 0)}次提及 · ${Number(o.engagement || 0)}互动</em></span>`).join('')}</div>
          <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="hot-pair" ${S.busy ? 'disabled' : ''}>${icon('spark')} 按热机推荐配一对</button>
        </div>`
      : '<p class="xsc-hint">最近热点里暂未匹配到可用的热机，可以直接搜索图库里的任意机型。</p>';
    const resultsHtml = searchResults.length ? `<div class="xsc-search-results">
        <p class="xsc-hint">搜索到 ${searchResults.length} 台，已加入下拉；也可以直接点按钮设为 A/B：</p>
        ${searchResults.map((o) => `<div class="xsc-search-item"><div><b>${esc(o.display || o.name)}</b><small>${esc(o.launch_time || '上市时间未知')} · 主参数 ${Number(o.primary_count || 0)} 项${o.price_text ? ' · ' + esc(o.price_text) : ''}${o.suitable === false ? ' · 参数偏少，不可选' : ''}</small></div><div class="xsc-search-actions"><button type="button" class="xsc-linklike" data-action="pick-model" data-side="A" data-model-id="${esc(String(o.model_id))}" ${o.suitable === false || S.busy ? 'disabled' : ''}>设为 A</button><button type="button" class="xsc-linklike" data-action="pick-model" data-side="B" data-model-id="${esc(String(o.model_id))}" ${o.suitable === false || S.busy ? 'disabled' : ''}>设为 B</button></div></div>`).join('')}
      </div>` : '';
    return `<p class="xsc-hint">对比机型直接决定参数页质量。下面的下拉先列最近热机，也可以搜索图库全部机型；主参数少于 8 项的不开放；换机型会自动重取参数、换真实产品图、带上对应素材价格，并重写文案与重排（约 10–20 秒）。</p>
      ${hotHtml}
      <div class="xsc-model-pick">
        <label class="xsc-field"><span>A 机 · 左列</span><select id="xscModelA" ${S.busy ? 'disabled' : ''}>${optionHtml('A')}</select></label>
        <label class="xsc-field"><span>B 机 · 右列</span><select id="xscModelB" ${S.busy ? 'disabled' : ''}>${optionHtml('B')}</select></label>
      </div>
      <div class="xsc-actions"><button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="apply-models" ${S.busy || !accCanEdit(w) || !catalog.length ? 'disabled' : ''}>${icon('refresh')} 应用机型并重算</button></div>
      <div class="xsc-model-search">
        <label class="xsc-field"><span>搜索图库全部机型（含最近发布）</span><input id="xscModelSearch" maxlength="40" value="${esc(S.modelSearchQuery || '')}" placeholder="例如：小米 17、Reno18、iPhone 18"></label>
        <div class="xsc-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="search-models" ${S.modelSearchBusy || S.busy ? 'disabled' : ''}>${S.modelSearchBusy ? '搜索中…' : '搜索型号'}</button></div>
      </div>
      ${resultsHtml}
      <div class="xsc-plan-products">${models.map((m) => `<div><b>${esc(m.side || '')} · ${esc(m.name || '')}</b><small>${esc(m.condition || '成色未提供')} · ${esc(m.price_text || '价格未提供')} · 图库 ${esc(m.model_id || '未收录')}</small><p>${esc(m.short || '')}</p></div>`).join('')}</div>
      <p class="xsc-hint">换机型只改 A/B 两台真机，不改选题方向；价格按素材日期口径，不编价格。旧版自定义机型入口在 <a href="#/xhs/platform?account=apai">参数对比旧页</a>。</p>`;
  }
  return `<p class="xsc-hint">${key === 'data' ? '从图库只读机型参数，不编造、不使用非公开数据。' : '按影响决策的 8 项关键参数逐条对比；差异不直接等于体验，文案会翻译成按需求选。'}</p>
    ${rows.length ? `<div class="xsc-phone-rows">${rows.map((r) => `<div class="xsc-phone-row"><b>${esc(r.label || r.name || '')}</b><span class="is-left">${esc(r.left || '图库暂未收录')}</span><span class="is-right">${esc(r.right || '图库暂未收录')}</span></div>`).join('')}</div>` : '<div class="xsc-empty">还没有参数对比数据，可重新采集。</div>'}
    <div class="xsc-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="regen" data-node="${esc(key)}" ${dis ? 'disabled' : ''}>${icon('refresh')} ${key === 'data' ? '重新采集数据' : '重新计算参数差异'}</button></div>
    <p class="xsc-hint">图库没有的参数会显示“图库暂未收录”；不会让 AI 补猜。重新采集/分析后，下游会标“待重做”，确认后点继续。</p>`;
}

function renderPhoneImagesNode(w) {
  const models = ((w.topic || {}).models || []);
  return `<p class="xsc-hint">参数对比号只用图库真实白底图，不用 AI 画手机；封面和参数卡由程序叠字排版。</p>
    ${models.map((m) => {
      const side = m.side || '';
      const url = m.image_url || ((w.assets || {})['product_' + side] || {}).url || '';
      return `<div class="xsc-asset-card"><div class="xsc-asset-img"><img src="${esc(url)}?v=${Date.now()}" alt="" loading="lazy"></div>
        <div class="xsc-asset-text"><b>${esc(side)} · ${esc(m.name || '')}</b><small>${m.model_id ? '图库真实产品白底图 · ' + esc(m.model_id) : '图库暂未收录，不伪造图'}</small></div>
        ${m.model_id ? `<button type="button" class="xsc-linklike" data-action="regen-images" data-target="product_${esc(side)}" ${S.busy || !accCanEdit(w) ? 'disabled' : ''}>换一张</button>` : ''}</div>`;
    }).join('')}`;
}

function renderImagesNode(w) {
  if (w.workflow === 'phone_compare') return renderPhoneImagesNode(w);
  const assets = w.assets || {};
  const cover = assets.cover || {};
  const models = ((w.topic || {}).models || []);
  const productHtml = models.map((m) => {
    const side = m.side || '';
    const a = assets['product_' + side] || {};
    const url = m.image_url || a.url || '';
    return `<div class="xsc-asset-card">
      <div class="xsc-asset-img">${url ? `<img src="${esc(url)}?v=${Date.now()}" alt="" loading="lazy">` : '<span>图库暂无</span>'}</div>
      <div class="xsc-asset-text"><b>${esc(m.side || '')} · ${esc(m.name || '')}</b><small>${m.model_id ? '图库白底图 · ' + esc(m.model_id) : '图库未收录，不伪造产品图'}</small></div>
      ${m.model_id ? `<button type="button" class="xsc-linklike" data-action="regen-images" data-target="product_${esc(side)}" ${S.busy || !accCanEdit(w) ? 'disabled' : ''}>换一张</button>` : ''}
    </div>`;
  }).join('');
  return `<p class="xsc-hint">封面插画由 Seedream 5.5 生成；真实产品图取自图库白底图（不用 AI 画手机）。可以只重做封面，或换一张产品图。</p>
    <div class="xsc-asset-card xsc-asset-card--cover">
      <div class="xsc-asset-img">${cover.url ? `<img src="${esc(cover.url)}?v=${Date.now()}" alt="" loading="lazy">` : '<span>还没有封面插画</span>'}</div>
      <div class="xsc-asset-text"><b>封面插画（AI）</b><small>${cover.prompt ? esc(short(cover.prompt, 120)) : ''}</small></div>
    </div>
    ${productHtml ? `<h4 class="xsc-sub">真实机型白底图</h4>${productHtml}` : ''}
    ${feedbackBox('images', '例如：封面换成宿舍书桌窗边、不要出现正脸；更暖一点；把人物放到右下角。', btnRegen('重做封面插画（Seedream）', 'images', { target: 'cover', primary: true }) + btnRegen('整组重做', 'images', { target: 'all' }))}
    <p class="xsc-hint">重做封面会调用 Seedream（约 20–30 秒）；图库白底图换一张通常几秒完成。</p>`;
}

function renderScenesNode(w) {
  const scenes = ((w.plan || {}).scenes || []).filter((s) => s.type === 'ai');
  const cards = scenes.map((s) => {
    const a = s.asset || {};
    return `<div class="xsc-asset-card xsc-asset-card--cover">
      <div class="xsc-asset-img" style="width:98px;height:124px">${a.keyframe_url ? `<img src="${esc(a.keyframe_url)}?v=${Date.now()}" alt="" loading="lazy">` : '<span>未生成</span>'}</div>
      <div class="xsc-asset-text"><b>${esc(s.id)} · ${esc(s.headline || '')}</b><small>${esc(short(s.narration || '', 60))}</small>
        <small>${a.clip ? `Seedance 2.0 mini 动态镜头 · ${Number(a.clip_dur || 0)}s${a.clip_task_id ? ' · ' + esc(a.clip_task_id) : ''}` : '只有关键帧/兜底（未生成动态镜头）'}</small></div>
      <button type="button" class="xsc-linklike" data-action="regen" data-node="scenes" data-target="${esc(s.id)}" data-feedback-key="scenes" ${S.busy || !accCanEdit(w) ? 'disabled' : ''}>重做镜头</button>
    </div>`;
  }).join('');
  return `<p class="xsc-hint">3 个 AI 镜头由 Seedream 5.5 生成关键帧，再交给 Seedance 2.0 mini 做 9:16 动态镜头；其余场次是 Pillow 知识卡。Seedance 约 ¥0.5/秒，请按需重抽。</p>
    ${cards || '<div class="xsc-empty">脚本里还没有 AI 镜头</div>'}
    ${feedbackBox('scenes', '例如：第 1 场手机发热再明显一点；第 3 场芯片特写更有科技感；不要出现品牌 logo。', btnRegen('整组重做 AI 镜头', 'scenes', { target: 'all', primary: true }))}
    <p class="xsc-hint">重做单个镜头会同时重抽关键帧和 Seedance 动态（约 1–3 分钟）；只改文案/配音不会自动重抽。</p>`;
}

function renderCopyNode(w) {
  if (!S.copyDraft || S.copyDraft.workId !== w.id) resetCopyDraft(w);
  const d = S.copyDraft;
  const dis = !accCanEdit(w);
  const opts = (w.title_options || []).map((t) => `<button type="button" class="xsc-title-opt" data-action="use-title" data-title="${esc(t)}" ${dis ? 'disabled' : ''}>${esc(t)}</button>`).join('');
  const targetSel = ['all', 'title', 'body', 'tags'].map((k) => `<option value="${k}">${({ all: '全部重写', title: '只重写标题', body: '只重写正文', tags: '只重写话题' })[k]}</option>`).join('');
  return `<p class="xsc-hint">可以直接改下面的标题/正文/话题并保存；也可以让 DeepSeek 按反馈只重写其中一部分。保存后右上预检会实时更新。</p>
    <label class="xsc-field"><span>标题（≤20 字符）<em id="xscTitleCount"></em></span><input id="xscCopyTitle" maxlength="20" value="${esc(d.title || '')}" ${dis ? 'disabled' : ''}></label>
    ${opts ? `<div class="xsc-title-opts"><span>AI 备选标题：</span>${opts}</div>` : ''}
    <label class="xsc-field"><span>正文（正文 + 话题 ≤1000 字）<em id="xscBodyCount"></em></span><textarea id="xscCopyBody" rows="13" ${dis ? 'disabled' : ''}>${esc(d.body || '')}</textarea></label>
    <label class="xsc-field"><span>话题（空格/逗号分隔，5–8 个，不带 #）<em id="xscTagsCount"></em></span><input id="xscCopyTags" value="${esc(d.tags || '')}" ${dis ? 'disabled' : ''}></label>
    <div class="xsc-actions"><button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="copy-save" ${dis ? 'disabled' : ''}>${icon('check')} 保存修改</button></div>
    <div class="xsc-feedback-box">
      <label class="xsc-field"><span>让 AI 重写哪部分</span><select id="xscCopyTarget" ${dis ? 'disabled' : ''}>${targetSel}</select></label>
      <label class="xsc-field"><span>调整意见（可选）</span><textarea data-feedback="copy" rows="3" placeholder="例如：标题更口语、不要“性价比拉满”；正文少一点广告腔；结尾加一个让人想评论的问题。" ${dis ? 'disabled' : ''}>${esc(fb('copy'))}</textarea></label>
      <div class="xsc-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="copy-rewrite" ${dis ? 'disabled' : ''}>${icon('spark')} 按反馈重写</button></div>
    </div>`;
}

function updateCopyCounters() {
  if (!S || !S.work) return;
  const t = document.getElementById('xscCopyTitle');
  const b = document.getElementById('xscCopyBody');
  const g = document.getElementById('xscCopyTags');
  if (!t && !b && !g) return;
  const tags = (g ? g.value : '').split(/[\s,，#]+/).filter(Boolean);
  const total = (b ? b.value.length : 0) + tags.reduce((n, x) => n + x.length + 2, 0) + 2;
  const tc = document.getElementById('xscTitleCount'); const bc = document.getElementById('xscBodyCount'); const gc = document.getElementById('xscTagsCount');
  if (tc) { tc.textContent = `${t.value.length}/20`; tc.className = t.value.length > 20 ? 'is-bad' : ''; }
  if (bc) { bc.textContent = `${b.value.length} 字 · 含话题约 ${total}/1000`; bc.className = total > 1000 ? 'is-bad' : ''; }
  if (gc) { gc.textContent = `${tags.length} 个`; gc.className = (tags.length < 2 || tags.length > 8) ? 'is-bad' : ''; }
}

function renderComposeNode(w) {
  const dis = !accCanEdit(w);
  if (w.kind === 'video') {
    const v = w.video || {};
    const qa = v.qa || {};
    const check = (k, label) => `<span class="xsc-qa ${qa.checks && qa.checks[k] ? 'is-ok' : 'is-bad'}">${qa.checks && qa.checks[k] ? '✓' : '×'} ${esc(label)}</span>`;
    const scenes = (v.scenes || []).map((s) => `<div class="xsc-timing-row"><b>${esc(s.id || '')}</b><span>${s.type === 'ai' ? 'AI 动态' : '文字卡'} · ${Number(s.start || 0).toFixed(1)}s 起</span><em>${Number(s.duration || 0).toFixed(1)}s</em></div>`).join('');
    return `<p class="xsc-hint">成片由 Pillow 逐帧绘制 + FFmpeg 编码，配音/字幕/原创 BGM 已混合。重新合成不调用外部模型，几十秒内完成。</p>
      ${v.poster_url ? `<div class="xsc-video-poster"><img src="${esc(v.poster_url)}?v=${Date.now()}" alt="成片封面"></div>` : ''}
      <div class="xsc-qa-row">${v.qa ? check('size_1080x1920', '1080×1920') + check('fps_30', '30fps') + check('codec_h264', 'H.264') + check('has_audio', 'AAC 音轨') + check('duration_20_90', '时长') : '<span class="xsc-hint">还没有成片 QA</span>'}</div>
      ${v.duration ? `<div class="xsc-kv"><span>时长</span><b>${Number(v.duration).toFixed(2)}s</b><span>体积</span><b>${Math.round((v.size_bytes || 0) / 1024)} KB</b><span>场景</span><b>${(v.scenes || []).length} 场</b></div>` : ''}
      ${scenes ? `<div class="xsc-timing">${scenes}</div>` : ''}
      ${v.url ? `<div class="xsc-actions"><a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">${icon('external')} 打开成片</a>${v.poster_url ? `<a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(v.poster_url)}" target="_blank" rel="noopener noreferrer">${icon('doc')} 看封面</a>` : ''}</div>` : ''}
      <div class="xsc-actions">${btnRegen('重新合成', 'compose', { primary: true })}<span class="xsc-hint">只重绘/编码，不改文案；改口播去「脚本分镜」，改画面去「画面素材」。</span></div>`;
  }
  const pages = w.pages || [];
  const thumbs = pages.map((p, i) => `<button type="button" class="xsc-page-thumb ${i === S.carousel ? 'is-active' : ''}" data-action="set-page" data-page="${i}"><img src="${esc(p.url)}" alt="" loading="lazy"><span>${esc(p.label || ('第 ' + (i + 1) + ' 页'))}</span></button>`).join('');
  return `<p class="xsc-hint">当前 ${pages.length} 张 3:4 图文。重新排版不调用外部模型；想改页面上的文字，请到「${esc(w.workflow === 'phone_compare' ? '对比机型 / 参数差异 / 文案' : ((w.node_defs || []).find((n) => ['plan', 'brief', 'angle'].includes(n.key))?.label || '内容骨架'))}」调整，再回来重排。</p>
    <div class="xsc-page-grid">${thumbs || '<div class="xsc-empty">还没有排版页</div>'}</div>
    <div class="xsc-actions">${btnRegen('按当前内容重新排版', 'compose', { primary: true })}<span class="xsc-hint">重排不调用外部模型；改文字去卡片节点，换图去「图片素材」。</span></div>`;
}

function publishAttemptInfo(w) {
  const last = (w && w.publish && w.publish.last_attempt) || {};
  const activeStatus = ['submitting', 'publishing', 'verifying'].includes(last.status);
  const startedMs = Date.parse(last.at || last.started_at || '');
  const ageMs = isNaN(startedMs) ? 0 : (Date.now() - startedMs);
  // MCP 发布请求最长 10 分钟；加身份核对/回读，超过 13 分钟仍未落结果就按“状态未知”提示人工核对。
  const active = activeStatus && w.status !== 'published' && ageMs >= 0 && ageMs < 13 * 60 * 1000;
  return { last, active, startedMs, stale: activeStatus && !active && w.status !== 'published' };
}

function publishStageOf(last, publishing) {
  if (last && last.status === 'verifying') return 'verifying';
  if (last && last.stage === 'verifying') return 'verifying';
  if (last && ['submitting', 'publishing'].includes(last.status)) return 'uploading';
  if (last && last.stage === 'uploading') return 'uploading';
  if (publishing) return 'preparing';
  return '';
}

function stopPublishPoll() {
  if (publishPollTimer) { clearTimeout(publishPollTimer); publishPollTimer = 0; }
}

function startPublishPoll() {
  stopPublishPoll();
  const tick = async () => {
    if (!alive || !S || !S.work) { publishPollTimer = 0; return; }
    const wid = S.work.id;
    try {
      const w = await api(`${API}/works/${encodeURIComponent(wid)}`, { timeout: 20000 });
      if (!alive || !S || !S.work || S.work.id !== wid) { publishPollTimer = 0; return; }
      S.work = w;
      renderAll();
    } catch (_) { /* 发布请求仍在占线程；下一轮再取 */ }
    if (!alive || !S || !S.work || S.work.id !== wid) { publishPollTimer = 0; return; }
    if (S.publishing || publishAttemptInfo(S.work).active) {
      publishPollTimer = setTimeout(tick, 1800);
    } else {
      publishPollTimer = 0;
    }
  };
  publishPollTimer = setTimeout(tick, 900);
}

function renderPublishNode(w) {
  const acc = account();
  const v = w.validation || { ok: false, checks: [], warnings: [] };
  const checks = (v.checks || []).map((c) => `<li class="xsc-check ${c.ok ? 'is-ok' : 'is-bad'}">${icon(c.ok ? 'check' : 'alert', 'wb-ico--sm')}<div><strong>${esc(c.label)}</strong><span>${esc(c.detail)}</span></div></li>`).join('');
  const warns = (v.warnings || []).map((x) => `<div class="xsc-warn">${icon('info', 'wb-ico--sm')} ${esc(x)}</div>`).join('');
  const pub = w.publish || {};
  const last = pub.last_attempt || {};
  const published = w.status === 'published' || pub.published_at;
  const attemptInfo = publishAttemptInfo(w);
  const active = S.publishing || attemptInfo.active;
  const canPublish = w.status === 'ready' && v.ok && acc.logged_in && !S.publishing && !attemptInfo.active;
  let action = '';
  if (published) {
    action = `<div class="xsc-published-box"><div class="xsc-published-title">${icon('check')} 已发布</div>
      <div class="xsc-kv"><span>可见范围</span><b>${esc(pub.visibility || '—')}</b><span>发布时间</span><b>${esc(fmtDateTime(pub.published_at))}</b><span>发布账号</span><b>${esc(pub.username || acc.name || '')}${pub.red_id ? '（' + esc(pub.red_id) + '）' : ''}</b><span>note_id</span><b>${esc(pub.note_id || '待回读核对')}</b><span>回读核验</span><b>${pub.verified ? '标题匹配' : (pub.verify_note || '待核对')}</b></div>
      ${pub.url ? `<a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(pub.url)}" target="_blank" rel="noopener noreferrer">${icon('external')} 打开小红书笔记</a>` : ''}</div>`;
  } else if (active) {
    const stage = publishStageOf(last, S.publishing);
    const stepDefs = [['preparing', '预检与身份核对'], ['uploading', '上传图片并提交发布'], ['verifying', '回读主页确认笔记'], ['done', '发布完成']];
    const curIdx = Math.max(0, stepDefs.findIndex((x) => x[0] === stage));
    const startedMs = attemptInfo.startedMs || S.publishStartedAt || Date.now();
    const elapsed = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
    const elapsedLabel = elapsed >= 60 ? `${Math.floor(elapsed / 60)}分${elapsed % 60}秒` : `${elapsed}秒`;
    const stageMsg = last.stage_message || ({
      preparing: '正在预检、核对账号登录与真实小红书号…',
      uploading: '正在上传图片并提交发布；通常需要 1–3 分钟，请勿重复点击…',
      verifying: '小红书已接收，正在回读主页核对笔记是否已出现…',
      done: '',
    }[stage] || '');
    const steps = stepDefs.map(([k, label], i) => {
      const cls = i < curIdx ? 'is-done' : i === curIdx ? 'is-current' : '';
      const mark = i < curIdx ? '✓' : i === curIdx ? '●' : '○';
      return `<div class="xsc-pub-step ${cls}"><span>${mark}</span>${esc(label)}</div>`;
    }).join('');
    action = `<div class="xsc-pub-progress">
      <div class="xsc-pub-progress-head"><span class="wb-spinner xsc-spin"></span><b>正在发布，请稍候</b><span class="xsc-pub-elapsed">已等待 ${elapsedLabel}</span></div>
      <div class="xsc-pub-steps">${steps}</div>
      <p class="xsc-pub-msg">${esc(stageMsg)}</p>
      <p class="xsc-hint">发布通常需要 1–3 分钟，网络慢时会更久；页面会自动刷新进度，不需要重复点击。完成后这里会出现笔记链接和回读结果。刷新/重开页面也会继续显示上一次尝试的进度。</p>
    </div>`;
  } else if (!acc.logged_in) {
    action = `<div class="xsc-login-warn">${icon('alert')} 这个业务账号还没有绑定真实小红书登录。可以继续制作；正式发布前请到 <a href="#/xhs/accounts">账号管理</a> 为该账号扫码绑定。</div>`;
  } else if (w.status !== 'ready') {
    action = `<div class="xsc-publish-hint">${w.status === 'generating' ? '正在制作，完成后才能发布。' : w.status === 'failed' ? '有节点失败，先在左侧重试。' : w.status === 'needs_update' ? '有节点待重做，继续生成后再发布。' : '当前还不可发布。'}</div>`;
  } else if (!v.ok) {
    action = `<div class="xsc-publish-hint is-bad">还有预检未通过，按上面的提示改好后再发布。</div>`;
  } else if (S.confirmPublish) {
    action = `<div class="xsc-confirm">将发布到 <b>${esc(acc.name || '')}</b>（${esc(acc.xhs_id || '未绑定真实号')}），公开可见、声明 AI 生成。发布后不可再修改。
      <div class="xsc-actions"><button type="button" class="wb-btn wb-btn--primary" data-action="publish-go" ${S.publishing ? 'disabled' : ''}>${S.publishing ? '正在发布，请稍候…' : '确认发布'}</button><button type="button" class="wb-btn wb-btn--ghost" data-action="publish-cancel" ${S.publishing ? 'disabled' : ''}>再检查一下</button></div></div>`;
  } else {
    action = `<div class="xsc-actions"><button type="button" class="wb-btn wb-btn--primary wb-btn--lg" data-action="publish-intent" ${canPublish ? '' : 'disabled'}>${icon('arrow-up-right')} 审核通过，准备发布</button></div>`;
  }
  const dup = (last.status === 'failed' || attemptInfo.stale) && !published
    ? `<label class="xsc-check-line"><input type="checkbox" id="xscDupCheck" ${S.dupCheck ? 'checked' : ''} ${S.publishing ? 'disabled' : ''}> 上一次发布状态未知/失败：我已确认上次没有发出去，再重新发布。</label>
      <div class="xsc-error">${icon('alert', 'wb-ico--sm')} ${esc(last.error || last.stage_message || '上一次发布失败或超过 13 分钟未返回，请先到小红书确认是否已发出')}</div>` : '';
  return `<p class="xsc-hint">发布永远需要运营人员主动确认；系统只做预检和身份核对（昵称 + 真实小红书号），不会自动发帖。</p>
    <ul class="xsc-checks">${checks}</ul>
    ${warns}
    ${S.publishError ? `<div class="xsc-error">${esc(S.publishError)}</div>` : ''}
    ${dup}
    ${action}`;
}

/* ---------------- 事件 ---------------- */

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || !HOST || !alive) return;
  const act = el.dataset.action;
  if (act === 'select-account') { e.preventDefault(); if (S.publishing) { showToast('正在发布中，请等发布结果出来后再切换账号', 'info', 4200); return; } switchAccount(el.dataset.accountId || ''); return; }
  if (act === 'select-node') { S.selectedNode = el.dataset.node || S.selectedNode; renderAll(); return; }
  if (act === 'open-work') { if (S.busy || S.publishing) { if (S.publishing) showToast('正在发布中，请等发布结果出来后再切换作品', 'info', 4200); return; } loadWork(el.dataset.workId || '').then(() => { if (alive) { renderAll(); if (S.work && S.work.status === 'generating') startPoll(); } }).catch((err) => showToast(errorDetail(err, '作品读取失败'), 'error')); return; }
  if (act === 'new-work') { S.showNew = true; S.busy = ''; renderAll(); return; }
  if (act === 'close-new') { S.showNew = false; renderAll(); return; }
  if (act === 'reload') { renderXhsStudio(HOST, { query: new URLSearchParams(location.hash.split('?')[1] || ''), alive: () => alive }); return; }
  if (act === 'set-page' || act === 'next-page') {
    e.preventDefault();
    const pages = (S.work && S.work.pages) || [];
    if (act === 'set-page') S.carousel = Number(el.dataset.page || 0);
    else if (pages.length) S.carousel = ((S.carousel || 0) + 1) % pages.length;
    renderAll(); return;
  }
  if (act === 'start-work') { startWork(el.dataset.topicId || '', el.dataset.mode || 'draft'); return; }
  if (act === 'manual-start') { manualStart(el.dataset.mode || 'draft'); return; }
  if (act === 'apply-models') { applyModels(); return; }
  if (act === 'search-models') { searchPhoneModels(); return; }
  if (act === 'hot-pair') { hotPairPick(); return; }
  if (act === 'pick-model') {
    const side = el.dataset.side || 'A';
    const sel = document.getElementById('xscModel' + side);
    if (sel) { sel.value = el.dataset.modelId || ''; showToast(`已设为 ${side} 机，确认后点「应用机型并重算」`, 'ok', 3000); }
    return;
  }
  if (act === 'idea-generate') { generateIdeas(); return; }
  if (act === 'idea-use') { useIdea(el.dataset.ideaId || ''); return; }
  if (act === 'start-draft') { startDraft(); return; }
  if (act === 'continue-work') { continueWork(); return; }
  if (act === 'save-topic') { saveTopic(); return; }
  if (act === 'regen') { regenNode(el.dataset.node || '', { target: el.dataset.target || '', feedback: fbText(el.dataset.node || '') }); return; }
  if (act === 'regen-voice') { regenVoice(); return; }
  if (act === 'regen-plan') { regenPlan(el.dataset.node || ''); return; }
  if (act === 'regen-plan-one') { regenPlanTarget(el.dataset.node || '', el.dataset.target || ''); return; }
  if (act === 'regen-images') { regenNode('images', { target: el.dataset.target || '', feedback: fbText('images') }); return; }
  if (act === 'regen-compose-preset') { regenNode('compose', { feedback: el.dataset.preset || '' }); return; }
  if (act === 'copy-save') { saveCopy(); return; }
  if (act === 'copy-rewrite') { rewriteCopy(); return; }
  if (act === 'use-title') { useTitleOption(el.dataset.title || ''); return; }
  if (act === 'publish-intent') { S.confirmPublish = true; S.publishError = ''; renderAll(); return; }
  if (act === 'publish-cancel') { S.confirmPublish = false; renderAll(); return; }
  if (act === 'publish-go') { doPublish(); return; }
}

function fbText(node) {
  const el = document.querySelector(`[data-feedback="${node}"]`);
  return el ? el.value : fb(node);
}

function onInput(e) {
  const t = e.target;
  if (!t || !S) return;
  if (t.dataset && t.dataset.feedback) { S.feedback[t.dataset.feedback] = t.value; return; }
  if (t.id === 'xscCopyTitle' || t.id === 'xscCopyBody' || t.id === 'xscCopyTags') {
    if (!S.copyDraft) resetCopyDraft(S.work);
    if (t.id === 'xscCopyTitle') S.copyDraft.title = t.value;
    if (t.id === 'xscCopyBody') S.copyDraft.body = t.value;
    if (t.id === 'xscCopyTags') S.copyDraft.tags = t.value;
    updateCopyCounters(); return;
  }
  if (t.id === 'xscModelSearch') { S.modelSearchQuery = t.value; return; }
  if (t.id === 'xscManualTitle') { S.manual.title = t.value; return; }
  if (t.id === 'xscManualAngle') { S.manual.angle = t.value; return; }
  if (t.id === 'xscManualOutline') { S.manual.outline = t.value; return; }
}

function onChange(e) {
  const t = e.target;
  if (!t || !S) return;
  if (t.id === 'xscDupCheck') { S.dupCheck = !!t.checked; return; }
  // 选择框不需要重渲染，值会在点按钮时从 DOM 读取
}

function setBusy(v) { S.busy = v || ''; renderAll(); }

function switchAccount(id) {
  if (!id || id === S.accountId) return;
  const acc = (S.accounts || []).find((a) => a.id === id);
  if (!acc) return;
  if (!acc.creator) {
    localStorage.setItem('xscAccount', id);
    location.hash = '#/xhs/platform?account=' + encodeURIComponent(id);
    return;
  }
  localStorage.setItem('xscAccount', id);
  clearTimeout(pollTimer);
  S.accountId = id; S.work = null; S.showNew = false; S.selectedNode = ''; S.copyDraft = null; S.feedback = {}; S.busy = ''; S.ideaBusy = '';
  S.topics = []; S.works = []; S.ideas = [];
  S.modelSearchQuery = ''; S.modelSearchResults = []; S.modelSearchBusy = false;
  S.hotPairs = []; S.hotMeta = null;
  history.replaceState(null, '', '#/xhs/studio?account=' + encodeURIComponent(id));
  loadScopeData(id).then(async () => {
    if (!alive || S.accountId !== id) return;
    if (S.works[0]) { await loadWork(S.works[0].id, false); if (!alive) return; renderAll(); if (S.work.status === 'generating') startPoll(); }
    else renderAll();
  }).catch((err) => { if (alive) { showToast(errorDetail(err, '账号数据读取失败'), 'error'); renderAll(); } });
}

async function startWork(topicId, mode) {
  if (S.busy) return;
  S.busy = 'start'; renderAll();
  try {
    const w = await api(`${API}/works`, { method: 'POST', timeout: 60000, body: { account_id: S.accountId, mode, topic_id: topicId } });
    if (!alive) return;
    await loadScopeData(S.accountId);
    await loadWork(w.id);
    S.busy = '';
    renderAll();
    if (w.status === 'generating') startPoll();
    showToast(mode === 'auto' ? '已开始自动制作，可在节点里看进度' : '已存为选题草稿，确认后点「开始制作」', 'ok', 3400);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '创建作品失败'), 'error', 4600);
    renderAll();
  }
}

async function manualStart(mode) {
  if (S.busy) return;
  const title = (S.manual.title || '').trim();
  if (!title) { showToast('手动选题请先填写标题 / 主题', 'info'); return; }
  S.busy = 'start'; renderAll();
  try {
    const manual = { title, angle: S.manual.angle || '', outline: S.manual.outline || '' };
    const w = await api(`${API}/works`, { method: 'POST', timeout: 60000, body: { account_id: S.accountId, mode, manual } });
    if (!alive) return;
    await loadScopeData(S.accountId);
    await loadWork(w.id);
    S.manual = { title: '', angle: '', outline: '' };
    S.busy = '';
    renderAll();
    if (w.status === 'generating') startPoll();
    showToast(mode === 'auto' ? '已开始自动制作' : '已存为选题草稿', 'ok', 3200);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '创建作品失败'), 'error', 4600);
    renderAll();
  }
}

async function searchPhoneModels() {
  if (S.busy || S.modelSearchBusy) return;
  const input = document.getElementById('xscModelSearch');
  const q = ((input && input.value) || S.modelSearchQuery || '').trim();
  S.modelSearchQuery = q;
  if (!q) { showToast('请输入型号名，例如：小米 17 / iPhone 18', 'info'); return; }
  S.modelSearchBusy = true; renderAll();
  try {
    const r = await api(`${API}/phone-models?q=${encodeURIComponent(q)}&limit=12`, { timeout: 90000 });
    S.modelSearchResults = r.items || [];
    S.modelSearchBusy = false;
    renderAll();
    showToast(S.modelSearchResults.length ? `图库找到 ${S.modelSearchResults.length} 台，已加入下拉，可直接设为 A/B` : '图库没有找到匹配机型', S.modelSearchResults.length ? 'ok' : 'info', 3800);
  } catch (e) {
    S.modelSearchBusy = false;
    renderAll();
    showToast(errorDetail(e, '型号搜索失败'), 'error', 5200);
  }
}

function hotPairPick() {
  if (S.busy) return;
  const pairs = (S.hotPairs || []).filter((p) => p.left && p.right);
  const good = pairs.find((p) => p.both_unused) || pairs[0];
  let pick = good ? [good.left, good.right] : [];
  let why = good && good.reason ? `（${good.reason}）` : '';
  if (pick.length < 2) {
    const hot = (S.phoneModels || []).filter((o) => o.hot && o.suitable !== false);
    const unused = hot.filter((o) => !o.used_recently);
    pick = (unused.length >= 2 ? unused : hot).slice(0, 2);
    why = '';
  }
  if (pick.length < 2) { showToast('最近热点里凑不出两台可用热机；用搜索选机型，或点「AI 生成候选选题」重新生成', 'info', 5200); return; }
  const a = document.getElementById('xscModelA'), b = document.getElementById('xscModelB');
  if (a) a.value = String(pick[0].model_id);
  if (b) b.value = String(pick[1].model_id);
  showToast(`已选最近热机${why}：${pick[0].display || pick[0].name} × ${pick[1].display || pick[1].name}。确认后点「应用机型并重算」`, 'ok', 5600);
}

async function applyModels() {
  if (!S.work || S.busy) return;
  const a = (document.getElementById('xscModelA') || {}).value || '';
  const b = (document.getElementById('xscModelB') || {}).value || '';
  if (!a || !b || a === b) { showToast('请选择两款不同的真实机型', 'info'); return; }
  const cat = {};
  [...(S.phoneModels || []), ...(S.modelSearchResults || [])].forEach((o) => { cat[String(o.model_id)] = o; });
  const oa = cat[String(a)] || null, ob = cat[String(b)] || null;
  if (!oa || !ob) { showToast('机型不在图库真机清单里，请重新加载后再选', 'error', 4200); return; }
  if (oa.suitable === false || ob.suitable === false) { showToast('选中的机型图库主参数少于 8 项，请换成参数更完整的机型', 'error', 4600); return; }
  S.busy = 'models'; renderAll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/models`, { method: 'POST', timeout: 60000, body: { model_a: a, model_b: b } });
    S.busy = '';
    S.modelSearchResults = []; S.modelSearchQuery = ''; S.modelSearchBusy = false;
    await reloadWorkAfterAction(w);
    showToast('已换机型，正在重新取参数、换真实产品图、写文案并重排', 'ok', 4200);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '换机型失败'), 'error', 5600);
    renderAll();
  }
}

async function generateIdeas() {
  if (S.ideaBusy) return;
  S.ideaBusy = '1'; renderAll();
  try {
    await api(`${OPS}/creative/generate`, { method: 'POST', timeout: 240000, body: { account_id: S.accountId } });
    if (!alive) return;
    await loadScopeData(S.accountId);
    S.ideaBusy = '';
    renderAll();
    showToast('AI 候选选题已生成', 'ok', 3000);
  } catch (e) {
    S.ideaBusy = '';
    showToast(errorDetail(e, 'AI 选题失败'), 'error', 4600);
    renderAll();
  }
}

async function useIdea(ideaId) {
  if (!ideaId || S.busy) return;
  S.busy = 'idea'; renderAll();
  try {
    const w = await api(`${API}/works`, { method: 'POST', timeout: 60000, body: { account_id: S.accountId, mode: 'draft', idea_id: ideaId } });
    if (!alive) return;
    await loadScopeData(S.accountId);
    await loadWork(w.id);
    S.busy = '';
    renderAll();
    showToast('已带入草稿：确认/修改选题后点「开始制作」', 'ok', 3600);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '带入草稿失败'), 'error', 4600);
    renderAll();
  }
}

async function startDraft() {
  if (!S.work || S.busy) return;
  S.busy = 'start'; renderAll();
  try {
    await api(`${API}/works/${encodeURIComponent(S.work.id)}/start-draft`, { method: 'POST', timeout: 60000, body: {} });
    if (!alive) return;
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}`, { timeout: 20000 });
    S.work = w; S.busy = '';
    S.selectedNode = defaultNode(w);
    renderAll(); startPoll();
    showToast('开始制作，可在节点里看进度', 'ok', 3000);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '开始制作失败'), 'error', 4600);
    try { S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}`); } catch (_) {}
    renderAll();
  }
}

async function continueWork() {
  if (!S.work || S.busy) return;
  S.busy = 'continue'; renderAll();
  try {
    await api(`${API}/works/${encodeURIComponent(S.work.id)}/continue`, { method: 'POST', timeout: 60000, body: {} });
    if (!alive) return;
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}`, { timeout: 20000 });
    S.work = w; S.busy = ''; S.copyDraft = null;
    S.selectedNode = defaultNode(w);
    renderAll(); startPoll();
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '继续生成失败'), 'error', 4600);
    try { S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}`); } catch (_) {}
    renderAll();
  }
}

async function reloadWorkAfterAction(w) {
  if (!alive) return;
  S.copyDraft = null;
  if (w && w.id) {
    S.work = w;
    if (w.status === 'generating') {
      if (!S.selectedNode || !(w.nodes || {})[S.selectedNode]) S.selectedNode = defaultNode(w);
      renderAll(); if (w.workflow) startPoll();
    } else {
      try { S.work = await api(`${API}/works/${encodeURIComponent(w.id)}`, { timeout: 20000 }); } catch (_) {}
      renderAll();
      if (S.work && S.work.status === 'generating') startPoll();
    }
  }
}

async function regenNode(node, opts = {}) {
  if (!S.work || S.busy || !accCanEdit(S.work)) return;
  const b = { node, target: opts.target || '', feedback: opts.feedback || '' };
  S.busy = 'regen'; S.publishError = '';
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', timeout: 60000, body: b });
    S.busy = '';
    await reloadWorkAfterAction(w);
    if (w.status === 'generating') showToast(node === 'compose' || node === 'images' || node === 'scenes' ? '已开始重做，稍等生成完成' : '已开始生成', 'ok', 3000);
    else if (w.status === 'needs_update') showToast('已更新；下游已标「待重做」，确认后点「继续生成后续」', 'info', 4200);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '重做失败'), 'error', 5000);
    renderAll();
  }
}

async function regenVoice() {
  if (!S.work || S.busy) return;
  const keyEl = document.getElementById('xscVoiceKey');
  const spEl = document.getElementById('xscVoiceSpeed');
  const b = { node: 'voice', voice_key: keyEl ? keyEl.value : '', speed: spEl ? Number(spEl.value) : null, feedback: fbText('voice') || '' };
  S.busy = 'voice'; renderAll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', timeout: 60000, body: b });
    S.busy = '';
    await reloadWorkAfterAction(w);
    showToast('配音已更新；下游成片标「待重做」，点「继续生成后续」重合成', 'info', 4600);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '配音失败'), 'error', 5200);
    renderAll();
  }
}

async function regenPlan(node) {
  if (!S.work || S.busy) return;
  const t = document.getElementById('xscPlanTarget');
  const target = t ? t.value : 'all';
  S.busy = 'plan'; renderAll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', timeout: 240000, body: { node, target, feedback: fbText(node) || '' } });
    S.busy = '';
    await reloadWorkAfterAction(w);
    if (w.status === 'needs_update') showToast('骨架已更新；下游标「待重做」，确认后点「继续生成后续」', 'info', 4400);
    else showToast('已重做并重新排版', 'ok', 3000);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '重做骨架失败'), 'error', 5200);
    renderAll();
  }
}

async function regenPlanTarget(node, target) {
  if (!S.work || S.busy) return;
  S.busy = 'plan'; renderAll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', timeout: 240000, body: { node, target, feedback: fbText(node) || '' } });
    S.busy = '';
    await reloadWorkAfterAction(w);
    if (w.status === 'generating') showToast('正在重做这张卡并重排，请稍候', 'ok', 3000);
    else showToast('已重做这张卡并重排（标题正文未改，可到文案节点同步调整）', 'ok', 3800);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '重做卡片失败'), 'error', 5200);
    renderAll();
  }
}

async function saveTopic() {
  if (!S.work || S.busy || !accCanEdit(S.work)) return;
  const get = (k) => { const el = document.querySelector(`[data-topic-field="${k}"]`); return el ? el.value : ''; };
  const title = get('title').trim();
  if (!title) { showToast('选题标题不能为空', 'info'); return; }
  S.busy = 'topic';
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}`, { method: 'PATCH', timeout: 30000, body: { topic_title: title, topic_angle: get('angle'), topic_outline: get('outline') } });
    S.busy = '';
    await reloadWorkAfterAction(w);
    showToast(w.status === 'needs_update' ? '选题已保存；下游标「待重做」，点「继续生成后续」继续' : '选题已保存', 'ok', 3800);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '保存选题失败'), 'error', 4600);
    renderAll();
  }
}

function readCopyForm() {
  const t = document.getElementById('xscCopyTitle');
  const b = document.getElementById('xscCopyBody');
  const g = document.getElementById('xscCopyTags');
  if (!t || !b || !g) return null;
  return { title: t.value.trim(), body: b.value.trim(), tags: g.value.split(/[\s,，#]+/).map((x) => x.trim()).filter(Boolean) };
}

async function saveCopy() {
  if (!S.work || S.busy || !accCanEdit(S.work)) return;
  const f = readCopyForm();
  if (!f) return;
  if (f.title.length > 20) { showToast('标题不能超过 20 个字符', 'error'); return; }
  S.busy = 'save'; renderAll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}`, { method: 'PATCH', timeout: 30000, body: f });
    S.busy = '';
    await reloadWorkAfterAction(w);
    resetCopyDraft(S.work);
    renderAll();
    showToast('已保存标题/正文/话题', 'ok', 2800);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '保存失败'), 'error', 4600);
    renderAll();
  }
}

async function rewriteCopy() {
  if (!S.work || S.busy) return;
  const t = document.getElementById('xscCopyTarget');
  S.busy = 'copy';
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/regenerate`, { method: 'POST', timeout: 240000, body: { node: 'copy', target: t ? t.value : 'all', feedback: fbText('copy') || '' } });
    S.busy = '';
    await reloadWorkAfterAction(w);
    showToast('文案已重写并保存', 'ok', 3000);
  } catch (e) {
    S.busy = '';
    showToast(errorDetail(e, '重写文案失败'), 'error', 5200);
    renderAll();
  }
}

function useTitleOption(title) {
  if (!title || !S.copyDraft) return;
  S.copyDraft.title = title.slice(0, 20);
  renderAll();
}

async function doPublish() {
  if (!S.work || S.publishing) return;
  const last = ((S.work.publish || {}).last_attempt) || {};
  const info = publishAttemptInfo(S.work);
  if (info.active) {
    showToast('上一次发布还在处理中，页面会自动刷新进度，请稍候', 'info', 4200);
    startPublishPoll();
    return;
  }
  if ((last.status === 'failed' || info.stale) && !S.dupCheck) { showToast('请先勾选“已确认上次没有发出去”', 'info'); return; }
  S.publishing = true; S.publishStartedAt = Date.now(); S.publishError = ''; renderAll(); startPublishPoll();
  try {
    const w = await api(`${API}/works/${encodeURIComponent(S.work.id)}/publish`, { method: 'POST', timeout: 620000, body: { confirm: true, visibility: '公开可见' } });
    S.publishing = false; S.confirmPublish = false; S.dupCheck = false;
    stopPublishPoll();
    S.work = w;
    await loadScopeData(w.account_id);
    renderAll();
    showToast('发布完成，已保存回执', 'ok', 5000);
  } catch (e) {
    S.publishing = false;
    stopPublishPoll();
    S.publishError = errorDetail(e, '发布失败');
    try { S.work = await api(`${API}/works/${encodeURIComponent(S.work.id)}`, { timeout: 20000 }); } catch (_) {}
    renderAll();
    if (publishAttemptInfo(S.work).active) startPublishPoll();
    showToast(S.publishError, 'error', 5200);
  }
}
