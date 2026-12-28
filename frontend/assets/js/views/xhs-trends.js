/* 小红书运营 · 热点中心 + AI 选题。真实 MCP 搜索样本，明确标注样本范围。 */
import { esc, icon, api, errorDetail, showToast, onCleanup } from '../core.js';
import { OPS, XHSS, ensureOpsCss, num, fmtWhen, initial, pollJob, roleTag, sourceBadge, jobLine } from './xhs-ops-shared.js';

let HOST = null;
let S = null;
let alive = true;
const NOTE_SORTS = [['total', '总互动'], ['likes', '点赞'], ['collections', '收藏'], ['comments', '评论'], ['shares', '分享']];
const TREND_TABS = [['notes', '热门笔记榜'], ['authors', '热门博主榜'], ['topics', '热点话题与事件榜']];
const KIND_LABEL = { note: '热门笔记', topic: '热点话题', benchmark: '对标博主的代表作品', manual: '我的想法', idea: 'AI 候选' };

function metricText(m) {
  if (!m) return '';
  const bits = [];
  if (m.likes != null) bits.push('赞 ' + num(m.likes));
  if (m.collections != null) bits.push('藏 ' + num(m.collections));
  if (m.comments != null) bits.push('评 ' + num(m.comments));
  if (m.total != null) bits.push('总互动 ' + num(m.total));
  return bits.join(' · ');
}

function hasSource(kind, ref) {
  return (S.creative?.sources || []).some((x) => x.kind === kind && (x.ref_id === ref || x.note_id === ref));
}

function srcButton(kind, ref, label = '加入选题') {
  return `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm xop-mini-add" data-action="add-source" data-kind="${kind}" data-ref="${esc(ref)}">${icon('plus')} ${hasSource(kind, ref) ? '已加入' : label}</button>`;
}

function noteCover(n) {
  return n.cover_url ? `<img class="xop-thumb xop-thumb--sm" src="${esc(n.cover_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : `<span class="xop-thumb xop-thumb--sm xop-thumb--empty">${esc(initial(n.title))}</span>`;
}

function linkedTitle(title, url) {
  return url ? `<a class="xop-title-link" href="${esc(url)}" target="_blank" rel="noreferrer">${esc(title || '（无标题）')} ↗</a>` : esc(title || '（无标题）');
}

function renderNotes(t) {
  const sort = S.noteSort || 'total';
  const val = (v) => (typeof v === 'number' ? v : -1);
  const notes = [...(t.notes || [])].sort((a, b) => val(b[sort]) - val(a[sort]));
  return `<div class="xop-table-wrap"><table class="xop-table xop-table--hot">
    <thead><tr><th>排名</th><th>封面</th><th>标题 / 作者</th><th>发布时间</th><th class="xop-num">点赞</th><th class="xop-num">收藏</th><th class="xop-num">评论</th><th class="xop-num">分享</th><th>原文</th><th>选题</th></tr></thead>
    <tbody>${notes.map((n) => `<tr><td class="xop-rank">${n.rank}</td><td>${noteCover(n)}</td>
      <td class="xop-title-cell"><strong>${linkedTitle(n.title, n.url)}</strong><small>${esc(n.author || '')}${n.source_keywords?.length ? ' · 关键词：' + esc(n.source_keywords.join(' / ')) : ''}</small></td>
      <td class="xop-time">${n.published_at ? esc(fmtWhen(n.published_at)) : '<span class="xop-muted">未采集</span>'}</td>
      <td class="xop-num">${num(n.likes)}</td><td class="xop-num">${num(n.collections)}</td><td class="xop-num">${num(n.comments)}</td><td class="xop-num">${num(n.shares)}</td>
      <td>${n.url ? `<a class="xop-link" href="${esc(n.url)}" target="_blank" rel="noreferrer">原文 ↗</a>` : '—'}</td>
      <td>${srcButton('note', n.note_id)}</td></tr>`).join('') || '<tr><td class="xop-empty" colspan="10">这个时间窗暂无样本</td></tr>'}</tbody></table></div>`;
}

function renderAuthors(t) {
  const benchIds = new Set((t.benchmarks || []).map((b) => b.author_id));
  const rows = (t.authors || []).map((a) => `<tr>
    <td class="xop-rank">${a.rank}</td>
    <td><div class="xop-author"><span class="xop-acct-avatar">${a.avatar ? `<img src="${esc(a.avatar)}" alt="" referrerpolicy="no-referrer" />` : esc(initial(a.nickname))}</span><div><a class="xop-title-link" href="${esc(a.profile_url)}" target="_blank" rel="noreferrer">${esc(a.nickname || a.author_id)} ↗</a><small>${esc(a.author_id || '')}</small></div></div></td>
    <td class="xop-num">${a.followers == null ? '<span class="xop-muted">暂无数据</span>' : num(a.followers)}</td>
    <td class="xop-num">${num(a.sample_count)}</td><td class="xop-num">${num(a.avg_engagement)}</td><td class="xop-num">${num(a.avg_likes)}</td>
    <td class="xop-title-cell">${(a.high_notes || []).slice(0, 3).map((n) => `<span class="xop-mini-work">${linkedTitle(n.title, n.url)} <em>${num(n.total)}</em></span>`).join('') || '—'}</td>
    <td class="xop-title-cell">${a.representative ? `${linkedTitle(a.representative.title, a.representative.url)} ${srcButton('benchmark', a.representative.note_id, '代表作品加入选题')}` : '—'}</td>
    <td>${benchIds.has(a.author_id) ? `<span class="xop-badge xop-badge--ok">已在对标列表</span> <button type="button" class="xop-textbtn" data-action="del-bench" data-author-id="${esc(a.author_id)}">移除</button>` : `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="add-bench" data-author-id="${esc(a.author_id)}">${icon('plus')} 加入对标列表</button>`}</td>
  </tr>`).join('');
  return `<div class="xop-table-wrap"><table class="xop-table xop-table--authors"><thead><tr><th>排名</th><th>博主</th><th class="xop-num">粉丝数</th><th class="xop-num">样本作品</th><th class="xop-num">平均互动</th><th class="xop-num">平均点赞</th><th>近期高互动作品</th><th>代表作品</th><th>对标</th></tr></thead>
    <tbody>${rows || '<tr><td class="xop-empty" colspan="9">这个时间窗暂无博主样本</td></tr>'}</tbody></table></div>
    <div class="xop-footnote">样本博主榜按样本内「平均总互动」排序；粉丝数目前未调用用户主页补齐（暂无数据），不代表博主实际影响力。仅用于发现对标账号，不等同官方榜单。</div>`;
}

function renderTopics(t) {
  return `<div class="xop-table-wrap"><table class="xop-table xop-table--topics"><thead><tr><th>排名</th><th>热点话题 / 事件</th><th class="xop-num">相关笔记数</th><th>互动数据</th><th>代表性笔记</th><th>AI 简短解读</th><th>适合本账号的切入点</th><th>选题</th></tr></thead>
    <tbody>${(t.topics || []).map((x) => `<tr><td class="xop-rank">${x.rank}</td>
      <td><strong>${esc(x.keyword)}</strong><small class="xop-block-muted">来自账号关键词的实时搜索样本</small></td>
      <td class="xop-num">${num(x.note_count)}</td>
      <td><span class="xop-metrics">赞 ${num(x.likes)} · 藏 ${num(x.collections)} · 评 ${num(x.comments)} · 总互动 ${num(x.total_engagement)}</span></td>
      <td class="xop-title-cell">${x.representative ? linkedTitle(x.representative.title, x.representative.url) : '<span class="xop-muted">暂无</span>'}</td>
      <td class="xop-insight">${esc(x.insight || '')} ${sourceBadge(x.insight_engine === 'deepseek' ? 'deepseek' : 'rule')}</td>
      <td class="xop-insight">${esc(x.angle || '')}</td>
      <td>${srcButton('topic', 'keyword:' + x.keyword, '加入选题')}</td></tr>`).join('') || '<tr><td class="xop-empty" colspan="8">暂无话题样本</td></tr>'}</tbody></table></div>
    <div class="xop-footnote">话题来自账号关键词的搜索样本聚合，不是小红书官方热点榜。AI 解读只基于样本数据；若模型不可用会用规则文案兜底并标注。</div>`;
}

function ideaModels(i) {
  const m = i.models || {};
  return (m.left && m.left.name ? m.left.name : '待补') + ' vs ' + (m.right && m.right.name ? m.right.name : '待补');
}

function renderIdeas() {
  const ideas = S.creative?.ideas || [];
  const acc = (S.accounts || []).find((a) => a.id === S.accountId) || {};
  const modelOpts = S.creative?.model_options || [];
  const selectedId = S.creative?.selected_idea_id || '';
  const creatorWf = ['official_video', 'student_handbook', 'mom_family', 'story_cards'];
  const canCreate = acc.workflow === 'phone_compare' || creatorWf.includes(acc.workflow);
  const cards = ideas.map((i, idx) => {
    const isSel = selectedId === i.id;
    const src = (i.source_refs || []).slice(0, 3).map((r) => `<span class="xop-ref">${esc(KIND_LABEL[r.kind] || r.kind || '参考')}：${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noreferrer">${esc(r.title || '原文')}</a>` : esc(r.title || '来源')}</span>`).join('');
    const ml = i.models?.left?.model_id || '', mr = i.models?.right?.model_id || '';
    const modelSelect = acc.workflow === 'phone_compare' ? `<div class="xop-model-edit"><label>推荐主型号<select data-idea-id="${esc(i.id)}" data-idea-field="model_left_id">${modelOpts.map((m) => `<option value="${esc(m.model_id)}" ${m.model_id === ml ? 'selected' : ''}>${esc(m.name)}（图库 ${esc(m.model_id)}）</option>`).join('')}</select></label><label>推荐对比型号<select data-idea-id="${esc(i.id)}" data-idea-field="model_right_id">${modelOpts.map((m) => `<option value="${esc(m.model_id)}" ${m.model_id === mr ? 'selected' : ''}>${esc(m.name)}（图库 ${esc(m.model_id)}）</option>`).join('')}</select></label></div>` : '';
    return `<article class="xop-idea" data-idea-id="${esc(i.id)}">
      <div class="xop-idea-top"><strong>候选 ${idx + 1} ${isSel ? '<span class="xop-badge xop-badge--ok">已选用</span>' : ''}</strong><span>${esc(i.format || '')} ${sourceBadge(i.engine === 'deepseek' ? 'deepseek' : 'rule')}</span></div>
      <label class="xop-field"><span>建议标题（≤20字）</span><input type="text" maxlength="20" data-idea-field="title" value="${esc(i.title || '')}" /></label>
      <label class="xop-field"><span>创作角度</span><textarea rows="2" data-idea-field="angle">${esc(i.angle || '')}</textarea></label>
      <details class="xop-details"><summary>看推荐理由 / 内容概要，并可编辑</summary>
        <label class="xop-field"><span>推荐理由</span><textarea rows="2" data-idea-field="reason">${esc(i.reason || '')}</textarea></label>
        <label class="xop-field"><span>内容概要</span><textarea rows="3" data-idea-field="outline">${esc(i.outline || '')}</textarea></label>
      </details>
      <div class="xop-idea-meta"><span>建议机型：<b>${esc(ideaModels(i))}</b></span><span>${src || '<span class="xop-muted">综合参考</span>'}</span></div>
      ${modelSelect}
      <div class="xop-idea-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="save-idea">${icon('check')} 保存修改</button>
        <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="select-idea">${isSel ? '已选用' : '选用此选题'}</button>
        <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="to-workflow" ${canCreate ? '' : 'disabled'}>${icon('spark')} ${acc.workflow === 'phone_compare' ? '带入制作工作流' : (canCreate ? '带入专属工作室' : '专属工作流待接入')}</button>
      </div>
    </article>`;
  }).join('');
  return `<section class="xop-card xop-ideas" id="xopIdeas"><div class="xop-card-head"><div><h3>AI 候选选题 <span class="xop-count-inline">${ideas.length}</span></h3><small>由 DeepSeek 结合当前账号定位和已选参考生成；编辑后点「保存修改」；选定后可带入制作。${acc.workflow === 'phone_compare' ? '参数对比号会推荐图库真实机型，允许人工修改。' : '带入后先进入对应账号的专属工作室「选题确认」草稿，确认后才开始调用模型。'}</small></div></div>
    <div class="xop-idea-grid">${cards || '<div class="xop-empty">还没有候选选题。在右侧「选题篮」里加入笔记/话题/博主作品，或写一句想法，然后点「AI 生成选题」。</div>'}</div></section>`;
}

function renderSourceList() {
  const srcs = S.creative?.sources || [];
  return srcs.length ? srcs.map((s) => `<div class="xop-tray-item"><div><span class="xop-ref-kind">${esc(KIND_LABEL[s.kind] || s.kind)}</span><strong>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noreferrer">${esc(s.title || '未命名参考')}</a>` : esc(s.title || '未命名参考')}</strong><small>${esc(s.author || '')} ${s.metrics ? metricText(s.metrics) : ''}</small>${s.excerpt ? `<p>${esc(s.excerpt.slice(0, 100))}</p>` : ''}</div><button type="button" class="xop-icon-btn" data-action="del-source" data-source-id="${esc(s.id)}" aria-label="移出选题篮">${icon('x')}</button></div>`).join('') : '<div class="xop-empty xop-empty--sm">选题篮是空的。点榜单里的「加入选题」把参考放进来。</div>';
}

function renderTrendsBody(t) {
  if (!t) {
    return `<div class="xop-empty xop-empty--big xop-trend-loading"><span class="wb-spinner"></span><strong>正在加载这个赛道…</strong><p>正在读取该账号的关键词榜单、对标博主和选题篮。</p></div>`;
  }
  if (t.empty) {
    return `<div class="xop-empty xop-empty--big"><strong>这个赛道还没有热榜样本</strong><p>${esc(t.message || '点「刷新本赛道」开始只读采集。')}</p><button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-action="trend-refresh">${icon('refresh')} 刷新本赛道</button></div>`;
  }
  if (S.tab === 'authors') return renderAuthors(t);
  if (S.tab === 'topics') return renderTopics(t);
  return renderNotes(t);
}

function render() {
  if (!alive || !S || S._dead || !HOST) return;
  const acc = (S.accounts || []).find((a) => a.id === S.accountId) || {};
  const t = S.trend || {};
  const loadingTrend = !S.trend;
  const sample = t.sample || {};
  const kwText = S.kwDraft != null ? S.kwDraft : (S.keywordsDraft || (acc.keywords || []).join('、'));
  const sortOps = NOTE_SORTS.map(([k, l]) => `<option value="${k}" ${S.noteSort === k ? 'selected' : ''}>${l}</option>`).join('');
  const tabHtml = TREND_TABS.map(([k, l]) => `<button type="button" class="xop-tab ${S.tab === k ? 'is-on' : ''}" data-action="trend-tab" data-tab="${k}">${l}</button>`).join('');
  HOST.innerHTML = `<div class="xop">
    <div class="xop-headline"><div><div class="xop-eyebrow">${icon('topics', 'wb-ico--sm')} 小红书运营 · 热点与选题</div>
      <h2>热点中心</h2><p>五个账号各走自己的赛道关键词。榜单是「关键词 + 时间窗」的站内搜索样本，明确标注采样范围和更新时间，不是小红书官方全站榜。</p></div>
      <div class="xop-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="trend-refresh" ${S.busy ? 'disabled' : ''}>${icon('refresh')} 刷新本赛道</button></div></div>
    <div class="xop-account-switch">${(S.accounts || []).map((a) => `<button type="button" class="xop-acct-tab ${a.id === S.accountId ? 'is-on' : ''}" data-action="trend-account" data-id="${esc(a.id)}"><span class="xop-acct-avatar">${a.profile?.avatar ? `<img src="${esc(a.profile.avatar)}" alt="" />` : esc(initial(a.name))}</span><strong>${esc(a.name)}</strong>${roleTag(a)}</button>`).join('')}</div>
    <div class="xop-meta-strip"><span>账号：<b>${esc(acc.name || '')}</b></span>${loadingTrend ? '<span>正在读取该账号的赛道数据…</span>' : `<span>样本更新时间 <b>${esc(t.updated_at ? fmtWhen(t.updated_at) : '未采集')}</b></span><span>近${S.window === '24h' ? '24小时' : '7天'}样本 <b>${esc(String(sample.note_count ?? 0))}</b> 条 · 查询 <b>${esc(String(sample.query_count ?? (t.sample?.queries || []).length ?? 0))}</b> 次 · 详情补齐 <b>${esc(String(sample.detail_fetched ?? 0))}</b></span>`}</div>
    <div class="xop-toolbar xop-toolbar--between"><div class="xop-tabs">${['24h', '7d'].map((w) => `<button type="button" class="xop-tab ${S.window === w ? 'is-on' : ''}" data-action="trend-window" data-window="${w}">${w === '24h' ? '近24小时' : '近7天'}</button>`).join('')}</div>
      <span class="xop-explainer">来源：${esc(t.source || '小红书站内搜索 · 关键词样本，非官方全站榜')}</span></div>
    <div id="xopJobSlot">${jobLine(S.job)}</div>
    <details class="xop-card xop-kw-edit" ${S.kwOpen ? 'open' : ''}><summary>赛道关键词（当前 ${esc(String(acc.keywords?.length || 0))} 个） · 点击编辑</summary>
      <p class="xop-muted">关键词来自账号配置；可以自行增加、删除、修改。保存后点右上角「刷新本赛道」，系统按新关键词重新做只读搜索采样。</p>
      <textarea id="xopKwText" rows="2" placeholder="逗号或换行分隔">${esc(kwText)}</textarea>
      <div class="xop-inline-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-action="save-keywords">保存关键词</button><span class="xop-muted">一个关键词一行或逗号分隔</span></div></details>
    <div class="xop-trends-layout">
      <section class="xop-card xop-trends-main">
        <div class="xop-main-tabs">${tabHtml}
          ${S.tab === 'notes' ? `<label class="xop-sortline">按真实指标排序<select id="xopNoteSort">${sortOps}</select></label>` : ''}</div>
        ${renderTrendsBody(S.trend)}
      </section>
      <aside class="xop-card xop-tray"><div class="xop-tray-head"><h3>选题篮 <span class="xop-count-inline">${esc(String((S.creative?.sources || []).length))}</span></h3><button type="button" class="xop-textbtn" data-action="clear-tray" ${(S.creative?.sources || []).length ? '' : 'disabled'}>清空</button></div>
        <div class="xop-tray-list">${renderSourceList()}</div>
        <label class="xop-field"><span>手动输入我的想法</span><textarea id="xopManual" rows="3" placeholder="例如：想做一期『学生党两千元拍照手机怎么选』，帮我想几个不硬广的角度">${esc(S.manual || '')}</textarea></label>
        <button type="button" class="wb-btn wb-btn--primary wb-btn--sm xop-wide" data-action="generate-ideas" ${S.busy === 'ideas' ? 'disabled' : ''}>${S.busy === 'ideas' ? '<span class="wb-mini-spin"></span> 正在生成候选…' : icon('spark') + ' AI 生成 3–5 个选题'}</button>
        <p class="xop-muted">生成时会使用选题篮里的所有参考和账号定位；AI 只提炼角度，不照搬原文，也不会编数字。生成约需 10–40 秒。</p>
      </aside>
    </div>
    ${renderIdeas()}
  </div>`;
}

async function loadCreative() {
  const aid = S.accountId;
  const r = await api(`${OPS}/creative?account_id=${encodeURIComponent(aid)}`);
  if (!alive || !S || S._dead || S.accountId !== aid) return;
  S.creative = r;
  S.keywordsDraft = null;
  S.kwDraft = null;
}

async function loadTrend() {
  const st = S, aid = S.accountId, win = S.window;
  const r = await api(`${OPS}/trends?account_id=${encodeURIComponent(aid)}&window=${encodeURIComponent(win)}`);
  if (!alive || S !== st || st._dead || S.accountId !== aid || S.window !== win) return;
  S.trend = r;
  if (!r.empty) S.keywordsDraft = null;
  paint();
  if (r.job && r.job.status === 'running') { S.job = r.job; paint(); pollJob(S, async () => { S.job = null; await loadAll(); }, () => paint()); }
}

async function loadAll() {
  const st = S;
  try { await Promise.all([loadTrend(), loadCreative()]); if (alive && S === st) paint(); }
  catch (e) { if (alive && S === st) showToast(errorDetail(e, '热点数据读取失败'), 'error', 5000); }
}

function paint() { render(); }

async function addSourceByRef(kind, ref) {
  const t = S.trend || {};
  let body = { account_id: S.accountId, kind, ref_id: ref };
  if (kind === 'note' || kind === 'benchmark') {
    let n = null;
    if (kind === 'note') n = (t.notes || []).find((x) => x.note_id === ref);
    if (!n) {
      for (const a of t.authors || []) {
        if (a.representative && a.representative.note_id === ref) { n = { ...a.representative, author: a.nickname, author_id: a.author_id, avatar: a.avatar }; break; }
        const hn = (a.high_notes || []).find((x) => x.note_id === ref);
        if (hn) { n = { ...hn, author: a.nickname, author_id: a.author_id, avatar: a.avatar }; break; }
      }
    }
    if (!n) { showToast('这条参考已不在当前榜单，请刷新后再试', 'info'); return; }
    body = { ...body, note_id: n.note_id, title: n.title || '', author: n.author || '', author_id: n.author_id || '', url: n.url || '', cover_url: n.cover_url || '', published_at: n.published_at || '', metrics: { likes: n.likes, collections: n.collections, comments: n.comments, shares: n.shares, total: n.total } };
  } else if (kind === 'topic') {
    const kw = ref.replace(/^keyword:/, '');
    const row = (t.topics || []).find((x) => x.keyword === kw);
    body = { ...body, keyword: kw, title: '热点话题：' + kw, url: row?.representative?.url || '', cover_url: row?.representative?.cover_url || '', excerpt: (row?.insight || '') };
  }
  await api(`${OPS}/creative/sources`, { method: 'POST', body });
  await loadCreative(); paint();
}

async function addBenchmark(authorId) {
  await api(`${OPS}/trends/benchmarks`, { method: 'POST', body: { account_id: S.accountId, author_id: authorId, window: S.window }, timeout: 60000 });
  await loadTrend(); showToast('已加入对标列表', 'ok');
}

async function delBenchmark(authorId) {
  await api(`${OPS}/trends/benchmarks/${encodeURIComponent(authorId)}?account_id=${encodeURIComponent(S.accountId)}`, { method: 'DELETE' });
  await loadTrend(); showToast('已移出对标列表', 'ok');
}

async function saveIdea(ideaId, btn) {
  const card = btn.closest('.xop-idea');
  const val = (k) => { const el = card.querySelector(`[data-idea-field="${k}"]`); return el ? el.value : null; };
  const payload = { title: val('title') || '', angle: val('angle') || '', reason: val('reason') || '', outline: val('outline') || '' };
  if (S.accounts.find((a) => a.id === S.accountId)?.workflow === 'phone_compare') {
    payload.model_left_id = val('model_left_id') || undefined;
    payload.model_right_id = val('model_right_id') || undefined;
  }
  await api(`${OPS}/creative/ideas/${encodeURIComponent(ideaId)}`, { method: 'PATCH', body: payload });
  await loadCreative(); paint(); showToast('候选选题已保存', 'ok');
}

async function generateIdeas() {
  if (S.busy) return;
  S.busy = 'ideas'; paint();
  try {
    const ids = (S.creative?.sources || []).map((s) => s.id);
    const body = { account_id: S.accountId, source_ids: ids, manual_text: S.manual || '' };
    const r = await api(`${OPS}/creative/generate`, { method: 'POST', body, timeout: 240000 });
    S.manual = '';
    await loadCreative(); await loadTrend();
    showToast(`已生成 ${r.ideas?.length || 0} 个候选选题`, 'ok', 4000);
  } catch (e) { showToast(errorDetail(e, 'AI 选题生成失败'), 'error', 6000); }
  finally { if (S && !S._dead) { S.busy = ''; paint(); } }
}

async function trendRefresh() {
  if (S.busy) return;
  S.busy = 'refresh'; S.job = { status: 'running', message: '正在启动只读采集…' }; paint();
  try {
    const r = await api(`${OPS}/trends/refresh`, { method: 'POST', body: { account_id: S.accountId }, timeout: 30000 });
    S.job = r.job || S.job; paint();
    pollJob(S, async () => { S.job = null; S.busy = ''; await loadAll(); showToast('赛道热点已刷新', 'ok'); }, (job) => { S.job = null; S.busy = ''; paint(); showToast('热点刷新失败：' + (job.error || job.message || ''), 'error', 6000); });
  } catch (e) { S.busy = ''; showToast(errorDetail(e, '刷新启动失败'), 'error', 5000); paint(); }
}

async function onClick(e) {
  if (!S) return;
  const el = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!el) return;
  const act = el.dataset.action;
  try {
    if (act === 'trend-tab') { S.tab = el.dataset.tab || 'notes'; paint(); return; }
    if (act === 'trend-window') { S.window = el.dataset.window || '7d'; S.trend = null; history.replaceState(null, '', '#/xhs/trends?account=' + encodeURIComponent(S.accountId) + '&window=' + S.window); paint(); await loadTrend(); return; }
    if (act === 'trend-account') {
      const id = el.dataset.id || ''; if (!id || id === S.accountId) return;
      S.accountId = id; S.trend = null; S.creative = null; S.job = null; S.busy = ''; S.noteSort = 'total'; S.manual = ''; S.kwDraft = null;
      history.replaceState(null, '', '#/xhs/trends?account=' + encodeURIComponent(id));
      paint(); await loadAll(); return;
    }
    if (act === 'save-keywords') {
      const kws = String((document.getElementById('xopKwText') || {}).value || '').split(/[,\n，;；]+/).map((x) => x.trim()).filter(Boolean);
      if (!kws.length) { showToast('至少保留 1 个关键词', 'info'); return; }
      await api(`${XHSS}/accounts/${encodeURIComponent(S.accountId)}`, { method: 'PUT', body: { keywords: kws } });
      await loadAccounts();
      await loadTrend(); showToast('关键词已保存；请点「刷新本赛道」按新关键词采样', 'ok', 4000); return;
    }
    if (act === 'add-source') { await addSourceByRef(el.dataset.kind || '', el.dataset.ref || ''); return; }
    if (act === 'del-source') {
      await api(`${OPS}/creative/sources/${encodeURIComponent(el.dataset.sourceId || '')}?account_id=${encodeURIComponent(S.accountId)}`, { method: 'DELETE' });
      await loadCreative(); paint(); return;
    }
    if (act === 'clear-tray') {
      const srcs = S.creative?.sources || [];
      for (const s of srcs) await api(`${OPS}/creative/sources/${encodeURIComponent(s.id)}?account_id=${encodeURIComponent(S.accountId)}`, { method: 'DELETE' });
      await loadCreative(); paint(); return;
    }
    if (act === 'generate-ideas') { await generateIdeas(); return; }
    if (act === 'trend-refresh') { await trendRefresh(); return; }
    if (act === 'add-bench') { await addBenchmark(el.dataset.authorId || ''); return; }
    if (act === 'del-bench') { await delBenchmark(el.dataset.authorId || ''); return; }
    if (act === 'save-idea') { await saveIdea(el.closest('.xop-idea').dataset.ideaId || '', el); return; }
    if (act === 'select-idea') {
      const id = el.closest('.xop-idea').dataset.ideaId || '';
      await api(`${OPS}/creative/ideas/${encodeURIComponent(id)}/select`, { method: 'POST' }); await loadCreative(); paint(); showToast('已选用这个选题', 'ok'); return;
    }
    if (act === 'to-workflow') {
      const id = el.closest('.xop-idea').dataset.ideaId || '';
      const r = await api(`${OPS}/creative/ideas/${encodeURIComponent(id)}/to-workflow`, { method: 'POST', timeout: 60000 });
      if (r.route) location.hash = r.route;
      else if (r.work_id) location.hash = '#/xhs/platform?work=' + encodeURIComponent(r.work_id);
      return;
    }
  } catch (err) { showToast(errorDetail(err, '操作失败'), 'error', 6000); }
}

async function onChange(e) {
  if (!S) return;
  const t = e.target;
  if (t && t.id === 'xopNoteSort') { S.noteSort = t.value || 'total'; paint(); return; }
}

function onInput(e) {
  if (!S) return;
  const t = e.target;
  if (t && t.id === 'xopManual') S.manual = t.value;
  if (t && t.id === 'xopKwText') { S.kwDraft = t.value; S.kwOpen = true; }
}

export async function renderXhsTrends(host, ctx) {
  HOST = host; ensureOpsCss(); alive = true;
  S = { alive: true, _dead: false, accounts: [], business: [], accountId: '', window: '7d', tab: 'notes', noteSort: 'total', trend: null, creative: null, job: null, jobTimer: 0, manual: '', busy: '', kwDraft: null, keywordsDraft: null, kwOpen: false };
  S.setJob = (job) => { if (S && !S._dead) { S.job = job; const slot = document.getElementById('xopJobSlot'); if (slot) slot.innerHTML = jobLine(job); } };
  const iAm = S;
  host.onclick = onClick; host.onchange = onChange; host.oninput = onInput;
  onCleanup(() => { alive = false; iAm._dead = true; iAm.alive = false; clearTimeout(iAm.jobTimer); S = null; host.onclick = null; host.onchange = null; host.oninput = null; });
  host.innerHTML = `<div class="wb-card xop-loading"><span class="wb-spinner"></span>正在读取账号与热点…</div>`;
  try {
    const r = await api(`${XHSS}/accounts`);
    if (!alive || S !== iAm || S._dead) return;
    S.accounts = r.business || []; S.business = S.accounts;
    const wanted = String((ctx && ctx.query && ctx.query.get('account')) || '').trim();
    S.accountId = S.accounts.some((a) => a.id === wanted) ? wanted : (S.accounts.some((a) => a.id === 'apai') ? 'apai' : (S.accounts[0]?.id || ''));
    const qw = String((ctx && ctx.query && ctx.query.get('window')) || '');
    if (qw === '24h' || qw === '7d') S.window = qw;
    const qt = String((ctx && ctx.query && ctx.query.get('tab')) || '');
    if (['notes', 'authors', 'topics'].includes(qt)) S.tab = qt;
    if (!S.accountId) { host.innerHTML = `<div class="wb-card xop-empty">没有业务账号，请先到账号管理。</div>`; return; }
    await loadAll();
    if (S.trend?.job && S.trend.job.status === 'running') { S.job = S.trend.job; paint(); pollJob(S, async () => { S.job = null; await loadAll(); }); }
  } catch (e) {
    if (!alive || S !== iAm) return;
    host.innerHTML = `<div class="wb-card xop-loading"><strong>热点中心加载失败</strong><p>${esc(errorDetail(e))}</p></div>`;
  }
  return async () => { if (S && !S._dead) await loadAll(); };
}
