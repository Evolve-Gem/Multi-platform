/* B站运营 · 运营记录：小π作品状态 + 独立审核账本（不再嵌入旧 9999 运行监控/调度） */
import { esc, icon, api, errorBlock, errorDetail, fmtDateTime, onCleanup } from '../core.js';

const BADGE = { approved: 'jade', hold: 'info', rejected: 'err', pending: 'warn' };
const LABEL = { approved: '已通过', hold: '待定', rejected: '已退回', pending: '待审核' };

export async function renderBiliRecords(root, ctx = {}) {
  let dead = false; onCleanup(() => { dead = true; });
  root.innerHTML = `<div class="wb-card"><div class="wb-loading-row"><span class="wb-spinner"></span>正在加载小π运营记录…</div><div class="wb-skel" style="height:220px;margin-top:10px"></div></div>`;
  let p, plan;
  try {
    [p, plan] = await Promise.all([api('/api/wb/xiaopi/profile', { timeout: 20000 }), api('/api/wb/xiaopi/plan', { timeout: 20000 }).catch(() => ({}))]);
  } catch (e) {
    root.innerHTML = `<div class="wb-card">${errorBlock(errorDetail(e, '运营记录加载失败'), { title: '小π运营记录加载失败', retry: true })}</div>`;
    root.querySelector('[data-retry]')?.addEventListener('click', () => renderBiliRecords(root, ctx));
    return;
  }
  if (dead) return;
  const vs = Array.isArray(p.videos) ? p.videos : [];
  const ledger = (p.review_ledger && p.review_ledger.items) || [];
  const pending = vs.filter((v) => v.review_status === 'pending').length;
  const approved = vs.filter((v) => v.review_status === 'approved').length;
  const eps = Array.isArray(plan.first_episodes) ? plan.first_episodes : [];
  const ledgerRows = ledger.map((it) => `<div class="wb-xp-ledger-row"><span class="wb-badge wb-badge--${BADGE[it.status] || 'muted'}">${esc(it.status_label || LABEL[it.status] || '已记录')}</span><div><strong>${esc(it.title || it.job_id || '小π作品')}</strong><p>${esc(it.feedback || '（未填写意见）')}</p><small>${esc(it.reviewer || '运营者')}${it.reviewed_at ? ' · ' + esc(String(it.reviewed_at).replace('T', ' ').slice(0, 19)) : ''}</small></div></div>`).join('');
  root.innerHTML = `<div class="wb-xp-records">
    <div class="wb-sc-hero wb-card">
      <div>
        <div class="wb-sc-kicker">${icon('records')} B站运营 · 小π · 运营记录</div>
        <h2 class="wb-sc-title">小π，正式出道 · 运营记录</h2>
        <p class="wb-sc-sub">2026-12-17 起，小π 作为 B站数字形象开始运营；2026-12-21 启用三人组最终设定；实验室：拍拍实验室。B站运营已切换为小π专属页面，旧版运营监控/调度不再嵌入。</p>
        <div class="wb-sc-tags" style="margin-top:8px"><span class="wb-badge wb-badge--jade">B站数字形象 · 小π</span><span class="wb-badge wb-badge--muted">${esc(p.account || '')}</span></div>
      </div>
      <div class="wb-sc-hero-actions"><a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/bili/ip">${icon('ip')} 小π档案</a><a class="wb-btn wb-btn--soft wb-btn--sm" href="#/bili/video">${icon('film')} 视频制作</a></div>
    </div>

    <div class="wb-xp-kpis">
      <div class="wb-card wb-xp-kpi"><span>B站作品</span><b>${vs.length}</b><em>已完成的正式作品</em></div>
      <div class="wb-card wb-xp-kpi"><span>待审核</span><b>${pending}</b><em>通过后才可谈发布</em></div>
      <div class="wb-card wb-xp-kpi"><span>已通过</span><b>${approved}</b><em>不等于已发布</em></div>
      <div class="wb-card wb-xp-kpi"><span>审核记录</span><b>${ledger.length}</b><em>小π独立账本</em></div>
      <div class="wb-card wb-xp-kpi"><span>Q版贴纸</span><b>${(p.q_assets || []).filter((a) => !/贴纸|原图/.test(a.label || '')).length}</b><em>开心/灵感/听歌/撒娇/拍照</em></div>
    </div>

    <div class="wb-xp-two">
      <section class="wb-card wb-xp-block">
        <div class="wb-section-head" style="margin-bottom:8px"><div><h2>${icon('film')} 作品台账</h2><p>其他旧作品不在本页；这里仅小π</p></div></div>
        ${vs.length ? vs.map((v) => `<a class="wb-xp-vrow" href="#/bili/video?job=${encodeURIComponent(v.id)}"><img src="${esc(v.cover_thumb_url || v.cover_url || '')}" alt="" loading="lazy" decoding="async"><div><strong>${esc(v.title || v.id)}</strong><span>${esc(v.subtitle || '')} · ${v.duration != null ? Number(v.duration).toFixed(1) + 's' : ''} · ${esc(v.created_at ? fmtDateTime(v.created_at) : '')}</span></div><span class="wb-badge wb-badge--${BADGE[v.review_status] || 'muted'}">${esc(v.review_label || LABEL[v.review_status] || '待审核')}</span></a>`).join('') : '<div class="wb-ledger-empty">暂无小π作品</div>'}
        <div class="wb-sc-links" style="margin-top:10px"><a class="wb-btn wb-btn--primary wb-btn--sm" href="#/bili/video">去视频制作 / 审核 ${icon('arrow-right')}</a></div>
      </section>
      <section class="wb-card wb-xp-block">
        <div class="wb-section-head" style="margin-bottom:8px"><div><h2>${icon('shield')} 审核记录</h2><p>只写 <span class="wb-mono">state/xiaopi/video_reviews.jsonl</span></p></div></div>
        ${ledgerRows || `<div class="wb-ledger-empty">还没有审核记录。出道 PV 待你审核：<a href="#/bili/video" style="text-decoration:underline">去视频制作 → 小π出道 PV</a>。</div>`}
        <p class="wb-review-hint" style="margin-top:8px">${icon('info')} 审核通过只代表内容可用；对外发布仍需运营者明确指令。本工作台没有自动发帖能力。</p>
      </section>
    </div>

    <section class="wb-card wb-xp-block">
      <div class="wb-section-head" style="margin-bottom:8px"><div><h2>${icon('clock')} 接下来（待办）</h2><p>当前阶段：出道 PV 待审核 → 首期选题立项 → 内容制作</p></div></div>
      <div class="wb-xp-todos">
        <div class="wb-xp-todo"><span class="wb-xp-todo-no">1</span><div><strong>看小π出道 PV，做审核结论</strong><span>${icon('arrow-right')} <a href="#/bili/video">视频制作 → 小π出道 PV</a>（通过/待定/退回 + 意见）</span></div></div>
        <div class="wb-xp-todo"><span class="wb-xp-todo-no">2</span><div><strong>确认首期选题</strong><span>${icon('arrow-right')} <a href="#/bili/topics">内容规划</a> 里 5 个栏目 / 首批选题草案，待运营者定方向</span></div></div>
        <div class="wb-xp-todo"><span class="wb-xp-todo-no">3</span><div><strong>试听主口播 + Q版内心OS</strong><span>${icon('arrow-right')} <a href="#/bili/ip">小π档案 → 声音卡</a>；两种声音都待运营者确认</span></div></div>
        <div class="wb-xp-todo"><span class="wb-xp-todo-no">4</span><div><strong>确认内容口径与素材来源</strong><span>${icon('arrow-right')} 真实参数/实测须有来源；虚构设定、AI 生成、模拟互动必须标注；发布前人工确认</span></div></div>
      </div>
      ${eps.length ? `<div class="wb-sc-label" style="margin-top:12px">${icon('bulb')} 内容规划里的首批选题（草案）</div><div class="wb-sc-tags">${eps.slice(0, 5).map((e) => `<span class="wb-badge wb-badge--muted">${esc(e.title || '')}</span>`).join('')}</div>` : ''}
    </section>
    <div class="wb-sc-foot">数据：workbench/runtime/xiaopi；审核账本：state/xiaopi/video_reviews.jsonl；页面更新 ${esc(fmtDateTime(new Date().toISOString()))}</div>
  </div>`;
  return async () => { await renderBiliRecords(root, ctx); };
}
