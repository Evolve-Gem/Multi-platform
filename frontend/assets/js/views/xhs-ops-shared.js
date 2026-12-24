/* 小红书多账号运营台 · 数据看板 / 热点中心 / 账号管理共用小工具 */
import { esc, icon, api, errorDetail, showToast, fmtDateTime } from '../core.js';

export const OPS = '/api/wb/xhs-ops';
export const XHSS = '/api/wb/xhs-studio';
export const PERIOD_LABEL = { cumulative: '累计', today: '今日', yesterday: '昨日', '7d': '近7天', '30d': '近30天' };

export function ensureOpsCss() {
  if (document.getElementById('xhs-ops-css')) return;
  const l = document.createElement('link');
  l.id = 'xhs-ops-css';
  l.rel = 'stylesheet';
  l.href = '/static/assets/xhs-ops.css';
  document.head.appendChild(l);
}

export function num(v) {
  if (v === null || v === undefined || v === '') return '暂无数据';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('zh-CN') : String(v);
}

export function numCell(v, partial) {
  if (v === null || v === undefined || v === '') return '<span class="xop-muted">暂无数据</span>';
  return `${num(v)}${partial ? '<sup class="xop-partial" title="部分笔记该字段缺失，只汇总有数据的笔记">部分</sup>' : ''}`;
}

export function fmtWhen(iso, withTime = true) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function initial(name) {
  return String(name || '小').replace(/[（(].*$/, '').trim().slice(0, 1) || '小';
}

export function sourceBadge(kind) {
  if (kind === 'deepseek') return '<span class="xop-badge xop-badge--ok">DeepSeek</span>';
  if (kind === 'rule') return '<span class="xop-badge">规则兜底</span>';
  return '';
}

export function roleTag(a) {
  return a && a.role_label ? `<span class="xop-role">${esc(a.role_label)}</span>` : '';
}

export async function loadAccounts() {
  const r = await api(`${XHSS}/accounts`);
  const all = r.items || [];
  return { items: all, business: r.business || all.filter((a) => a.kind === 'business'), logins: r.login_accounts || [], default: r.default || '' };
}

export function jobLine(job) {
  if (!job || !job.status || job.status === 'idle') return '';
  const label = job.status === 'running' ? '正在刷新…' : (job.status === 'failed' ? '刷新失败' : '已刷新');
  return `<div class="xop-job ${job.status === 'failed' ? 'is-failed' : ''}"><span class="wb-spinner${job.status === 'running' ? '' : ' xop-hide'}"></span><strong>${esc(label)}</strong><span>${esc(job.message || job.error || '')}</span></div>`;
}

export function pollJob(ctx, onDone, onFail) {
  clearTimeout(ctx.jobTimer);
  let n = 0;
  const tick = async () => {
    if (!ctx.alive) return;
    try {
      const r = await api(`${OPS}/jobs/current`);
      const job = r.job || {};
      if (ctx.setJob) ctx.setJob(job);
      if (job.status === 'running') {
        if (++n > 150) { showToast('刷新仍在进行，可稍后回来查看结果', 'info', 4000); return; }
        ctx.jobTimer = setTimeout(tick, 1200); return;
      }
      if (job.status === 'failed') { if (onFail) onFail(job); else showToast('刷新失败：' + (job.error || job.message || ''), 'error', 6000); }
      else if (job.status === 'done') { if (onDone) await onDone(job); }
    } catch (e) { if (ctx.alive) showToast(errorDetail(e, '任务状态读取失败'), 'error'); }
  };
  ctx.jobTimer = setTimeout(tick, 600);
}

export function headerTitle(host) {
  const el = host.querySelector('#xopTitle');
  return el ? el.textContent : '';
}

export { esc, icon, api, errorDetail, showToast, fmtDateTime };
