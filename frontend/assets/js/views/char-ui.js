/* 角色资产卡片 / 声音卡片的共享渲染（虚拟 IP 管理与素材与声音资产共用） */
import { esc, icon, fmtDuration, hexToRgba } from '../core.js';

export function stripMd(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '')   // Markdown 表格分隔行
    .replace(/\|/g, ' ')
    .replace(/^[>\s]+/gm, '')
    .replace(/>/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/[`#]/g, '')
    .replace(/^\s*[-*]\s+/gm, '· ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

export function plainExcerpt(text, limit = 190) {
  const t = stripMd(text).replace(/\s+/g, ' ').trim();
  if (t.length <= limit) return t;
  return t.slice(0, limit).replace(/[，。；、,.;\s]+$/, '') + '…';
}

export function charStyle(char) {
  const color = char && char.color ? char.color : '#0f7a66';
  return `--char:${esc(color)};--char-soft:${hexToRgba(color, 0.15)};--char-line:${hexToRgba(color, 0.38)};`;
}

const STAT_LABELS = { memories: '长期记忆', diaries: '成长日记', videos: '视频作品', pending_reviews: '待审核' };

export function charStatsHtml(stats) {
  const s = stats || {};
  return Object.keys(STAT_LABELS).filter((k) => s[k] != null).map((k) => `<span class="wb-char-stat"><b>${esc(s[k])}</b><span>${STAT_LABELS[k]}</span></span>`).join('');
}

/**
 * 角色卡：头像 / 声音 / 人格摘要 / 独立说明 / 统计 / 审核账本条数。
 * mode = 'ip'（虚拟 IP 管理，带页内切换按钮）| 'assets'（素材与声音资产，带跳转链接）
 */
export function charCardHtml(char, { mode = 'assets' } = {}) {
  const c = char || {};
  const voice = c.voice || {};
  const persona = Array.isArray(c.persona_files) ? c.persona_files : [];
  const first = persona.find((f) => f && f.excerpt) || persona[0] || null;
  const ledger = c.review_ledger || null;
  const ledgerCount = ledger && ledger.count != null ? ledger.count : null;
  const xiaopi = c.key === 'xiaopi';
  const tabTarget = 'xiaopi';
  const avatarSrc = c.avatar_thumb_url || c.avatar_url;
  const avatar = avatarSrc
    ? `<img src="${esc(avatarSrc)}" alt="${esc(c.name || '')}角色立绘" loading="lazy" decoding="async">`
    : `<span class="wb-avatar-fallback">${esc(String(c.name || '?').slice(0, 1))}</span>`;
  const excerpt = first && first.excerpt ? plainExcerpt(first.excerpt, 150) : '暂无公开人格摘要';
  const voiceBtn = voice.sample_url
    ? `<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-audio-url="${esc(voice.sample_url)}">${icon('volume')} 试听样音</button>`
    : '';
  const voiceMeta = voice.name
    ? `<span class="wb-voice-dot"></span><span>${esc(voice.name)}</span>${voice.duration != null ? `<span class="wb-dur">${esc(fmtDuration(voice.duration))}</span>` : ''}${voiceBtn}`
    : '<span class="wb-muted">尚未配置声音</span>';

  const actionFoot = mode === 'ip'
    ? `<button type="button" class="wb-btn wb-btn--soft wb-btn--sm" data-ip-goto="${tabTarget}">${xiaopi ? '查看小π档案' : '查看档案'} ${icon('arrow-right')}</button>
       <span class="wb-meta">${ledgerCount != null ? `独立审核账本 ${ledgerCount} 条` : '审核账本未记录'}</span>`
    : `<a class="wb-btn wb-btn--soft wb-btn--sm" href="#/bili/ip?tab=${tabTarget}">去虚拟 IP 管理 ${icon('arrow-right')}</a>
       <span class="wb-meta">${ledgerCount != null ? `独立审核账本 ${ledgerCount} 条` : '审核账本未记录'}</span>`;

  return `<article class="wb-char-card" style="${charStyle(c)}" data-char="${esc(c.key || '')}">
    <div class="wb-char-avatar">${avatar}</div>
    <div class="wb-char-main">
      <div class="wb-char-name-row"><span class="wb-char-name">${esc(c.name || '—')}</span><span class="wb-char-en">${esc(c.en || '')}</span></div>
      <div class="wb-char-tagline">${esc(c.tagline || '')}</div>
      <div class="wb-char-stats">${charStatsHtml(c.stats)}</div>
      <div class="wb-char-voice">${voiceMeta}</div>
      <div class="wb-char-persona" title="${esc(first && first.excerpt ? stripMd(first.excerpt) : '')}">${esc(excerpt)}</div>
      ${c.independence_note ? `<div class="wb-char-note">${icon('shield')}<span>${esc(c.independence_note)}</span></div>` : ''}
      <div class="wb-char-foot">${actionFoot}</div>
    </div>
  </article>`;
}

export function voiceCardHtml(voice, { color = '#0f7a66', avatarText = '声' } = {}) {
  const v = voice || {};
  const instructions = Array.isArray(v.instructions) ? v.instructions : [];
  const sample = v.sample_url
    ? `<audio controls preload="metadata" src="${esc(v.sample_url)}"></audio>`
    : `<div class="wb-voice-silent">${icon('volume')} 暂无样音文件（该声音卡尚未提供可试听音频）</div>`;
  return `<article class="wb-voice-card">
    <div class="wb-voice-head">
      <span class="wb-voice-avatar" style="background:${esc(hexToRgba(color, 0.28))};color:#1f332c">${esc(avatarText)}</span>
      <div class="wb-voice-title"><strong>${esc(v.name || '未命名声音')}</strong><span>${esc(v.character || '')}${v.voice_label ? ' · ' + esc(v.voice_label) : ''}</span></div>
      <span class="wb-badge wb-badge--jade">${esc(v.engine || 'TTS')}</span>
    </div>
    <div class="wb-voice-body">
      ${sample}
      <div class="wb-voice-tags">
        ${v.duration != null ? `<span class="wb-chip">时长 ${esc(fmtDuration(v.duration))}</span>` : ''}
        ${v.speed != null ? `<span class="wb-chip">语速 ${esc(v.speed)}×</span>` : ''}
        <span class="wb-chip">${esc(v.model_id || '模型未标注')}</span>
        ${v.key ? `<span class="wb-chip wb-mono">${esc(v.key)}</span>` : ''}
      </div>
      ${v.status ? `<div class="wb-voice-status">${icon('info')}<span>${esc(v.status)}</span></div>` : ''}
      ${instructions.length ? `<div class="wb-asset-section-label">${icon('spark')}表达指令</div><ul class="wb-voice-instructions">${instructions.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
      ${v.sample_text ? `<div class="wb-asset-section-label">${icon('doc')}样音文案</div><div class="wb-voice-quote">${esc(v.sample_text)}</div>` : ''}
      ${v.note ? `<div class="wb-voice-status">${icon('info')}<span>${esc(v.note)}</span></div>` : ''}
      ${v.voice_id ? `<div class="wb-kv"><dt>voice_id</dt><dd class="wb-mono" style="word-break:break-all">${esc(v.voice_id)}</dd>${v.card_path ? `<dt>声音卡</dt><dd class="wb-mono" style="word-break:break-all">${esc(v.card_path)}</dd>` : ''}</div>` : ''}
    </div>
  </article>`;
}
