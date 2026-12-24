/* 小红书运营 · 账号管理（五个业务账号配置 + 真实登录账号绑定） */
import { esc, icon, api, errorDetail, showToast, onCleanup } from '../core.js';
import { XHSS, ensureOpsCss, initial, fmtWhen } from './xhs-ops-shared.js';

let HOST = null;
let S = null;
let alive = true;

const TEXT_FIELDS = [
  ['name', '账号名称', 'text'], ['role_label', '账号角色', 'text'], ['xhs_id', '小红书号', 'text'],
];
const AREA_FIELDS = [
  ['positioning', '账号定位', 3, '这个账号是谁、提供什么价值、边界是什么'],
  ['audience', '目标受众', 2, '写给谁看，他们的预算、场景和顾虑'],
  ['content_style', '内容风格', 2, '语气、结构、视觉/用词习惯'],
  ['pillars', '内容方向（每行一条）', 3, '例如：数码科普；验机报告；二手知识'],
  ['keywords', '赛道关键词（逗号或换行分隔）', 2, '热点中心会按这些关键词做只读搜索采样'],
  ['voice_rules', '表达规则（每行一条）', 3, '账号级的内容底线'],
  ['system_prompt', '专属提示词', 4, '可使用 {name} / {positioning} / {audience} / {voice_rules} / {banned_phrases}'],
];

function arr2txt(v) { return Array.isArray(v) ? v.join('\n') : String(v || ''); }
function splitList(v) { return String(v || '').split(/[,\n，;；]+/).map((x) => x.trim()).filter(Boolean); }

function makeDraft(a) {
  return {
    name: a.name || '', role_label: a.role_label || '', xhs_id: a.xhs_id || '', positioning: a.positioning || '',
    audience: a.audience || '', content_style: a.content_style || '', pillars: arr2txt(a.pillars || []),
    keywords: arr2txt(a.keywords || []), voice_rules: arr2txt(a.voice_rules || []), system_prompt: a.system_prompt || '',
    default_template: a.default_template || 'paper',
  };
}

function cur() { return (S.business || []).find((a) => a.id === S.selectedId) || null; }

function renderScan() {
  if (!S.scan) return '';
  const sc = S.scan || {};
  const active = ['generating', 'waiting', 'detected'].includes(sc.status);
  const img = sc.img ? `<img class="xop-qr" src="${esc(sc.img)}" alt="小红书扫码登录二维码" />` : `<div class="xop-qr xop-qr--placeholder">${active ? '<span class="wb-spinner"></span>' : (sc.status === 'ready' ? icon('check') : icon('alert'))}</div>`;
  return `<div class="xop-scan-mask"><div class="xop-scan" role="dialog" aria-modal="true" aria-label="扫码登录">
    <div class="xop-scan-head"><strong>${esc(S.scanTitle || '扫码登录')}</strong><button type="button" class="xop-icon-btn" data-action="scan-close" aria-label="关闭">${icon('x')}</button></div>
    <div class="xop-scan-body">${img}<div><p class="xop-scan-msg">${esc(sc.message || '正在准备二维码…')}</p>
      <p class="xop-muted">${S.scanTarget ? ('扫码成功后会绑定到业务账号「' + esc(S.scanTarget.name) + '」') : '这是新增「真实登录账号」，不会自动绑定到任何业务账号。扫码后可在下方列表里手动绑定。'}</p>
      ${sc.status === 'waiting' ? '<p class="xop-muted">用小红书 App 扫一扫。二维码生成后 4 分钟内有效。</p>' : ''}
    </div></div>
    <div class="xop-scan-foot"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="scan-cancel" ${active ? '' : 'disabled'}>取消扫码</button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="scan-close">关闭</button></div>
  </div></div>`;
}

function renderLoginPool() {
  const a = cur();
  const rows = (S.logins || []).map((l) => {
    const bound = (S.business || []).find((b) => b.id === l.bound_business_id || b.bound_login_account_id === l.id);
    const isBusinessSelf = l.kind === 'business';
    const canBind = !isBusinessSelf && !bound && a && a.kind === 'business' && l.logged_in;
    return `<div class="xop-login-item"><span class="xop-acct-avatar">${l.avatar ? `<img src="${esc(l.avatar)}" alt="" referrerpolicy="no-referrer" />` : esc(initial(l.nickname || l.name))}</span>
      <div><strong>${esc(l.nickname || l.name || l.id)}</strong><small>${esc(l.xhs_id || '小红书号未知')} · ${isBusinessSelf ? '业务账号自身登录态' : '真实登录账号'}${bound ? ' · 已绑定 ' + esc(bound.name) : ''}</small></div>
      ${canBind ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="bind-login" data-login-id="${esc(l.id)}">${icon('check')} 绑定到当前业务账号</button>` : ''}
    </div>`;
  }).join('');
  return `<section class="xop-card xop-login-pool"><div class="xop-card-head"><div><h3>真实登录账号（扫码所得）</h3><small>二维码登录态与业务配置分开保存。这里只复制绑定，不会删除或修改原登录账号；个人测试账号只有你主动点「绑定」才会关联。</small></div>
    <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="login-new">${icon('plus')} 新增真实登录账号</button></div>
    ${rows || '<div class="xop-empty">还没有扫码登录过真实账号。可给某个业务账号扫码绑定，或点右上角新增真实登录账号。</div>'}</section>`;
}

function render() {
  if (!alive || !S || S._dead || !HOST) return;
  const a = cur();
  const d = S.draft || {};
  const tpls = [['paper', '纸感编辑部'], ['night', '暗夜硬核'], ['mint', '薄荷参数派']];
  const form = a ? `<section class="xop-card xop-account-editor">
    <div class="xop-card-head"><div><h3>${esc(a.name)} <span class="xop-role">${esc(a.role_label || '业务账号')}</span></h3>
      <small>${a.logged_in ? '已绑定真实登录账号：' + esc((a.profile || {}).nickname || a.name) + ' · 小红书号 ' + esc(a.profile?.red_id || a.xhs_id || '暂无') : '未绑定真实登录账号（可先配置，之后扫码绑定）'}</small></div>
      <div class="xop-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="acct-scan">${icon('refresh')} ${a.logged_in ? '重新登录 / 换绑扫码' : '扫码绑定真实账号'}</button></div></div>
    ${a.logged_in ? `<div class="xop-bound-strip"><span class="xop-acct-avatar">${a.profile?.avatar ? `<img src="${esc(a.profile.avatar)}" alt="" referrerpolicy="no-referrer" />` : esc(initial(a.profile?.nickname || a.name))}</span>
      <div><strong>${esc(a.profile?.nickname || '')}</strong><span>小红书号 ${esc(a.profile?.red_id || a.xhs_id || '')} · 登录验证 ${esc(fmtWhen(a.login_verified_at || a.login_saved_at || ''))}</span><p>${esc(a.profile?.desc || '')}</p></div></div>` : ''}
    <div class="xop-binding-row"><span>绑定制作工作流：<strong>${esc(a.workflow_label || '')}</strong></span><span class="xop-muted">${a.workflow === 'phone_compare' ? '已接入：参数对比 → Seedream 风格 → 文案 → 审核发布。' : '该账号的专属内容生产流程尚未接入；本轮已开放账号配置、数据看板、热点与选题。'}</span></div>
    <div class="xop-form-grid">
      ${TEXT_FIELDS.map(([k, label]) => `<label class="xop-field"><span>${label}</span><input type="text" data-field="${k}" value="${esc(d[k] || '')}" /></label>`).join('')}
      <label class="xop-field"><span>默认图片模板（兜底）</span><select data-field="default_template">${tpls.map(([k, l]) => `<option value="${k}" ${d.default_template === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    ${AREA_FIELDS.map(([k, label, rows, ph]) => `<label class="xop-field xop-field--full"><span>${label}</span><textarea data-field="${k}" rows="${rows}" placeholder="${esc(ph)}">${esc(d[k] || '')}</textarea></label>`).join('')}
    <div class="xop-form-actions"><button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="acct-save" ${S.busy ? 'disabled' : ''}>${icon('check')} ${S.busy === 'save' ? '正在保存…' : '保存账号配置'}</button>
      <span class="xop-muted">修改关键词后，热点中心会按新关键词重新采样。</span></div>
  </section>` : '<section class="xop-card xop-empty">请选择左侧业务账号。</section>';
  HOST.innerHTML = `<div class="xop">
    <div class="xop-headline"><div><div class="xop-eyebrow">${icon('user', 'wb-ico--sm')} 小红书运营 · 多账号</div>
      <h2>账号管理</h2><p>五个业务账号的运营配置独立保存；真实的扫码登录账号单独放在下方账号池，可按需绑定，避免把个人测试账号误绑成业务号。</p></div></div>
    <div class="xop-meta-strip"><span><b>${S.business.length}</b> 个业务账号</span><span><b>${(S.logins || []).filter((x) => x.logged_in).length}</b> 个有登录态的真实账号</span><span>扫码 / 校验 / 发布共用同一个 MCP 会话，系统会串行化并在发布前核对小红书号</span></div>
    <div class="xop-acct-layout">
      <aside class="xop-card xop-acct-pane"><div class="xop-card-head"><div><h3>业务账号</h3><small>按账号分开配置、数据和选题</small></div></div>
        ${S.business.map((x) => `<button type="button" class="xop-acct-item ${x.id === S.selectedId ? 'is-on' : ''}" data-action="acct-select" data-id="${esc(x.id)}">
          <span class="xop-acct-avatar">${x.profile?.avatar ? `<img src="${esc(x.profile.avatar)}" alt="" referrerpolicy="no-referrer" />` : esc(initial(x.name))}</span>
          <div><strong>${esc(x.name)}</strong><small>${esc(x.role_label || '')} · ${x.logged_in ? '已绑定 ' + esc((x.profile || {}).nickname || '') : '未绑定真实账号'}</small></div><span class="xop-login-dot ${x.logged_in ? 'is-ok' : ''}"></span>
        </button>`).join('')}
        <p class="xop-muted xop-acct-pane-note">五个账号的初始名称、定位与关键词来自当前业务素材表（2026-12-24）。名称和定位可继续按真实账号校准。</p>
      </aside>
      ${form}
    </div>
    ${renderLoginPool()}
  </div>${renderScan()}`;
}

async function reloadData(keepId = '') {
  const r = await api(`${XHSS}/accounts`);
  if (!alive || !S || S._dead) return;
  S.accounts = r.items || []; S.business = r.business || []; S.logins = r.login_accounts || [];
  const ids = (S.business || []).map((x) => x.id);
  S.selectedId = ids.includes(keepId) ? keepId : (ids.includes(S.selectedId) ? S.selectedId : (ids[0] || ''));
  const a = cur(); S.draft = a ? makeDraft(a) : {};
  paint();
}

function paint() { if (alive && S && !S._dead && HOST) render(); }

function stopScan() { clearTimeout(S.scanTimer); S.scanTimer = 0; }

async function pollScan() {
  if (!alive || !S || S._dead || !S.scan) return;
  try {
    const r = await api(`${XHSS}/accounts/scan/current`);
    if (!S || S._dead) return;
    S.scan = r.scan || S.scan;
    if (S.scan.status === 'ready') {
      const ok = S.scan.account_id || '';
      stopScan(); S.scan = null; S.scanTitle = ''; showToast('扫码登录成功' + (S.scanTarget ? '，已绑定到当前业务账号' : '，已加入真实登录账号'), 'ok', 5000);
      await reloadData(ok || S.selectedId); return;
    }
    if (!['generating', 'waiting', 'detected'].includes(S.scan.status)) { stopScan(); paint(); return; }
    paint();
    S.scanTimer = setTimeout(pollScan, 700);
  } catch (e) { stopScan(); if (alive) showToast(errorDetail(e, '扫码状态读取失败'), 'error', 4000); }
}

async function startScan(targetId) {
  try {
    stopScan();
    const r = await api(`${XHSS}/accounts/scan/start`, { method: 'POST', body: { force: false, target_account_id: targetId || '' }, timeout: 30000 });
    if (!S || S._dead) return;
    S.scan = r.scan || { status: 'generating', message: '正在生成二维码…' };
    S.scanTarget = targetId ? (S.business || []).find((a) => a.id === targetId) : null;
    S.scanTitle = targetId ? '扫码绑定 · ' + (S.scanTarget?.name || '') : '新增真实登录账号';
    paint();
    if (['generating', 'waiting', 'detected'].includes(S.scan.status)) pollScan();
  } catch (e) { showToast(errorDetail(e, '获取二维码失败'), 'error', 5000); }
}

async function saveAccount() {
  if (!S || !cur() || S.busy) return;
  S.busy = 'save'; paint();
  try {
    const get = (k) => (HOST.querySelector(`[data-field="${k}"]`) || {}).value || '';
    const payload = {
      name: get('name').trim(), role_label: get('role_label').trim(), xhs_id: get('xhs_id').trim(),
      positioning: get('positioning').trim(), audience: get('audience').trim(), content_style: get('content_style').trim(),
      pillars: splitList(get('pillars')), keywords: splitList(get('keywords')), voice_rules: splitList(get('voice_rules')),
      system_prompt: get('system_prompt'), default_template: get('default_template'),
    };
    if (!payload.name) throw Error('账号名称不能为空');
    if (!payload.keywords.length) throw Error('至少填写 1 个赛道关键词');
    await api(`${XHSS}/accounts/${encodeURIComponent(S.selectedId)}`, { method: 'PUT', body: payload });
    S.busy = ''; showToast('账号配置已保存', 'ok'); await reloadData(S.selectedId);
  } catch (e) { S.busy = ''; showToast(errorDetail(e, '保存失败'), 'error', 5000); paint(); }
}

async function onClick(e) {
  if (!S) return;
  const el = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!el) return;
  const act = el.dataset.action;
  try {
    if (act === 'acct-select') { S.selectedId = el.dataset.id || ''; const a = cur(); S.draft = a ? makeDraft(a) : {}; paint(); return; }
    if (act === 'acct-save') { await saveAccount(); return; }
    if (act === 'acct-scan') { await startScan(S.selectedId); return; }
    if (act === 'login-new') { await startScan(''); return; }
    if (act === 'scan-close') { if (S.scan && ['generating', 'waiting', 'detected'].includes(S.scan.status)) { await api(`${XHSS}/accounts/scan/cancel`, { method: 'POST', timeout: 30000 }).catch(() => {}); } stopScan(); S.scan = null; paint(); return; }
    if (act === 'scan-cancel') { stopScan(); await api(`${XHSS}/accounts/scan/cancel`, { method: 'POST', timeout: 30000 }); S.scan = null; paint(); return; }
    if (act === 'bind-login') {
      const aid = S.selectedId, lid = el.dataset.loginId || '';
      if (!aid || !lid) return;
      if (!window.confirm('确认把这个真实登录账号绑定到「' + (cur()?.name || aid) + '」？\n请确认它确实是该业务账号本人；个人测试账号不要绑定。原登录账号会保留。')) return;
      const r = await api(`${XHSS}/accounts/${encodeURIComponent(aid)}/bind-login`, { method: 'POST', body: { login_account_id: lid }, timeout: 30000 });
      showToast('已绑定真实登录账号', 'ok'); await reloadData(aid); return;
    }
  } catch (err) { showToast(errorDetail(err, '操作失败'), 'error', 5000); }
}

function onInput(e) {
  if (!S || !S.draft) return;
  const t = e.target;
  if (t && t.dataset && t.dataset.field) S.draft[t.dataset.field] = t.value;
}
function onChange(e) { onInput(e); }

export async function renderXhsAccounts(host, ctx) {
  HOST = host; ensureOpsCss(); alive = true;
  S = { alive: true, _dead: false, accounts: [], business: [], logins: [], selectedId: '', draft: {}, busy: '', scan: null, scanTarget: null, scanTitle: '', scanTimer: 0 };
  const iAm = S;
  host.onclick = onClick; host.oninput = onInput; host.onchange = onChange;
  onCleanup(() => { alive = false; iAm._dead = true; iAm.alive = false; clearTimeout(iAm.scanTimer); S = null; host.onclick = null; host.oninput = null; host.onchange = null; });
  host.innerHTML = `<div class="wb-card xop-loading"><span class="wb-spinner"></span>正在读取账号配置…</div>`;
  try { await reloadData(''); }
  catch (e) { if (!alive) return; host.innerHTML = `<div class="wb-card xop-loading"><strong>账号管理加载失败</strong><p>${esc(errorDetail(e))}</p></div>`; }
  return async () => { if (S && !S._dead) await reloadData(S.selectedId); };
}
