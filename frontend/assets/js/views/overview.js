/* 运营总览：全部数字来自 GET /api/wb/overview 与 /api/wb/health，不编造统计 */
import {
  esc, icon, api, errorBlock, errorDetail, emptyBlock,
  fmtDateTime, fmtCny, fmtTimeOnly, platformBadge, statusBadge, reviewBadge,
  refreshHealth, getHealthState, healthChecks, openVideoModal, openLightbox, SHOW_COST,
} from '../core.js';

function skeleton() {
  return `<div class="wb-overview">
    <div class="wb-snapshot"><span class="wb-skel wb-skel-line" style="width:260px;height:14px"></span></div>
    <div class="wb-kpis${SHOW_COST ? '' : ' wb-kpis--four'}">${Array.from({ length: SHOW_COST ? 5 : 4 }).map(() => `<div class="wb-kpi"><div class="wb-skel wb-skel-line" style="width:52%;margin-bottom:12px"></div><div class="wb-skel" style="width:44%;height:30px;margin-bottom:10px"></div><div class="wb-skel wb-skel-line" style="width:74%"></div></div>`).join('')}</div>
    <div class="wb-lanes">${Array.from({ length: 3 }).map(() => `<div class="wb-lane" style="min-height:150px"><div class="wb-skel wb-skel-line" style="width:38%;margin-bottom:14px"></div><div class="wb-skel wb-skel-line" style="width:88%;margin-bottom:8px"></div><div class="wb-skel wb-skel-line" style="width:64%"></div></div>`).join('')}</div>
    <div class="wb-ov-card"><div class="wb-skel wb-skel-line" style="width:160px;margin-bottom:14px"></div>${Array.from({ length: 5 }).map(() => `<div class="wb-skel wb-skel-line" style="width:100%;height:34px;margin-bottom:8px"></div>`).join('')}</div>
  </div>`;
}

function taskMapOf(data) {
  const map = new Map();
  for (const list of [data.recent_tasks, data.pending_reviews, data.completed_works]) {
    for (const t of list || []) if (t && t.key) map.set(t.key, t);
  }
  return map;
}

function coverThumb(t, cls = '') {
  const inner = t.cover_url
    ? `<img src="${esc(t.cover_url)}" alt="" loading="lazy" onerror="this.style.display='none'">`
    : icon(t.platform === 'gallery' ? 'gallery' : (t.platform === 'xhs' ? 'spark' : 'film'));
  return `<span class="wb-thumb ${cls}">${inner}</span>`;
}

function recentRow(t, map) {
  const title = t.title || t.subtitle || t.id || '未命名任务';
  const href = t.detail_route || '';
  const playBtn = t.video_url
    ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--icon" data-play-key="${esc(t.key)}" title="播放成片" aria-label="播放成片">${icon('play')}</button>`
    : '';
  const titleHtml = href
    ? `<a class="wb-recent-title" href="${esc(href)}">${esc(title)}</a>`
    : `<button type="button" class="wb-recent-title" data-play-key="${esc(t.key)}">${esc(title)}</button>`;
  const action = href
    ? `<a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(href)}">查看</a>`
    : (t.video_url
      ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-play-key="${esc(t.key)}">预览</button>`
      : '<span class="wb-muted" style="font-size:11px">历史只读</span>');
  const review = t.review_status && t.review_status !== 'none' ? reviewBadge(t.review_status, t.review_label) : '<span class="wb-badge wb-badge--muted">未记录</span>';
  const costCell = SHOW_COST ? `<td class="wb-num wb-nowrap">${t.cost_cny == null ? '<span class="wb-muted">未记录</span>' : esc(fmtCny(t.cost_cny))}</td>` : '';
  return `<tr>
    <td><div class="wb-recent-cell">${coverThumb(t)}<div>${titleHtml}<div class="wb-recent-sub">${esc(t.subtitle || t.source_label || '')}</div></div></div></td>
    <td>${platformBadge(t.platform, t.platform_label)}</td>
    <td>${statusBadge(t.status, t.status_label)}</td>
    <td>${review}</td>
    <td class="wb-nowrap wb-muted">${esc(fmtDateTime(t.created_at, { short: true }))}</td>
    ${costCell}
    <td><div class="wb-recent-actions">${playBtn}${action}</div></td>
  </tr>`;
}

function reviewItem(t) {
  const title = t.title || t.subtitle || t.id || '未命名作品';
  const href = t.detail_route || '';
  const titleHtml = href
    ? `<a class="wb-review-title" href="${esc(href)}">${esc(title)}</a>`
    : `<button type="button" class="wb-review-title" data-play-key="${esc(t.key)}">${esc(title)}</button>`;
  const play = t.video_url
    ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--icon wb-btn--sm" data-play-key="${esc(t.key)}" title="播放成片" aria-label="播放成片">${icon('play')}</button>`
    : '';
  const action = href
    ? `<a class="wb-btn wb-btn--primary wb-btn--sm" href="${esc(href)}">去审核 ${icon('arrow-right')}</a>`
    : (t.video_url ? `<button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-play-key="${esc(t.key)}">预览</button>` : '');
  return `<div class="wb-review-item">
    ${coverThumb(t)}
    <div class="wb-review-main">
      ${titleHtml}
      <div class="wb-review-meta">${platformBadge(t.platform, t.platform_label)}${reviewBadge(t.review_status, t.review_label)}<span>${esc(fmtDateTime(t.created_at, { short: true }))}</span>${t.subtitle ? `<span>· ${esc(t.subtitle)}</span>` : ''}</div>
    </div>
    <div class="wb-review-actions">${play}${action}</div>
  </div>`;
}

function workCard(t) {
  const title = t.title || t.subtitle || t.id || '未命名作品';
  const href = t.detail_route || '';
  const cover = t.cover_url
    ? `<img src="${esc(t.cover_url)}" alt="${esc(title)}" loading="lazy" onerror="this.style.display='none';this.parentElement.querySelector('.wb-work-fallback')?.removeAttribute('hidden')">`
    : '';
  const fallback = `<span class="wb-work-fallback" ${t.cover_url ? 'hidden' : ''}>${icon(t.platform === 'gallery' ? 'gallery' : 'film')}</span>`;
  const inner = `<div class="wb-work-cover">${cover}${fallback}
      <div class="wb-work-overlay">${platformBadge(t.platform, t.platform_label)}</div>
    </div>
    <div class="wb-work-body">
      <div class="wb-work-title">${esc(title)}</div>
      <div class="wb-work-meta"><span class="wb-clamp-1">${esc(t.subtitle || t.source_label || '')}</span><span class="wb-nowrap">${esc(fmtDateTime(t.created_at, { short: true }))}</span></div>
      <div class="wb-work-meta"><span>${t.review_status && t.review_status !== 'none' ? reviewBadge(t.review_status, t.review_label) : '<span class="wb-muted" style="font-size:10.5px">未记录审核</span>'}</span>${t.duration != null ? `<span class="wb-nowrap">${esc(Number(t.duration).toFixed(0))}s</span>` : ''}</div>
    </div>`;
  return href
    ? `<a class="wb-work-card" href="${esc(href)}">${inner}</a>`
    : `<button type="button" class="wb-work-card" data-play-key="${esc(t.key)}" title="点击预览成片">${inner}</button>`;
}

function buildHtml(data) {
  const k = data.kpis || {};
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const recent = Array.isArray(data.recent_tasks) ? data.recent_tasks : [];
  const pending = Array.isArray(data.pending_reviews) ? data.pending_reviews : [];
  const completed = Array.isArray(data.completed_works) ? data.completed_works : [];
  const costs = data.costs || { items: [], total_cny: null, note: '', estimated: true };
  const costItems = Array.isArray(costs.items) ? costs.items : [];
  const degraded = Array.isArray(data.degraded) ? data.degraded : [];
  const hState = getHealthState();
  const checks = healthChecks();

  const total = Number(k.tasks_total || 0);
  const done = Number(k.completed_total || 0);
  const rate = total > 0 ? Math.round((done / total) * 100) : null;

  const kpis = `
    <div class="wb-kpis${SHOW_COST ? '' : ' wb-kpis--four'}">
      <a class="wb-kpi wb-kpi--link" href="#/resources/tasks">
        <div class="wb-kpi-top"><span class="wb-kpi-label">内容生产任务</span><span class="wb-kpi-icon">${icon('layers')}</span></div>
        <div class="wb-kpi-value">${esc(k.tasks_total ?? '—')}<small>个</small></div>
        <div class="wb-kpi-sub">小红书 <b>${esc(k.xhs_tasks ?? 0)}</b> · B站 <b>${esc(k.bili_tasks ?? 0)}</b> · 图库 <b>${esc(k.gallery_video_tasks ?? 0)}</b></div>
      </a>
      <a class="wb-kpi wb-kpi--link" href="#/resources/tasks?status=completed">
        <div class="wb-kpi-top"><span class="wb-kpi-label">已完成作品</span><span class="wb-kpi-icon">${icon('check')}</span></div>
        <div class="wb-kpi-value">${esc(k.completed_total ?? '—')}<small>个</small></div>
        <div class="wb-kpi-sub">${rate == null ? '暂无任务' : `完成率 <b>${rate}%</b> · 占全部任务`}</div>
      </a>
      <a class="wb-kpi wb-kpi--link" href="#/resources/tasks?review=pending">
        <div class="wb-kpi-top"><span class="wb-kpi-label">待审核作品</span><span class="wb-kpi-icon wb-kpi-icon--amber">${icon('clock')}</span></div>
        <div class="wb-kpi-value">${esc(k.pending_review ?? '—')}<small>个</small></div>
        <div class="wb-kpi-sub">小红书 <b>${esc(k.xhs_pending_review ?? 0)}</b> · B站 <b>${esc(k.bili_pending_review ?? 0)}</b></div>
      </a>
      <a class="wb-kpi wb-kpi--link" href="#/resources/tasks?status=failed">
        <div class="wb-kpi-top"><span class="wb-kpi-label">失败 / 异常</span><span class="wb-kpi-icon wb-kpi-icon--red">${icon('alert')}</span></div>
        <div class="wb-kpi-value">${esc(k.failed_total ?? '—')}<small>个</small></div>
        <div class="wb-kpi-sub">${Number(k.failed_total || 0) > 0 ? '可到任务记录查看失败任务' : '当前没有失败任务'}</div>
      </a>
      ${SHOW_COST ? `<a class="wb-kpi wb-kpi--link" href="#/resources/tasks">
        <div class="wb-kpi-top"><span class="wb-kpi-label">已记录生产费用</span><span class="wb-kpi-icon wb-kpi-icon--blue">${icon('wallet')}</span></div>
        <div class="wb-kpi-value wb-kpi-value--cost">${esc(fmtCny(k.cost_recorded_cny))}</div>
        <div class="wb-kpi-sub">来自 <b>${esc(k.cost_recorded_tasks ?? 0)}</b> 个任务账本 · 估算口径，非对账账单</div>
      </a>` : ''}
    </div>`;

  const laneXhs = `
    <div class="wb-lane wb-lane--xhs">
      <div class="wb-lane-head"><span class="wb-lane-icon">${icon('video')}</span><div><div class="wb-lane-name">小红书运营</div><div class="wb-lane-desc">真实参数对比 → 图文卡片 + Seed TTS 3.0 讲解 + 语义 MG 动效成片</div></div></div>
      <div class="wb-lane-stats"><span><b>${esc(k.xhs_tasks ?? 0)}</b>任务</span><span><b>${esc(k.xhs_completed ?? 0)}</b>已完成</span><span><b>${esc(k.xhs_pending_review ?? 0)}</b>待审核</span></div>
      <div class="wb-lane-links"><a class="wb-lane-link" href="#/xhs/platform">${icon('compare')}小红书平台运营</a><a class="wb-lane-link" href="#/xhs/video">${icon('video')}图文视频制作 ${icon('arrow-right')}</a></div>
    </div>`;
  const laneBili = `
    <div class="wb-lane wb-lane--bili">
      <div class="wb-lane-head"><span class="wb-lane-icon">${icon('film')}</span><div><div class="wb-lane-name">B站运营</div><div class="wb-lane-desc">小π · B站数字形象：档案、Q版内心OS、出道 PV、内容规划与审核（拍拍实验室 · 三人组）</div></div></div>
      <div class="wb-lane-stats"><span><b>${esc(k.bili_tasks ?? 0)}</b>任务</span><span><b>${esc(k.bili_completed ?? 0)}</b>已完成</span><span><b>${esc(k.bili_pending_review ?? 0)}</b>待审核</span></div>
      <div class="wb-lane-links"><a class="wb-lane-link" href="#/bili/ip">${icon('ip')}虚拟 IP 管理</a><a class="wb-lane-link" href="#/bili/topics">${icon('topics')}内容规划</a><a class="wb-lane-link" href="#/bili/video">${icon('film')}视频制作</a><a class="wb-lane-link" href="#/bili/records">${icon('records')}运营记录</a></div>
    </div>`;
  const laneRes = `
    <div class="wb-lane wb-lane--res">
      <div class="wb-lane-head"><span class="wb-lane-icon">${icon('layers')}</span><div><div class="wb-lane-name">公共资源</div><div class="wb-lane-desc">素材与声音资产 · 任务记录，复用各平台真实产出与素材</div></div></div>
      <div class="wb-lane-links"><a class="wb-lane-link" href="#/resources/assets">${icon('assets')}素材与声音</a><a class="wb-lane-link" href="#/resources/tasks">${icon('tasks')}任务记录</a></div>
    </div>`;

  const recentHtml = recent.length
    ? `<div class="wb-table-wrap"><table class="wb-table">
        <thead><tr><th style="width:40%">作品</th><th>平台</th><th>状态</th><th>审核</th><th>创建时间</th>${SHOW_COST ? '<th>费用</th>' : ''}<th style="text-align:right">操作</th></tr></thead>
        <tbody>${recent.map((t) => recentRow(t)).join('')}</tbody>
      </table></div>`
    : emptyBlock({ iconName: 'tasks', title: '还没有内容生产任务', desc: '在「小红书平台运营」开始制作一篇参数对比笔记，或从「图文视频制作」创建第一条小红书任务。', action: '<a class="wb-btn wb-btn--primary wb-btn--sm" href="#/xhs/video">去创建图文视频</a>' });

  const pendingHtml = pending.length
    ? `<div class="wb-review-list" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${pending.map((t) => reviewItem(t)).join('')}</div>`
    : emptyBlock({ iconName: 'shield', title: '没有待审核作品', desc: '所有已完成作品都已处理，或新任务尚未产出成片。' });

  const worksHtml = completed.length
    ? `<div class="wb-works">${completed.map((t) => workCard(t)).join('')}</div>`
    : emptyBlock({ iconName: 'film', title: '还没有已完成作品', desc: '任务完成后，成片与封面会在这里出现。' });

  const costSourcesHtml = sources.map((s) => `
    <div class="wb-cost-src">
      <div class="wb-cost-src-top"><span class="wb-cost-src-name">${esc(s.name || s.key)}</span><span class="wb-cost-src-amount ${s.cost_cny == null ? 'wb-cost-src-amount--na' : ''}">${s.cost_cny == null ? '未记录费用' : esc(fmtCny(s.cost_cny))}</span></div>
      <div class="wb-cost-src-note">${esc(s.cost_note || '—')}</div>
    </div>`).join('');

  const costItemsHtml = costItems.length
    ? `<div class="wb-table-wrap"><table class="wb-table wb-cost-table">
        <thead><tr><th style="width:74px">平台</th><th>作品与费用口径</th><th style="width:96px">发生时间</th><th style="width:88px">金额（估算）</th></tr></thead>
        <tbody>${costItems.map((it) => `<tr>
          <td>${platformBadge(it.platform, it.platform_label)}</td>
          <td><div class="wb-cost-row-title">${esc(it.title || '—')}</div><div class="wb-cost-row-note" title="${esc(it.note || '')}">${esc(it.note || '—')}</div></td>
          <td class="wb-nowrap wb-muted">${esc(fmtDateTime(it.created_at, { short: true }))}</td>
          <td class="wb-cost-amount">${esc(fmtCny(it.amount_cny))}</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : emptyBlock({ iconName: 'wallet', title: '暂无费用账本记录', desc: '小红书任务产出后会按 Seed TTS 3.0 字符用量写入估算成本；B站任务账本来自 9999 聚合；图库原视频中心未记录费用。' });

  const costSectionHtml = SHOW_COST ? `
    <section class="wb-ov-card">
      <div class="wb-section-head"><div><h2>${icon('wallet')}生产费用 <span class="wb-badge wb-badge--warn" style="font-weight:600">估算口径 · 非对账账单</span></h2><p>费用来自各任务账本，不是账单；\u201c未记录\u201d不代表零成本</p></div><a class="wb-section-link" href="#/resources/tasks">查看费用来源口径 ${icon('arrow-right')}</a></div>
      <div class="wb-cost-top">
        <div class="wb-cost-total-wrap">
          <div class="wb-cost-total-label">${icon('wallet')}已记录生产费用（估算）</div>
          <div class="wb-cost-total">${esc(fmtCny(costs.total_cny ?? k.cost_recorded_cny))}<small>${costItems.length} 笔账本</small></div>
        </div>
        <div class="wb-cost-note"><span class="wb-badge wb-badge--warn">口径说明</span><br>${esc(costs.note || '按各任务生产账本合计；公开单价估算，非对账账单。')}</div>
      </div>
      <div class="wb-cost-sources">${costSourcesHtml || '<span class="wb-muted">暂无来源口径</span>'}</div>
      ${costItemsHtml}
    </section>` : '';

  const healthTiles = checks.length
    ? checks.map((c) => `<div class="wb-src-tile">
        <div class="wb-src-tile-top"><span class="wb-dot ${c.ok ? 'wb-dot--ok' : 'wb-dot--err'}"></span>${esc(c.label)}</div>
        <div class="wb-src-tile-detail" title="${esc(c.detail || '')}">${esc(c.detail || '—')}</div>
        <div class="wb-src-tile-side"><em class="${c.ok ? 'is-ok' : 'is-bad'}">${c.ok ? '连接正常' : '服务异常'}</em><span>${c.ms != null ? `${esc(c.ms)} ms` : ''}</span></div>
      </div>`).join('')
    : `<div class="wb-alert wb-alert--warn" style="grid-column:1/-1">${icon('alert')}<span>暂时无法读取服务状态：${esc(errorDetail(hState.error, '健康检查接口不可用'))}。请稍后点击右上角刷新重试。</span></div>`;

  const sourcesRows = sources.map((s) => `<tr>
    <td><div class="wb-src-name">${esc(s.name || s.key)}</div>${s.note ? `<div class="wb-src-note">${esc(s.note)}</div>` : ''}</td>
    <td class="wb-num">${esc(s.tasks ?? '—')}</td>
    <td class="wb-num">${esc(s.completed ?? '—')}</td>
    <td class="wb-num">${esc(s.pending_review ?? '—')}</td>
    <td class="wb-num">${esc(s.failed ?? '—')}</td>
  </tr>`).join('');

  return `<div class="wb-overview">
    ${degraded.length ? `<div class="wb-alert wb-alert--warn">${icon('alert')}<div><strong>部分数据源降级：</strong>${degraded.map((d) => esc(String(d))).join('；')}。受影响的数据可能不完整，其余内容照常展示。</div></div>` : ''}
    <div class="wb-snapshot">
      <span class="wb-snapshot-left">${icon('spark')}<span><strong>运营快照</strong> · 聚合自小红书图文视频、B站小π作品与图库原视频中心</span></span>
      <span>数据截至 ${esc(fmtDateTime(data.generated_at, { seconds: false }))}${hState.at ? ` · 服务状态检查于 ${esc(fmtTimeOnly(new Date(hState.at).toISOString()))}` : ''}</span>
    </div>
    ${kpis}
    <div class="wb-section-head"><div><h2>${icon('layers')}业务入口</h2><p>小红书运营、B站运营与公共资源三条工作流，一处进入</p></div></div>
    <div class="wb-lanes">${laneXhs}${laneBili}${laneRes}</div>

    <section class="wb-ov-card">
      <div class="wb-section-head"><div><h2>${icon('clock')}最近内容生产任务 <span class="wb-count" style="font-size:11px;font-weight:600;color:var(--wb-ink-3);background:#f1f5f3;border-radius:99px;padding:1px 7px">${recent.length}</span></h2><p>按创建时间倒序，跨平台聚合；点击标题进入任务详情或播放成片</p></div><a class="wb-section-link" href="#/resources/tasks">全部任务 ${icon('arrow-right')}</a></div>
      ${recentHtml}
    </section>

    <section class="wb-ov-card">
      <div class="wb-section-head"><div><h2>${icon('shield')}待审核作品 <span class="wb-count" style="font-size:11px;font-weight:600;color:var(--wb-ink-3);background:#f1f5f3;border-radius:99px;padding:1px 7px">${pending.length}</span></h2><p>已完成但尚未审核的作品；只有小红书与 B站作品进入待审核，图库历史任务未记录审核</p></div><a class="wb-section-link" href="#/resources/tasks?review=pending">在任务表中筛选 ${icon('arrow-right')}</a></div>
      ${pendingHtml}
    </section>

    <section class="wb-ov-card">
      <div class="wb-section-head"><div><h2>${icon('film')}已完成作品 <span class="wb-count" style="font-size:11px;font-weight:600;color:var(--wb-ink-3);background:#f1f5f3;border-radius:99px;padding:1px 7px">最近 ${completed.length} 件</span></h2><p>封面取自真实任务；带播放按钮的可直接预览成片；全部 ${k.completed_total ?? '—'} 件已完成作品可在任务表查看</p></div><a class="wb-section-link" href="#/resources/tasks?status=completed">全部已完成 ${icon('arrow-right')}</a></div>
      ${worksHtml}
    </section>

    ${costSectionHtml}

    <section class="wb-ov-card">
      <div class="wb-section-head"><div><h2>${icon('shield')}数据源状态</h2><p>服务健康检查（/api/wb/health）与聚合来源明细；异常时页面会降级展示可用数据</p></div><span class="wb-muted" style="font-size:11px">${checks.length ? `${checks.filter((c) => c.ok).length} / ${checks.length} 项正常` : '状态未知'}</span></div>
      <div class="wb-src-health">${healthTiles}</div>
      ${sources.length ? `<div class="wb-table-wrap"><table class="wb-table wb-src-table">
        <thead><tr><th>数据源与口径</th><th>任务</th><th>已完成</th><th>待审核</th><th>失败</th></tr></thead>
        <tbody>${sourcesRows}</tbody>
      </table></div>` : '<div class="wb-alert wb-alert--warn">暂无数据源聚合明细。</div>'}
      ${data.xhs_available === false ? `<div class="wb-alert wb-alert--warn" style="margin-top:10px">${icon('alert')}<span>小红书图文视频服务当前未就绪：/api/xhs/* 暂不可用；相关任务为 0 是服务未启动，不代表没有产出。</span></div>` : ''}
    </section>
  </div>`;
}

export async function renderOverview(root, ctx) {
  root.innerHTML = skeleton();
  let lastData = null;
  let taskMap = new Map();

  function bind(map) {
    taskMap = map;
    root.querySelectorAll('[data-play-key]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const t = taskMap.get(btn.dataset.playKey);
        if (!t || !t.video_url) return;
        openVideoModal({ title: t.title || '成片预览', src: t.video_url, poster: t.cover_url || '', note: `${t.platform_label || ''} · ${fmtDateTime(t.created_at)} · ${t.review_label || '审核未记录'}` });
      });
    });
  }

  async function load() {
    try {
      const data = await api('/api/wb/overview', { timeout: 30000 });
      await refreshHealth();
      if (!ctx.alive()) return;
      lastData = data;
      root.innerHTML = buildHtml(data);
      bind(taskMapOf(data));
    } catch (e) {
      if (!ctx.alive()) return;
      root.innerHTML = `<div class="wb-card">${errorBlock(errorDetail(e, '运营总览加载失败'), { retry: true, title: '运营总览加载失败' })}<div style="text-align:center;margin-top:10px;font-size:11.5px;color:var(--wb-ink-3)">数据来自 /api/wb/overview，请确认工作台网关 127.0.0.1:10000 正在运行。</div></div>`;
      const btn = root.querySelector('[data-retry]');
      if (btn) btn.addEventListener('click', async () => { btn.disabled = true; await load(); });
    }
  }

  await load();
  return async () => { await load(); };
}
