/* B站运营 · 虚拟 IP 管理：小π × 阿尔法 × 贝塔（2026-12-21 三人组设定）
 * 只展示小π主档案 + 哥哥/宠物副档案 / Q版内心OS / 声音卡 / 角色资产 / 作品 / 独立审核账本。
 * 旧版 9999 嵌入与旧角色已从 B站运营移除。
 */
import { esc, icon, api, errorBlock, errorDetail, fmtDuration, openLightbox } from '../core.js';
import { stripMd } from './char-ui.js';

const LEDGER_BADGE = { approved: 'ok', hold: 'info', rejected: 'err' };

let hostEl = null;
const state = { profile: null, error: '', loading: false, promise: null };

function qImg(p, pose) {
  const list = Array.isArray(p.q_assets) ? p.q_assets : [];
  return list.find((a) => a.label === `Q版小π · ${pose}`) || null;
}

function qAlphaImg(p, pose) {
  const list = Array.isArray(p.assets) ? p.assets : [];
  return list.find((a) => a.group === 'Q版阿尔法' && a.label === `Q版阿尔法 · ${pose}`) || null;
}

function castHtml(p) {
  const cast = (Array.isArray(p.cast) ? p.cast : []).filter((c) => c && c.key && c.key !== 'xiaopi');
  if (!cast.length) return '';
  const version = p.setting_version ? `<span class="wb-badge wb-badge--jade">${esc(p.setting_version)}</span>` : '';
  return `<section class="wb-dossier-card" style="grid-column:1/-1">
    <h3>${icon('user')} 三人组 · 哥哥与宠物 ${version}</h3>
    <p class="wb-review-hint" style="margin-top:0">${esc(p.cast_summary || '')}</p>
    <div class="wb-voice-grid2">
      ${cast.map((c) => `<article class="wb-dossier-note" style="display:flex;gap:14px;align-items:flex-start">
        <img src="${esc(c.avatar_thumb_url || c.avatar_url || '')}" alt="${esc(c.name || '')}" style="width:96px;height:auto;max-height:140px;object-fit:contain;border-radius:10px;flex:0 0 auto" loading="lazy" decoding="async">
        <div style="min-width:0">
          <div style="font-size:18px"><strong>${esc(c.name || '')}</strong> <span class="wb-muted">${esc(c.relation || '')}</span></div>
          <div class="wb-char-voice">${esc(c.role || '')}${c.age ? ` · ${esc(c.age)}` : ''}</div>
          <div style="margin-top:6px">${esc(c.tagline || '')}</div>
          <div class="wb-voice-tags" style="margin-top:8px">${(Array.isArray(c.facts) ? c.facts : []).map((x) => `<span class="wb-chip">${esc(x)}</span>`).join('')}</div>
          <div class="wb-voice-tags">${(Array.isArray(c.tags) ? c.tags : []).map((x) => `<span class="wb-chip">${esc(x)}</span>`).join('')}</div>
          ${c.voice_status ? `<div class="wb-voice-status" style="margin-top:8px">${icon('volume')}<span>${esc(c.voice_status)}</span></div>` : ''}
        </div>
      </article>`).join('')}
    </div>
    <p class="wb-review-hint">2026-12-21 按飞书最终文档更新，三路声音业务已确认；2026-12-22 加入阿尔法 Q 版新形象（新头像），过期的旧设定卡/旧头像已归档。</p>
  </section>`;
}

function excerptHtml(file, i, long) {
  const excerpt = stripMd(file.excerpt || '');
  return `<div class="wb-persona-file">
    <div class="wb-persona-file-top">${icon('doc')}${esc(file.label || '人格文件')}<span class="wb-mono">${esc(file.path || '')}</span></div>
    ${excerpt ? `<p class="wb-persona-excerpt${long ? ' wb-persona-excerpt--clamp' : ''}" data-excerpt="${i}">${esc(excerpt)}</p>` : '<p class="wb-muted" style="font-size:11.5px;line-height:1.6">该文件暂无摘要。</p>'}
    ${long ? `<button type="button" class="wb-excerpt-toggle" data-excerpt-toggle="${i}">展开全文 ${icon('chevron-down')}</button>` : ''}
  </div>`;
}

function voiceCard(v, tag, note) {
  if (!v || !v.name) return '';
  const instructions = Array.isArray(v.instructions) ? v.instructions : [];
  const sample = v.sample_url
    ? `<audio controls preload="metadata" src="${esc(v.sample_url)}"></audio>`
    : `<div class="wb-voice-silent">${icon('volume')} 暂无独立样音（以出道 PV 实际成片为准）</div>`;
  return `<div class="wb-voice-cardx">
    <div class="wb-voice-name">${esc(v.name)} <span class="wb-badge wb-badge--jade">${esc(v.voice_label || tag || 'Seed TTS 3.0')}</span></div>
    ${sample}
    <div class="wb-voice-tags">
      <span class="wb-chip">${esc(v.engine || 'Seed TTS 3.0')}</span>
      ${v.speed != null ? `<span class="wb-chip">语速 ${esc(v.speed)}×</span>` : ''}
      <span class="wb-chip">${esc(v.model_id || 'doubao-seed-tts-3.0')}</span>
      ${tag ? `<span class="wb-chip">${esc(tag)}</span>` : ''}
    </div>
    ${note ? `<div class="wb-voice-status">${icon('info')}<span>${esc(note)}</span></div>` : ''}
    ${instructions.length ? `<div class="wb-asset-section-label">${icon('spark')}表达指令</div><ul class="wb-voice-instructions">${instructions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="wb-kv"><dt>voice_id</dt><dd class="wb-mono" style="word-break:break-all">${esc(v.voice_id || '—')}</dd><dt>声音卡</dt><dd class="wb-mono" style="word-break:break-all">${esc(v.card_path || '—')}</dd></div>
  </div>`;
}

function ledgerHtml(ledger) {
  const l = ledger || {};
  const items = Array.isArray(l.items) ? l.items : [];
  if (!items.length) {
    return `<div class="wb-ledger-empty">暂无独立审核记录（当前 <b>${esc(l.count != null ? l.count : 0)}</b> 条）。<br>审核入口在 <a href="#/bili/video">视频制作 → 小π作品详情</a>；审核意见只写 <span class="wb-mono">${esc(l.path || 'state/xiaopi/video_reviews.jsonl')}</span>，不写入其他角色长期记忆。</div>`;
  }
  return `<div class="wb-ledger">${items.map((it) => `<div class="wb-ledger-row"><span class="wb-badge wb-badge--${LEDGER_BADGE[it.status] || 'muted'}">${esc(it.status_label || it.status || '已记录')}</span><div class="wb-ledger-main"><strong>${esc(it.title || it.job_id || '小π作品')}</strong><span>${esc(it.feedback || '（未填写意见）')}</span><em>${esc(it.reviewer || '运营者')}${it.reviewed_at ? ' · ' + esc(String(it.reviewed_at).replace('T', ' ').slice(0, 19)) : ''}</em></div></div>`).join('')}</div>
    <div class="wb-ledger-foot">${icon('info')}<span>账本文件：<span class="wb-mono">${esc(l.path || 'state/xiaopi/video_reviews.jsonl')}</span> · 共 ${esc(l.count != null ? l.count : items.length)} 条 · 独立审核账本</span></div>`;
}

function worksHtml(videos) {
  if (!videos || !videos.length) {
    return `<div class="wb-ledger-empty">小π作品制作中：出道 PV 完成后会出现在这里。</div>`;
  }
  return `<div class="wb-related-works">${videos.map((v) => {
    const badge = v.review_status === 'approved' ? '<span class="wb-badge wb-badge--jade">已通过</span>'
      : v.review_status === 'hold' ? '<span class="wb-badge wb-badge--info">待定</span>'
        : v.review_status === 'rejected' ? '<span class="wb-badge wb-badge--err">已退回</span>'
          : '<span class="wb-badge wb-badge--warn">待审核</span>';
    return `<a class="wb-related-work" href="#/bili/video?job=${encodeURIComponent(v.id)}" title="${esc(v.title || '')}">
      <img src="${esc(v.cover_thumb_url || v.cover_url || '')}" alt="${esc(v.title || '')}" loading="lazy" decoding="async">
      <div class="wb-related-work-main"><strong>${esc(v.title || v.id)}</strong><span>${esc(v.subtitle || '')}</span><em>${v.duration != null ? esc(fmtDuration(v.duration)) + ' · ' : ''}${badge}</em></div>
    </a>`;
  }).join('')}</div>`;
}

function profileHtml(p) {
  const facts = p.facts || {};
  const assets = Array.isArray(p.assets) ? p.assets : [];
  const q = Array.isArray(p.q_assets) ? p.q_assets : [];
  const qPoseNames = ['开心', '灵感', '听歌', '撒娇', '拍照'];
  const qPoses = qPoseNames.map((n) => ({ pose: n, asset: qImg(p, n) })).filter((x) => x.asset);
  const qAlphaPoseNames = ['常态', '侧目', '思考', '抱臂', '坐下'];
  const qAlphaPoses = qAlphaPoseNames.map((n) => ({ pose: n, asset: qAlphaImg(p, n) })).filter((x) => x.asset);
  const ledgerCount = (p.review_ledger && p.review_ledger.count) || 0;
  const personaFiles = Array.isArray(p.persona_files) ? p.persona_files : [];
  const factChips = [facts.age, facts.birthday, facts.mbti, facts.school, facts.home, facts.identity].filter(Boolean);
  return `<div class="wb-dossier" style="--char:${esc(p.color || '#1B6EF3')};--char-soft:rgba(27,110,243,.12);--char-line:rgba(27,110,243,.38)">
    <div class="wb-ip-top">
      <p><strong>小π</strong> 自 2026-12-17 起作为 B站数字形象运营；<b>2026-12-21 启用三人组最终设定</b>：小π × 阿尔法 × 贝塔。实验室定名 <strong>拍拍实验室</strong>；世界观改为 PAIPAI 集团 / 晶棱城 / 星站 B 区。2026-12-22 加入 <b>Q版阿尔法</b>；过期旧设定卡/旧头像已归档，旧视频保留作历史，不混进新内容。</p>
      <span class="wb-badge wb-badge--jade">${icon('shield')} B站数字形象 · 三人组</span>
    </div>
    <div class="wb-dossier-hero">
      <div class="wb-dossier-avatar"><img src="${esc(p.avatar_thumb_url || p.avatar_url || p.hero_thumb_url || p.hero_url || '')}" alt="小π角色立绘" loading="eager" fetchpriority="high" decoding="async" width="148" height="196" onerror="this.onerror=null;this.src='${esc(p.avatar_url || '')}'"></div>
      <div class="wb-dossier-main">
        <div class="wb-dossier-name"><strong>${esc(p.name || '小π')}</strong><em>${esc(p.en || 'XIAO PI')}</em><span class="wb-badge wb-badge--jade">${esc(p.lab || '拍拍实验室')}</span></div>
        <div class="wb-dossier-tagline">${esc(p.tagline || '')}</div>
        <div class="wb-char-voice" style="margin:8px 0 10px">${esc(p.role || '')}${p.account ? ` · 账号：${esc(p.account)}` : ''}</div>
        <div class="wb-dossier-stats">
          <span class="wb-char-stat"><b>${esc(p.stats && p.stats.videos != null ? p.stats.videos : 0)}</b><span>B站作品</span></span>
          <span class="wb-char-stat"><b>${esc(p.stats && p.stats.pending_reviews != null ? p.stats.pending_reviews : 0)}</b><span>待审核</span></span>
          <span class="wb-char-stat"><b>${esc(qPoses.length + qAlphaPoses.length)}</b><span>Q版贴纸</span></span>
          <span class="wb-char-stat"><b>${esc(assets.length)}</b><span>资产文件</span></span>
          <span class="wb-char-stat"><b>${esc(ledgerCount)}</b><span>审核记录</span></span>
        </div>
        <div class="wb-dossier-notes">
          <div class="wb-dossier-note">${icon('shield')}<span><b>独立边界：</b>${esc(p.independence_note || '')}</span></div>
          <div class="wb-dossier-note">${icon('info')}<span><b>对外披露：</b>虚拟角色 · AI 生成；PAIPAI 集团、晶棱城、星站 B 区、拍拍实验室、阿尔法、贝塔等均为虚构设定；模拟互动/弹幕需标注。</span></div>
        </div>
        <div class="wb-voice-tags" style="margin-top:8px">${factChips.map((f) => `<span class="wb-chip">${esc(f)}</span>`).join('')}${(p.video_policy && p.video_policy.character_motion) ? `<span class="wb-chip" style="background:#eef4ff;border-color:#c9dcff;color:#1749a8">${icon('spark')} 视频默认：Seedance 2.0 mini 真人物动画</span>` : ''}</div>
        ${(p.video_policy && p.video_policy.note) ? `<div class="wb-dossier-note" style="margin-top:8px">${icon('spark')}<span><b>视频制作默认：</b>${esc(p.video_policy.note)}（${esc(p.video_policy.static_sticker || '')}）</span></div>` : ''}
      </div>
    </div>

    <div class="wb-dossier-grid">
      ${castHtml(p)}
      <section class="wb-dossier-card wb-qpi-section">
        <h3>${icon('spark')} Q版小π · 内心 OS <span class="wb-badge wb-badge--jade">2026-12-17 新增</span></h3>
        <p class="wb-review-hint" style="margin-top:0">人物旁边弹出的 Q 版贴纸 + 独立画外音，代表“内心腹诽 / 内心 OS”；与主口播分轨，气泡里写「内心 OS：……」，不混进底部主字幕。</p>
        <div class="wb-qpi-showcase">
          <div class="wb-qpi-bubble"><span class="wb-qpi-tag">Q版小π · 内心 OS</span>“经费来自我哥，锅也来自我哥。”</div>
          ${qPoses.length ? qPoses.map((x) => `<figure class="wb-qpi-fig"><img src="${esc(x.asset.thumb_url || x.asset.url)}" alt="Q版小π · ${esc(x.pose)}" loading="lazy" decoding="async" width="${esc(x.asset.thumb_width || 240)}" height="${esc(x.asset.thumb_height || 240)}"><figcaption>${esc(x.pose)}</figcaption></figure>`).join('') : '<div class="wb-ledger-empty">Q版贴纸生成中…</div>'}
        </div>
        <div class="wb-voice-status" style="margin-top:10px">${icon('info')}<span>5 张透明贴纸来自运营者提供的《Q版角色设定》；另有白边贴纸版供深色画面直接使用。可复用到出道 PV、后续视频与直播切片。</span></div>
      </section>

      <section class="wb-dossier-card wb-qpi-section">
        <h3>${icon('spark')} Q版阿尔法 · 哥哥 <span class="wb-badge wb-badge--jade">2026-12-22 新增</span></h3>
        <p class="wb-review-hint" style="margin-top:0">来自运营者提供的《阿尔法 Q版角色设定》：冷酷、寡言、沉着。5 个姿态（常态 / 侧目 / 思考 / 抱臂 / 坐下），另有大图、白边贴纸和新头像；已用于哥哥档案。</p>
        <div class="wb-qpi-showcase">
          ${qAlphaPoses.length ? qAlphaPoses.map((x) => `<figure class="wb-qpi-fig"><img src="${esc(x.asset.thumb_url || x.asset.url)}" alt="Q版阿尔法 · ${esc(x.pose)}" loading="lazy" decoding="async" width="${esc(x.asset.thumb_width || 240)}" height="${esc(x.asset.thumb_height || 480)}"><figcaption>${esc(x.pose)}</figcaption></figure>`).join('') : '<div class="wb-ledger-empty">Q版阿尔法生成中…</div>'}
        </div>
        <div class="wb-voice-status" style="margin-top:10px">${icon('info')}<span>5 张透明贴纸 + 5 张白边贴纸 + 冷酷主视觉 + 原设定图；旧微笑头像与过期设定卡已归档，不再出现在当前角色资产里。</span></div>
      </section>

      <section class="wb-dossier-card">
        <h3>${icon('doc')} 人格与风格 <span class="wb-badge wb-badge--muted">${personaFiles.length} 份文件</span></h3>
        ${personaFiles.map((f, i) => excerptHtml(f, i, String(f.excerpt || '').length > 150)).join('') || '<div class="wb-ledger-empty">暂无公开人格文件</div>'}
        <p class="wb-review-hint">依据：${esc(p.source_persona || '飞书《B站形象人物设定》')}。人格原文位于 <span class="wb-mono">persona/</span> 下的小π、阿尔法、贝塔与三人组关系文件。</p>
      </section>

      <section class="wb-dossier-card" style="grid-column:1/-1">
        <h3>${icon('volume')} 声音卡 <span class="wb-badge wb-badge--muted">三路已定 · Q版内心OS 旧版待重配</span></h3>
        ${p.voice_status_note ? `<div class="wb-voice-status" style="margin-top:0">${icon('info')}<span>${esc(p.voice_status_note)}</span></div>` : ''}
        <div class="wb-voice-grid2">
          <div>${voiceCard(p.voice, '小π主口播 · 终选', '业务确认（2026-12-21）：F5 活力小满 3.0 · 古灵精怪 · 1.1×。')}</div>
          <div>${voiceCard(p.voice_alpha, '阿尔法 · 终选', '业务确认（2026-12-21）：第2轮 M3 悠悠君子 3.0（青年音，speed 1.0）。')}</div>
          <div>${voiceCard(p.voice_beta, '贝塔 · 终选', '业务确认（2026-12-21）：E1 圆润小水滴（电子音；不会说话，只用四种拟声）。')}</div>
          <div>${voiceCard(p.voice_os, '旧版Q版内心OS · 待重配', '旧版内心 OS（俏皮女声 3.0 / 1.28）；新主口播改定后，Q版 OS 尚未业务确认重配。')}</div>
        </div>
      </section>

      <section class="wb-dossier-card" style="grid-column:1/-1">
        <h3>${icon('gallery')} 角色资产 <span class="wb-badge wb-badge--muted">${assets.length} 项 · 点击预览</span></h3>
        ${assets.length ? `<div class="wb-asset-grid">${assets.map((a) => `<button type="button" class="wb-asset-tile" data-asset-preview data-url="${esc(a.preview_url || a.url || '')}" data-download="${esc(a.url || '')}" data-label="${esc(a.label || a.path || '角色资产')}" data-size="${esc(a.size_kb ? a.size_kb + ' KB 原图 · 预览为压缩图' : '')}${a.group ? ' · ' + esc(a.group) : ''}">
          <img src="${esc(a.thumb_url || a.url || '')}" alt="${esc(a.label || '')}" loading="lazy" decoding="async"><span class="wb-asset-tile-label">${esc(a.label || '')}</span></button>`).join('')}</div>` : '<div class="wb-ledger-empty">暂无资产</div>'}
      </section>

      <section class="wb-dossier-card">
        <h3>${icon('film')} 小π作品 <span class="wb-badge wb-badge--muted">${(p.videos || []).length} 条</span></h3>
        ${worksHtml(p.videos || [])}
        <p class="wb-review-hint">点击作品进入「视频制作」看片/审核；审核通过后才可对外发布（需运营者明确授权）。</p>
      </section>

      <section class="wb-dossier-card">
        <h3>${icon('shield')} 独立审核账本 <span class="wb-badge ${ledgerCount ? 'wb-badge--jade' : 'wb-badge--muted'}">${esc(ledgerCount)} 条</span></h3>
        ${ledgerHtml(p.review_ledger || {})}
      </section>
    </div>
  </div>`;
}

function paint() {
  if (!hostEl) return;
  if (state.loading && !state.profile) {
    hostEl.innerHTML = `<div class="wb-card"><div class="wb-loading-row"><span class="wb-spinner"></span>正在加载小π档案…</div><div class="wb-skel" style="height:220px;margin-bottom:12px"></div><div class="wb-skel" style="height:160px"></div></div>`;
    return;
  }
  if (state.error && !state.profile) {
    hostEl.innerHTML = `<div class="wb-card">${errorBlock(state.error, { title: '小π档案加载失败', retry: true })}</div>`;
    hostEl.querySelector('[data-retry]')?.addEventListener('click', () => load(true));
    return;
  }
  hostEl.innerHTML = profileHtml(state.profile || {});
}

async function load(force = false) {
  if (state.loading && state.promise) return state.promise;
  if (state.profile && !force) { paint(); return state.profile; }
  state.loading = true; state.error = '';
  paint();
  state.promise = (async () => {
    try {
      state.profile = await api('/api/wb/xiaopi/profile', { timeout: 20000 });
    } catch (e) {
      state.error = errorDetail(e, '小π档案加载失败');
    } finally {
      state.loading = false; state.promise = null;
    }
    paint();
    return state.profile;
  })();
  return state.promise;
}

function bind() {
  if (!hostEl || hostEl.dataset.bound) return;
  hostEl.dataset.bound = '1';
  hostEl.addEventListener('click', (e) => {
    const asset = e.target.closest('[data-asset-preview]');
    if (asset) {
      openLightbox({ title: asset.dataset.label || '小π角色资产', src: asset.dataset.url, downloadUrl: asset.dataset.download || asset.dataset.url, note: asset.dataset.size || '' });
      return;
    }
    const toggle = e.target.closest('[data-excerpt-toggle]');
    if (toggle) {
      const i = toggle.dataset.excerptToggle;
      const p = hostEl.querySelector(`[data-excerpt="${i}"]`);
      if (!p) return;
      const collapsed = p.classList.toggle('wb-persona-excerpt--clamp');
      toggle.innerHTML = collapsed ? `展开全文 ${icon('chevron-down')}` : `收起 ${icon('chevron-down')}`;
    }
  });
}

export function initBiliIp(el) {
  hostEl = el;
  bind();
}

export async function activateBiliIp(tab, ctx) {
  bind();
  await load(false);
  return async () => { await load(true); };
}
