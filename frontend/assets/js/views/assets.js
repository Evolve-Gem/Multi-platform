/* 公共资源 · 素材与声音资产：角色资产 / 声音资产（可试听）/ 内容素材 三个 tab */
import {
  esc, icon, api, errorBlock, errorDetail, emptyBlock, fmtDateTime, openLightbox, onCleanup,
} from '../core.js';
import { charStatsHtml, charStyle, plainExcerpt } from './char-ui.js';
import { voiceCardHtml } from './char-ui.js';

const TABS = [
  { key: 'characters', label: '角色资产', icon: 'ip' },
  { key: 'voices', label: '声音资产', icon: 'volume' },
  { key: 'materials', label: '内容素材', icon: 'gallery' },
];
const API = {
  characters: '/api/wb/resources/characters',
  voices: '/api/wb/resources/voices',
  materials: '/api/wb/resources/materials',
};

function charTabHtml(chars) {
  if (!chars.length) return emptyBlock({ iconName: 'ip', title: '暂无角色资产', desc: '角色资产接口返回为空。' });
  return `<div class="wb-asset-chars">${chars.map((c) => {
    const voice = c.voice || {};
    const files = Array.isArray(c.persona_files) ? c.persona_files : [];
    const assets = Array.isArray(c.assets) ? c.assets : [];
    const ledger = c.review_ledger || {};
    const ledgerCount = ledger.count != null ? ledger.count : (Array.isArray(ledger.items) ? ledger.items.length : 0);
    const tabTarget = 'xiaopi';
    const excerpt = files.find((f) => f && f.excerpt);
    return `<article class="wb-asset-char" style="${charStyle(c)}" data-char="${esc(c.key || '')}">
      <div class="wb-asset-char-avatar"><img src="${esc(c.avatar_thumb_url || c.avatar_url || '')}" alt="${esc(c.name || '角色')}立绘" loading="lazy" decoding="async"></div>
      <div class="wb-asset-char-main">
        <div class="wb-asset-char-head"><strong>${esc(c.name || '—')}</strong><em>${esc(c.en || '')}</em><span class="wb-badge wb-badge--jade">B站数字形象 · 小π</span></div>
        <div class="wb-asset-char-tagline">${esc(c.tagline || '')}</div>
        <div class="wb-char-stats">${charStatsHtml(c.stats)}<span class="wb-char-stat"><b>${esc(ledgerCount)}</b><span>审核账本</span></span><span class="wb-char-stat"><b>${esc(assets.length)}</b><span>资产文件</span></span></div>
        <div class="wb-asset-voice-row">
          <span class="wb-voice-dot" style="background:${esc(c.color || '#0f7a66')}"></span>
          <span><b>${esc(voice.name || '尚未配置声音')}</b>${voice.engine ? ` · ${esc(voice.engine)}` : ''}${voice.voice_label ? ` · ${esc(voice.voice_label)}` : ''}</span>
          ${voice.sample_url ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-audio-url="${esc(voice.sample_url)}">${icon('volume')} 试听样音</button>` : ''}
          <a class="wb-btn wb-btn--soft wb-btn--sm" href="#/bili/ip?tab=${tabTarget}">查看档案 ${icon('arrow-right')}</a>
        </div>
        <div class="wb-asset-char-grid">
          <div>
            <div class="wb-asset-section-label">${icon('doc')}人格摘要${excerpt ? ` · <span class="wb-mono">${esc(excerpt.path || '')}</span>` : ''}</div>
            ${excerpt ? `<div class="wb-asset-persona"><div class="lbl"><span>${esc(excerpt.label || '人格')}</span><span>${esc(excerpt.path || '')}</span></div><p>${esc(plainExcerpt(excerpt.excerpt, 220))}</p></div>` : '<div class="wb-ledger-empty">暂无公开人格摘要</div>'}
            ${files.length ? `<div class="wb-asset-section-label">${icon('folder')}人格文件</div><div class="wb-voice-tags">${files.map((f) => `<span class="wb-chip" title="${esc(f.path || '')}">${esc(f.label || '文件')} · ${esc(f.path || '')}</span>`).join('')}</div>` : ''}
          </div>
          <div>
            <div class="wb-asset-section-label">${icon('gallery')}角色资产 · ${assets.length} 项（点击预览）</div>
            ${assets.length ? `<div class="wb-asset-grid">${[...assets].sort((a, b) => ((b.group === 'Q版小π') ? 1 : 0) - ((a.group === 'Q版小π') ? 1 : 0)).slice(0, 10).map((a) => `<button type="button" class="wb-asset-tile" data-asset-preview data-url="${esc(a.preview_url || a.url || '')}" data-label="${esc(a.label || a.path || '角色资产')}" data-download="${esc(a.url || '')}" data-filename="${esc(a.label || 'asset.png')}" data-size="${a.size_kb ? esc(a.size_kb) + ' KB 原图 · 预览压缩' : ''}" title="${esc(a.path || a.label || '')}"><span class="wb-asset-tile-img"><img src="${esc(a.thumb_url || a.url || '')}" alt="${esc(a.label || '角色资产')}" loading="lazy" decoding="async"></span><span class="wb-asset-tile-name">${esc(a.label || a.path || '资产')}</span></button>`).join('')}</div>${assets.length > 6 ? `<p class="wb-review-hint" style="margin-top:6px">仅预览前 10 项；完整 ${assets.length} 项见「虚拟 IP 管理 → 小π档案」。</p>` : ''}` : '<div class="wb-ledger-empty">暂无角色资产文件</div>'}
          </div>
        </div>
        ${c.independence_note ? `<div class="wb-asset-char-note">${icon('shield')}<span><b>独立说明：</b>${esc(c.independence_note)}</span></div>` : ''}
      </div>
    </article>`;
  }).join('')}</div>`;
}

function voicesTabHtml(voices, chars) {
  if (!voices.length) return emptyBlock({ iconName: 'assets', title: '暂无声音资产', desc: '声音资产接口返回为空。' });
  const charList = Array.isArray(chars) ? chars : [];
  return `<div class="wb-voice-grid">${voices.map((v) => {
    const ch = charList.find((c) => c && (c.name === v.character || c.key === v.character));
    let color = '#0f7a66'; let avatarText = '声';
    if (ch) { color = ch.color || '#0f7a66'; avatarText = String(ch.name || '声').slice(0, 1); }
    else if (/小红书/.test(String(v.character || '') + String(v.name || ''))) { color = '#bb4357'; avatarText = '小'; }
    else if (v.character) avatarText = String(v.character).slice(0, 1);
    return voiceCardHtml(v, { color, avatarText });
  }).join('')}</div>
  <div class="wb-card" style="margin-top:14px;padding:12px 15px"><div class="wb-history-more" style="border:0;padding:0;margin:0">${icon('info')}<span>试听说明：音频为真实样音文件（/api/wb/media 同源白名单读取）。小π主口播与小π Q版内心OS 为角色独立声音卡（Q版 OS 卡以出道 PV 成片为准）；「小红书 · 图文视频讲解声」为工作台独立声音卡，互不复用、互不覆盖。</span></div></div>`;
}

function filenameOf(item) {
  const title = String(item.title || 'material').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 42) || 'material';
  const m = String(item.url || item.thumb_url || '').match(/\.(png|jpe?g|webp|gif)(?:\?|$)/i);
  return `${title}.${m ? m[1].toLowerCase() : 'png'}`;
}

function taskLink(it, groupKey) {
  if (!it.job_id) return '';
  if (groupKey === 'xhs_posters') return `<a href="#/xhs/video/${encodeURIComponent(it.job_id)}">查看任务 ${icon('arrow-right')}</a>`;
  if (groupKey === 'bili_covers' || groupKey === 'bili_scenes') return `<a href="#/bili/video?job=${encodeURIComponent(it.job_id)}">去视频 ${icon('arrow-right')}</a>`;
  if (groupKey === 'gallery_posters') return `<a href="#/resources/tasks">任务记录 ${icon('arrow-right')}</a>`;
  return '';
}

function materialsTabHtml(materials) {
  const groups = Array.isArray(materials && materials.groups) ? materials.groups : [];
  if (!groups.length) return emptyBlock({ iconName: 'gallery', title: '暂无内容素材', desc: '内容素材接口返回为空。' });
  const emptyText = {
    xhs_posters: '暂无小红书成片图片。完成一条小红书图文视频任务后，四张图文卡片会自动出现在这里。',
    bili_covers: '暂无小π作品封面。',
    bili_scenes: '暂无小π Q版形象素材。',
    gallery_posters: '暂无图库历史四图。',
  };
  return `<div class="wb-materials">${groups.map((g) => {
    const items = Array.isArray(g.items) ? g.items : [];
    return `<section class="wb-material-group">
      <div class="wb-material-group-head"><h3>${icon('gallery')}${esc(g.label || g.key || '素材')}<span class="wb-count">${items.length}</span></h3><p>${esc(g.note || '')}</p></div>
      ${items.length ? `<div class="wb-material-grid">${items.map((it) => `<div class="wb-material-card">
        <button type="button" class="wb-material-thumb" data-material-preview data-url="${esc(it.url || it.thumb_url || '')}" data-label="${esc(it.title || '内容素材')}" data-download="${esc(it.url || '')}" data-filename="${esc(filenameOf(it))}" aria-label="预览 ${esc(it.title || '内容素材')}">
          <img src="${esc(it.thumb_url || it.url || '')}" alt="${esc(it.title || '')}" loading="lazy">
          <span class="wb-material-zoom">${icon('search')}</span>
        </button>
        <div class="wb-material-info">
          <div class="wb-material-title" title="${esc(it.title || '')}">${esc(it.title || '未命名素材')}</div>
          <div class="wb-material-meta"><span class="wb-clamp-1">${esc(it.source || '')}${it.created_at ? ' · ' + esc(fmtDateTime(it.created_at, { short: true })) : ''}</span>${taskLink(it, g.key)}</div>
        </div>
      </div>`).join('')}</div>` : `<div class="wb-material-empty">${emptyText[g.key] || '暂无素材。'}</div>`}
    </section>`;
  }).join('')}</div>`;
}

export async function renderAssets(root, ctx) {
  const reqTab = ctx.query.get('tab') || '';
  const state = {
    tab: TABS.some((t) => t.key === reqTab) ? reqTab : 'characters',
    loading: { characters: true, voices: true, materials: true },
    data: { characters: null, voices: null, materials: null },
    errors: { characters: '', voices: '', materials: '' },
    disposed: false,
  };
  onCleanup(() => { state.disposed = true; });

  root.innerHTML = `<div class="wb-assets">
    <div class="wb-assets-intro">
      <p>角色立绘、声音样音与各平台成片素材按来源汇总，均为真实文件；点击图片/素材可单图预览与下载，样音可直接试听。</p>
      <span class="wb-badge wb-badge--jade">${icon('layers')} 只读资产索引</span>
    </div>
    <div class="wb-tabs" id="wbAssetsTabs" role="tablist" aria-label="素材与声音资产"></div>
    <div id="wbAssetsPanel" class="wb-tabpane" role="tabpanel"></div>
  </div>`;

  function paintTabs() {
    const el = root.querySelector('#wbAssetsTabs');
    if (!el) return;
    const counts = {
      characters: state.data.characters && state.data.characters.items ? state.data.characters.items.length : null,
      voices: state.data.voices && state.data.voices.items ? state.data.voices.items.length : null,
      materials: state.data.materials && state.data.materials.groups ? state.data.materials.groups.reduce((n, g) => n + (Array.isArray(g.items) ? g.items.length : 0), 0) : null,
    };
    el.innerHTML = TABS.map((t) => `<a class="wb-tab${t.key === state.tab ? ' is-active' : ''}" role="tab" aria-selected="${t.key === state.tab}" href="#/resources/assets${t.key === 'characters' ? '' : '?tab=' + t.key}" data-tab-link="${t.key}">${icon(t.icon)}${esc(t.label)}<span class="wb-tab-count">${counts[t.key] == null ? '…' : counts[t.key]}</span></a>`).join('');
  }

  function paintPanel() {
    const el = root.querySelector('#wbAssetsPanel');
    if (!el) return;
    const key = state.tab;
    if (state.loading[key]) {
      el.innerHTML = `<div class="wb-card"><div class="wb-loading-row"><span class="wb-spinner"></span>正在加载${esc(TABS.find((t) => t.key === key).label)}…</div><div class="wb-skel" style="height:160px;margin-bottom:10px"></div><div class="wb-skel" style="height:110px"></div></div>`;
      return;
    }
    if (state.errors[key]) {
      el.innerHTML = `<div class="wb-card">${errorBlock(state.errors[key], { title: `${TABS.find((t) => t.key === key).label}加载失败`, retry: true })}</div>`;
      el.querySelector('[data-retry]')?.addEventListener('click', () => retryTab(key));
      return;
    }
    const d = state.data[key];
    if (key === 'characters') el.innerHTML = charTabHtml(Array.isArray(d && d.items) ? d.items : []);
    else if (key === 'voices') el.innerHTML = voicesTabHtml(Array.isArray(d && d.items) ? d.items : [], state.data.characters && state.data.characters.items);
    else el.innerHTML = materialsTabHtml(d || {});

    el.querySelectorAll('[data-asset-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openLightbox({ title: btn.dataset.label || '角色资产', src: btn.dataset.url, downloadUrl: btn.dataset.download || btn.dataset.url, filename: btn.dataset.filename || '', note: btn.dataset.size || '角色资产 · 只读' });
      });
    });
    el.querySelectorAll('[data-material-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openLightbox({ title: btn.dataset.label || '内容素材', src: btn.dataset.url, downloadUrl: btn.dataset.download || btn.dataset.url, filename: btn.dataset.filename || '', note: '内容素材 · 点击下载保存原图' });
      });
    });
  }

  async function loadOne(key) {
    state.loading[key] = true; state.errors[key] = '';
    try {
      const d = await api(API[key], { timeout: 30000 });
      if (state.disposed) return;
      state.data[key] = d;
    } catch (e) {
      if (state.disposed) return;
      state.errors[key] = errorDetail(e, '加载失败');
      state.data[key] = null;
    } finally {
      state.loading[key] = false;
    }
    if (state.disposed || !ctx.alive()) return;
    paintTabs();
    if (state.tab === key) paintPanel();
  }

  async function retryTab(key) {
    state.loading[key] = true; paintTabs(); paintPanel();
    await loadOne(key);
  }

  paintTabs();
  paintPanel();
  await Promise.allSettled(Object.keys(API).map((k) => loadOne(k)));

  return async () => {
    await Promise.allSettled(['characters', 'voices', 'materials'].map((k) => loadOne(k)));
  };
}
