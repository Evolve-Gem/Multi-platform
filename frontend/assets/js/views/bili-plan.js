/* B站运营 · 内容规划：小π的栏目定位与首批选题（来自 runtime/xiaopi/content_plan.json，待运营确认） */
import { esc, icon, api, errorBlock, errorDetail, onCleanup } from '../core.js';

export async function renderBiliPlan(root, ctx = {}) {
  let dead = false; onCleanup(() => { dead = true; });
  root.innerHTML = `<div class="wb-card"><div class="wb-loading-row"><span class="wb-spinner"></span>正在加载小π内容规划…</div><div class="wb-skel" style="height:220px;margin-top:10px"></div></div>`;
  let plan;
  try {
    plan = await api('/api/wb/xiaopi/plan', { timeout: 20000 });
  } catch (e) {
    root.innerHTML = `<div class="wb-card">${errorBlock(errorDetail(e, '内容规划加载失败'), { title: '内容规划加载失败', retry: true })}</div>`;
    root.querySelector('[data-retry]')?.addEventListener('click', () => renderBiliPlan(root, ctx));
    return;
  }
  if (dead) return;
  const pillars = Array.isArray(plan.pillars) ? plan.pillars : [];
  const eps = Array.isArray(plan.first_episodes) ? plan.first_episodes : [];
  root.innerHTML = `<div class="wb-xp-plan">
    <div class="wb-sc-hero wb-card">
      <div>
        <div class="wb-sc-kicker">${icon('topics')} B站运营 · 小π内容规划 · ${esc(plan.account || '小π｜拍拍实验室')}</div>
        <h2 class="wb-sc-title">小π：拿顶级设备当玩具的硬件大小姐</h2>
        <p class="wb-sc-sub">${esc(plan.positioning || '')}</p>
        <div class="wb-sc-tags" style="margin-top:8px"><span class="wb-badge wb-badge--warn">${esc(plan.status || '内容规划草案 · 待运营者确认')}</span><span class="wb-badge wb-badge--muted">更新 ${esc(plan.updated_at || '')}</span><span class="wb-badge wb-badge--jade">${icon('spark')} 人物默认 Seedance 2.0 mini 动态表演</span></div>
      </div>
      <div class="wb-sc-hero-actions"><a class="wb-btn wb-btn--ghost wb-btn--sm" href="#/bili/video">${icon('film')} 看小π作品</a></div>
    </div>

    <div class="wb-xp-two">
      <div class="wb-card wb-xp-block"><div class="wb-sc-label">${icon('user')} 给谁看</div><p>${esc(plan.audience || '')}</p></div>
      <div class="wb-card wb-xp-block"><div class="wb-sc-label">${icon('spark')} 内容节奏</div><p>${esc(plan.rhythm || '')}</p></div>
    </div>

    <div class="wb-section-head" style="margin:6px 0 0"><div><h2>${icon('layers')} 五个内容栏目</h2><p>从人设里的“3C 硬件科普 / 实测 / 拆机 / 体验向”拆成可连续更新的栏目</p></div><span class="wb-badge wb-badge--muted">${pillars.length} 个栏目</span></div>
    <div class="wb-xp-pillars">${pillars.map((p, i) => `<article class="wb-card wb-xp-pillar">
      <div class="wb-xp-pillar-head"><span class="wb-xp-no">${String(i + 1).padStart(2, '0')}</span><div><h3>${esc(p.name || '')}</h3><span class="wb-xp-tag">${esc(p.tag || '')}</span></div></div>
      <p class="wb-xp-desc">${esc(p.desc || '')}</p>
      <div class="wb-sc-label">${icon('bulb')} 首批选题想法</div>
      <ul class="wb-sc-list">${(p.ideas || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </article>`).join('')}</div>

    <div class="wb-section-head" style="margin:10px 0 0"><div><h2>${icon('film')} 首批选题 / 排期草案</h2><p>当前已制作 1 条出道 PV（待审核）；其余为想法，需运营确认后再立项、找素材、核数据</p></div><span class="wb-badge wb-badge--warn">待运营确认</span></div>
    <div class="wb-card wb-xp-eps"><table class="wb-table" style="width:100%"><thead><tr><th>#</th><th>选题</th><th>形式</th><th>状态</th><th>备注</th></tr></thead><tbody>${eps.map((e) => `<tr><td>${esc(e.no)}</td><td><strong>${esc(e.title)}</strong></td><td>${esc(e.format || '')}</td><td><span class="wb-badge wb-badge--${e.status === '待审核' ? 'warn' : 'muted'}">${esc(e.status || '')}</span></td><td>${esc(e.note || '')}</td></tr>`).join('')}</tbody></table></div>
    <div class="wb-card wb-xp-note">${icon('info')} ${esc(plan.disclaimer || '')} 本页仅小π内容规划；旧版自主选题页面已从 B站运营移除。真实数据/实测/样张需在有来源后另审。</div>
  </div>`;
  return async () => { await renderBiliPlan(root, ctx); };
}
