/* B站运营 · 视频制作：小π作品（出道 PV 与后续视频）+ 审核（写 state/xiaopi 独立账本） */
import { esc, icon, api, errorBlock, errorDetail, showToast, fmtDuration, fmtDateTime, openLightbox, onCleanup } from '../core.js';

const LEDGER = { approved: 'ok', hold: 'info', rejected: 'err' };
const LABEL = { approved: '已通过', hold: '待定', rejected: '已退回' };

function badge(v) {
  const s = v.review_status || 'pending';
  if (s === 'approved') return 0;
  if (s === 'hold') return 1;
  if (s === 'rejected') return 2;
  return 3;
}

function reviewBadge(v) {
  const s = v.review_status || 'pending';
  const cls = s === 'approved' ? 'jade' : s === 'hold' ? 'info' : s === 'rejected' ? 'err' : 'warn';
  return `<span class="wb-badge wb-badge--${cls}">${esc(v.review_label || LABEL[s] || '待审核')}</span>`;
}

function fileUrl(v, name) {
  const f = (v.files || []).find((x) => x.name === name);
  return f ? f.url : '';
}

function playerHtml(v) {
  return `<div class="wb-bili-player">
    <video controls preload="metadata" playsinline poster="${esc(v.cover_url || '')}" src="${esc(v.video_url || '')}"></video>
  </div>`;
}

function metaHtml(v) {
  const specs = [];
  if (v.width && v.height) specs.push(`${v.width}×${v.height}`);
  if (v.duration != null) specs.push(`${Number(v.duration).toFixed(2)}s`);
  specs.push('30fps');
  if (v.cost_cny != null) specs.push(`新增成本估算 ¥${Number(v.cost_cny).toFixed(2)}`);
  if (v.created_at) specs.push(fmtDateTime(v.created_at));
  return `<div class="wb-video-specs">${specs.map((s) => `<span class="wb-chip">${esc(s)}</span>`).join('')}</div>`;
}

function filesHtml(v) {
  const links = [];
  links.push(`<a class="wb-btn wb-btn--primary wb-btn--sm" href="${esc(v.video_url)}" download="${esc(v.id)}.mp4">${icon('download')} 下载成片</a>`);
  for (const [name, label, ico] of [['contact_sheet.jpg', '看联系表', 'gallery'], ['animation_manifest.json', '动画镜头清单', 'spark'], ['script.json', '脚本', 'doc'], ['timing.json', '时间轴', 'clock'], ['qa_report.json', 'QA 报告', 'shield']]) {
    const u = fileUrl(v, name);
    if (u) links.push(`<a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(u)}" target="_blank" rel="noopener">${icon(ico)} ${label}</a>`);
  }
  return `<div class="wb-sc-links">${links.join('')}</div>`;
}

function detailHtml(v) {
  const r = v.review || null;
  const tags = Array.isArray(v.tags) ? v.tags : [];
  return `<div class="wb-bili-video">
    <div class="wb-job-head">
      <div class="wb-job-head-main">
        <a class="wb-job-back" href="#/bili/video">${icon('chevron-left')} 返回小π作品</a>
        <div class="wb-job-title">${esc(v.title || v.id)}</div>
        <div class="wb-job-sub"><span>B站 · 小π</span><span>·</span><span>${esc(v.subtitle || '')}</span><span>·</span><span>${esc(v.created_at ? fmtDateTime(v.created_at) : '')}</span></div>
        <div class="wb-job-badges"><span class="wb-badge wb-badge--jade">${icon('film')} 小π出道 PV</span>${reviewBadge(v)}<span class="wb-badge wb-badge--muted">未对外发布</span></div>
      </div>
    </div>
    <div class="wb-bili-grid">
      <div class="wb-bili-left">
        ${playerHtml(v)}
        ${metaHtml(v)}
        ${filesHtml(v)}
        ${v.description ? `<div class="wb-card" style="margin-top:12px"><h3 style="font-size:13.5px;margin-bottom:6px">${icon('doc')} 简介 / 说明</h3><p style="font-size:12px;line-height:1.75;color:var(--wb-ink-2);white-space:pre-wrap;margin:0">${esc(v.description)}</p></div>` : ''}
        ${tags.length ? `<div class="wb-sc-tags" style="margin-top:10px">${tags.map((t) => `<span class="wb-badge wb-badge--muted">#${esc(String(t).replace(/^#/, ''))}</span>`).join(' ')}</div>` : ''}
        ${v.disclaimer ? `<div class="wb-review-hint" style="margin-top:8px">${icon('info')} ${esc(v.disclaimer)}</div>` : ''}
      </div>
      <aside class="wb-bili-side">
        <section class="wb-card">
          <div class="wb-subcard-head" style="margin-bottom:8px"><h3 style="font-size:14px">${icon('shield')} 运营审核 <span class="wb-badge wb-badge--muted">小π独立账本</span></h3></div>
          ${r ? `<div class="wb-review-current"><span class="wb-badge wb-badge--${LEDGER[r.status] || 'muted'}">${esc(r.label || LABEL[r.status] || '已记录')}</span><div><strong>${esc(r.reviewer || '运营者')}</strong><small>${esc(r.reviewed_at || '')}</small><div style="margin-top:3px">${esc(r.feedback || '（未填写意见）')}</div></div></div>`
      : `<div class="wb-review-hint" style="margin-top:0">${icon('info')} 还没有审核记录。通过只代表内容可用，不代表已授权对外发布；发布仍需运营者明确指令。</div>`}
          <textarea class="wb-review-feedback" id="biliReviewFeedback" placeholder="审核意见（通过/待定/退回的原因；如有问题写清时间点，便于修改）">${esc(r && r.feedback ? r.feedback : '')}</textarea>
          <div class="wb-review-btns">
            <button type="button" class="wb-btn wb-btn--primary wb-btn--sm" data-bili-review="approved">${icon('check')} 通过</button>
            <button type="button" class="wb-btn wb-btn--soft wb-btn--sm" data-bili-review="hold">${icon('clock')} 待定</button>
            <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-bili-review="rejected">${icon('x')} 退回</button>
          </div>
          <p class="wb-review-hint">审核写入 <span class="wb-mono">state/xiaopi/video_reviews.jsonl</span> 与视频 meta；不写角色记忆、不自动发布。</p>
        </section>
        <section class="wb-card" style="margin-top:12px">
          <h3 style="font-size:13.5px;margin-bottom:7px">${icon('spark')} 本片小亮点</h3>
          <ul class="wb-sc-list">
            <li><b>9 场人物全部由 Seedance 2.0 mini 生成真人物动画</b>：挥手/叉腰/比耶/比心/歪头/鼓腮/数手指/遮阳敬礼/wink 等可爱动作</li>
            <li>Q版小π贴纸（开心/灵感/听歌/撒娇/拍照）+ 独立画外音「内心 OS」</li>
            <li>1920×1080 / 30fps；人物 720p Seedance 镜头 + 本机 Pillow/FFmpeg MG 合成</li>
          </ul>
          <p class="wb-review-hint" style="margin-top:8px">${icon('info')} Q版形象与内心 OS 为角色演绎；「虚拟角色 · AI生成」「剧情为虚构设定」已在片中标注。</p>
        </section>
      </aside>
    </div>
  </div>`;
}

function listHtml(items) {
  if (!items.length) {
    return `<div class="wb-card">${errorBlock('小π出道视频制作中：完成后会出现在这里，可播放与审核。', { retry: false, title: '暂无小π作品' })}</div>`;
  }
  const main = items[0];
  return `<div class="wb-bili-video">
    <div class="wb-sc-hero wb-card" style="margin-bottom:12px">
      <div>
        <div class="wb-sc-kicker">${icon('film')} B站运营 · 小π第一期 · 视频制作与审核</div>
        <h2 class="wb-sc-title">小π · 第一期出道视频 · 三人组新设定</h2>
        <p class="wb-sc-sub">小π 自 2026-12-17 起作为 B站数字形象；2026-12-21 启用三人组最终设定（拍拍实验室 / PAIPAI 集团 / 星站 B 区）。2026-12-22 已上线《拆得开，装不回》第 001 期（小π × 阿尔法 × 贝塔；新终选三路声音 + 新 Q 版哥哥）。旧 V2 仍保留为历史，未发布。</p>
      </div>
      <div class="wb-sc-hero-actions"><a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/bili/ip">${icon('ip')} 小π档案 / Q版</a></div>
    </div>
    <div class="wb-card">
      <div class="wb-section-head"><div><h2>${icon('spark')} ${esc(main.title || '小π作品')}</h2><p>${esc(main.subtitle || '')} · ${main.duration != null ? fmtDuration(main.duration) + ' · ' : ''}${main.width || 1920}×${main.height || 1080}</p></div>${reviewBadge(main)}</div>
      <div class="wb-bili-grid">
        <div class="wb-bili-left">
          ${playerHtml(main)}
          ${metaHtml(main)}
          ${filesHtml(main)}
          ${main.description ? `<p style="font-size:12px;line-height:1.75;color:var(--wb-ink-2);white-space:pre-wrap;margin:10px 0 0">${esc(main.description)}</p>` : ''}
          ${main.disclaimer ? `<div class="wb-review-hint" style="margin-top:8px">${icon('info')} ${esc(main.disclaimer)}</div>` : ''}
        </div>
        <aside class="wb-bili-side">
          <section class="wb-card">
            <h3 style="font-size:13.5px;margin-bottom:6px">${icon('shield')} 审核入口 <span class="wb-badge wb-badge--muted">待你确认</span></h3>
            <p style="font-size:11.5px;line-height:1.7;color:var(--wb-ink-2)">先看片 → 认可后点「通过」；通过不代表已对外发布，发布仍需运营者明确指令。当前状态：${reviewBadge(main)}</p>
            <a class="wb-btn wb-btn--primary wb-btn--sm" style="margin-top:8px" href="#/bili/video?job=${encodeURIComponent(main.id)}">进入详情审核 ${icon('arrow-right')}</a>
            <a class="wb-btn wb-btn--ghost wb-btn--sm" style="margin-top:8px;margin-left:6px" href="#/bili/ip">看小π Q版与档案</a>
          </section>
          <section class="wb-card" style="margin-top:12px">
            <h3 style="font-size:13.5px;margin-bottom:6px">${icon('info')} 内容边界</h3>
            <ul class="wb-sc-list">
              <li>虚拟角色 · AI 生成；PAIPAI 集团、晶棱城、星站 B 区、拍拍实验室、阿尔法、贝塔等为虚构设定</li>
              <li>剧情化夸张演绎（如“一亿像素/续航两小时”）不代表真实产品结论</li>
              <li>评论/弹幕为模拟互动，非真实观众数据</li>
            </ul>
          </section>
        </aside>
      </div>
      ${items.length > 1 ? `<div class="wb-bili-more"><h3 style="font-size:13px;margin:14px 0 7px">${icon('film')} 全部小π作品 <span class="wb-badge wb-badge--muted">${items.length}</span></h3><div class="wb-review-list">${items.map((v) => `<a class="wb-review-item" href="#/bili/video?job=${encodeURIComponent(v.id)}"><img class="wb-thumb" src="${esc(v.cover_url || '')}" alt="" loading="lazy"><div class="wb-review-main"><div class="wb-review-title">${esc(v.title || v.id)}</div><div class="wb-review-meta">${reviewBadge(v)}<span>${v.duration != null ? esc(fmtDuration(v.duration)) : ''}</span><span>${esc(v.created_at || '')}</span></div></div></a>`).join('')}</div></div>` : ''}
    </div>
  </div>`;
}

export async function renderBiliVideo(root, ctx = {}) {
  const state = { items: [], sel: null, loading: true, error: '', busy: false };
  const alive = ctx.alive || (() => true);
  onCleanup(() => { state.dead = true; });
  root.innerHTML = `<div class="wb-card"><div class="wb-loading-row"><span class="wb-spinner"></span>正在加载小π作品…</div><div class="wb-skel" style="height:320px;margin-top:10px"></div></div>`;
  try {
    const d = await api('/api/wb/xiaopi/videos', { timeout: 25000 });
    state.items = Array.isArray(d && d.items) ? d.items : [];
    const want = String(ctx.query?.get('job') || '').trim();
    state.sel = want ? (state.items.find((v) => v.id === want) || null) : null;
    if (want && !state.sel) {
      root.innerHTML = `<div class="wb-card">${errorBlock('没有找到这条小π作品（可能已下线或 id 不对）。', { title: '作品不存在', retry: false })}<div style="margin-top:10px"><a class="wb-btn wb-btn--soft wb-btn--sm" href="#/bili/video">${icon('chevron-left')} 返回小π作品</a></div></div>`;
      return;
    }
  } catch (e) {
    root.innerHTML = `<div class="wb-card">${errorBlock(errorDetail(e, '小π作品加载失败'), { title: '小π作品加载失败', retry: true })}</div>`;
    root.querySelector('[data-retry]')?.addEventListener('click', () => renderBiliVideo(root, ctx));
    return;
  }
  if (!alive()) return;

  const paint = () => { root.innerHTML = state.sel ? detailHtml(state.sel) : listHtml(state.items); };

  paint();

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-bili-review]');
    if (btn && state.sel && !state.busy) {
      const status = btn.dataset.biliReview;
      const feedback = root.querySelector('#biliReviewFeedback')?.value?.trim() || '';
      if (status === 'rejected' && !feedback) { showToast('退回请写一句原因，方便修改', 'error', 2600); return; }
      state.busy = true;
      root.querySelectorAll('[data-bili-review]').forEach((b) => { b.disabled = true; });
      try {
        const fromApproved = state.sel.review_status === 'approved';
        const res = await api('/api/wb/xiaopi/videos/' + encodeURIComponent(state.sel.id) + '/review', { method: 'POST', body: { status, feedback, reviewer: '运营者' }, timeout: 25000 });
        if (res && res.video) state.sel = res.video;
        const idx = state.items.findIndex((v) => v.id === state.sel.id);
        if (idx >= 0) state.items[idx] = state.sel;
        state.busy = false;
        paint();
        showToast(status === 'approved' ? '已通过 · 不会自动发布，发布需你明确授权' : status === 'hold' ? '已记为待定 · 意见已保存' : '已退回 · 意见已保存', 'ok', 2800);
      } catch (err) {
        state.busy = false;
        root.querySelectorAll('[data-bili-review]').forEach((b) => { b.disabled = false; });
        showToast(errorDetail(err, '审核保存失败'), 'error', 3000);
      }
      return;
    }
    const asset = e.target.closest('[data-asset-preview]');
    if (asset) { openLightbox({ title: asset.dataset.label || '小π作品素材', src: asset.dataset.url, note: asset.dataset.size || '' }); }
  });

  return async () => { await renderBiliVideo(root, ctx); };
}
