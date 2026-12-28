/* 小红书运营 · 数据看板（全局 / 单账号） */
import { esc, icon, api, errorDetail, showToast, onCleanup } from '../core.js';
import { OPS, XHSS, PERIOD_LABEL, ensureOpsCss, num, numCell, fmtWhen, initial, pollJob, roleTag, jobLine } from './xhs-ops-shared.js';

let HOST = null;
let S = null;
let alive = true;

const METRIC_COLS = [
  ['followers', '粉丝数'], ['works', '作品数'], ['likes', '点赞数'], ['collections', '收藏数'],
  ['comments', '评论数'], ['shares', '分享数'], ['views', '浏览量'],
];
const RANGE_TABS = [['all', '全部'], ['today', '今日'], ['yesterday', '昨日'], ['7d', '近7天'], ['30d', '近30天']];

function sortRows(rows) {
  if (!S.sortKey) return rows;
  const k = S.sortKey, d = S.sortDir;
  return [...rows].sort((a, b) => {
    const av = a[k], bv = b[k];
    if (av === null || av === undefined) return 1;
    if (bv === null || bv === undefined) return -1;
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * d;
    return String(av).localeCompare(String(bv), 'zh-CN') * d;
  });
}

function thumb(url, title, cls = 'xop-thumb') {
  return url ? `<img class="${cls}" src="${esc(url)}" alt="${esc(title || '封面')}" loading="lazy" referrerpolicy="no-referrer" />` : `<span class="${cls} xop-thumb--empty">${esc(initial(title))}</span>`;
}

function periodTabs(period) {
  return `<div class="xop-tabs" role="tablist">${Object.keys(PERIOD_LABEL).map((k) => `<button type="button" class="xop-tab ${k === period ? 'is-on' : ''}" data-action="dash-period" data-period="${k}">${PERIOD_LABEL[k]}</button>`).join('')}</div>`;
}

function renderGlobal() {
  const d = S.data || {};
  const rows = sortRows(d.rows || []);
  const total = d.total || {};
  const sortInd = (key) => S.sortKey === key ? (S.sortDir > 0 ? '↑' : '↓') : '';
  const cols = METRIC_COLS.map(([k, label]) => `<th><button type="button" class="xop-sortbtn" data-action="dash-sort" data-key="${k}">${label}<span>${sortInd(k)}</span></button></th>`).join('');
  const totalCell = (k) => k === 'works' || k === 'likes' || k === 'collections' || k === 'comments' || k === 'followers' || k === 'shares' || k === 'views'
    ? numCell(total[k], false) : '—';
  const body = rows.map((r) => `<tr>
    <td class="xop-account-cell"><span class="xop-acct-avatar">${r.avatar ? `<img src="${esc(r.avatar)}" alt="" referrerpolicy="no-referrer" />` : esc(initial(r.name))}</span>
      <div><a class="xop-account-link" href="#/xhs/dashboard?account=${encodeURIComponent(r.account_id)}">${esc(r.name || r.account_id)}</a>${roleTag(r)}<small>${esc(r.source_label || '')}${r.error ? ' · ' + esc(r.error) : ''}</small></div></td>
    ${METRIC_COLS.map(([k]) => `<td class="xop-num">${numCell(r[k], (r.partial_metrics || []).includes(k))}</td>`).join('')}
    <td class="xop-time">${esc(fmtWhen(r.last_updated || ''))}</td>
  </tr>`).join('');
  return `<div class="xop">
    <div class="xop-headline">
      <div><div class="xop-eyebrow">${icon('overview', 'wb-ico--sm')} 小红书运营 · 五账号全局</div>
        <h2>运营数据看板</h2><p>五个业务账号的累计与新增数据。读 MCP 真实账号主页 + 笔记详情；没有绑定真实账号的显示飞书汇总或暂无数据。</p></div>
      <div class="xop-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="dash-refresh">${icon('refresh')} 刷新数据</button></div>
    </div>
    ${renderFreshness(d)}
    <div class="xop-toolbar">${periodTabs(S.period)}
      <span class="xop-explainer">${esc(d.mode === 'delta' ? ('本期新增 · ' + (d.baseline_note || '')) : '当前最新累计快照')}</span></div>
    ${jobLine(S.job)}
    <div class="xop-card">
      <div class="xop-table-wrap"><table class="xop-table xop-table--dashboard">
        <thead><tr><th>账号名称</th>${cols}<th>最后更新时间</th></tr></thead>
        <tbody>
          <tr class="xop-total-row"><td><strong>全部业务账号合计</strong><small>只统计当前有数据的账号</small></td>${METRIC_COLS.map(([k]) => `<td class="xop-num">${totalCell(k)}</td>`).join('')}<td class="xop-time">—</td></tr>
          ${body || '<tr><td colspan="9" class="xop-empty">还没有业务账号数据</td></tr>'}
        </tbody></table></div>
      <div class="xop-footnote">${esc(d.source_note || '')} · 缺失字段显示“暂无数据”，不以 0 代替。点账号名进入单账号看板。</div>
    </div>
    <div class="xop-source-row"><span>数据来源</span> ${(d.rows || []).map((r) => `<button type="button" class="xop-source-pill" data-action="dash-source" data-account="${esc(r.account_id)}" title="查看该账号单页"><b>${esc(r.name)}</b> · ${esc(r.source_label || '未接入')}</button>`).join('')}</div>
    <div class="xop-footnote">${esc(S.info?.last_daily_auto_date ? ('上次每日自动更新：' + S.info.last_daily_auto_date + (S.info.scheduler ? ' · 自动更新已开启' : ' · 自动更新已关闭')) : (S.info?.scheduler ? '每日 07:00 后自动更新一次；也可以手动刷新' : '自动更新已关闭（本地测试）；可以手动刷新'))}</div>
  </div>`;
}

function renderFreshness(d) {
  return `<div class="xop-meta-strip"><span>最新快照 <b>${esc(d.snapshot_date || '暂无')}</b></span><span>覆盖：MCP 实时 ${esc(String(d.coverage?.mcp ?? 0))} 个 · 飞书汇总 ${esc(String(d.coverage?.feishu ?? 0))} 个 · 暂无 ${esc(String(d.coverage?.not_connected ?? 0))} 个</span><span>更新时间 ${esc(fmtWhen(d.generated_at || ''))}</span></div>`;
}

function renderDetail() {
  const d = S.data || {};
  const a = d.account || S.account || {};
  const sum = d.summary || {};
  const posts = d.posts || [];
  const acctName = a.name || '';
  const cols = [
    ['published_at', '发布时间'], ['likes', '点赞数'], ['collections', '收藏数'], ['comments', '评论数'],
    ['shares', '分享数'], ['views', '浏览量'],
  ];
  const ind = (k) => S.sort === k ? (S.direction === 'asc' ? '↑' : '↓') : '';
  const head = cols.map(([k, label]) => `<th><button type="button" class="xop-sortbtn" data-action="post-sort" data-key="${k}">${label}<span>${ind(k)}</span></button></th>`).join('');
  const rows = posts.map((p) => `<tr>
    <td>${thumb(p.cover_url, p.title, 'xop-thumb xop-thumb--sm')}</td>
    <td class="xop-account-cell"><span class="xop-acct-avatar">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer" />` : esc(initial(acctName))}</span><span>${esc(acctName)}</span></td>
    <td class="xop-title-cell"><strong>${esc(p.title || '（无标题）')}</strong><small>${esc(p.source || '')}</small></td>
    <td>${p.url ? `<a class="xop-link" href="${esc(p.url)}" target="_blank" rel="noreferrer">小红书原文 ↗</a>` : '<span class="xop-muted">暂无</span>'}</td>
    <td class="xop-time">${esc(fmtWhen(p.published_at || ''))}</td>
    <td class="xop-num">${numCell(p.likes)}</td><td class="xop-num">${numCell(p.collections)}</td><td class="xop-num">${numCell(p.comments)}</td>
    <td class="xop-num">${numCell(p.shares)}</td><td class="xop-num">${numCell(p.views)}</td>
    <td>${p.work_id ? `<a class="xop-link" href="${esc(p.work_url || ('#/xhs/platform?work=' + encodeURIComponent(p.work_id)))}">${icon('folder', 'wb-ico--sm')} 制作记录</a>` : '<span class="xop-muted">无工作台记录</span>'}</td>
  </tr>`).join('');
  return `<div class="xop">
    <div class="xop-backline"><a href="#/xhs/dashboard">← 返回全局看板</a><span>${esc(d.snapshot_date ? ('快照 ' + d.snapshot_date) : '未采集')}</span></div>
    <div class="xop-headline xop-headline--account">
      <div><div class="xop-eyebrow">${icon('overview', 'wb-ico--sm')} 单账号数据看板</div>
        <h2><span class="xop-acct-avatar xop-acct-avatar--lg">${S.account.avatar ? `<img src="${esc(S.account.avatar)}" alt="" referrerpolicy="no-referrer" />` : esc(initial(acctName))}</span>${esc(acctName)} ${roleTag(a)}</h2>
        <p>${esc(a.positioning || '')}</p></div>
      <div class="xop-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="acct-refresh">${icon('refresh')} 刷新此账号</button>
        <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/accounts">${icon('user')} 账号管理</a></div>
    </div>
    <div class="xop-summary-strip">
      ${METRIC_COLS.map(([k, label]) => `<div><span>${label}</span><strong>${numCell(sum[k], false)}</strong></div>`).join('')}
      <div><span>数据源</span><strong class="xop-source-inline">${esc(sum.source_label || '未接入')}</strong></div>
    </div>
    ${jobLine(S.job)}
    <div class="xop-card">
      <div class="xop-card-head"><div><h3>已发布作品明细</h3><small>${esc(d.total_posts ?? posts.length)} 篇已发布作品（不含工作台草稿、待审核稿）；当前显示 ${esc(d.filtered_posts ?? posts.length)} 篇。${esc(d.message || '')}</small></div></div>
      <div class="xop-toolbar xop-toolbar--inside">
        <div class="xop-tabs">${RANGE_TABS.map(([k, l]) => `<button type="button" class="xop-tab ${S.range === k ? 'is-on' : ''}" data-action="post-range" data-range="${k}">${l}</button>`).join('')}</div>
        <form class="xop-searchline" data-form="post-search"><input id="xopPostQ" type="search" value="${esc(S.q || '')}" placeholder="搜索作品标题" aria-label="搜索作品标题"/><button type="submit" class="wb-btn wb-btn--ghost wb-btn--sm">${icon('search')} 搜索</button></form>
      </div>
      <div class="xop-table-wrap"><table class="xop-table xop-table--posts">
        <thead><tr><th>封面</th><th>所属账号</th><th>作品标题</th><th>原文链接</th>${head}<th>工作台制作记录</th></tr></thead>
        <tbody>${rows || `<tr><td class="xop-empty" colspan="12">${S.range === 'all' && !S.q ? '还没有已发布作品数据' : '没有符合筛选条件的已发布作品'}</td></tr>`}</tbody>
      </table></div>
      <div class="xop-footnote">统计来自 ${esc(sum.source_label || '未接入')}${sum.data_as_of ? ' · ' + esc(fmtWhen(sum.data_as_of)) : ''}。浏览量 MCP 未提供，所以显示“暂无数据”。</div>
    </div>
  </div>`;
}

function paint() {
  if (!alive || !HOST || !S || S._dead) return;
  HOST.innerHTML = S.kind === 'detail' ? renderDetail() : renderGlobal();
}

async function loadGlobal() {
  const st = S;
  const [d, info] = await Promise.all([api(`${OPS}/dashboard?period=${encodeURIComponent(S.period)}`), api(`${OPS}/trends/state`)]);
  if (!alive || S !== st || st._dead || S.kind !== 'global') return;
  S.data = d; S.info = info; S.job = info.job || d.job || S.job || null;
  paint();
  if (S.job && S.job.status === 'running') pollJob(S, async () => { S.job = null; await loadGlobal(); }, () => { paint(); });
}

async function loadDetail() {
  const st = S;
  const qs = new URLSearchParams({ period: S.range, q: S.q, sort: S.sort, direction: S.direction });
  const d = await api(`${OPS}/dashboard/${encodeURIComponent(S.accountId)}?${qs.toString()}`);
  if (!alive || S !== st || st._dead || S.kind !== 'detail') return;
  S.data = d; S.account = d.account; S.job = d.job || S.job;
  paint();
  if (S.job && S.job.status === 'running') pollJob(S, async () => { S.job = null; await loadDetail(); }, () => paint());
}

function replaceQuery(obj) {
  const h = '#/xhs/dashboard?' + new URLSearchParams(obj).toString();
  history.replaceState(null, '', h);
}

async function startRefresh(url, after) {
  try {
    const r = await api(url, { method: 'POST', timeout: 30000 });
    S.job = r.job || { status: 'running', message: '正在刷新…' };
    paint();
    pollJob(S, async () => { S.job = null; await after(); showToast('数据已刷新', 'ok'); });
  } catch (e) {
    showToast(errorDetail(e, '刷新启动失败'), 'error', 5000);
  }
}

async function onClick(e) {
  if (!S) return;
  const el = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!el) return;
  const act = el.dataset.action;
  try {
    if (act === 'dash-period') {
      S.period = el.dataset.period || 'cumulative'; paint(); await loadGlobal(); return;
    }
    if (act === 'dash-sort') {
      const k = el.dataset.key;
      if (S.sortKey === k) S.sortDir *= -1; else { S.sortKey = k; S.sortDir = -1; }
      paint(); return;
    }
    if (act === 'dash-refresh') { await startRefresh(`${OPS}/dashboard/refresh`, loadGlobal); return; }
    if (act === 'dash-source') {
      location.hash = '#/xhs/dashboard?account=' + encodeURIComponent(el.dataset.account || '');
      return;
    }
    if (act === 'post-range') {
      S.range = el.dataset.range || 'all'; replaceQuery({ account: S.accountId, range: S.range }); paint(); await loadDetail(); return;
    }
    if (act === 'post-sort') {
      const k = el.dataset.key || 'published_at';
      if (S.sort === k) S.direction = S.direction === 'asc' ? 'desc' : 'asc'; else { S.sort = k; S.direction = 'desc'; }
      replaceQuery({ account: S.accountId, range: S.range, sort: S.sort, direction: S.direction }); paint(); await loadDetail(); return;
    }
    if (act === 'acct-refresh') { await startRefresh(`${OPS}/dashboard/${encodeURIComponent(S.accountId)}/refresh`, loadDetail); return; }
  } catch (err) {
    showToast(errorDetail(err, '操作失败'), 'error', 5000);
  }
}

async function onSubmit(e) {
  if (!e.target || e.target.dataset.form !== 'post-search') return;
  e.preventDefault();
  if (!S || S.kind !== 'detail') return;
  S.q = (document.getElementById('xopPostQ') || {}).value || '';
  replaceQuery({ account: S.accountId, range: S.range, q: S.q, sort: S.sort, direction: S.direction });
  await loadDetail();
}

export async function renderXhsDashboard(host, ctx) {
  HOST = host; ensureOpsCss(); alive = true;
  S = { alive: true, _dead: false, kind: 'global', accountId: '', period: 'cumulative', range: 'all', q: '', sort: 'published_at', direction: 'desc', sortKey: '', sortDir: -1, data: null, info: null, job: null, jobTimer: 0, account: null };
  S.setJob = (job) => { if (S && !S._dead) { S.job = job; paint(); } };
  const iAm = S;
  host.onclick = onClick; host.onsubmit = onSubmit;
  onCleanup(() => { alive = false; iAm._dead = true; iAm.alive = false; S = null; clearTimeout(iAm.jobTimer); host.onclick = null; host.onsubmit = null; });
  host.innerHTML = `<div class="wb-card xop-loading"><span class="wb-spinner"></span>正在读取小红书运营数据…</div>`;
  try {
    const aid = String((ctx && ctx.query && ctx.query.get('account')) || '').trim();
    const qp = String((ctx && ctx.query && ctx.query.get('range')) || '').trim();
    if (aid) {
      S.kind = 'detail'; S.accountId = aid;
      if (RANGE_TABS.some(([k]) => k === qp)) S.range = qp;
      S.q = String((ctx && ctx.query && ctx.query.get('q')) || '');
      S.sort = String((ctx && ctx.query && ctx.query.get('sort')) || 'published_at');
      S.direction = (ctx && ctx.query && ctx.query.get('direction')) === 'asc' ? 'asc' : 'desc';
      await loadDetail();
    } else {
      await loadGlobal();
    }
  } catch (e) {
    if (!alive) return;
    host.innerHTML = `<div class="wb-card xop-loading"><strong>数据看板加载失败</strong><p>${esc(errorDetail(e))}</p><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" onclick="location.reload()">重新加载</button></div>`;
  }
  return async () => { if (S) { if (S.kind === 'detail') await loadDetail(); else await loadGlobal(); } };
}
