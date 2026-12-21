/* 小红书 · 3C 号首跑 & MG v2 优化对比（数据来自 GET /api/xhs/showcase） */
import { esc, icon, api, errorBlock, errorDetail, showToast } from '../core.js';

function fileUrl(name) {
  return name ? `/api/xhs/showcase/file/${encodeURIComponent(name)}` : '';
}

function videoCard(title, sub, video, poster, badge) {
  return `<div class="wb-sc-video">
    <div class="wb-sc-video-head"><strong>${esc(title)}</strong>${badge || ''}</div>
    ${video
      ? `<video controls preload="metadata" playsinline ${poster ? `poster="${esc(fileUrl(poster))}"` : ''} src="${esc(fileUrl(video))}"></video>`
      : `<div class="wb-sc-empty">视频尚未生成</div>`}
    ${sub ? `<div class="wb-sc-video-sub">${esc(sub)}</div>` : ''}
  </div>`;
}

function list(items) {
  const arr = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!arr.length) return '<div class="wb-muted" style="font-size:12px">暂无</div>';
  return `<ul class="wb-sc-list">${arr.map((x) => `<li>${esc(String(x))}</li>`).join('')}</ul>`;
}

function metric(label, value) {
  return `<div class="wb-sc-metric"><span>${esc(label)}</span><b>${esc(value == null || value === '' ? '—' : String(value))}</b></div>`;
}

function buildHtml(d) {
  const fp = d.first_post || {};
  const mg = d.mg_v2 || {};
  const hot = d.hot_research || {};
  const pub = fp.publish || {};
  const published = pub.status === 'published' || pub.note_id || pub.url;
  return `<div class="wb-showcase">
    <div class="wb-sc-hero wb-card">
      <div>
        <div class="wb-sc-kicker">${icon('spark')} 小红书 · 3C 参数对比与选购号 · 首轮试跑</div>
        <h2 class="wb-sc-title">第一条完整通路：热词 → 选题 → 业务模板 → 视频 → 发布</h2>
        <p class="wb-sc-sub">账号：数码参数翻译官阿译（当前登录：常紫棋的账号）· 选题：二手 华为 Mate 80 vs 新品 华为 Mate 90 · 本页同时展示 vivo X300 / X300 Pro 的 Pillow MG v2 重制与新旧对比。</p>
      </div>
      <div class="wb-sc-hero-actions">
        <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/video">${icon('chevron-left')} 返回图文视频制作台</a>
      </div>
    </div>

    ${Array.isArray(d.accounts) && d.accounts.length ? `<section class="wb-card wb-sc-section" id="accounts">
      <div class="wb-section-head"><div><h2>${icon('doc')} 业务给的五个小红书账号</h2><p>飞书《小红书五个账号首月内容规划》+《【小红书】素材库》；本轮先跑第一个 3C 参数对比与选购号，其余四个待业务确认后再启动。</p></div><span class="wb-badge wb-badge--muted">5 个账号</span></div>
      <div class="wb-sc-accounts">${d.accounts.map((a) => `<div class="wb-sc-account ${a.status && a.status.includes('已发布') ? 'is-on' : ''}"><b>${esc(a.name || '')}</b><span>${esc(a.position || '')}</span><em>${esc(a.status || '')}</em></div>`).join('')}</div>
    </section>` : ''}

    <section class="wb-card wb-sc-section" id="first-post">
      <div class="wb-section-head"><div><h2>${icon('spark')} 3C 首条 · ${esc(fp.topic || '华为 Mate 80 vs 华为 Mate 90')}</h2><p>业务提供的封面 / 参数对比图手账模板 + 真实参数与白底图；45–60 秒 AI 视频版结构；首条试跑成片</p></div><span class="wb-badge ${published ? 'wb-badge--jade' : 'wb-badge--warn'}">${published ? '已发布' : '待发布'}</span></div>
      <div class="wb-sc-fp-grid">
        <div class="wb-sc-fp-media">
          ${fp.video
            ? `<video controls preload="metadata" playsinline poster="${esc(fileUrl(fp.cover))}" src="${esc(fileUrl(fp.video))}"></video>`
            : `<div class="wb-sc-empty">成片尚未生成</div>`}
          ${fp.cover ? `<img class="wb-sc-cover" src="${esc(fileUrl(fp.cover))}" alt="封面" loading="lazy">` : ''}
          ${Array.isArray(fp.compare_images) && fp.compare_images.length ? `<div class="wb-sc-thumbs">${fp.compare_images.map((n) => `<a href="${esc(fileUrl(n))}" target="_blank" rel="noopener"><img src="${esc(fileUrl(n))}" alt="参数对比图" loading="lazy"></a>`).join('')}</div>` : ''}
        </div>
        <div class="wb-sc-fp-info">
          <div class="wb-sc-label">发布标题 <span class="wb-muted">（${esc(fp.title_len ?? (fp.title || '').length)} 字）</span></div>
          <div class="wb-sc-title-text">${esc(fp.title || '—')}</div>
          <div class="wb-sc-label">正文 <span class="wb-muted">（${esc(fp.body_len ?? (fp.body || '').length)} 字）</span></div>
          <div class="wb-sc-body">${esc(fp.body || '—')}</div>
          <div class="wb-sc-label">话题标签</div>
          <div class="wb-sc-tags">${(fp.tags || []).map((t) => `<span class="wb-badge wb-badge--jade">#${esc(String(t).replace(/^#/, ''))}</span>`).join(' ') || '—'}</div>
          <div class="wb-sc-label">发布状态</div>
          <div class="wb-sc-publish">
            ${published
              ? `<div>${icon('check')} 已发布到小红书${pub.visibility ? `（${esc(pub.visibility)}）` : ''}${pub.is_ai_generated ? ' · 已勾选 AI 合成声明' : ''}${pub.published_at ? ` · ${esc(pub.published_at)}` : ''}</div>
                 ${pub.note_id ? `<div class="wb-mono" style="margin-top:4px">note id: ${esc(pub.note_id)}</div>` : ''}
                 ${pub.url ? `<div style="margin-top:4px"><a class="wb-btn wb-btn--primary wb-btn--sm" href="${esc(pub.url)}" target="_blank" rel="noopener">打开小红书笔记 ${icon('arrow-right')}</a></div>` : ''}
                 ${pub.message ? `<div class="wb-muted" style="margin-top:4px;font-size:11.5px">${esc(pub.message)}</div>` : ''}`
              : `<div class="wb-muted">尚未发布（等 lead 审核后调用 xiaohongshu-mcp 发布）</div>`}
          </div>
          <div class="wb-sc-label">数据与素材来源</div>
          ${list(fp.source_notes)}
          <div class="wb-sc-links">
            ${fp.job_id ? `<a class="wb-btn wb-btn--soft wb-btn--sm" href="#/xhs/video/${esc(fp.job_id)}">查看任务详情 / 人工审核入口 ${icon('arrow-right')}</a>` : ''}
            <a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/video">图文视频制作台</a>
          </div>
        </div>
      </div>
    </section>

    <section class="wb-card wb-sc-section" id="mg-v2">
      <div class="wb-section-head"><div><h2>${icon('film')} Pillow MG v2 深度优化 · vivo X300 vs vivo X300 Pro</h2><p>同一份真实参数、同一份讲稿与配音（复用 J 任务），只升级视觉与动画；旧版保留不动，可并排对比</p></div><span class="wb-badge wb-badge--warn">旧版 vs 新版</span></div>
      <div class="wb-sc-video-grid">
        ${videoCard('旧版（J 任务 · xhs-mg-v1）', `45.233s · 1080×1920 · 30fps · 旧版 motion 阶段约 ${mg.old_render_s != null ? mg.old_render_s + 's' : '—'}`, mg.old_video, mg.old_poster || mg.old_contact, '<span class="wb-badge wb-badge--muted">保留</span>')}
        ${videoCard('新版（MG v2 · Pillow 逐帧）', `45.233s · 1080×1920 · 30fps · 新引擎渲染约 ${mg.new_render_s != null ? mg.new_render_s + 's' : '—'} · 新增成本 ¥0`, mg.new_video, mg.new_poster || mg.new_contact, '<span class="wb-badge wb-badge--jade">新</span>')}
      </div>
      <div class="wb-sc-metrics">
        ${metric('时长', mg.duration != null ? `${mg.duration}s` : '45.233s')}
        ${metric('分辨率 / 帧率', mg.resolution || '1080×1920 · 30fps')}
        ${metric('旧版 motion 耗时', mg.old_render_s != null ? `${mg.old_render_s}s` : '—')}
        ${metric('新版渲染耗时', mg.new_render_s != null ? `${mg.new_render_s}s` : '—')}
        ${metric('新增成本', mg.cost || '¥0')}
        ${metric('代码量', mg.code_note || '—')}
      </div>
      ${mg.compare_sheet ? `<div class="wb-sc-compare"><div class="wb-sc-label">新旧同帧对比（旧 / 新）</div><a href="${esc(fileUrl(mg.compare_sheet))}" target="_blank" rel="noopener"><img src="${esc(fileUrl(mg.compare_sheet))}" alt="新旧对比联系表" loading="lazy"></a></div>` : ''}
      <div class="wb-sc-two-col">
        <div><div class="wb-sc-label">${icon('check')} 实际生效的动画能力</div>${list(mg.capabilities)}</div>
        <div><div class="wb-sc-label">${icon('spark')} 相比旧版的改进</div>${list(mg.improvements)}</div>
      </div>
      <div class="wb-sc-unresolved"><div class="wb-sc-label">${icon('alert')} 尚未解决 / 取舍</div>${list(mg.unresolved)}</div>
      <div class="wb-sc-links">
        ${mg.new_job_id ? `<a class="wb-btn wb-btn--primary wb-btn--sm" href="#/xhs/video/${esc(mg.new_job_id)}">去审核 MG v2 新版本 ${icon('arrow-right')}</a>` : ''}
        ${mg.old_job_id ? `<a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/xhs/video/${esc(mg.old_job_id)}">查看旧版任务</a>` : ''}
        ${mg.report_note ? `<span class="wb-muted" style="font-size:11.5px">${esc(mg.report_note)}</span>` : ''}
      </div>
    </section>

    <section class="wb-card wb-sc-section" id="hot-research">
      <div class="wb-section-head"><div><h2>${icon('search')} 小红书 · 3C 热词 / 爆款只读调研</h2><p>用已登录的 xiaohongshu-mcp 只读搜索（最多点赞 / 最新 × 一周内），不是全站热榜；样本与时间见 ${esc(hot.report_path || 'runtime/xhs_trends/2026-12-16/hot_report.md')}</p></div><span class="wb-badge wb-badge--muted">${esc(hot.data_time || '2026-12-16')}</span></div>
      <div class="wb-sc-two-col">
        <div><div class="wb-sc-label">观察到什么</div>${list(hot.insights)}</div>
        <div><div class="wb-sc-label">可用的标题钩子 / 标签</div>${list(hot.hooks)}<div class="wb-sc-tags" style="margin-top:6px">${(hot.tags || []).map((t) => `<span class="wb-badge wb-badge--muted">#${esc(String(t).replace(/^#/, ''))}</span>`).join(' ') || ''}</div></div>
      </div>
    </section>
    <div class="wb-sc-foot">数据生成：${esc(d.generated_at || '—')} · 入口 <span class="wb-mono">GET /api/xhs/showcase</span> · 全部来自真实任务与只读查询；3C 首条已按用户指令发布，MG v2 新版本待人工复核</div>
  </div>`;
}

export async function renderShowcase(root, ctx = {}) {
  root.innerHTML = `<div class="wb-card"><div class="wb-skel wb-skel-line" style="width:200px;margin-bottom:14px"></div><div class="wb-skel" style="width:100%;height:260px"></div></div>`;
  let data = null;
  try {
    data = await api('/api/xhs/showcase', { timeout: 30000 });
    if (ctx.alive && !ctx.alive()) return;
    root.innerHTML = buildHtml(data || {});
  } catch (e) {
    root.innerHTML = `<div class="wb-card">${errorBlock(errorDetail(e, '展示数据加载失败'), { title: '首跑与 MG 对比加载失败', retry: true })}</div>`;
    root.querySelector('[data-retry]')?.addEventListener('click', () => renderShowcase(root, ctx));
    if (!data && !ctx.silent) showToast('首跑展示数据尚未生成或不可用', 'error', 3000);
  }
}
