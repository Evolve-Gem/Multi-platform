/* 抖音运营 V1 · 独立隔离工作流。
   数据：/api/wb/douyin/*    状态：browser memory only；轮询只读当前 work。
   全部测试通道回执都在页面明确写“模拟”，不得当成真实抖音发布。 */
import { esc, icon, api, showToast, fmtDateTime, onCleanup, errorDetail } from '../core.js';

const API = '/api/wb/douyin';
const TABS = [
  ['studio', '内容制作', 'video'],
  ['review', '审核与发布', 'check'],
  ['accounts', '账号管理', 'user'],
  ['dashboard', '数据看板', 'overview'],
];
const VIS_LABEL = { public: '公开', private: '仅自己可见', friends: '仅朋友可见', unspecified: '仅测试（不指定）' };
const STAT_LABEL = { plays: '播放', likes: '点赞', comments: '评论', shares: '分享', favorites: '收藏',
  product_clicks: '商品点击', product_orders: '支付订单', product_gmv: '成交金额' };

let S = null;
let HOST = null;
let ALIVE = () => true;
let POLL = 0;

function safeUrl(value) {
  const s = String(value || '');
  if (!s) return '';
  if (s.startsWith('/api/wb/douyin/media/')) return s;
  try {
    const u = new URL(s, location.href);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch { /* ignore */ }
  return '';
}

function short(text, n = 80) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function fmt(v) { return v ? fmtDateTime(v, { seconds: true }) : '—'; }

function timeLocalValue(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function accountName(id) {
  const a = (S.accounts || []).find((x) => x.id === id);
  return a ? a.name : id || '—';
}

function accountBadge(a) {
  if (!a) return '';
  if (a.mode === 'test') return '<span class="wb-badge wb-badge--violet">测试身份 · 模拟</span>';
  return '<span class="wb-badge wb-badge--warn">真实账号 · 待授权</span>';
}

function statusClass(st) {
  if (['published', 'approved', 'ready'].includes(st)) return 'wb-badge--ok';
  if (['failed', 'render_failed', 'rejected', 'unknown'].includes(st)) return 'wb-badge--err';
  if (['queued', 'pending_authorization', 'submitting', 'rendering', 'needs_review'].includes(st)) return 'wb-badge--warn';
  if (['submitted', 'platform_reviewing'].includes(st)) return 'wb-badge--blue';
  return 'wb-badge--muted';
}

function badge(text, st) {
  return `<span class="wb-badge ${statusClass(st || '')}">${esc(text)}</span>`;
}

function notice() {
  const m = S.meta || {};
  const items = [];
  items.push(m.test_channel_enabled
    ? '<span class="wb-badge wb-badge--violet">隔离测试通道开启 · 成功回执是模拟</span>'
    : '<span class="wb-badge wb-badge--muted">隔离测试通道关闭</span>');
  items.push(m.real_publish_enabled
    ? '<span class="wb-badge wb-badge--warn">真实通道开关开启</span>'
    : '<span class="wb-badge wb-badge--muted">真实通道默认关闭</span>');
  items.push(m.scheduler_runtime_enabled
    ? '<span class="wb-badge wb-badge--blue">调度进程运行中</span>'
    : '<span class="wb-badge wb-badge--muted">调度进程未启用</span>');
  return `<div class="dy-headline">
    <div class="dy-tabs">${TABS.map(([k, label, ic]) => `<a class="dy-tab${S.tab === k ? ' is-active' : ''}" href="#/douyin/${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${icon(ic)}${esc(label)}</a>`).join('')}</div>
    <div class="dy-statusline">${items.join('')}</div>
  </div>`;
}

function mediaVideo(v, extra = '') {
  const src = safeUrl(v && v.video_url);
  if (!src) return '';
  return `<video class="dy-video" controls playsinline preload="metadata" poster="${esc(safeUrl(v.cover_url) || '')}" src="${esc(src)}"></video>${extra}`;
}

function qaHtml(v) {
  const qa = v.qa || {};
  const checks = qa.checks || {};
  const ok = Object.values(checks).length ? Object.values(checks).every(Boolean) : false;
  const bits = [];
  if (qa.width && qa.height) bits.push(`${qa.width}×${qa.height}`);
  if (qa.duration) bits.push(`${Number(qa.duration).toFixed(1)} 秒`);
  if (qa.fps) bits.push(`${qa.fps}fps`);
  if (qa.voice_engine) bits.push(qa.voice_engine);
  if (qa.bgm_added === false) bits.push('未新增 BGM');
  const warnings = qa.warnings || [];
  return `<div class="dy-qa">
    <span class="wb-badge ${ok ? 'wb-badge--ok' : 'wb-badge--err'}">${ok ? '技术预检通过' : '技术预检未过'}</span>
    <span class="dy-muted">${esc(bits.join(' · '))}</span>
    ${qa.model_match === false ? '<span class="wb-badge wb-badge--warn">机型可能与文案不一致</span>' : ''}
    ${qa.single_source_record ? '<span class="wb-badge wb-badge--outline">仅使用该条原片</span>' : ''}
    ${warnings.length ? `<div class="wb-alert wb-alert--warn dy-warnlist"><strong>请人工核对</strong><br>${warnings.map((x) => esc(x)).join('<br>')}</div>` : ''}
  </div>`;
}

function candidatesHtml() {
  const src = S.sources || {};
  const cs = src.candidates || [];
  if (!cs.length) return '<div class="dy-empty">当前筛选没有可制作候选。</div>';
  return cs.map((c) => `<div class="dy-cand">
    <div class="dy-cand-main">
      <div class="dy-cand-title"><strong>${esc(c.model || '未知机型')}</strong><span class="dy-sub">${esc(c.title || '')}</span></div>
      <div class="dy-copy">${esc(short(c.caption, 108))}</div>
      <div class="dy-meta">${esc(c.record_id)} · 原片 ${c.source_bytes ? (c.source_bytes / 1048576).toFixed(1) + ' MB' : '—'} · 成片 ${c.final_bytes ? (c.final_bytes / 1048576).toFixed(1) + ' MB' : '—'} · ${esc(c.third_title || '无三级标题')} · <span class="wb-badge ${c.cached_source ? 'wb-badge--ok' : 'wb-badge--muted'}">${c.cached_source ? '原片已缓存' : '原片未缓存'}</span></div>
      ${(c.warnings || []).length ? `<div class="dy-meta dy-warnline">⚠ ${c.warnings.map(esc).join('；')}</div>` : ''}
    </div>
    <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-dy-action="pick" data-record="${esc(c.record_id)}" ${S.busy ? 'disabled' : ''}>用这条制作</button>
  </div>`).join('');
}

function sourcePanel() {
  const meta = S.meta || {};
  const counts = (meta.snapshot || {}).counts || {};
  const models = (S.sources || {}).models || [];
  const works = S.works || [];
  const chosen = S.model ? ` value="${esc(S.model)}"` : '';
  return `<div class="wb-card dy-card">
    <div class="wb-card-head"><div><div class="wb-card-title">1 · 从飞书素材选一条</div>
      <div class="wb-card-sub">自动剪辑_A001 · 快照 ${esc(fmt((meta.snapshot || {}).generated_at || S.sources?.generated_at))} · 全表 ${counts.a001_rows ?? '—'} 条 · 已排除发布时间/账号、发布汇总命中、重复和不完整，还剩 <strong>${counts.eligible ?? '—'}</strong> 条可制作候选。</div></div>
      <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/douyin/studio">刷新选材</a></div>
    <form class="dy-filter" data-dy-form="filter">
      <label>机型 <select name="model"><option value="">全部机型</option>${models.map((m) => `<option value="${esc(m)}"${chosen ? (S.model === m ? ' selected' : '') : ''}>${esc(m)}</option>`).join('')}</select></label>
      <label>搜文案/标题 <input name="q" type="search" value="${esc(S.q || '')}" placeholder="例如：探店、小米17"></label>
      <button class="wb-btn wb-btn--ghost wb-btn--sm" type="submit">${icon('search')}筛选</button>
      <span class="dy-muted">快照共 ${S.sources?.total ?? '—'} 条；显示 ${((S.sources || {}).candidates || []).length} 条。</span>
    </form>
    <div class="dy-identity-row">
      <label>制作身份 <select id="dy-account">${(S.accounts || []).map((a) => `<option value="${esc(a.id)}"${a.id === S.accountId ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label>方式 <select id="dy-mode"><option value="remix"${S.createMode === 'remix' ? ' selected' : ''}>从真实原素材重新混剪（推荐）</option><option value="reuse_final"${S.createMode === 'reuse_final' ? ' selected' : ''}>复用已有成片（不重剪）</option></select></label>
    </div>
    <div class="dy-candlist">${candidatesHtml()}</div>
    ${works.length ? `<details class="dy-details"><summary>最近任务（${works.length}）</summary>${works.slice(0, 8).map((w) => `<a class="dy-worklink" href="#/douyin/studio?work=${encodeURIComponent(w.id)}"><b>${esc(w.current_version?.title || w.id)}</b><span>${badge(w.status_label, w.status)} · v${w.current_version?.version_no || '—'} · ${esc(w.id)}</span></a>`).join('')}</details>` : ''}
    <p class="dy-footnote">这里的「可制作」已按：未完成 → 排除；有发布时间或发布账号 → 排除；在 8 张分账号发布表/汇总表命中 → 排除；原片或成片 token 多行重复 → 排除。候选只证明未看到已发证据，不等同平台发布成功。线上原片未缓存时，制作会调用服务器飞书 CLI 下载（需用户授权）。</p>
  </div>`;
}

function versionHistory(work) {
  const vs = work.versions || [];
  if (!vs.length) return '';
  return `<div class="dy-vhistory">${vs.map((v) => {
    const latest = work.current_version && v.id === work.current_version.id;
    return `<div class="dy-vrow${latest ? ' is-current' : ''}"><span>v${v.version_no}</span><span>${badge(v.status_label, v.render_status)}</span><span>${esc(short(v.title, 48))}</span><span class="dy-muted">${esc(v.created_reason || '')} · ${esc(fmt(v.created_at))}</span></div>`;
  }).join('')}</div>`;
}

function workEditor(work) {
  const v = work.current_version;
  if (!v) return '';
  const qa = v.qa || {};
  const isRendering = v.render_status === 'rendering';
  const isFailed = v.render_status === 'failed';
  const tags = (v.hashtags || []).map((x) => '#' + x).join(' ');
  const latest = work.latest_review;
  return `<div class="wb-card dy-card dy-editor">
    <div class="wb-card-head"><div><div class="wb-card-title">2 · 当前版本 v${v.version_no} ${badge(work.status_label, work.status)}</div>
      <div class="wb-card-sub">${esc(work.source.model || '')} · ${esc(work.source.title || '')} · ${esc(work.id)} · 账号：${esc(work.account?.name || work.account_id)}</div></div>
      <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/douyin/review?work=${encodeURIComponent(work.id)}">去审核与发布 →</a></div>
    ${isRendering ? `<div class="wb-loading-row"><span class="wb-spinner"></span><span>${esc(S.busy || '正在从真实原素材重新混剪并生成字幕/封面…')}</span></div>` : ''}
    ${isFailed ? `<div class="wb-alert wb-alert--err"><strong>制作失败</strong><div>${esc(v.render_error || '未知错误')}</div><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-dy-action="redo" data-work="${esc(work.id)}">重做这条</button></div>` : ''}
    ${v.render_status === 'ready' ? `<div class="dy-preview-grid">
      <div>${mediaVideo(v)}</div>
      <div class="dy-side">
        <img class="dy-cover" src="${esc(safeUrl(v.cover_url))}" alt="新封面" />
        ${qaHtml(v)}
        ${latest ? `<div class="dy-reviewline">最近审核：${badge(latest.action === 'approve' ? '已通过' : '已退回', latest.action === 'approve' ? 'approved' : 'rejected')} <span class="dy-muted">${esc(fmt(latest.created_at))}</span>${latest.note ? `<div class="dy-copy">备注：${esc(latest.note)}</div>` : ''}</div>` : '<div class="dy-reviewline dy-muted">还没有审核通过；审核通过后仍需在「审核与发布」页单独确认发布。</div>'}
      </div></div>` : ''}
    <form class="dy-form" data-dy-form="edit">
      <input type="hidden" name="version_id" value="${esc(v.id)}">
      <label>发布标题 <input name="title" maxlength="80" value="${esc(v.title || '')}" required></label>
      <label>视频文案 <textarea name="caption" rows="4" maxlength="1000" required>${esc(v.caption || '')}</textarea></label>
      <label>话题（用空格分开，不需要 #） <input name="hashtags" value="${esc((v.hashtags || []).join(' '))}"></label>
      <label>字幕（每行一句，最多 8 行） <textarea name="subtitle_text" rows="4">${esc(v.subtitle_text || '')}</textarea></label>
      <label>配音文案 <textarea name="voiceover_text" rows="3">${esc(v.voiceover_text || '')}</textarea></label>
      <div class="dy-form-row">
        <label>配音方式 <select name="voice_mode">
          <option value="source"${v.voice_mode === 'source' ? ' selected' : ''}>原素材同期声（不新增配音）</option>
          <option value="tts"${v.voice_mode === 'tts' ? ' selected' : ''}>Seed TTS 3.0 重新配音</option>
          <option value="none"${v.voice_mode === 'none' ? ' selected' : ''}>无音轨</option>
        </select></label>
        <label>封面主标题 <input name="cover_title" value="${esc(v.cover_title || '')}" maxlength="60"></label>
        <label>封面副标题 <input name="cover_subtitle" value="${esc(v.cover_subtitle || '')}" maxlength="60"></label>
      </div>
      <div class="dy-form-actions">
        <button class="wb-btn wb-btn--primary" type="submit" ${S.busy ? 'disabled' : ''}>保存修改并生成新版本</button>
        <button class="wb-btn wb-btn--ghost" type="button" data-dy-action="redo" data-work="${esc(work.id)}" ${S.busy ? 'disabled' : ''}>重新混剪一遍</button>
        <span class="dy-muted">修改/重做会生成新版本；旧版本的审核和待发确认自动失效。</span>
      </div>
    </form>
    ${versionHistory(work)}
  </div>`;
}

function studioView() {
  return `${sourcePanel()}${S.work ? workEditor(S.work) : ''}`;
}

function jobsHtml(jobs) {
  if (!jobs || !jobs.length) return '<div class="dy-empty">还没有发布记录。</div>';
  return jobs.map((j) => {
    const actions = [];
    if (['queued', 'pending_authorization'].includes(j.status)) actions.push(`<button class="wb-btn wb-btn--ghost wb-btn--sm" data-dy-action="cancel-job" data-job="${esc(j.id)}">取消待发</button>`);
    if (['unknown', 'submitted', 'platform_reviewing'].includes(j.status)) actions.push(`<button class="wb-btn wb-btn--ghost wb-btn--sm" data-dy-action="reconcile-job" data-job="${esc(j.id)}">核对平台结果</button>`);
    return `<div class="dy-job${j.simulated ? ' is-sim' : ''}">
      <div class="dy-job-main"><div><strong>${esc(j.status_label)}</strong> <span class="wb-badge ${j.simulated ? 'wb-badge--violet' : 'wb-badge--blue'}">${j.simulated ? '隔离测试 · 模拟' : '官方通道'}</span>
        ${j.mode === 'scheduled' ? `<span class="wb-badge wb-badge--outline">定时 ${esc(fmt(j.scheduled_at))}</span>` : '<span class="wb-badge wb-badge--outline">立即</span>'}</div>
        <div class="dy-meta">${esc(j.id)} · ${esc(accountName(j.account_id))} · ${esc(VIS_LABEL[j.visibility] || j.visibility)} · 尝试 ${j.attempts || 0}</div>
        ${j.platform_item_id ? `<div class="dy-meta">平台作品 ID：<code>${esc(j.platform_item_id)}</code>${safeUrl(j.platform_url) ? ` · <a href="${esc(safeUrl(j.platform_url))}" target="_blank" rel="noopener">作品链接</a>` : ''}</div>` : ''}
        ${j.error ? `<div class="wb-alert wb-alert--warn dy-joberr">${esc(j.error)}</div>` : ''}
        ${(j.events || []).length ? `<details class="dy-details"><summary>事件 ${j.events.length} · 回执</summary><pre>${esc(JSON.stringify({ events: j.events || [], receipt: j.receipt || {} }, null, 2))}</pre></details>` : ''}
      </div>
      <div class="dy-job-actions">${actions.join('')}</div>
    </div>`;
  }).join('');
}

function reviewSummary(work) {
  const v = work.current_version || {};
  return `<div class="dy-summary">
    <div><strong>${esc(v.title || '—')}</strong> <span class="dy-muted">v${v.version_no || '—'} · ${esc(work.status_label)}</span></div>
    <div class="dy-copy">${esc(v.caption || '')}</div>
    <div class="dy-meta">${esc(accountName(work.account_id))} · 话题 ${esc((v.hashtags || []).map((x) => '#' + x).join(' '))}</div>
  </div>`;
}

function publishForm(work) {
  const v = work.current_version || {};
  const sims = [['', '正常（测试成功）'], ['fail', '模拟：提交失败'], ['timeout_after_submit', '模拟：超时但有回执'], ['timeout_unknown', '模拟：超时且无回执']];
  const defaultAt = timeLocalValue(new Date(Date.now() + 3600 * 1000));
  return `<form class="dy-form dy-publish" data-dy-form="publish">
    <div class="wb-alert wb-alert--info"><strong>审核通过 ≠ 发帖授权</strong><div>这里单独确认后才创建发布任务：账号、版本、文案、可见范围、时间和挂车状态都会固定到这次确认；之后改内容就会自动取消待发。</div></div>
    <div class="dy-form-row">
      <label>账号（任务绑定） <input value="${esc(accountName(work.account_id))}" disabled></label>
      <label>可见范围 <select name="visibility">
        <option value="private" selected>仅自己可见</option>
        <option value="public">公开</option>
        <option value="friends">仅朋友可见</option>
        ${S.meta.test_channel_enabled ? '<option value="unspecified">仅测试：不指定</option>' : ''}
      </select></label>
      <label>时间 <select name="mode"><option value="immediate">立即发布</option><option value="scheduled">定时发布</option></select></label>
      <label>定时时间 <input name="scheduled_at" type="datetime-local" value="${defaultAt}"></label>
    </div>
    <label>挂车状态 <input value="不挂商品 / 不挂小黄车（V1）" disabled></label>
    ${S.meta.test_channel_enabled ? `<label>仅隔离测试用的模拟分支 <select name="simulation">${sims.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>` : ''}
    <label class="dy-confirm"><input type="checkbox" name="confirm" value="1"> 我已核对：账号、版本 v${esc(v.version_no)}、文案、可见范围、计划时间和不挂车；<strong>确认这一步才是发布授权</strong>。</label>
    <div class="dy-form-actions"><button class="wb-btn wb-btn--primary" type="submit" ${S.busy ? 'disabled' : ''}>确认发布 / 创建发布任务</button>
    ${work.account?.mode === 'official' ? '<span class="dy-muted">官方通道未授权时会创建「待授权」记录，不会发送。</span>' : '<span class="dy-muted">隔离测试：提交只写测试回执并显著标模拟，不会发到真实抖音。</span>'}</div>
  </form>`;
}

function reviewView() {
  const ws = S.allWorks || [];
  const selected = S.work;
  const list = ws.length ? ws.map((w) => `<a class="dy-workcard${selected && selected.id === w.id ? ' is-active' : ''}" href="#/douyin/review?work=${encodeURIComponent(w.id)}">
    <div class="dy-workcard-top"><strong>${esc(w.current_version?.title || w.id)}</strong>${badge(w.status_label, w.status)}</div>
    <div class="dy-meta">${esc(w.id)} · v${w.current_version?.version_no || '—'} · ${esc(accountName(w.account_id))}</div>
    <div class="dy-meta">${w.current_version?.render_status === 'rendering' ? '制作中…' : esc(short(w.current_version?.caption || '', 70))}</div>
  </a>`).join('') : '<div class="dy-empty">还没有任务，先去「内容制作」选一条飞书素材。</div>';
  let detail = '';
  if (selected) {
    const v = selected.current_version || {};
    const latest = selected.latest_review;
    let reviewBox = '';
    if (v.render_status === 'ready') {
      reviewBox = `<div class="dy-reviewbox">
        <div class="dy-reviewline"><strong>人工审核</strong> ${latest ? badge(latest.action === 'approve' ? '当前版本已通过' : '当前版本已退回', latest.action === 'approve' ? 'approved' : 'rejected') : '<span class="wb-badge wb-badge--warn">待审核</span>'}</div>
        <textarea id="dy-review-note" rows="2" placeholder="审核备注 / 退回原因（可选）">${esc(latest?.note || '')}</textarea>
        <div class="dy-form-actions">
          <button class="wb-btn wb-btn--primary" type="button" data-dy-action="approve" data-work="${esc(selected.id)}" ${S.busy ? 'disabled' : ''}>审核通过（不发布）</button>
          <button class="wb-btn wb-btn--ghost" type="button" data-dy-action="reject" data-work="${esc(selected.id)}" ${S.busy ? 'disabled' : ''}>退回重做</button>
          <a class="wb-btn wb-btn--ghost" href="#/douyin/studio?work=${encodeURIComponent(selected.id)}">去修改</a>
        </div></div>`;
      if (latest && latest.action === 'approve') reviewBox += publishForm(selected);
    } else if (v.render_status === 'rendering') {
      reviewBox = `<div class="wb-loading-row"><span class="wb-spinner"></span><span>制作中，完成后可审核。</span></div>`;
    } else if (v.render_status === 'failed') {
      reviewBox = `<div class="wb-alert wb-alert--err">${esc(v.render_error || '制作失败')} <a href="#/douyin/studio?work=${encodeURIComponent(selected.id)}">去重做</a></div>`;
    }
    detail = `<div class="wb-card dy-card">
      <div class="wb-card-head"><div><div class="wb-card-title">${esc(v.title || selected.id)} ${badge(selected.status_label || '', selected.status)}</div>
        <div class="wb-card-sub">${esc(selected.id)} · v${esc(v.version_no)} · 账号 ${esc(accountName(selected.account_id))} · 内容指纹 ${esc((v.content_hash || '').slice(0, 12))}</div></div>
        <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/douyin/studio?work=${encodeURIComponent(selected.id)}">去内容制作</a></div>
      <div class="dy-preview-grid"><div>${v.render_status === 'ready' ? mediaVideo(v) : ''}</div><div class="dy-side">
        ${v.render_status === 'ready' ? `<img class="dy-cover" src="${esc(safeUrl(v.cover_url))}" alt="待审封面">` : ''}
        ${reviewSummary(selected)}${qaHtml(v)}
      </div></div>${reviewBox}
      <div class="dy-subhead">这个任务的发布记录</div>${jobsHtml(selected.jobs || [])}
    </div>`;
  }
  return `<div class="dy-review-layout"><div class="dy-worklist">${list}</div><div class="dy-review-main">${detail || '<div class="wb-card dy-card dy-empty">从左边选择一个任务查看预览并审核。</div>'}</div></div>
    <div class="wb-card dy-card"><div class="wb-card-head"><div><div class="wb-card-title">最近发布任务</div><div class="wb-card-sub">测试 / 官方通道分列，状态和回执都以服务端持久化记录为准。</div></div></div>${jobsHtml(S.jobs || [])}</div>`;
}

function accountsView() {
  const m = S.meta || {};
  const ost = m.official || {};
  const checks = [
    ['Client Key 已配置', ost.client_key_configured], ['Client Secret 已配置', ost.client_secret_configured],
    ['回调地址已配置', ost.redirect_uri_configured], ['已有 OAuth token', ost.token_present],
    ['已授予 video.create.bind', ost.publish_scope_granted], ['真实通道开关开启', ost.real_publish_enabled],
  ];
  const st = (S.settings || {});
  const disabled = !m.scheduler_runtime_enabled ? ' disabled' : '';
  return `<div class="dy-grid2">
    <div class="wb-card dy-card"><div class="wb-card-title">账号</div>
      <div class="wb-card-sub">真实账号为「待授权」占位；本任务不做登录/绑定。测试身份永远不进真实统计。</div>
      ${(S.accounts || []).map((a) => `<div class="dy-account"><div><strong>${esc(a.name)}</strong> ${accountBadge(a)} <span class="dy-muted">${esc(a.status || '')}</span></div><div class="dy-meta">${esc(a.id)} · ${esc(a.note || '')}</div>${a.authorization_note ? `<div class="dy-meta">缺：${esc(a.authorization_note)}</div>` : ''}</div>`).join('')}
      <form class="dy-form" data-dy-form="add-account"><label>新增一个隔离测试身份（不会连抖音） <input name="name" maxlength="50" placeholder="例如：测试身份 B" required></label><button class="wb-btn wb-btn--ghost wb-btn--sm" type="submit">新增测试身份</button></form>
    </div>
    <div class="wb-card dy-card"><div class="wb-card-title">官方通道配置检查</div>
      <div class="wb-card-sub">只显示布尔状态；不打印值。当前：${esc(ost.note || '')}</div>
      ${checks.map(([label, ok]) => `<div class="dy-checkline"><span class="${ok ? 'dy-ok' : 'dy-no'}">${ok ? '✓' : '✗'}</span><span>${esc(label)}</span></div>`).join('')}
      ${(ost.missing || []).length ? `<div class="wb-alert wb-alert--warn"><strong>还缺</strong><br>${ost.missing.map((x) => esc(x)).join('<br>')}</div>` : ''}
      <div class="dy-muted">官方通道未做过真实调用：先要企业应用能力审批、用户 OAuth 授权，真实开关显式打开；真实发布和回执本轮未验证。</div>
    </div>
    <div class="wb-card dy-card"><div class="wb-card-title">自动任务开关（默认关）</div>
      <div class="wb-card-sub">调度进程：${m.scheduler_runtime_enabled ? '已启动（DOUYIN_SCHEDULER=1）' : '未启动（DOUYIN_SCHEDULER 未设置）'}。即使调度进程在跑，下面两个闸门也默认 off。</div>
      <form class="dy-form" data-dy-form="settings">
        <label class="dy-switch"><input type="checkbox" name="scheduler_enabled" ${st.scheduler_enabled ? 'checked' : ''}${disabled}> 定时执行已确认的待发任务</label>
        <label class="dy-switch"><input type="checkbox" name="daily_generate_enabled" ${st.daily_generate_enabled ? 'checked' : ''}${disabled}> 每天生成待审任务（不发布）</label>
        <div class="dy-form-row"><label>每日生成时间 <input name="daily_generate_at" type="time" value="${esc(st.daily_generate_at || '09:00')}"${disabled}></label>
          <label>每日用身份 <select name="daily_account_id"${disabled}>${(S.accounts || []).map((a) => `<option value="${esc(a.id)}"${a.id === st.daily_account_id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label></div>
        <div class="dy-form-actions"><button class="wb-btn wb-btn--primary wb-btn--sm" type="submit"${disabled}>保存开关</button>
        <button class="wb-btn wb-btn--ghost wb-btn--sm" type="button" data-dy-action="daily-generate"${disabled}>手工生成一条待审任务</button></div>
      </form>
    </div>
    <div class="wb-card dy-card"><div class="wb-card-title">本轮边界</div><div class="dy-copy">不登录 / 不绑定 / 不真实发帖。真实通道默认关闭；测试通道成功是标明的模拟数据，不会进入真实看板。定时调度只对“已审核 + 单独确认”的版本执行；每版本仅一个活动发布任务。</div></div>
  </div>`;
}

function statValue(stats, key) {
  const v = stats && stats[key];
  return (typeof v === 'number' && Number.isFinite(v)) ? String(v) : '—';
}

function metricsHtml(items) {
  if (!items.length) return '<div class="dy-empty">待授权 · 暂无真实作品数据。未用 0 或模拟值填充。</div>';
  return `<div class="wb-table-wrap"><table class="wb-table"><thead><tr><th>作品</th><th>账号</th><th>来源</th><th>采集时间 / 数据日期</th>${Object.keys(STAT_LABEL).map((k) => `<th>${esc(STAT_LABEL[k])}</th>`).join('')}</tr></thead><tbody>
    ${items.map((i) => `<tr><td><strong>${esc(i.title || i.platform_item_id)}</strong><div class="dy-meta">${esc(i.platform_item_id)}${i.url ? ` · <a href="${esc(safeUrl(i.url) || '#')}" target="_blank" rel="noopener">打开</a>` : ''}</div></td>
      <td>${esc(accountName(i.account_id))}</td><td>${esc(i.source_label || i.source)}</td><td>${esc(fmt(i.captured_at))}<div class="dy-meta">${esc(i.data_date || '')}</div></td>
      ${Object.keys(STAT_LABEL).map((k) => `<td>${esc(statValue(i.stats, k))}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>`;
}

function dashboardView() {
  const d = S.dash || {};
  const realItems = (d.items || []).filter((i) => ['official_api', 'manual_import'].includes(i.source));
  const k = d.kpis || {};
  return `<div class="wb-card dy-card">
    <form class="dy-filter" data-dy-form="dash-filter">
      <label>账号 <select name="account_id"><option value="">全部账号</option>${(S.accounts || []).map((a) => `<option value="${esc(a.id)}"${a.id === S.dashAccount ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label>数据日期 <input name="data_date" type="date" value="${esc(S.dashDate || '')}"></label>
      <button class="wb-btn wb-btn--ghost wb-btn--sm" type="submit">${icon('filter')}筛选看板</button>
      <span class="dy-muted">可按账号 / 数据日期查看；测试记录永远不进真实合计。</span>
    </form>
    <div class="wb-card-head"><div><div class="wb-card-title">数据看板 · 只认真实来源</div><div class="wb-card-sub">${esc(d.note || '')} 最近同步：${esc(d.last_sync ? fmt(d.last_sync.at) + (d.last_sync.ok ? '（成功）' : '（失败：' + (d.last_sync.error || '') + '）') : '还没有')}</div></div>
      <button class="wb-btn wb-btn--ghost wb-btn--sm" type="button" data-dy-action="refresh-dash">${icon('refresh')}刷新真实数据</button></div>
    ${!d.official?.ready_for_real ? `<div class="wb-alert wb-alert--warn"><strong>待授权</strong><div>${(d.official?.missing || []).map(esc).join('；')}</div></div>` : ''}
    <div class="dy-kpis">${Object.entries(STAT_LABEL).map(([key, label]) => `<div class="dy-kpi"><span>${esc(label)}</span><strong>${k[key] == null ? '—' : esc(String(k[key]))}</strong></div>`).join('')}</div>
    <div class="dy-muted">合计只来自 official_api / manual_import 的真实作品；缺值留空。测试通道任务 ${ (d.test_jobs || []).length } 条，全部不入真实统计。</div>
  </div>
  <div class="wb-card dy-card"><div class="wb-card-title">真实作品明细</div>${metricsHtml(realItems)}</div>
  <div class="wb-card dy-card"><div class="wb-card-title">发布记录（含隔离测试）</div>${jobsHtml(d.jobs || [])}</div>
  <div class="wb-card dy-card"><div class="wb-card-title">人工补录真实作品（独立来源）</div>
    <div class="wb-card-sub">没有官方授权时，可把创作者中心/后台导出的真实数据手工补录；source 固定 manual_import，不冒充官方接口，也不冒充自动采集。</div>
    <form class="dy-form dy-import" data-dy-form="import">
      <div class="dy-form-row">
        <label>真实账号 <select name="account_id">${(S.accounts || []).filter((a) => a.mode === 'official').map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
        <label>平台作品 ID <input name="platform_item_id" required placeholder="从创作者中心/作品链接确认"></label>
        <label>标题 <input name="title"></label>
        <label>作品链接 <input name="url" type="url" placeholder="https://www.douyin.com/video/..."></label>
      </div>
      <div class="dy-form-row">
        <label>发布时间 <input name="published_at" type="datetime-local"></label>
        <label>采集日期 <input name="data_date" type="date"></label>
        <label>数据来源说明 <input name="source_label" value="人工补录 · 创作者中心后台" maxlength="120"></label>
      </div>
      <div class="dy-import-grid">${Object.entries(STAT_LABEL).map(([key, label]) => `<label>${esc(label)} <input name="${key}" type="number" min="0" step="1" placeholder="留空=缺"></label>`).join('')}</div>
      <div class="dy-form-actions"><button class="wb-btn wb-btn--primary" type="submit">保存一次人工补录快照</button><span class="dy-muted">必须至少填一个有值指标；空格不写成 0。商品数据只填页面真正能看到的字段。</span></div>
    </form>
  </div>`;
}

function draw() {
  if (!ALIVE() || !HOST) return;
  let body = '';
  if (S.tab === 'studio') body = studioView();
  else if (S.tab === 'review') body = reviewView();
  else if (S.tab === 'accounts') body = accountsView();
  else body = dashboardView();
  HOST.innerHTML = `${notice()}${S.error ? `<div class="wb-alert wb-alert--err">${esc(S.error)}</div>` : ''}${S.busy ? `<div class="wb-loading-row"><span class="wb-spinner"></span><span>${esc(S.busy)}</span></div>` : ''}<div class="dy-body">${body}</div>`;
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(POLL);
  const v = S.work && S.work.current_version;
  if (!v || v.render_status !== 'rendering' || !ALIVE()) return;
  POLL = setTimeout(async () => {
    if (!ALIVE()) return;
    try {
      await reloadState();
      if (ALIVE()) draw();
    } catch (e) {
      if (ALIVE()) { S.error = errorDetail(e, '刷新制作状态失败'); draw(); }
    }
  }, 1300);
}

async function reloadState() {
  const [meta, acc, settings] = await Promise.all([
    api(`${API}/meta`), api(`${API}/accounts`), api(`${API}/settings`),
  ]);
  S.meta = meta;
  S.accounts = acc.accounts || [];
  S.settings = settings.settings || {};
  if (S.tab === 'studio') {
    const qs = new URLSearchParams({ limit: '200' });
    if (S.model) qs.set('model', S.model);
    if (S.q) qs.set('q', S.q);
    S.sources = await api(`${API}/sources?${qs.toString()}`);
    S.works = (await api(`${API}/works?limit=30`)).works || [];
    S.work = S.workId ? await api(`${API}/works/${encodeURIComponent(S.workId)}`) : null;
    if (S.work) S.accountId = S.work.account_id;
  } else if (S.tab === 'review') {
    S.allWorks = (await api(`${API}/works?limit=100`)).works || [];
    if (!S.workId) {
      const first = S.allWorks.find((w) => w.status === 'needs_review') || S.allWorks[0];
      if (first) S.workId = first.id;
    }
    S.work = S.workId ? await api(`${API}/works/${encodeURIComponent(S.workId)}`) : null;
    S.jobs = (await api(`${API}/jobs?limit=80`)).jobs || [];
  } else if (S.tab === 'dashboard') {
    const qs = new URLSearchParams();
    if (S.dashAccount) qs.set('account_id', S.dashAccount);
    if (S.dashDate) qs.set('data_date', S.dashDate);
    S.dash = await api(`${API}/dashboard${qs.toString() ? '?' + qs.toString() : ''}`);
  }
}

async function busyRun(label, fn, opts = {}) {
  if (S.busy) { showToast('正在处理：' + S.busy, 'info'); return; }
  S.busy = label; S.error = ''; draw();
  try {
    await fn();
    await reloadState();
  } catch (e) {
    if (ALIVE()) {
      S.error = errorDetail(e, '操作失败');
      showToast(S.error, 'error', 4600);
    }
  } finally {
    S.busy = '';
    if (ALIVE()) draw();
  }
}

function setWorkId(id) {
  S.workId = id || '';
  if (S.workId) history.replaceState(null, '', `#/douyin/${S.tab}?work=${encodeURIComponent(S.workId)}`);
}

function formFields(form) {
  const f = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') f[el.name] = el.checked;
    else f[el.name] = el.value;
  }
  return f;
}

async function onHostSubmit(ev) {
  const form = ev.target.closest('form[data-dy-form]');
  if (!form) return;
  ev.preventDefault();
  const kind = form.dataset.dyForm;
  if (kind === 'filter') {
    const f = formFields(form);
    S.model = f.model || ''; S.q = (f.q || '').trim();
    await busyRun('筛选素材…', async () => {});
    return;
  }
  if (kind === 'dash-filter') {
    const f = formFields(form);
    S.dashAccount = f.account_id || ''; S.dashDate = f.data_date || '';
    await busyRun('筛选看板…', async () => {});
    return;
  }
  if (kind === 'edit') {
    const w = S.work; if (!w) return;
    const f = formFields(form);
    delete f.version_id;
    await busyRun('保存修改并开始重新渲染…', async () => {
      const out = await api(`${API}/works/${w.id}/versions`, { method: 'POST', body: f, timeout: 120000 });
      setWorkId(out.id);
    });
    return;
  }
  if (kind === 'publish') {
    const w = S.work; if (!w) return;
    const f = formFields(form);
    if (!f.confirm) { showToast('请先勾选「已核对并明确确认发布」；审核通过不等于发帖授权。', 'error'); return; }
    if (f.mode === 'scheduled' && !f.scheduled_at) { showToast('请选择定时时间', 'error'); return; }
    const body = {
      version_id: w.current_version.id, account_id: w.account_id,
      visibility: f.visibility || 'private', mode: f.mode || 'immediate', confirm: true,
    };
    if (body.mode === 'scheduled') body.scheduled_at = new Date(f.scheduled_at).toISOString();
    if (f.simulation) body.simulation = f.simulation;
    await busyRun('创建发布任务（确认已绑定当前版本）…', async () => {
      await api(`${API}/works/${w.id}/publish-requests`, { method: 'POST', body, timeout: 60000 });
    });
    return;
  }
  if (kind === 'add-account') {
    const f = formFields(form);
    if (!String(f.name || '').trim()) return;
    await busyRun('新增测试身份…', async () => {
      await api(`${API}/accounts`, { method: 'POST', body: { name: f.name.trim(), mode: 'test' } });
    });
    return;
  }
  if (kind === 'settings') {
    const f = formFields(form);
    const body = {
      scheduler_enabled: !!f.scheduler_enabled, daily_generate_enabled: !!f.daily_generate_enabled,
      daily_generate_at: f.daily_generate_at, daily_account_id: f.daily_account_id,
    };
    await busyRun('保存自动任务开关…', async () => {
      await api(`${API}/settings`, { method: 'PATCH', body });
    });
    return;
  }
  if (kind === 'import') {
    const f = formFields(form);
    const body = { account_id: f.account_id, platform_item_id: f.platform_item_id, title: f.title,
      url: f.url, source_label: f.source_label };
    if (f.published_at) body.published_at = new Date(f.published_at).toISOString();
    if (f.data_date) body.data_date = f.data_date;
    for (const k of Object.keys(STAT_LABEL)) {
      if (String(f[k] || '').trim() !== '') body[k] = Number(f[k]);
    }
    await busyRun('保存人工补录快照…', async () => {
      await api(`${API}/metrics/import`, { method: 'POST', body });
    });
  }
}

async function onHostClick(ev) {
  const el = ev.target.closest('[data-dy-action]');
  if (!el) return;
  const act = el.dataset.dyAction;
  if (act === 'pick') {
    const rec = el.dataset.record;
    const account = (document.getElementById('dy-account') || {}).value || 'acct-douyin-test';
    const mode = (document.getElementById('dy-mode') || {}).value || 'remix';
    S.createMode = mode;
    await busyRun('从飞书下载原片并创建隔离任务…', async () => {
      const out = await api(`${API}/works`, { method: 'POST', timeout: 180000, body: {
        source_record_id: rec, account_id: account, mode,
      }});
      setWorkId(out.id);
    });
    return;
  }
  if (act === 'redo') {
    const wid = el.dataset.work;
    if (!wid) return;
    await busyRun('重新混剪当前设置…', async () => {
      await api(`${API}/works/${wid}/redo`, { method: 'POST', body: {} });
    });
    return;
  }
  if (act === 'approve' || act === 'reject') {
    const wid = el.dataset.work; const w = S.work;
    if (!w || w.id !== wid) return;
    const note = (document.getElementById('dy-review-note') || {}).value || '';
    await busyRun(act === 'approve' ? '记录审核通过（不发布）…' : '记录退回…', async () => {
      await api(`${API}/works/${wid}/review`, { method: 'POST', body: {
        action: act, version_id: w.current_version.id, note,
      }});
    });
    return;
  }
  if (act === 'cancel-job') {
    await busyRun('取消待发…', async () => {
      await api(`${API}/jobs/${el.dataset.job}/cancel`, { method: 'POST' });
    });
    return;
  }
  if (act === 'reconcile-job') {
    await busyRun('核对平台结果…', async () => {
      await api(`${API}/jobs/${el.dataset.job}/reconcile`, { method: 'POST' });
    });
    return;
  }
  if (act === 'refresh-dash') {
    await busyRun('同步真实数据（缺授权会明确提示）…', async () => {
      await api(`${API}/dashboard/refresh`, { method: 'POST', body: {}, timeout: 60000 });
    });
    return;
  }
  if (act === 'daily-generate') {
    await busyRun('生成一条今日待审任务…', async () => {
      await api(`${API}/daily/generate`, { method: 'POST', body: { force: true } });
    });
  }
}

function bindHost() {
  HOST.onsubmit = (ev) => { onHostSubmit(ev).catch((e) => showToast(errorDetail(e, '操作失败'), 'error', 4600)); };
  HOST.onclick = (ev) => { onHostClick(ev).catch((e) => showToast(errorDetail(e, '操作失败'), 'error', 4600)); };
  HOST.onchange = (ev) => {
    const acct = HOST.querySelector('#dy-account');
    if (acct && ev.target === acct) S.accountId = acct.value;
    const mode = HOST.querySelector('#dy-mode');
    if (mode && ev.target === mode) S.createMode = mode.value;
  };
}

export async function renderDouyin(host, ctx) {
  HOST = host;
  ALIVE = ctx.alive || (() => true);
  clearTimeout(POLL);
  const q = ctx.query || new URLSearchParams();
  S = {
    tab: ctx.tab || 'studio', workId: q.get('work') || '', work: null, works: [], allWorks: [], jobs: [],
    meta: null, accounts: [], sources: null, model: q.get('model') || '', q: q.get('q') || '',
    accountId: '', createMode: q.get('mode') === 'reuse' ? 'reuse_final' : 'remix',
    busy: '', error: '', dash: null, settings: {}, dashAccount: q.get('account') || '', dashDate: q.get('date') || '',
  };
  bindHost();
  try {
    await reloadState();
  } catch (e) {
    S.error = errorDetail(e, '抖音运营加载失败');
    if (e.status === 404) S.error += '（当前工作台进程未加载抖音接口；本轮请用 10117 隔离端口验收）';
  }
  draw();
  onCleanup(() => { ALIVE = () => false; clearTimeout(POLL); HOST = null; });
  return async () => {
    if (!ALIVE()) return;
    try { await reloadState(); } catch (e) { S.error = errorDetail(e, '刷新失败'); }
    if (ALIVE()) draw();
  };
}
