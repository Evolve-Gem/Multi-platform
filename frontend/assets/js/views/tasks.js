/* 公共资源 · 任务记录：全部平台任务、筛选与来源口径（费用展示由 core.js 的 SHOW_COST 开关控制，当前关闭） */
import {
  esc, icon, api, errorBlock, errorDetail, emptyBlock, showToast,
  fmtDateTime, fmtCny, platformBadge, statusBadge, reviewBadge, openVideoModal, onCleanup, SHOW_COST,
} from '../core.js';

const PLATFORMS = [
  { value: 'all', label: '全部平台' }, { value: 'xhs', label: '小红书' },
  { value: 'bili', label: 'B站' }, { value: 'gallery', label: '图库' },
];
const STATUSES = [
  { value: 'all', label: '全部状态' }, { value: 'completed', label: '已完成' },
  { value: 'running', label: '生成中' }, { value: 'queued', label: '排队中' }, { value: 'failed', label: '失败' },
];
const REVIEWS = [
  { value: 'all', label: '全部审核' }, { value: 'pending', label: '待审核' }, { value: 'approved', label: '已通过' },
  { value: 'hold', label: '待定' }, { value: 'rejected', label: '已退回' }, { value: 'none', label: '未记录' },
];
const STATUS_FALLBACK = { completed: '已完成', running: '生成中', queued: '排队中', failed: '失败' };

function readFilters(query) {
  const pick = (v, allowed) => (allowed.includes(v) ? v : 'all');
  const platform = pick(query.get('platform') || 'all', PLATFORMS.map((x) => x.value));
  const status = pick(query.get('status') || 'all', STATUSES.map((x) => x.value));
  const review = pick(query.get('review') || 'all', REVIEWS.map((x) => x.value));
  return { platform, status, review, q: (query.get('q') || '').trim() };
}

function chipGroup(group, options, value, counts) {
  return `<div class="wb-filter-group" data-filter-group="${group}" role="group" aria-label="${group}">
    <span class="wb-filter-label">${{ platform: '平台', status: '状态', review: '审核' }[group]}</span>
    ${options.map((o) => `<button type="button" class="wb-filter-chip${o.value === value ? ' is-active' : ''}" data-filter="${group}" data-value="${esc(o.value)}" aria-pressed="${o.value === value}">${esc(o.label)}${counts && counts[o.value] != null && o.value !== 'all' ? `<span class="n">${esc(counts[o.value])}</span>` : ''}</button>`).join('')}
  </div>`;
}

function filterBarHtml(filters, allItems) {
  const countBy = (getter) => {
    const c = {};
    for (const it of allItems) { const v = getter(it); c[v] = (c[v] || 0) + 1; }
    return c;
  };
  const active = filters.platform !== 'all' || filters.status !== 'all' || filters.review !== 'all' || !!filters.q;
  return `${chipGroup('platform', PLATFORMS, filters.platform, countBy((t) => t.platform))}
    ${chipGroup('status', STATUSES, filters.status, countBy((t) => t.status))}
    ${chipGroup('review', REVIEWS, filters.review, countBy((t) => t.review_status || 'none'))}
    <div class="wb-search">${icon('search')}<input id="wbTaskSearch" type="search" placeholder="搜索标题 / 任务 ID / 来源" autocomplete="off" aria-label="搜索任务" value="${esc(filters.q)}"></div>
    ${active ? `<button type="button" class="wb-filter-reset" data-reset-filters>${icon('x', 'wb-ico--xs')} 重置筛选</button>` : ''}`;
}

function taskRowHtml(t) {
  const title = t.title || t.subtitle || t.id || '未命名任务';
  const href = t.detail_route || '';
  const cover = t.cover_url
    ? `<img src="${esc(t.cover_url)}" alt="" loading="lazy" onerror="this.style.display='none'">`
    : icon(t.platform === 'gallery' ? 'gallery' : t.platform === 'xhs' ? 'spark' : 'film');
  const titleHtml = href
    ? `<a class="wb-task-title" href="${esc(href)}">${esc(title)}</a>`
    : `<button type="button" class="wb-task-title" style="text-align:left" data-play-task="${esc(t.key)}">${esc(title)}</button>`;
  const review = t.review_status && t.review_status !== 'none' ? reviewBadge(t.review_status, t.review_label) : '<span class="wb-badge wb-badge--muted">未记录</span>';
  const playBtn = t.video_url
    ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--icon" data-play-task="${esc(t.key)}" title="播放成片" aria-label="播放成片">${icon('play')}</button>`
    : '';
  const view = href
    ? `<a class="wb-btn wb-btn--soft wb-btn--sm" href="${esc(href)}">查看</a>`
    : (t.video_url ? `<button type="button" class="wb-btn wb-btn--soft wb-btn--sm" data-play-task="${esc(t.key)}">预览</button>` : '<span class="wb-muted">历史只读</span>');
  const costCell = SHOW_COST ? `<td class="wb-num wb-nowrap">${t.cost_cny == null ? '<span class="wb-muted">未记录</span>' : esc(fmtCny(t.cost_cny))}</td>` : '';
  return `<tr>
    <td><div class="wb-recent-cell">
      <span class="wb-thumb wb-thumb--play" data-play-task="${esc(t.key)}" title="播放成片">${cover}${t.video_url ? `<span class="wb-play-glyph">${icon('play')}</span>` : ''}</span>
      <div>${titleHtml}<div class="wb-task-src">${esc(t.subtitle || '')}${t.is_test ? ' · <span class="wb-badge wb-badge--muted" style="height:17px;font-size:9.5px;padding:0 4px">自检</span>' : ''}</div></div>
    </div></td>
    <td>${platformBadge(t.platform, t.platform_label)}</td>
    <td>${statusBadge(t.status, t.status_label || STATUS_FALLBACK[t.status])}</td>
    <td>${review}</td>
    <td class="wb-nowrap wb-muted">${esc(fmtDateTime(t.created_at, { short: true }))}</td>
    ${costCell}
    <td><div class="wb-task-actions">${playBtn}${view}</div></td>
  </tr>`;
}

function kpiStrip(data) {
  const items = data.items || [];
  const total = items.length;
  const completed = items.filter((t) => t.status === 'completed').length;
  const pending = items.filter((t) => t.review_status === 'pending').length;
  const failed = items.filter((t) => t.status === 'failed').length;
  const costs = data.costs || {};
  const recorded = data.kpis && data.kpis.cost_recorded_tasks != null ? data.kpis.cost_recorded_tasks : (costs.items ? costs.items.length : 0);
  return `<div class="wb-tasks-kpis${SHOW_COST ? '' : ' wb-tasks-kpis--three'}">
    <div class="wb-mini-kpi"><span class="wb-mini-kpi-icon">${icon('layers')}</span><div class="wb-mini-kpi-main"><b>${esc(total)}</b><span>任务记录（含各平台 · 含自检任务）</span></div></div>
    <div class="wb-mini-kpi"><span class="wb-mini-kpi-icon">${icon('check')}</span><div class="wb-mini-kpi-main"><b>${esc(completed)}</b><span>已完成 · 失败 ${esc(failed)} 条</span></div></div>
    <div class="wb-mini-kpi"><span class="wb-mini-kpi-icon" style="background:var(--wb-amber-soft);color:var(--wb-amber)">${icon('clock')}</span><div class="wb-mini-kpi-main"><b>${esc(pending)}</b><span>待审核作品（图库历史未记录审核）</span></div></div>
    ${SHOW_COST ? `<div class="wb-mini-kpi"><span class="wb-mini-kpi-icon" style="background:var(--wb-blue-soft);color:var(--wb-blue)">${icon('wallet')}</span><div class="wb-mini-kpi-main"><b>${esc(fmtCny(costs.total_cny))}</b><span>已记录生产费用（估算）· ${esc(recorded)} 个任务账本</span></div></div>` : ''}
  </div>`;
}

function costDetailHtml(data) {
  if (!SHOW_COST) return '';
  const costs = data.costs || {};
  const items = Array.isArray(costs.items) ? costs.items : [];
  const body = items.length
    ? `<div class="wb-table-wrap"><table class="wb-table wb-cost-table">
        <thead><tr><th style="width:74px">平台</th><th>作品与费用口径</th><th style="width:96px">发生时间</th><th style="width:88px">金额（估算）</th></tr></thead>
        <tbody>${items.map((it) => `<tr>
          <td>${platformBadge(it.platform, it.platform_label)}</td>
          <td><div class="wb-cost-row-title">${esc(it.title || '—')}</div><div class="wb-cost-row-note" title="${esc(it.note || '')}">${esc(it.note || '—')}</div></td>
          <td class="wb-nowrap wb-muted">${esc(fmtDateTime(it.created_at, { short: true }))}</td>
          <td class="wb-cost-amount">${esc(fmtCny(it.amount_cny))}</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : emptyBlock({ iconName: 'wallet', title: '暂无费用账本记录', desc: '小红书任务产出后会按 Seed TTS 3.0 字符用量写入估算成本；B站任务账本来自 9999 聚合；图库原视频中心未记录费用。' });
  return `<section class="wb-card">
    <div class="wb-card-head">
      <div><div class="wb-card-title">${icon('wallet')}费用明细 <span class="wb-badge wb-badge--warn">估算口径 · 非对账账单</span></div><div class="wb-card-sub">${esc(costs.note || '按各任务账本合计；公开单价估算，非对账账单。')}</div></div>
      <div style="text-align:right;flex:none"><div class="wb-cost-line-total" style="font-size:24px">${esc(fmtCny(costs.total_cny))}</div><div class="wb-muted" style="font-size:10.5px">${items.length} 笔账本记录</div></div>
    </div>
    ${body}
  </section>`;
}

function sourcesHtml(data) {
  const sources = Array.isArray(data.sources) ? data.sources : [];
  if (!sources.length) return `<section class="wb-card"><div class="wb-card-title">${icon('shield')}来源口径</div><div class="wb-card-sub">暂无来源说明</div></section>`;
  return `<section class="wb-card">
    <div class="wb-card-head"><div><div class="wb-card-title">${icon('shield')}来源口径</div><div class="wb-card-sub">各平台任务数量与状态来自聚合器；\u201c未记录\u201d表示源数据未提供该项，不代表没有。</div></div></div>
    <div class="wb-src-cards">${sources.map((s) => `<div class="wb-src-card">
      <div class="wb-src-card-top"><strong>${esc(s.name || s.key)}</strong>${SHOW_COST ? (s.cost_cny == null ? '<span class="wb-badge wb-badge--muted">未记录费用</span>' : `<span class="wb-badge wb-badge--jade">${esc(fmtCny(s.cost_cny))}（估算）</span>`) : ''}</div>
      <div class="wb-src-card-nums">任务 <b>${esc(s.tasks ?? '—')}</b> · 已完成 <b>${esc(s.completed ?? '—')}</b> · 待审核 <b>${esc(s.pending_review ?? '—')}</b> · 失败 <b>${esc(s.failed ?? '—')}</b>${SHOW_COST && s.cost_count ? ` · 有账本 <b>${esc(s.cost_count)}</b> 条` : ''}</div>
      ${s.note ? `<div class="wb-src-card-note">来源：${esc(s.note)}</div>` : ''}
      ${SHOW_COST ? `<div class="wb-src-card-note">费用口径：${esc(s.cost_note || '—')}</div>` : ''}
    </div>`).join('')}</div>
    <p class="wb-review-hint" style="margin-top:10px">${icon('info')} 图库原视频创作中心任务为历史只读任务，无审核记录；不计入待审核。${SHOW_COST ? '费用含历史探索 / 重试与版本增量，不含人工审核、DSH 对话 token 与本机电费。' : ''}</p>
  </section>`;
}

export async function renderTasks(root, ctx) {
  const state = {
    filters: readFilters(ctx.query),
    items: [], costs: null, sources: [], degraded: [], generated_at: '',
    loading: true, error: null, disposed: false,
  };
  onCleanup(() => { state.disposed = true; });

  root.innerHTML = `<div class="wb-tasks">
    <div id="wbTaskKpis"></div>
    <div class="wb-filterbar" id="wbTaskFilterSlot"></div>
    <div class="wb-card" id="wbTaskTableCard" style="padding:0;overflow:hidden">
      <div id="wbTaskTableHead" style="display:flex;align-items:center;gap:8px;padding:11px 14px 9px;border-bottom:1px solid var(--wb-line-soft)">
        <div class="wb-card-title" style="font-size:14px">${icon('tasks')}全部任务 <span class="wb-badge wb-badge--muted" style="font-weight:500">跨平台聚合</span></div>
        <span id="wbTaskSummary" style="margin-left:auto;font-size:11.5px;color:var(--wb-ink-3);white-space:nowrap"></span>
      </div>
      <div class="wb-table-wrap"><table class="wb-table wb-task-table" id="wbTaskTable"></table></div>
    </div>
    <div class="wb-tasks-bottom${SHOW_COST ? '' : ' wb-tasks-bottom--single'}" id="wbTasksBottom"></div>
  </div>`;

  const $ = (s) => root.querySelector(s);
  const byKey = new Map();

  function paintSkeleton() {
    $('#wbTaskKpis').innerHTML = `<div class="wb-tasks-kpis${SHOW_COST ? '' : ' wb-tasks-kpis--three'}">${Array.from({ length: SHOW_COST ? 4 : 3 }).map(() => `<div class="wb-mini-kpi"><div class="wb-skel" style="width:100%;height:34px"></div></div>`).join('')}</div>`;
    $('#wbTaskFilterSlot').innerHTML = `<div class="wb-skel wb-skel-line" style="width:100%;height:30px"></div>`;
    $('#wbTaskTable').innerHTML = `<tbody>${Array.from({ length: 6 }).map(() => `<tr><td colspan="${SHOW_COST ? 7 : 6}"><div class="wb-skel wb-skel-line" style="width:100%;height:26px"></div></td></tr>`).join('')}</tbody>`;
    $('#wbTasksBottom').innerHTML = '';
  }

  function paintError(message) {
    $('#wbTaskKpis').innerHTML = '';
    $('#wbTaskFilterSlot').innerHTML = '';
    $('#wbTaskTable').innerHTML = '';
    const card = $('#wbTaskTableCard'); if (card) card.hidden = true;
    $('#wbTasksBottom').innerHTML = `<div class="wb-card" style="grid-column:1/-1">${errorBlock(message, { title: '任务记录加载失败', retry: true })}<div style="text-align:center;margin-top:8px;font-size:11.5px;color:var(--wb-ink-3)">数据来自 /api/wb/tasks（聚合小红书、B站 9999 与图库原视频中心）</div></div>`;
    $('#wbTasksBottom').querySelector('[data-retry]')?.addEventListener('click', () => load());
  }

  function syncUrl() {
    const f = state.filters;
    const qs = new URLSearchParams();
    if (f.platform !== 'all') qs.set('platform', f.platform);
    if (f.status !== 'all') qs.set('status', f.status);
    if (f.review !== 'all') qs.set('review', f.review);
    if (f.q) qs.set('q', f.q);
    const next = '#/resources/tasks' + (qs.toString() ? '?' + qs.toString() : '');
    if (location.hash !== next) history.replaceState(null, '', next);
  }

  function filtered() {
    const f = state.filters;
    const q = f.q.toLowerCase();
    return state.items.filter((t) => {
      if (f.platform !== 'all' && t.platform !== f.platform) return false;
      if (f.status !== 'all' && t.status !== f.status) return false;
      if (f.review !== 'all' && (t.review_status || 'none') !== f.review) return false;
      if (q) {
        const hay = [t.title, t.subtitle, t.id, t.key, t.source_label, t.platform_label, t.error].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function paintRows() {
    const list = filtered();
    const table = $('#wbTaskTable');
    if (state.loading) return;
    if (!list.length) {
      table.innerHTML = `<tbody><tr><td colspan="${SHOW_COST ? 7 : 6}"><div class="wb-table-empty"><strong>${state.items.length ? '没有符合筛选条件的任务' : '暂无任务记录'}</strong>${state.items.length ? '换个筛选条件，或清空筛选查看全部任务。' : '小红书 / B站 / 图库原视频中心有任务后会出现在这里。'}<div style="margin-top:10px">${state.items.length ? '<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-reset-filters>清空筛选</button>' : '<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-retry>重试</button>'}</div></div></td></tr></tbody>`;
      table.querySelector('[data-reset-filters]')?.addEventListener('click', resetFilters);
      table.querySelector('[data-retry]')?.addEventListener('click', () => load());
    } else {
      table.innerHTML = `<thead><tr><th style="width:41%">作品 / 来源</th><th>平台</th><th>状态</th><th>审核</th><th>创建时间</th>${SHOW_COST ? '<th>费用</th>' : ''}<th style="text-align:right">操作</th></tr></thead><tbody>${list.map((t) => taskRowHtml(t)).join('')}</tbody>`;
    }
    const summary = $('#wbTaskSummary');
    if (summary) summary.textContent = `显示 ${list.length} / ${state.items.length} 条`;
  }

  function resetFilters() {
    state.filters = { platform: 'all', status: 'all', review: 'all', q: '' };
    paintFilter();
    paintRows();
    syncUrl();
  }

  function paintFilter() {
    const slot = $('#wbTaskFilterSlot');
    slot.innerHTML = filterBarHtml(state.filters, state.items);
    slot.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filters[btn.dataset.filter] = btn.dataset.value;
        paintFilter(); paintRows(); syncUrl();
      });
    });
    const input = slot.querySelector('#wbTaskSearch');
    let timer = null;
    if (input) {
      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          state.filters.q = input.value.trim();
          paintRows();
          syncUrl();
          // 仅“重置筛选”按钮的显隐需要刷新，不必重建输入框（避免失焦）
          let reset = slot.querySelector('[data-reset-filters]');
          const active = state.filters.platform !== 'all' || state.filters.status !== 'all' || state.filters.review !== 'all' || !!state.filters.q;
          if (active && !reset) {
            reset = document.createElement('button');
            reset.type = 'button'; reset.className = 'wb-filter-reset'; reset.dataset.resetFilters = '';
            reset.innerHTML = `${icon('x', 'wb-ico--xs')} 重置筛选`;
            reset.addEventListener('click', resetFilters);
            slot.appendChild(reset);
          } else if (!active && reset) reset.remove();
        }, 160);
      });
      input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); } });
    }
    slot.querySelector('[data-reset-filters]')?.addEventListener('click', resetFilters);
  }

  function paintAll() {
    const data = { items: state.items, costs: state.costs, sources: state.sources, degraded: state.degraded, generated_at: state.generated_at };
    const card = $('#wbTaskTableCard'); if (card) card.hidden = false;
    $('#wbTaskKpis').innerHTML = kpiStrip(data) + (state.degraded.length ? `<div class="wb-alert wb-alert--warn" style="margin-bottom:12px">${icon('alert')}<div><strong>部分数据源降级：</strong>${state.degraded.map((d) => esc(String(d))).join('；')}</div></div>` : '');
    paintFilter();
    paintRows();
    $('#wbTasksBottom').innerHTML = (SHOW_COST ? costDetailHtml(data) : '') + sourcesHtml(data);
  }

  async function load() {
    state.loading = true; state.error = null;
    paintSkeleton();
    try {
      const d = await api('/api/wb/tasks', { timeout: 30000 });
      if (state.disposed || !ctx.alive()) return;
      state.items = Array.isArray(d.items) ? d.items : [];
      state.costs = d.costs || {};
      state.sources = Array.isArray(d.sources) ? d.sources : [];
      state.degraded = Array.isArray(d.degraded) ? d.degraded : [];
      state.generated_at = d.generated_at || '';
      byKey.clear();
      for (const t of state.items) if (t && t.key) byKey.set(t.key, t);
      state.loading = false; state.error = null;
      paintAll();
    } catch (e) {
      if (state.disposed || !ctx.alive()) return;
      state.loading = false; state.error = e;
      paintError(errorDetail(e, '任务记录加载失败'));
    }
  }

  const playHandler = (e) => {
    const play = e.target.closest('[data-play-task]');
    if (!play) return;
    e.preventDefault();
    e.stopPropagation();
    const t = byKey.get(play.dataset.playTask);
    if (!t) return;
    if (!t.video_url) { showToast('该任务暂无可播放的成片', 'info'); return; }
    openVideoModal({ title: t.title || '成片预览', src: t.video_url, poster: t.cover_url || '', downloadUrl: t.video_url, note: `${t.platform_label || ''} · ${fmtDateTime(t.created_at)} · ${t.review_label || '审核未记录'}`, downloadName: `${t.id || 'task'}.mp4` });
  };
  root.onclick = playHandler;
  onCleanup(() => { if (root.onclick === playHandler) root.onclick = null; });

  await load();
  return async () => { await load(); };
}
