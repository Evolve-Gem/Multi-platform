/* 小红书 · 图文视频制作：机型搜索 → 带入对比结果 → 创建任务 → 6 阶段轮询 →
   四图单图预览/下载、成片播放/下载、讲解稿、字幕/配音、审核、重新生成、历史任务
   （成本卡/历史费用徽标由 core.js 的 SHOW_COST 开关控制，当前关闭） */
import {
  esc, icon, api, errorBlock, errorDetail, emptyBlock, showToast, rich,
  fmtDateTime, fmtCny, fmtDuration, fmtMs, fmtSrtTime, fmtBytes, SHOW_COST,
  statusBadge, reviewBadge, platformBadge, openLightbox, openVideoModal, onCleanup,
} from '../core.js';

const STAGES_DEFAULT = [
  { key: 'prepare', label: '读取真实参数与白底图' },
  { key: 'script', label: '讲解稿（DeepSeek + 事实校验）' },
  { key: 'tts', label: 'Seed TTS 3.0 配音 + 字词时间轴' },
  { key: 'posters', label: 'Pillow 生成封面 / 参数对比 / 讲解图' },
  { key: 'motion', label: 'Pillow 语义动效（高亮 / 局部放大）' },
  { key: 'render', label: 'FFmpeg 字幕 / 配乐 / 混音 / 成片' },
];
const SCENE_KINDS = {
  cover: '封面对比', hook: '开场钩子', intro: '开场', params: '参数对比', param: '参数对比',
  diff: '差异讲解', differences: '差异讲解', guide: '购机导购', summary: '总结', outro: '结尾',
};
const POSTER_KEYS = { cover: '封面', params: '参数对比', diff: '差异讲解', guide: '购机导购', reused_compare: '复用对比图' };
const REVIEW_TEXT = { approved: '已通过', hold: '待定', rejected: '已退回' };

/* ---------------- 纯函数：阶段 / 进度 ---------------- */

function normStage(status) {
  const s = String(status || 'pending').toLowerCase();
  if (['done', 'completed', 'ok', 'success'].includes(s)) return 'done';
  if (['running', 'active', 'processing', 'in_progress'].includes(s)) return 'active';
  if (['failed', 'error'].includes(s)) return 'failed';
  if (s === 'skipped') return 'skipped';
  return 'pending';
}

function orderedStages(job) {
  const raw = Array.isArray(job.stages) ? job.stages : [];
  const byKey = new Map(raw.map((s) => [s.key, s]));
  const list = STAGES_DEFAULT.map((d) => {
    const s = byKey.get(d.key) || {};
    return { key: d.key, label: s.label || d.label, status: normStage(s.status), ms: s.ms, error: s.error || '' };
  });
  for (const s of raw) {
    if (!STAGES_DEFAULT.some((d) => d.key === s.key)) list.push({ key: s.key, label: s.label || s.key, status: normStage(s.status), ms: s.ms, error: s.error || '' });
  }
  return list;
}

function progressOf(job) {
  const n = Number(job.progress);
  if (Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
  return job.status === 'completed' ? 100 : 0;
}

function scriptSourceLabel(src) {
  const s = String(src || '').toLowerCase();
  if (s === 'llm') return 'DeepSeek 生成 · 经事实校验';
  if (s === 'template' || s === 'fallback' || s === 'rule') return '模板兜底 · 未经大模型';
  return src ? `来源：${src}` : '来源未标注';
}

function isBadReview(status) { return status === 'rejected' || status === 'hold'; }

/* ---------------- 纯函数：HTML ---------------- */

function stepHtml(list) {
  return `<div class="wb-steps">${list.map((s, i) => {
    const right = s.status === 'done' ? icon('check') : s.status === 'active' ? icon('refresh') : s.status === 'failed' ? icon('alert') : '';
    const ms = s.reused ? '复用 J' : s.status === 'done' ? (fmtMs(s.ms) || '已完成') : s.status === 'active' ? '进行中…' : s.status === 'failed' ? '失败' : s.status === 'skipped' ? '已跳过' : '等待中';
    return `<div class="wb-step wb-step--${s.status}" title="${esc(s.label)}${s.error ? '：' + esc(s.error) : ''}">
      <div class="wb-step-top"><span class="wb-step-no">${i + 1}</span>${right}</div>
      <div class="wb-step-label">${esc(s.label)}</div>
      <div class="wb-step-ms">${esc(ms)}</div>
    </div>`;
  }).join('')}</div>
  <div class="wb-steps-legend"><span><i class="ok"></i>已完成</span><span><i class="run"></i>进行中</span><span><i class="bad"></i>失败</span><span><i></i>等待中</span><span style="margin-left:auto">6 阶段真实执行记录 · 每 1.5 秒轮询</span></div>`;
}

function progressHtml(state, job) {
  const stages = orderedStages(job);
  const pct = progressOf(job);
  const isActive = job.status === 'running' || job.status === 'queued';
  const isFailed = job.status === 'failed';
  const isDone = job.status === 'completed';
  const cur = stages.find((s) => s.status === 'active');
  const dot = isDone ? 'ok' : isFailed ? 'err' : isActive ? (job.status === 'running' ? 'warn' : 'muted') : 'muted';
  const statusText = isDone ? '已完成' : isFailed ? '生成失败' : job.status === 'running' ? `生成中 · 当前阶段：${cur ? cur.label : '准备中'}` : job.status === 'queued' ? '排队中 · 等待执行' : (job.stage_label || job.status || '处理中');
  const barCls = isFailed ? 'wb-progress-bar--failed' : (isActive && pct <= 0 ? 'wb-progress-bar--indeterminate' : '');
  return `<div class="wb-progress-box">
    <div class="wb-progress-top">
      <span class="wb-progress-status"><span class="wb-dot wb-dot--${dot} ${isActive ? 'wb-dot--pulse' : ''}"></span>${esc(statusText)}</span>
      <span class="wb-progress-pct">${pct}<small>%</small></span>
    </div>
    <div class="wb-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="任务进度"><div class="wb-progress-bar ${barCls}" style="width:${pct}%"></div></div>
    <div class="wb-progress-meta"><span>任务 ${esc(job.id || '')}</span><span>${state.pollError ? `<span class="wb-poll-warn">${icon('alert')} ${esc(state.pollError)}，正在重试…</span>` : (isActive ? '自动刷新中，每 1.5 秒轮询任务状态' : (isDone ? '全部 6 个阶段已完成' : ''))}</span></div>
    ${stepHtml(stages)}
  </div>`;
}

function reviewCardHtml(state, job) {
  const review = job.review || null;
  const canReview = job.status === 'completed';
  const current = review
    ? `<div class="wb-review-current">${reviewBadge(review.status, review.label)}<div><div>${review.feedback ? esc(review.feedback) : '<span class="wb-muted">未填写审核意见</span>'}</div><small>${esc(review.reviewer || '运营者')} · ${esc(fmtDateTime(review.reviewed_at))}</small></div></div>`
    : (canReview
      ? `<div class="wb-review-current"><span class="wb-badge wb-badge--warn">待审核</span><div>还没有审核记录，请在下方选择审核结论。<small>审核只写入工作台任务库，不写回图库、不写角色记忆或 B站小π审核账本</small></div></div>`
      : `<div class="wb-review-current"><span class="wb-badge wb-badge--muted">待成片</span><div>任务完成后才可审核。</div></div>`);
  return `<div class="wb-subcard">
    <div class="wb-subcard-head"><h3>${icon('shield')}审核</h3><span class="wb-muted">${esc(review ? review.label : (canReview ? '待审核' : '未完成'))}</span></div>
    ${current}
    ${canReview ? `<textarea class="wb-review-feedback" id="xhsReviewFeedback" rows="3" placeholder="填写审核意见（退回 / 待定时建议说明原因；会随任务记录）"></textarea>
      <div class="wb-review-btns">
        <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-review="approved">${icon('check')} 通过</button>
        <button type="button" class="wb-btn wb-btn--warn wb-btn--sm" data-review="hold">${icon('info')} 待定</button>
        <button type="button" class="wb-btn wb-btn--danger wb-btn--sm" data-review="rejected">${icon('x')} 退回</button>
      </div>` : ''}
    <p class="wb-review-hint">审核结果写入工作台自有 xhs_jobs.db；不写角色长期记忆、不写 B站小π审核账本、不写图库。</p>
  </div>`;
}

function costCardHtml(job) {
  if (!SHOW_COST) return '';
  const c = job.cost || {};
  const breakdown = Array.isArray(c.breakdown) ? c.breakdown : [];
  const total = c.total_cny != null ? c.total_cny : job.cost_cny;
  return `<div class="wb-subcard">
    <div class="wb-subcard-head"><h3>${icon('wallet')}生产成本 <span class="wb-badge wb-badge--warn" style="margin-left:2px">估算</span></h3><span class="wb-muted">${c.estimated === false ? '实际记录' : '估算 · 非对账'}</span></div>
    <div class="wb-cost-line"><span class="wb-cost-line-total">${esc(fmtCny(total))}</span></div>
    <div class="wb-cost-line-note">${c.estimated === false ? '按实际用量记录。' : '按任务成本账本估算，非对账账单；不含人工与本机电费。'}</div>
    <div class="wb-breakdown">${breakdown.length ? breakdown.map((b) => `<div class="wb-breakdown-row"><div><div class="wb-breakdown-name">${esc(b.name || '费用项')}</div>${b.note ? `<div class="wb-breakdown-note">${esc(b.note)}</div>` : ''}</div><div class="wb-breakdown-amount">${esc(fmtCny(b.amount_cny ?? 0))}</div></div>`).join('') : '<div class="wb-muted" style="font-size:11.5px">暂无费用明细</div>'}</div>
  </div>`;
}

function compareMiniHtml(co) {
  if (!co) return '';
  const params = Array.isArray(co.params) ? co.params : [];
  const img = co.image_url
    ? `<button type="button" class="wb-compare-mini-img" data-act="preview-compare" data-url="${esc(co.image_url)}" title="点击预览复用的对比图" aria-label="预览复用的参数对比图"><img src="${esc(co.image_url)}" alt="复用的参数对比图" loading="lazy"></button>`
    : '';
  return `<div class="wb-subcard">
    <div class="wb-subcard-head"><h3>${icon('compare')}带入的参数对比</h3><span class="wb-muted">来自小红书平台运营</span></div>
    <div class="wb-compare-mini">${img}
      <div class="wb-compare-mini-main">
        <div class="wb-compare-mini-models">${esc(co.left || '—')}<span class="vs">VS</span>${esc(co.right || '—')}</div>
        ${params.length ? `<div class="wb-compare-mini-chips">${params.map((p) => `<span class="wb-chip">${esc(p)}</span>`).join('')}</div>` : ''}
        ${co.summary ? `<div class="wb-compare-mini-summary">${rich(co.summary)}</div>` : ''}
      </div>
    </div>
    ${!co.image_url ? `<div class="wb-alert wb-alert--warn" style="margin-top:8px">${icon('alert')}<span>带入的对比图未能复用，成片中的参数对比图按实时参数重新生成；参数与结论仍已带入讲解稿。</span></div>` : ''}
  </div>`;
}

function postersHtml(job) {
  const images = Array.isArray(job.images) ? job.images : [];
  if (!images.length) {
    return `<section class="wb-card"><div class="wb-posters-head"><h3>${icon('gallery')}图文素材</h3><span>0 张</span></div><div class="wb-alert wb-alert--warn">${icon('alert')}<span>任务已完成，但详情里暂时没有图片文件。可尝试「重新生成」，或检查任务产物是否完整。</span></div></section>`;
  }
  const posterTitle = images.length === 4 ? '四图素材' : '图文素材';
  const dimNote = images[0] && images[0].width && images[0].height && images.every((it) => it.width === images[0].width && it.height === images[0].height) ? `${images[0].width}×${images[0].height}` : '原图尺寸';
  const cards = images.map((it, idx) => {
    const key = it.key || `image_${idx + 1}`;
    const label = it.label || POSTER_KEYS[key] || `图 ${idx + 1}`;
    const full = it.url || it.preview_url || '';
    const preview = it.preview_url || it.url || '';
    const dl = it.download_url || full;
    const fname = `${job.id || 'xhs'}_${key}.png`;
    const dim = it.width && it.height ? `${it.width}×${it.height}px` : (it.width ? `宽 ${it.width}px` : '原图尺寸');
    const dataAttrs = `data-act="preview-image" data-url="${esc(full)}" data-label="${esc(label)}" data-download="${esc(dl)}" data-filename="${esc(fname)}" data-kind="${esc(key)}"`;
    return `<div class="wb-poster">
      <div class="wb-poster-img" ${dataAttrs} role="button" tabindex="0" aria-label="预览${esc(label)}大图">
        <img src="${esc(preview)}" alt="${esc(label)}" loading="lazy" data-fallback="${esc(full)}">
        <span class="wb-poster-key">${esc(POSTER_KEYS[key] || key)}</span>
      </div>
      <div class="wb-poster-info">
        <div class="wb-poster-label">${esc(label)}</div>
        <div class="wb-poster-dim">${esc(dim)}</div>
        <div class="wb-poster-actions">
          <button type="button" class="wb-btn wb-btn--ghost" ${dataAttrs}>${icon('search')} 预览</button>
          <a class="wb-btn wb-btn--soft" href="${esc(dl)}" download="${esc(fname)}">${icon('download')} 下载</a>
        </div>
      </div>
    </div>`;
  }).join('');
  return `<section class="wb-card">
    <div class="wb-posters-head"><h3>${icon('gallery')}${posterTitle} <span class="wb-count" style="font-size:11px;font-weight:600;color:var(--wb-ink-3);background:#f1f5f3;border-radius:99px;padding:1px 7px">${images.length}</span></h3><span>单图预览大图 / 下载原图 · ${dimNote}</span></div>
    <div class="wb-posters">${cards}</div>
    <p class="wb-review-hint" style="margin-top:10px">${icon('info')} 点击图片可放大预览；「下载」保存 PNG 原图。${images.some((i) => i.key === 'reused_compare') ? '末尾的复用对比图来自「小红书平台运营」带入的对比输出。' : ''}</p>
  </section>`;
}

function scriptHtml(job) {
  const script = job.script || {};
  const scenes = Array.isArray(script.scenes) ? script.scenes : [];
  const warnings = Array.isArray(script.warnings) ? script.warnings : [];
  return `<section class="wb-card">
    <div class="wb-subcard-head" style="margin-bottom:10px"><h3 style="font-size:14.5px">${icon('doc')}讲解稿</h3><span class="wb-muted">${esc(scriptSourceLabel(script.source))}</span></div>
    ${script.title ? `<div class="wb-script-title">${esc(script.title)}</div>` : ''}
    ${script.hook ? `<div class="wb-hook-label">开场钩子</div><div class="wb-script-hook">${esc(script.hook)}</div>` : ''}
    <div class="wb-scenes">${scenes.length ? scenes.map((sc, i) => `<div class="wb-scene"><span class="wb-scene-no">${String(i + 1).padStart(2, '0')}</span><div class="wb-scene-body"><div class="wb-scene-head"><span class="wb-scene-kind">${esc(SCENE_KINDS[sc.id] || sc.label || sc.id || '讲解')}</span><span class="wb-scene-id">${esc(sc.id || '')}</span></div><div class="wb-scene-text">${esc(sc.narration || '')}</div></div></div>`).join('') : '<p class="wb-muted" style="font-size:12px">暂无讲解稿数据；任务完成并产出 script.json 后会显示。</p>'}</div>
    ${warnings.length ? `<div class="wb-warn-list">${warnings.map((w) => `<div class="wb-warn-item">${icon('alert')}<span>${esc(String(w))}</span></div>`).join('')}</div>` : ''}
  </section>`;
}

function timingHtml(job) {
  const t = job.timing || {};
  const subs = Array.isArray(t.subtitles) ? t.subtitles : [];
  const warnings = Array.isArray(t.warnings) ? t.warnings : [];
  const totalDur = t.total_duration != null ? t.total_duration : job.duration;
  return `<section class="wb-card">
    <div class="wb-subcard-head" style="margin-bottom:10px"><h3 style="font-size:14.5px">${icon('volume')}配音与字幕</h3><span class="wb-muted">${subs.length} 条字幕时间轴</span></div>
    <dl class="wb-voice-facts">
      <div class="wb-fact"><dt>配音引擎</dt><dd>${esc(t.engine || 'Seed TTS 3.0')}</dd></div>
      <div class="wb-fact"><dt>声音</dt><dd>${esc(t.voice_label || (job.voice_label || '—'))}</dd></div>
      <div class="wb-fact"><dt>语速</dt><dd>${t.speed != null ? esc(t.speed) + '×' : '—'}</dd></div>
      <div class="wb-fact"><dt>成片时长</dt><dd>${totalDur != null ? esc(fmtDuration(totalDur)) : '—'}</dd></div>
    </dl>
    ${t.voice ? `<div class="wb-voice-quote" style="margin-bottom:9px"><span class="wb-muted">voice_id：</span><span class="wb-mono">${esc(t.voice)}</span></div>` : ''}
    <div class="wb-subs-head"><span>字幕时间轴（字词级对齐生成）</span><span>${subs.length} 条</span></div>
    ${subs.length ? `<div class="wb-subs">${subs.map((s) => `<div class="wb-sub-row"><span class="wb-sub-time">${esc(fmtSrtTime(s.start ?? s.start_time ?? 0))}–${esc(fmtSrtTime(s.end ?? s.end_time ?? 0))}</span><span class="wb-sub-text">${esc(s.text || '')}</span></div>`).join('')}</div>` : `<div class="wb-alert wb-alert--info">${icon('info')}<span>暂无字幕时间轴数据；任务可能未记录 timing，或成片仍在生成。</span></div>`}
    ${warnings.length ? `<div class="wb-warn-list">${warnings.map((w) => `<div class="wb-warn-item">${icon('alert')}<span>${esc(String(w))}</span></div>`).join('')}</div>` : ''}
  </section>`;
}

function videoColHtml(job) {
  if (!job.video_url) {
    return `<div class="wb-video-col"><div class="wb-video-empty">${icon('film')}<span>成片尚未生成</span></div></div>`;
  }
  const r = job.result || {};
  const specs = [];
  if (r.width && r.height) specs.push(`${r.width}×${r.height}`);
  if (r.fps) specs.push(`${r.fps} fps`);
  if (r.duration != null) specs.push(`时长 ${fmtDuration(r.duration)}`);
  if (r.video_codec) specs.push(String(r.video_codec).toUpperCase());
  if (r.audio_codec) specs.push(`${String(r.audio_codec).toUpperCase()}${r.has_audio === false ? '（无音轨）' : ''}`);
  if (r.size_bytes) specs.push(fmtBytes(r.size_bytes));
  return `<div class="wb-video-col">
    <div class="wb-video-frame">
      <video controls preload="metadata" playsinline poster="${esc(job.cover_url || '')}" src="${esc(job.video_url)}"></video>
    </div>
    <div class="wb-video-actions">
      <a class="wb-btn wb-btn--primary wb-btn--sm" href="${esc(job.download_url || job.video_url)}" download="${esc((job.id || 'xhs') + '.mp4')}">${icon('download')} 下载成片 MP4</a>
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="preview-video" data-url="${esc(job.video_url)}" data-poster="${esc(job.cover_url || '')}" data-download="${esc(job.download_url || job.video_url)}" data-title="${esc(job.title || '成片预览')}">${icon('external')} 放大播放</button>
    </div>
    ${specs.length ? `<div class="wb-video-specs">${specs.map((s) => `<span class="wb-chip">${esc(s)}</span>`).join('')}</div>` : ''}
    ${job.duration != null ? `<div class="wb-review-hint" style="margin-top:2px">成片时长 ${esc(fmtDuration(job.duration))} · ${r.width && r.height ? esc(r.width + '×' + r.height) : '竖屏'}${job.publish && job.publish.status === 'published' ? ` · 已发布小红书（${esc(job.publish.visibility || '公开可见')}）` : ' · 仅在工作台预览，未对外发布'}</div>` : ''}
    ${job.publish && job.publish.status === 'published' ? `<div class="wb-sc-publish" style="margin-top:8px">${icon('check')} 已发布到小红书 · note_id <span class="wb-mono">${esc(job.publish.note_id || '—')}</span>${job.publish.published_at ? ` · ${esc(job.publish.published_at)}` : ''}${job.publish.is_ai_generated ? ' · 已声明 AI 合成' : ''}<br><a class="wb-btn wb-btn--primary wb-btn--sm" style="margin-top:6px" href="${esc(job.publish.share_url || job.publish.url || '#')}" target="_blank" rel="noopener">打开小红书笔记 ${icon('arrow-right')}</a></div>` : ''}
  </div>`;
}

function jobDetailHtml(state, job) {
  const isDone = job.status === 'completed';
  const isFailed = job.status === 'failed';
  const review = job.review || null;
  const co = job.compare_output || null;
  const title = job.title || `${job.model_a || ''} vs ${job.model_b || ''}：真实参数对比`;
  const reviewBadgeHtml = review ? reviewBadge(review.status, review.label) : (isDone ? '<span class="wb-badge wb-badge--warn">待审核</span>' : '');
  const warningsAll = Array.isArray(job.warnings) ? job.warnings : [];
  const genWarnings = warningsAll.filter((w) => !/DeepSeek|脚本|模板|讲解稿|fallback/i.test(String(w)));

  const header = `<div class="wb-job-head">
      <div class="wb-job-head-main">
        ${state.isDetail ? `<a class="wb-job-back" href="#/xhs/video">${icon('chevron-left')} 返回图文视频制作台</a>` : ''}
        <div class="wb-job-title">${esc(title)}</div>
        <div class="wb-job-sub"><span>${esc(job.model_a || '—')} <span style="color:var(--wb-ink-4);font-size:10px">VS</span> ${esc(job.model_b || '—')}</span><span>·</span><span>创建于 ${esc(fmtDateTime(job.created_at))}</span>${job.duration != null ? `<span>·</span><span>时长 ${esc(fmtDuration(job.duration))}</span>` : ''}</div>
        <div class="wb-job-badges">${platformBadge('xhs', '小红书')}${statusBadge(job.status, job.status_label || job.stage_label)}${reviewBadgeHtml}${co ? '<span class="wb-badge wb-badge--jade">已带入对比结果</span>' : ''}<span class="wb-job-id">${esc(job.id || '')}</span></div>
      </div>
      <div class="wb-job-actions">
        <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="refresh-job">${icon('refresh')} 刷新进度</button>
        ${(isDone || isFailed) ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="regen" ${state.busy ? 'disabled' : ''}>${icon('refresh')} 重新生成</button>` : ''}
        ${job.video_url ? `<a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(job.video_url)}" target="_blank" rel="noopener">${icon('external')} 新窗口看成片</a>` : ''}
      </div>
    </div>`;

  let body = '';
  if (state.actionError) body += `<div class="wb-alert wb-alert--err wb-job-error">${icon('alert')}<div>${esc(state.actionError)}</div></div>`;
  body += progressHtml(state, job);

  if (isFailed) {
    body += `<div class="wb-alert wb-alert--err wb-job-error">${icon('alert')}<div><strong>生成失败：</strong>${esc(job.error || '任务未提供具体失败原因，请查看任务记录或稍后重试。')}</div></div>
      <div class="wb-job-waiting" style="margin-top:10px;border-style:solid;background:#fffaf9;border-color:#f1d5d0">${icon('info')}<div>失败任务不会产出成片。可点击右上角「重新生成」以相同机型与带入对比结果新建一条任务；旧任务会保留在历史任务中。</div></div>`;
  } else if (!isDone) {
    body += `<div class="wb-job-waiting" style="margin-top:12px"><span class="wb-spinner"></span><div><b>${job.status === 'queued' ? '任务已进入队列，等待开始…' : (state.pollError ? '状态刷新暂时失败，正在自动重试…' : '正在生成图文视频…')}</b><br>6 个阶段依次执行：真实参数与白底图 → 讲解稿 → Seed TTS 3.0 配音 → 四图 → MG 动效 → FFmpeg 成片。页面每 1.5 秒自动刷新，完成后会自动展示成片、四图与审核入口。</div></div>`;
  }

  let results = '';
  if (isDone) {
    results = `
      <div class="wb-result-grid">
        ${videoColHtml(job)}
        <div class="wb-side-stack">
          ${reviewCardHtml(state, job)}
          ${costCardHtml(job)}
          ${compareMiniHtml(co)}
        </div>
      </div>
      ${postersHtml(job)}
      <div class="wb-detail-grid">
        ${scriptHtml(job)}
        ${timingHtml(job)}
      </div>
      ${genWarnings.length ? `<div class="wb-alert wb-alert--warn">${icon('alert')}<div><strong>任务提示：</strong>${genWarnings.map((w) => esc(String(w))).join('；')}</div></div>` : ''}`;
  }

  return `<div class="wb-job">
    <section class="wb-card wb-job-card">${header}${body}</section>
    ${results}
  </div>`;
}

/* ---------------- 视图主体 ---------------- */

export async function renderXhsVideo(root, ctx) {
  const state = {
    isDetail: !!ctx.id,
    jobId: ctx.id || '',
    carryId: ctx.query.get('carry') || '',
    carry: null, carryError: '', carryLoading: false,
    available: false, checking: true, health: null, serviceError: '',
    jobs: [], jobsLoading: true, jobsError: '',
    job: null, jobLoading: false, jobError: '', pollError: '', pollTimer: null, pollFails: 0, disposed: false,
    selected: { a: null, b: null },
    creating: false, createError: '', actionError: '', busy: false, implicitLatest: false,
    autoTimer: null, pickTimers: [],
  };

  root.innerHTML = `<div class="wb-card wb-sc-entry"><span class="wb-sc-entry-text">${icon('spark')}<b>3C 号首跑 & MG v2 优化对比</b> · 华为 Mate 80 vs Mate 90 首条视频 · vivo X300 重制旧/新版本并排 · 热词调研</span><a class="wb-btn wb-btn--soft wb-btn--sm" href="#/xhs/showcase">查看首跑记录 ${icon('arrow-right')}</a></div>
  <div class="wb-xhs-layout">
    <div class="wb-xhs-main">
      <div id="xhsService"></div>
      <div id="xhsComposer"></div>
      <div id="xhsDetail"></div>
    </div>
    <aside class="wb-xhs-side">
      <div class="wb-card wb-history-card">
        <div class="wb-history-head">
          <h3>${icon('clock')}历史任务 <span class="wb-count" id="xhsHistoryCount">—</span></h3>
          <span id="xhsNewJobSlot"></span>
        </div>
        <div class="wb-history-list" id="xhsHistory"></div>
        <div id="xhsHistoryFoot"></div>
      </div>
      <div class="wb-card" style="padding:12px 14px">
        <div class="wb-history-more" style="border:0;padding:0;margin:0">${icon('info')}<span>历史任务来自 <span class="wb-mono">GET /api/xhs/jobs?limit=30</span>，按创建时间倒序；点击任一任务查看 6 阶段进度、成片、四图与审核。</span></div>
      </div>
    </aside>
  </div>`;

  onCleanup(() => {
    state.disposed = true;
    clearTimeout(state.pollTimer);
    clearTimeout(state.autoTimer);
    state.pickTimers.forEach((t) => clearTimeout(t));
  });

  const q = (sel) => root.querySelector(sel);
  const alive = () => !state.disposed && ctx.alive();

  /* ---------- 服务健康 ---------- */

  async function checkService() {
    try {
      const h = await api('/api/xhs/health', { timeout: 12000 });
      if (!h || h.ok === false) { const e = new Error('健康检查返回未就绪'); e.detail = (h && h.detail) || '服务未就绪'; throw e; }
      state.available = true; state.health = h; state.serviceError = '';
    } catch (e) {
      state.available = false; state.health = null;
      state.serviceError = e.status === 404
        ? '工作台网关尚未挂载 /api/xhs/*（HTTP 404）'
        : errorDetail(e, '小红书图文视频服务健康检查失败');
    }
    state.checking = false;
  }

  function paintService() {
    const el = q('#xhsService');
    if (!el) return;
    if (state.available) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    if (state.checking) {
      el.innerHTML = `<div class="wb-card" style="margin-bottom:14px"><div class="wb-module-loading" style="padding:14px"><span class="wb-spinner"></span>正在检查小红书图文视频服务…</div></div>`;
      return;
    }
    el.innerHTML = `<div class="wb-service-banner" role="status">
      <span class="wb-banner-ico">${icon('alert')}</span>
      <div><strong>小红书图文视频服务尚未就绪</strong><p>${esc(state.serviceError || '接口暂不可用')}。页面已就绪：服务上线后点击「重试」即可加载历史任务与创建入口，也可以先使用参数对比、B站运营与公共资源。页面每 8 秒自动重试一次。</p></div>
      <div class="wb-banner-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="retry-service">${icon('refresh')} 重试</button></div>
    </div>`;
    el.querySelector('[data-act="retry-service"]')?.addEventListener('click', () => retryService(true));
  }

  /* ---------- 历史任务 ---------- */

  function historyItemHtml(j, active) {
    const title = j.title || `${j.model_a || ''} vs ${j.model_b || ''}`;
    const review = j.review || null;
    const reviewHtml = review ? reviewBadge(review.status, review.label) : (j.status === 'completed' ? '<span class="wb-badge wb-badge--warn">待审核</span>' : '');
    const thumb = j.cover_url
      ? `<img src="${esc(j.cover_url)}" alt="" loading="lazy">`
      : (j.status === 'failed' ? icon('alert') : icon('video'));
    return `<a class="wb-history-item${active ? ' is-active' : ''}" href="#/xhs/video/${encodeURIComponent(j.id)}" title="${esc(title)}">
      <div class="wb-history-thumb">${thumb}</div>
      <div class="wb-history-main">
        <div class="wb-history-title">${esc(title)}</div>
        <div class="wb-history-meta">${esc(j.model_a || '')} vs ${esc(j.model_b || '')} · ${esc(fmtDateTime(j.created_at, { short: true }))}</div>
        <div class="wb-history-badges">${statusBadge(j.status, j.status_label || j.stage_label)}${reviewHtml}${SHOW_COST && j.cost_cny != null ? `<span class="wb-badge wb-badge--muted">${esc(fmtCny(j.cost_cny))}</span>` : ''}</div>
      </div>
    </a>`;
  }

  function paintHistory() {
    const el = q('#xhsHistory'); const cnt = q('#xhsHistoryCount'); const foot = q('#xhsHistoryFoot');
    if (!el) return;
    if (cnt) cnt.textContent = state.jobsLoading ? '…' : String(state.jobs.length);
    if (state.jobsLoading && !state.jobs.length) { el.innerHTML = `<div class="wb-loading-row"><span class="wb-spinner"></span>正在加载历史任务…</div>`; if (foot) foot.innerHTML = ''; return; }
    if (!state.available && !state.jobs.length) {
      el.innerHTML = `<div class="wb-error" style="padding:20px 10px"><span class="wb-empty-icon">${icon('alert')}</span><strong>服务未就绪</strong><p>${esc(state.serviceError || '小红书图文视频服务暂不可用')}</p><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-hist-retry>${icon('refresh')} 重试</button></div>`;
      el.querySelector('[data-hist-retry]')?.addEventListener('click', () => retryService(true));
      if (foot) foot.innerHTML = '';
      return;
    }
    if (state.jobsError) {
      el.innerHTML = errorBlock(state.jobsError, { title: '历史任务加载失败' });
      el.querySelector('[data-retry]')?.addEventListener('click', () => loadJobs());
      if (foot) foot.innerHTML = '';
      return;
    }
    if (!state.jobs.length) {
      el.innerHTML = `<div class="wb-empty wb-history-empty"><span class="wb-empty-icon">${icon('film')}</span><strong>还没有任务</strong><p>在左侧选择两款机型并点击「生成图文视频」，创建第一条小红书任务。</p></div>`;
      if (foot) foot.innerHTML = '';
      return;
    }
    const seen = new Set();
    const uniq = state.jobs.filter((j) => { if (!j || !j.id || seen.has(j.id)) return false; seen.add(j.id); return true; });
    el.innerHTML = uniq.map((j) => historyItemHtml(j, String(j.id) === String(state.jobId))).join('');
    if (foot) foot.innerHTML = `<div class="wb-history-more">${icon('info')}<span>单任务队列 · 同时只允许 1 个任务生成中；共显示最近 ${uniq.length} 条。</span></div>`;
  }

  async function loadJobs() {
    state.jobsLoading = true;
    state.jobsError = '';
    paintHistory();
    try {
      const d = await api('/api/xhs/jobs?limit=30', { timeout: 15000 });
      if (!alive()) return;
      state.jobs = Array.isArray(d && d.items) ? d.items : [];
      state.jobsLoading = false;
      paintHistory();
    } catch (e) {
      if (!alive()) return;
      state.jobsLoading = false;
      state.jobsError = errorDetail(e, '历史任务加载失败');
      paintHistory();
    }
  }

  /* ---------- 带入对比结果 ---------- */

  async function loadCarry() {
    if (!state.carryId) return;
    state.carryLoading = true; state.carryError = '';
    paintCarry();
    try {
      const c = await api('/api/wb/compare-carry/' + encodeURIComponent(state.carryId), { timeout: 15000 });
      if (!alive()) return;
      state.carry = c; state.carryLoading = false; state.carryError = '';
      state.selected.a = { model_id: String(c.left_id || ''), model: c.left || '', brand: '', launch_time: '', thumb: '' };
      state.selected.b = { model_id: String(c.right_id || ''), model: c.right || '', brand: '', launch_time: '', thumb: '' };
      paintCarry();
      paintPicker('a'); paintPicker('b');
      updateCreateBtn(); paintCreateError();
    } catch (e) {
      if (!alive()) return;
      state.carryLoading = false; state.carry = null;
      state.carryError = e.status === 404 ? '带入记录不存在或已失效（可能已被清理）' : errorDetail(e, '带入的对比结果加载失败');
      paintCarry();
      paintCreateError();
    }
  }

  function detachCarry(message) {
    state.carry = null; state.carryId = ''; state.carryError = '';
    try {
      const raw = String(location.hash || '').replace(/^#\/?/, '');
      const qi = raw.indexOf('?');
      if (qi >= 0) {
        const qs = new URLSearchParams(raw.slice(qi + 1));
        qs.delete('carry');
        const rest = qs.toString();
        history.replaceState(null, '', '#/' + raw.slice(0, qi) + (rest ? '?' + rest : ''));
      }
    } catch { /* 忽略 URL 清理失败 */ }
    paintCarry();
    if (message) showToast(message, 'info', 3000);
  }

  function paintCarry() {
    const el = q('#xhsCarrySlot');
    if (!el) return;
    if (!state.carryId && !state.carry && !state.carryError && !state.carryLoading) { el.innerHTML = ''; return; }
    if (state.carryLoading) {
      el.innerHTML = `<div class="wb-carry"><div class="wb-carry-head"><span class="wb-badge wb-badge--jade">带入对比结果</span><span class="wb-carry-sub">正在读取带入的对比图与结论…</span></div><div class="wb-loading-row" style="padding:12px"><span class="wb-spinner"></span>读取带入记录</div></div>`;
      return;
    }
    if (state.carryError) {
      el.innerHTML = `<div class="wb-carry wb-carry--error">
        <div class="wb-carry-head"><span class="wb-badge wb-badge--err">${icon('alert')}带入失败</span><span class="wb-carry-sub">${esc(state.carryId || '')}</span><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-carry-retry>${icon('refresh')} 重试</button></div>
        <div class="wb-carry-body"><div class="wb-carry-info"><div class="wb-carry-models">没能读取这次带入的对比结果</div><div class="wb-carry-summary" style="color:var(--wb-red)">${esc(state.carryError)}</div><div class="wb-carry-note">${icon('info')} 可以重试、回到小红书平台运营重新生成，或者直接移除带入、手动选择机型。</div><div style="display:flex;gap:6px;margin-top:9px;flex-wrap:wrap"><a class="wb-btn wb-btn--primary wb-btn--sm" href="#/xhs/platform">去小红书平台运营 ${icon('arrow-right')}</a><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-carry-remove>不使用带入</button></div></div></div>
      </div>`;
      el.querySelector('[data-carry-retry]')?.addEventListener('click', () => loadCarry());
      el.querySelector('[data-carry-remove]')?.addEventListener('click', () => { detachCarry('已移除带入的对比结果，可手动选择机型'); updateCreateBtn(); paintCreateError(); });
      return;
    }
    const c = state.carry;
    if (!c) { el.innerHTML = ''; return; }
    const params = Array.isArray(c.params) ? c.params : [];
    const img = c.image_url
      ? `<button type="button" class="wb-carry-img" data-carry-preview data-url="${esc(c.image_url)}" data-label="${esc((c.left || '') + ' vs ' + (c.right || '') + ' · 带入对比图')}" title="点击预览带入的对比图" aria-label="预览带入的对比图"><img src="${esc(c.image_url)}" alt="带入的对比图" loading="lazy"></button>`
      : `<span class="wb-carry-img wb-carry-img--empty">${icon('compare')}</span>`;
    el.innerHTML = `<div class="wb-carry">
      <div class="wb-carry-head"><span class="wb-badge wb-badge--jade">${icon('check')}已带入对比结果</span><span class="wb-carry-sub">来自「小红书平台运营」· ${esc(fmtDateTime(c.created_at, { short: true }))}</span><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-carry-remove>移除带入</button></div>
      <div class="wb-carry-body">
        ${img}
        <div class="wb-carry-info">
          <div class="wb-carry-models">${esc(c.left || state.selected.a?.model || '—')}<span class="vs">VS</span>${esc(c.right || state.selected.b?.model || '—')}</div>
          ${params.length ? `<div class="wb-carry-chips">${params.map((p) => `<span class="wb-chip">${esc(p)}</span>`).join('')}</div>` : ''}
          <div class="wb-carry-summary">${c.summary ? rich(c.summary) : '<span class="wb-muted">带入记录未包含对比结论；仍会带入对比图与勾选参数。</span>'}</div>
          <div class="wb-carry-note">${icon('info')} 带入后，对比图会作为「复用对比图」写入成片素材；已自动预填两款机型，可点击「更换」调整（更换后带入会被移除）。</div>
        </div>
      </div>
    </div>`;
    el.querySelector('[data-carry-remove]')?.addEventListener('click', () => { detachCarry('已移除带入的对比结果，可手动选择机型'); updateCreateBtn(); paintCreateError(); });
    el.querySelector('[data-carry-preview]')?.addEventListener('click', (ev) => {
      const btn = ev.currentTarget;
      openLightbox({ title: btn.dataset.label || '带入的对比图', src: btn.dataset.url, downloadUrl: btn.dataset.url, filename: 'reused_compare.png', note: '来自小红书平台运营 · 任务创建后将作为复用对比图写入成片素材' });
    });
  }

  /* ---------- 机型选择器 ---------- */

  function paintPicker(side) {
    const host = q(side === 'a' ? '#pickA' : '#pickB');
    if (!host) return;
    const selected = state.selected[side];
    const label = side === 'a' ? '主型号' : '对比型号';
    if (selected) {
      const thumb = selected.thumb ? `<img src="${esc(selected.thumb)}" alt="" loading="lazy">` : icon('models');
      const meta = [selected.brand, selected.launch_time, selected.model_id ? `ID ${selected.model_id}` : ''].filter(Boolean).join(' · ');
      host.innerHTML = `<div class="wb-field-label">${label}</div>
        <div class="wb-picked">
          <span class="wb-picked-thumb">${thumb}</span>
          <div class="wb-picked-main"><div class="wb-picked-name" title="${esc(selected.model)}">${esc(selected.model || '—')}</div><div class="wb-picked-meta">${esc(meta || '来自带入记录')}</div></div>
          <div class="wb-picked-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-pick-clear="${side}">更换</button></div>
        </div>`;
      host.querySelector('[data-pick-clear]')?.addEventListener('click', () => {
        state.selected[side] = null;
        if (state.carry) detachCarry('已更换机型，原带入的对比结果已移除');
        paintPicker(side); updateCreateBtn(); paintCreateError();
        setTimeout(() => { const inp = q(side === 'a' ? '#pickA input' : '#pickB input'); if (inp) inp.focus(); }, 0);
      });
      return;
    }
    const placeholder = side === 'a' ? '搜索主型号，如：小米 17、vivo X300' : '搜索对比型号，如：小米 17 Pro、OPPO Find X9';
    host.innerHTML = `<div class="wb-field-label">${label} <em>输入关键词搜索</em></div>
      <div class="wb-picker-input-wrap">${icon('search')}<input class="wb-picker-input" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(placeholder)}" aria-label="${label}搜索" aria-autocomplete="list"></div>
      <div class="wb-picker-menu" hidden role="listbox" aria-label="${label}候选"></div>`;
    const input = host.querySelector('input');
    const menu = host.querySelector('.wb-picker-menu');
    let seq = 0; let debounce = null; let items = []; let err = null;

    const close = () => { menu.hidden = true; };
    function renderMenu() {
      if (err) {
        menu.innerHTML = `<div class="wb-picker-msg is-error">${icon('alert')}<span>机型加载失败：${esc(errorDetail(err, '请稍后重试'))}</span><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-picker-retry>${icon('refresh')} 重试</button></div>`;
        const rb = menu.querySelector('[data-picker-retry]');
        rb?.addEventListener('mousedown', (e) => e.preventDefault());
        rb?.addEventListener('click', () => doSearch(input.value.trim()));
        return;
      }
      if (!items.length) {
        menu.innerHTML = `<div class="wb-picker-msg">没有找到匹配的机型，换个关键词试试（如只输入「小米」）</div>`;
        return;
      }
      menu.innerHTML = items.map((it) => {
        const thumb = it.images && it.images[0] && it.images[0].thumb_url
          ? `<img src="${esc(it.images[0].thumb_url)}" alt="" loading="lazy">`
          : icon('models');
        // 直接读图库 model-asset-table：原始字段为 model_params / images 数组
        const paramCount = it.param_count ?? (Array.isArray(it.model_params) ? it.model_params.length : 0);
        const imageCount = it.image_count ?? (Array.isArray(it.images) ? it.images.length : 0);
        return `<button type="button" class="wb-picker-item" role="option" data-model-id="${esc(it.model_id)}">
          <span class="wb-picker-item-thumb">${thumb}</span>
          <span class="wb-picker-item-main"><span class="wb-picker-item-name">${esc(it.model || '—')}</span><span class="wb-picker-item-meta">${esc(it.brand || '')} · ${esc(it.launch_time || '发布时间未知')} · ${esc(paramCount)} 项参数</span></span>
          <span class="wb-picker-item-tag">${esc(imageCount)} 图</span>
        </button>`;
      }).join('') + `<div class="wb-picker-foot">共 ${items.length} 个匹配 · 点击选择为「${label}」</div>`;
      menu.querySelectorAll('.wb-picker-item').forEach((btn) => {
        btn.addEventListener('mousedown', (e) => e.preventDefault());
        btn.addEventListener('click', () => {
          const it = items.find((x) => String(x.model_id) === btn.dataset.modelId);
          if (it) selectModel(side, it);
        });
      });
    }
    async function doSearch(text) {
      const my = ++seq;
      err = null;
      menu.hidden = false;
      menu.innerHTML = `<div class="wb-picker-msg"><span class="wb-spinner"></span>正在搜索机型…</div>`;
      try {
        const data = await api('/api/v1/coverage-module/model-asset-table?category=phone&q=' + encodeURIComponent(text) + '&limit=12&offset=0', { timeout: 15000 });
        if (my !== seq || state.disposed) return;
        items = Array.isArray(data.items) ? data.items : [];
        renderMenu();
      } catch (e) {
        if (my !== seq || state.disposed) return;
        err = e; items = [];
        renderMenu();
      }
    }
    input.addEventListener('focus', () => {
      document.querySelectorAll('.wb-picker-menu').forEach((m) => { if (m !== menu) m.hidden = true; });
      menu.hidden = false;
      if (!menu.innerHTML) doSearch(input.value.trim());
    });
    input.addEventListener('input', () => {
      clearTimeout(debounce);
      const text = input.value.trim();
      debounce = setTimeout(() => doSearch(text), 260);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); input.blur(); }
      if (e.key === 'Enter') e.preventDefault();
      if (e.key === 'ArrowDown') { e.preventDefault(); const first = menu.querySelector('.wb-picker-item'); if (first) first.focus(); }
    });
    input.addEventListener('blur', () => {
      setTimeout(() => { if (!host.contains(document.activeElement)) close(); }, 180);
    });
    state.pickTimers.push(debounce);
  }

  function selectModel(side, item) {
    const thumb = item.images && item.images[0] ? item.images[0].thumb_url : '';
    state.selected[side] = {
      model_id: String(item.model_id), model: item.model || '', brand: item.brand || '',
      launch_time: item.launch_time || '', thumb: thumb || '',
    };
    if (state.carry) {
      const a = state.selected.a; const b = state.selected.b;
      if (String(a?.model_id || '') !== String(state.carry.left_id || '') || String(b?.model_id || '') !== String(state.carry.right_id || '')) {
        detachCarry('已更换机型，原带入的对比结果已移除');
      }
    }
    paintPicker(side);
    updateCreateBtn();
    paintCreateError();
  }

  /* ---------- 创建任务 ---------- */

  function paintCreateError() {
    const el = q('#xhsCreateMsg');
    if (!el) return;
    let msg = state.createError;
    const a = state.selected.a; const b = state.selected.b;
    if (!msg && a && b && a.model_id === b.model_id) msg = '主型号与对比型号不能相同，请更换其中一个。';
    if (!msg && state.available && (!a || !b)) msg = '';
    el.innerHTML = msg ? `<div class="wb-alert wb-alert--err wb-form-error">${icon('alert')}<span>${esc(msg)}</span></div>` : '';
  }

  function updateCreateBtn() {
    const btn = q('#xhsCreateBtn');
    if (!btn) return;
    const a = state.selected.a; const b = state.selected.b;
    const same = !!(a && b && String(a.model_id) === String(b.model_id));
    btn.disabled = state.creating || !state.available || !a || !b || same || !a.model_id || !b.model_id;
    if (state.creating) btn.innerHTML = `<span class="wb-spinner wb-spinner--light"></span> 正在创建任务…`;
    else btn.innerHTML = `${icon('spark')} 生成图文视频`;
  }

  function paintComposer() {
    const el = q('#xhsComposer');
    if (!el) return;
    if (state.isDetail) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    // 若用户正在输入机型搜索词，重绘时保留焦点与关键词（boot 收尾/带入加载完成会触发重绘）
    const activeEl = document.activeElement;
    const focusSide = activeEl && el.contains(activeEl) && activeEl.matches('.wb-picker-input') ? (activeEl.closest('#pickA') ? 'a' : 'b') : null;
    const focusValue = focusSide ? activeEl.value : '';
    const voice = state.health && state.health.voice ? state.health.voice : null;
    const active = state.jobs.find((j) => j && ['running', 'queued'].includes(j.status));
    el.innerHTML = `<section class="wb-card wb-composer">
      <div class="wb-composer-head">
        <div><h2>${icon('spark')}新建图文视频</h2><p>选择两款真实机型：读取图库参数与 A 级白底图 → 讲解稿（DeepSeek + 事实校验）→ Seed TTS 3.0 配音 → 四张 1440×2560 图文卡片 → Pillow 语义 MG 动效 + FFmpeg 成片。</p></div>
        <span class="wb-badge wb-badge--jade">Seed TTS 3.0 · 1080×1920</span>
      </div>
      ${active ? `<div class="wb-alert wb-alert--info" style="margin-bottom:12px">${icon('clock')}<span>当前有任务正在进行中（<a href="#/xhs/video/${encodeURIComponent(active.id)}" style="text-decoration:underline;font-weight:600">${esc(active.title || active.id)}</a>）。单任务队列，需等它完成后再创建新任务。</span></div>` : ''}
      <div id="xhsCarrySlot"></div>
      <div class="wb-picker-grid">
        <div class="wb-picker" id="pickA"></div>
        <div class="wb-vs-badge" aria-hidden="true">VS</div>
        <div class="wb-picker" id="pickB"></div>
      </div>
      <div class="wb-compose-foot">
        <div class="wb-compose-note">${icon('info')}<span>讲解声：<b>${esc(voice ? voice.name : '小红书 · 图文视频讲解声')}</b>（${esc(voice ? voice.engine : 'Seed TTS 3.0')} · ${esc(voice ? voice.voice_label : '知性女声 3.0')}${voice && voice.speed ? ' · 语速 ' + esc(voice.speed) + '×' : ''}）。小红书独立讲解声，不复用角色声音卡；成片默认仅在工作台待审核，对外发布需运营者明确授权。</span></div>
        <div class="wb-compose-actions"><button type="button" class="wb-btn wb-btn--primary wb-btn--lg" id="xhsCreateBtn">${icon('spark')} 生成图文视频</button></div>
      </div>
      <div id="xhsCreateMsg"></div>
    </section>`;
    el.querySelector('#xhsCreateBtn')?.addEventListener('click', () => createJob());
    paintCarry();
    paintPicker('a');
    paintPicker('b');
    updateCreateBtn();
    paintCreateError();
    if (focusSide && !state.selected[focusSide]) {
      const inp = q(focusSide === 'a' ? '#pickA input' : '#pickB input');
      if (inp) {
        inp.focus();
        if (focusValue) { inp.value = focusValue; inp.dispatchEvent(new Event('input', { bubbles: true })); }
      }
    }
  }

  async function createJob() {
    if (state.creating || !state.available) return;
    const a = state.selected.a; const b = state.selected.b;
    if (!a || !b) { state.createError = '请先选择主型号与对比型号。'; paintCreateError(); return; }
    if (!a.model_id || !b.model_id) { state.createError = '带入记录缺少机型 ID，请重新选择机型后再创建。'; paintCreateError(); return; }
    if (String(a.model_id) === String(b.model_id)) { state.createError = '主型号与对比型号不能相同，请更换其中一个。'; paintCreateError(); return; }
    state.createError = ''; state.creating = true;
    paintCreateError(); updateCreateBtn();
    try {
      const options = { voice_key: 'xhs_explainer' };
      if (state.carry) {
        const c = state.carry;
        const leftId = String(c.left_id || a.model_id); const rightId = String(c.right_id || b.model_id);
        if (leftId === String(a.model_id) && rightId === String(b.model_id)) {
          options.compare_output = {
            id: c.id || undefined,
            left_id: leftId, right_id: rightId,
            left: c.left || a.model, right: c.right || b.model,
            params: Array.isArray(c.params) ? c.params : [],
            summary: c.summary || '',
            image_url: c.image_url || '',
            image_data_url: c.image_data_url || '',
          };
        }
      }
      const job = await api('/api/xhs/jobs', { method: 'POST', body: { model_a_id: a.model_id, model_b_id: b.model_id, options }, timeout: 40000 });
      if (!alive()) return;
      state.creating = false;
      showToast('任务已创建，开始生成图文视频', 'ok');
      const newId = (job && job.id) || '';
      if (newId) location.hash = '#/xhs/video/' + encodeURIComponent(newId);
      else { state.createError = '任务创建接口未返回任务 ID，请到历史任务中查看。'; paintCreateError(); loadJobs(); }
    } catch (e) {
      if (!alive()) return;
      state.creating = false;
      state.createError = e.status === 409
        ? (e.detail || '已有任务正在进行中，请等当前任务完成后再创建。')
        : ('创建任务失败：' + errorDetail(e, '请稍后重试'));
      updateCreateBtn(); paintCreateError();
      showToast(state.createError, 'error', 5200);
    }
  }

  /* ---------- 详情 / 轮询 ---------- */

  function paintDetail() {
    const el = q('#xhsDetail');
    if (!el) return;
    if (state.jobLoading && !state.job) {
      el.innerHTML = `<div class="wb-card"><div class="wb-loading-row"><span class="wb-spinner"></span>正在加载任务详情…</div>${Array.from({ length: 3 }).map(() => `<div class="wb-skel wb-skel-line" style="width:100%;height:30px;margin-bottom:9px"></div>`).join('')}</div>`;
      return;
    }
    if (state.jobError && !state.job) {
      el.innerHTML = `<div class="wb-card">${errorBlock(state.jobError, { title: '任务详情加载失败', retry: true })}${state.isDetail ? '<div style="text-align:center;margin-top:8px"><a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/video">返回图文视频制作台</a></div>' : ''}</div>`;
      el.querySelector('[data-retry]')?.addEventListener('click', () => { if (state.jobId) openJob(state.jobId); else boot(); });
      return;
    }
    if (!state.job) {
      if (!state.available && state.isDetail) {
        el.innerHTML = `<div class="wb-card"><div class="wb-error"><span class="wb-empty-icon">${icon('alert')}</span><strong>小红书图文视频服务尚未就绪</strong><p>${esc(state.serviceError || '接口暂不可用')}。${state.jobId ? '任务 ' + esc(state.jobId) + ' 暂时无法加载。' : ''}</p><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-detail-retry>${icon('refresh')} 重试加载服务</button></div></div>`;
        el.querySelector('[data-detail-retry]')?.addEventListener('click', () => retryService(true));
        return;
      }
      if (state.isDetail || state.carryId) { el.innerHTML = ''; return; }
      el.innerHTML = `<div class="wb-card">${emptyBlock({ iconName: 'video', title: '选择两款机型，生成第一条小红书图文视频', desc: '从上方选择主型号与对比型号，或先在小红书平台运营生成作品后点击「带入图文视频」带入。生成过程约 6 个阶段，完成后可在这里预览四图与成片并审核。', action: '<a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/platform">去小红书平台运营 ' + icon('arrow-right') + '</a>' })}</div>`;
      return;
    }
    el.innerHTML = jobDetailHtml(state, state.job);
    bindDetail(el);
  }

  function bindDetail(el) {
    // 图片缩略加载失败时回退到原图
    el.querySelectorAll('.wb-poster-img img').forEach((img) => {
      img.addEventListener('error', () => {
        const fb = img.dataset.fallback;
        if (fb && img.src !== fb && !img.dataset.fallbackUsed) { img.dataset.fallbackUsed = '1'; img.src = fb; }
      });
    });
    // 预览入口（卡片 / 按钮 / 键盘）
    el.querySelectorAll('[data-act="preview-image"]').forEach((node) => {
      const open = (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        openLightbox({ title: node.dataset.label || '图片预览', src: node.dataset.url, downloadUrl: node.dataset.download || node.dataset.url, filename: node.dataset.filename || '', note: `${state.job?.model_a || ''} vs ${state.job?.model_b || ''} · ${node.dataset.label || ''}` });
      };
      node.addEventListener('click', open);
      if (node.getAttribute('role') === 'button') node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); });
    });
    el.querySelector('[data-act="preview-compare"]')?.addEventListener('click', (ev) => {
      const b = ev.currentTarget;
      openLightbox({ title: '复用的参数对比图', src: b.dataset.url, downloadUrl: b.dataset.url, filename: `${state.job?.id || 'xhs'}_reused_compare.png`, note: '来自小红书平台运营 · 已作为复用对比图写入本任务素材' });
    });
    el.querySelector('[data-act="preview-video"]')?.addEventListener('click', (ev) => {
      const b = ev.currentTarget;
      openVideoModal({ title: b.dataset.title || '成片预览', src: b.dataset.url, poster: b.dataset.poster || '', downloadUrl: b.dataset.download || '', note: `小红书 · 图文视频 · ${fmtDuration(state.job?.duration)} · 1080×1920`, downloadName: `${state.job?.id || 'xhs'}.mp4` });
    });
    el.querySelector('[data-act="refresh-job"]')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      if (btn.disabled) return;
      btn.disabled = true; btn.classList.add('is-loading');
      await refreshJobOnce(true);
      if (btn.isConnected) { btn.disabled = false; btn.classList.remove('is-loading'); }
    });
    el.querySelector('[data-act="regen"]')?.addEventListener('click', () => regenerateJob());
    el.querySelectorAll('[data-review]').forEach((btn) => {
      btn.addEventListener('click', () => submitReview(btn.dataset.review, btn));
    });
  }

  async function refreshJobOnce(manual = false) {
    if (!state.jobId) return;
    clearTimeout(state.pollTimer);
    try {
      const job = await api('/api/xhs/jobs/' + encodeURIComponent(state.jobId), { timeout: 20000 });
      if (!alive()) return;
      state.job = job; state.jobLoading = false; state.jobError = ''; state.pollError = ''; state.pollFails = 0;
      paintDetail();
      if (manual) showToast('已刷新任务进度', 'ok', 1800);
      schedulePoll(job);
    } catch (e) {
      if (!alive()) return;
      if (!state.job) { state.jobLoading = false; state.jobError = e.status === 404 ? '任务不存在，或链接已失效（HTTP 404）' : errorDetail(e, '任务详情加载失败'); paintDetail(); return; }
      state.pollError = errorDetail(e, '状态刷新失败');
      paintDetail();
      if (manual) showToast('刷新失败：' + state.pollError, 'error');
      schedulePoll(state.job, 3000);
    }
  }

  async function openJob(id, { implicit = false } = {}) {
    state.jobId = id;
    state.implicitLatest = implicit;
    state.job = null; state.jobError = ''; state.jobLoading = true; state.pollError = ''; state.pollFails = 0; state.actionError = ''; state.busy = false;
    clearTimeout(state.pollTimer);
    paintDetail();
    paintHistory();
    try {
      const job = await api('/api/xhs/jobs/' + encodeURIComponent(id), { timeout: 20000 });
      if (!alive()) return;
      state.job = job; state.jobLoading = false; state.jobError = '';
      paintDetail();
      paintHistory();
      schedulePoll(job);
    } catch (e) {
      if (!alive()) return;
      state.jobLoading = false;
      state.jobError = e.status === 404 ? '任务不存在，或链接已失效（HTTP 404）' : errorDetail(e, '任务详情加载失败');
      paintDetail();
    }
  }

  function schedulePoll(job, delay = 1500) {
    clearTimeout(state.pollTimer);
    if (state.disposed || !job || !['queued', 'running'].includes(job.status)) return;
    state.pollTimer = setTimeout(async () => {
      if (state.disposed) return;
      try {
        const next = await api('/api/xhs/jobs/' + encodeURIComponent(state.jobId), { timeout: 15000 });
        if (!alive()) return;
        const prevStatus = state.job ? state.job.status : '';
        const changed = !state.job || next.status !== state.job.status || next.stage !== state.job.stage || next.progress !== state.job.progress || next.updated_at !== state.job.updated_at;
        state.pollFails = 0; state.pollError = ''; state.jobError = '';
        state.job = next;
        if (changed) paintDetail();
        if (next.status !== prevStatus && ['completed', 'failed'].includes(next.status)) {
          loadJobs();
          if (next.status === 'completed') showToast('图文视频已生成，可预览四图与成片并审核', 'ok', 4200);
          else showToast('任务生成失败，请查看失败原因', 'error', 4200);
        }
        if (['queued', 'running'].includes(next.status)) schedulePoll(next, 1500);
      } catch (e) {
        if (!alive()) return;
        if (e.status === 404) {
          state.job = null; state.jobError = '任务不存在或已被清理（HTTP 404）'; state.jobLoading = false;
          paintDetail();
          return;
        }
        state.pollFails = (state.pollFails || 0) + 1;
        state.pollError = errorDetail(e, '状态刷新失败');
        if (state.job) { paintDetail(); schedulePoll(state.job, Math.min(1500 * (state.pollFails + 1), 6000)); }
      }
    }, delay);
  }

  async function submitReview(status, btn) {
    if (state.busy || !state.job) return;
    const feedbackEl = q('#xhsReviewFeedback');
    const feedback = feedbackEl ? feedbackEl.value.trim() : '';
    state.busy = true;
    const all = Array.from(root.querySelectorAll('[data-review]'));
    all.forEach((b) => { b.disabled = true; });
    if (btn) btn.classList.add('is-busy');
    try {
      const res = await api('/api/xhs/jobs/' + encodeURIComponent(state.job.id) + '/review', { method: 'POST', body: { status, feedback, reviewer: '运营者' }, timeout: 25000 });
      if (!alive()) return;
      state.busy = false;
      state.actionError = '';
      let updated = res && res.job ? res.job : null;
      if (!updated) { try { updated = await api('/api/xhs/jobs/' + encodeURIComponent(state.job.id), { timeout: 15000 }); } catch { updated = null; } }
      if (updated) state.job = updated;
      else state.job = { ...state.job, review: (res && res.review) || { status, label: REVIEW_TEXT[status] || status, feedback, reviewer: '运营者', reviewed_at: new Date().toISOString() } };
      paintDetail();
      paintHistory();
      loadJobs();
      showToast('审核已保存：' + (state.job.review?.label || REVIEW_TEXT[status] || status), 'ok');
    } catch (e) {
      if (!alive()) return;
      state.busy = false;
      all.forEach((b) => { if (b.isConnected) b.disabled = false; });
      if (btn) btn.classList.remove('is-busy');
      showToast('审核保存失败：' + errorDetail(e, '请稍后重试'), 'error', 5200);
    }
  }

  async function regenerateJob() {
    if (state.busy || !state.job) return;
    state.busy = true; state.actionError = '';
    paintDetail();
    try {
      const job = await api('/api/xhs/jobs/' + encodeURIComponent(state.job.id) + '/regenerate', { method: 'POST', timeout: 30000 });
      if (!alive()) return;
      state.busy = false;
      showToast('已创建新任务，正在重新生成', 'ok');
      const newId = job && job.id ? job.id : '';
      if (newId) location.hash = '#/xhs/video/' + encodeURIComponent(newId);
      else { state.actionError = '重新生成接口未返回新任务 ID，请到历史任务中查看。'; paintDetail(); }
    } catch (e) {
      if (!alive()) return;
      state.busy = false;
      state.actionError = '重新生成失败：' + errorDetail(e, '请稍后重试');
      paintDetail();
      showToast(state.actionError, 'error', 5200);
    }
  }

  /* ---------- 重试服务 / 启动 ---------- */

  function scheduleAutoRetry() {
    clearTimeout(state.autoTimer);
    if (state.disposed || state.available) return;
    state.autoTimer = setTimeout(async () => {
      if (state.disposed || state.available) return;
      await checkService();
      if (!alive()) return;
      if (state.available) {
        paintService(); paintComposer();
        await loadJobs();
        await bootJobArea();
        showToast('小红书图文视频服务已就绪', 'ok');
      } else {
        paintService(); paintHistory(); paintDetail();
        scheduleAutoRetry();
      }
    }, 8000);
  }

  async function bootJobArea() {
    if (state.isDetail && state.jobId) { await openJob(state.jobId); return; }
    if (state.carryId && !state.carry) { paintDetail(); return; }
    if (state.jobs.length) { await openJob(state.jobs[0].id, { implicit: true }); return; }
    paintDetail();
  }

  async function retryService(manual = false) {
    clearTimeout(state.autoTimer);
    state.checking = true;
    paintService();
    await checkService();
    if (!alive()) return;
    paintService();
    if (state.available) {
      paintComposer();
      await loadJobs();
      await bootJobArea();
      if (manual) showToast('服务已就绪', 'ok');
    } else {
      paintComposer(); paintHistory(); paintDetail();
      scheduleAutoRetry();
      if (manual) showToast('服务仍未就绪：' + state.serviceError, 'error', 4600);
    }
  }

  async function prefillFromQuery() {
    const aId = ctx.query.get('a') || '';
    const aName = ctx.query.get('a_name') || '';
    if (!aId || state.carry || state.selected.a) return;
    let item = null;
    try {
      const d = await api('/api/v1/coverage-module/model-asset-table?category=phone&q=' + encodeURIComponent(aName || aId) + '&limit=30', { timeout: 15000 });
      const list = Array.isArray(d.items) ? d.items : [];
      item = list.find((x) => String(x.model_id) === String(aId)) || (aName ? list.find((x) => x.model === aName) : null);
    } catch { /* 使用 URL 中的名称兜底 */ }
    if (!alive()) return;
    if (!item) item = { model_id: String(aId), model: aName || String(aId), brand: '', launch_time: '', images: [] };
    state.selected.a = {
      model_id: String(item.model_id || aId), model: item.model || aName || String(aId),
      brand: item.brand || '', launch_time: item.launch_time || '',
      thumb: (item.images && item.images[0] && item.images[0].thumb_url) || '',
    };
    paintPicker('a'); updateCreateBtn(); paintCreateError();
    if (!state.selected.b) { const inp = q('#pickB input'); if (inp) setTimeout(() => inp.focus(), 60); }
  }

  async function boot() {
    paintService();
    paintComposer();
    paintHistory();
    paintDetail();
    // 并行：健康检查 + 带入记录 + 历史任务
    const jobsPromise = loadJobs();
    const carryPromise = state.carryId ? loadCarry() : Promise.resolve();
    await checkService();
    if (!alive()) return;
    paintService();
    await Promise.all([jobsPromise, carryPromise]);
    if (!alive()) return;
    paintComposer();
    paintHistory();
    if (state.available) {
      await bootJobArea();
    } else {
      state.jobsError = '';
      paintHistory();
      paintDetail();
      scheduleAutoRetry();
    }
  }

  await boot();
  if (alive() && !state.isDetail) await prefillFromQuery();
  return async () => {
    // 顶栏刷新：重新拉服务状态、历史任务与当前任务
    if (!alive()) return;
    await checkService();
    if (!alive()) return;
    paintService();
    if (state.available) {
      paintComposer();
      await loadJobs();
      if (state.jobId) await refreshJobOnce(false);
      else if (!state.carryId && state.jobs.length) await openJob(state.jobs[0].id, { implicit: true });
      else paintDetail();
    } else {
      paintComposer(); paintHistory(); paintDetail();
    }
  };
}
