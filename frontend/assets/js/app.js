/* 多平台运营工作台 · 应用外壳：路由 / 顶栏 / 健康状态 / 原工作台 iframe 管理 */
import {
  $, $$, icon, esc, showToast, errorDetail, errorBlock,
  refreshHealth, getHealthState, healthChecks, subscribeHealth,
  fmtTimeOnly, runCleanups, toggleAudio, closeOverlay,
} from './core.js';
import { createFrameShell, legacyUrlFor } from './frames.js';
import { renderOverview } from './views/overview.js';
import { renderXhsPlatform } from './views/xhs-platform.js';
import { renderXhsStudio } from './views/xhs-studio.js';
import { renderXhsSeries } from './views/xhs-series.js';
import { renderDouyin } from './views/douyin.js';
import { renderXhsDashboard } from './views/xhs-dashboard.js';
import { renderXhsTrends } from './views/xhs-trends.js';
import { renderXhsAccounts } from './views/xhs-accounts.js';
import { renderXhsVideo } from './views/xhs-video.js';
import { initBiliIp, activateBiliIp } from './views/bili-ip.js';
import { renderBiliPlan } from './views/bili-plan.js';
import { renderBiliVideo } from './views/bili-video.js';
import { renderBiliRecords } from './views/bili-records.js';
import { renderAssets } from './views/assets.js';
import { renderTasks } from './views/tasks.js';
import { renderShowcase } from './views/showcase.js';

/* ---------------- 路由表 ---------------- */

const VIEW_META = {
  overview: { title: '运营总览', sub: '跨平台任务、审核与来源一屏掌握', crumb: '工作台 / 运营总览' },
  'xhs-dashboard': { title: '数据看板', sub: '五个业务账号的运营数据与已发布作品明细', crumb: '小红书运营 / 数据看板' },
  'xhs-trends': { title: '热点中心', sub: '五赛道关键词样本榜 + 对标博主 + AI 选题', crumb: '小红书运营 / 热点中心' },
  'xhs-platform': { title: '内容工作流', sub: '选账号 → 选题 → 参数对比图 → 文案 → 审核发布', crumb: '小红书运营 / 内容工作流' },
  'xhs-studio': { title: '内容工作流', sub: '五个账号，各做各的内容；选题 → 制作 → 可改可重做 → 审核发布', crumb: '小红书运营 / 内容工作流' },
  'xhs-series': { title: '系列视频制作', sub: '官方号 · 系列与剧集 · 分镜与逐镜返工 · 系列资产 · 版本与费用', crumb: '小红书运营 / 系列视频制作' },
  'xhs-accounts': { title: '账号管理', sub: '五个业务账号配置 · 真实登录账号扫码绑定', crumb: '小红书运营 / 账号管理' },
  'xhs-video': { title: '图文视频制作', sub: '机型对比 → 讲解稿 → Seed TTS 3.0 配音 → 四图 + MG 动效成片', crumb: '小红书运营 / 图文视频制作' },
  'xhs-showcase': { title: '3C 首跑 & MG 优化', sub: '3C 号首条试跑（Mate 80 vs Mate 90）· vivo X300 重制新旧对比 · 热词调研', crumb: '小红书运营 / 3C 首跑 & MG 优化' },
  'douyin-studio': { title: '内容制作', sub: '选飞书原素材 → 真原片混剪 → 改文案/字幕/配音/封面 → 送审', crumb: '抖音运营 / 内容制作' },
  'douyin-review': { title: '审核与发布', sub: '审核通过不等于发帖授权；逐条确认账号、版本、可见范围和时间', crumb: '抖音运营 / 审核与发布' },
  'douyin-accounts': { title: '账号管理', sub: '测试身份与官方账号授权状态；隔离测试和真实通道分开', crumb: '抖音运营 / 账号管理' },
  'douyin-dashboard': { title: '数据看板', sub: '真实数据只认官方接口或人工补录；缺授权就显示待授权', crumb: '抖音运营 / 数据看板' },
  'bili-ip': { title: '虚拟 IP 管理', sub: '小π × 阿尔法 × 贝塔 · B站数字形象：设定、Q版内心OS、声音与资产', crumb: 'B站运营 / 虚拟 IP 管理' },
  'bili-topics': { title: '内容规划', sub: '小π的栏目定位与首批选题 · 拍拍实验室', crumb: 'B站运营 / 内容规划' },
  'bili-video': { title: '视频制作', sub: '小π作品与审核 · 出道 PV 与后续视频', crumb: 'B站运营 / 视频制作' },
  'bili-records': { title: '运营记录', sub: '小π作品台账、独立审核记录与下一步', crumb: 'B站运营 / 运营记录' },
  'res-assets': { title: '素材与声音资产', sub: '角色立绘、声音样音与内容素材，按来源浏览', crumb: '公共资源 / 素材与声音资产' },
  'res-tasks': { title: '任务记录', sub: '全部平台任务、状态与来源口径', crumb: '公共资源 / 任务记录' },
  'res-ecommerce': { title: '电商视频运营', sub: '自由创作与历史成片（独立后端）', crumb: '公共资源 / 电商视频运营' },
  notfound: { title: '页面不存在', sub: '请从左侧导航重新进入', crumb: '工作台 / 404' },
};

const IP_TABS = ['xiaopi'];

function parseHash() {
  const raw = String(location.hash || '').replace(/^#\/?/, '');
  const qi = raw.indexOf('?');
  const pathPart = qi >= 0 ? raw.slice(0, qi) : raw;
  const query = new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : '');
  let segs = pathPart.split('/').filter(Boolean);
  segs = segs.map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  return { segs, query, raw };
}

function resolveRoute({ segs, query }) {
  const s = segs;
  if (!s.length || s[0] === 'overview') return { kind: 'overview', nav: 'overview' };
  if (s[0] === 'xhs' && s[1] === 'dashboard') return { kind: 'xhs-dashboard', nav: 'xhs-dashboard' };
  if (s[0] === 'xhs' && s[1] === 'trends') return { kind: 'xhs-trends', nav: 'xhs-trends' };
  if (s[0] === 'xhs' && s[1] === 'accounts') return { kind: 'xhs-accounts', nav: 'xhs-accounts' };
  if (s[0] === 'xhs' && (s[1] === 'platform' || s[1] === 'compare')) return { kind: 'xhs-platform', nav: 'xhs-studio', id: s[2] || '' };
  if (s[0] === 'xhs' && (s[1] === 'studio' || s[1] === 'creator')) return { kind: 'xhs-studio', nav: 'xhs-studio', id: s[2] || '' };
  if (s[0] === 'xhs' && s[1] === 'series') return { kind: 'xhs-series', nav: 'xhs-series' };
  if (s[0] === 'xhs' && s[1] === 'video') return { kind: 'xhs-video', id: s[2] || '', nav: 'xhs-video' };
  if (s[0] === 'xhs' && s[1] === 'showcase') return { kind: 'showcase', nav: 'xhs-video' };
  if (s[0] === 'douyin') {
    const tab = ['studio', 'review', 'accounts', 'dashboard'].includes(s[1]) ? s[1] : 'studio';
    return { kind: `douyin-${tab}`, tab, nav: `douyin-${tab}` };
  }
  if (s[0] === 'bili') {
    if (s[1] === 'ip') {
      return { kind: 'bili-ip', tab: 'xiaopi', nav: 'bili-ip' };
    }
    if (s[1] === 'topics' || s[1] === 'plan') return { kind: 'bili-plan', nav: 'bili-topics' };
    if (s[1] === 'video') {
      const job = String(query.get('job') || s[2] || '').trim();
      return { kind: 'bili-video', job, nav: 'bili-video' };
    }
    if (s[1] === 'records') return { kind: 'bili-records', nav: 'bili-records' };
  }
  if (s[0] === 'resources') {
    if (s[1] === 'assets') return { kind: 'assets', nav: 'res-assets' };
    if (s[1] === 'tasks') return { kind: 'tasks', nav: 'res-tasks' };
    if (s[1] === 'ecommerce') return { kind: 'ecommerce', nav: 'res-ecommerce' };
  }
  return { kind: 'notfound', nav: '' };
}

/* ---------------- 状态 ---------------- */

const current = { seq: 0, refresh: null, route: null };
const legacyShells = new Map();
let healthTimer = null;

/* ---------------- 顶栏 / 健康状态 ---------------- */

function paintHealth() {
  const st = getHealthState();
  const checks = healthChecks();
  const g = (id) => document.getElementById(id);
  const dot = g('wbHealthDot'), text = g('wbHealthText'), sideDot = g('wbSideDot'), sideText = g('wbSideStatusText'), pop = g('wbHealthPop');
  if (!dot || !pop) return;
  let okCount = 0, badCount = 0;
  if (st.data) { okCount = checks.filter((c) => c.ok).length; badCount = checks.length - okCount; }

  if (!st.data) {
    const failed = !!st.error && !st.loading;
    dot.className = `wb-dot ${failed ? 'wb-dot--err' : 'wb-dot--muted'}`;
    text.textContent = failed ? '网关状态未知' : '检查服务…';
    if (sideDot) sideDot.className = `wb-dot ${failed ? 'wb-dot--err' : 'wb-dot--muted'}`;
    if (sideText) sideText.textContent = failed ? '工作台网关不可达' : '正在检查服务…';
    pop.innerHTML = `<div class="wb-health-pop-head"><strong>服务状态</strong><span>/api/wb/health</span></div>
      <div style="padding:10px 4px 6px;font-size:12px;color:#7d8c87;line-height:1.65">${failed ? '无法获取工作台健康状态：' + esc(errorDetail(st.error)) : '正在检查各数据源…'}</div>
      <div class="wb-health-foot"><span>每 30 秒自动检查</span><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-health-retry>${icon('refresh')} 重试</button></div>`;
    return;
  }

  dot.className = `wb-dot ${badCount ? 'wb-dot--warn' : 'wb-dot--ok'}`;
  text.textContent = badCount ? `${badCount} 项服务异常` : '服务正常';
  if (sideDot) sideDot.className = `wb-dot ${badCount ? 'wb-dot--warn' : 'wb-dot--ok'}`;
  if (sideText) sideText.textContent = badCount ? `${okCount} / ${checks.length} 项服务正常` : '全部服务正常';

  const rows = checks.map((c) => `<div class="wb-health-row">
      <span class="wb-dot ${c.ok ? 'wb-dot--ok' : 'wb-dot--err'}"></span>
      <div class="wb-health-row-main"><strong>${esc(c.label)}</strong><span title="${esc(c.detail)}">${esc(c.detail || '—')}</span></div>
      <div class="wb-health-row-side"><em class="${c.ok ? '' : 'is-bad'}">${c.ok ? '正常' : '异常'}</em>${c.ms != null ? `${esc(c.ms)} ms` : ''}</div>
    </div>`).join('');
  pop.innerHTML = `<div class="wb-health-pop-head"><strong>服务状态</strong><span>${esc(fmtTimeOnly(st.at ? new Date(st.at).toISOString() : ''))} 检查</span></div>
    ${rows}
    ${st.error ? `<div class="wb-alert wb-alert--warn" style="margin:6px 0 2px;padding:7px 9px;font-size:11px">最近一次刷新失败，显示的是上一次结果：${esc(errorDetail(st.error))}</div>` : ''}
    <div class="wb-health-foot"><span>每 30 秒自动检查 · 代理与聚合网关</span><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-health-retry>${icon('refresh')} 刷新</button></div>`;
}

function closeHealthPop() {
  const pop = document.getElementById('wbHealthPop');
  const btn = document.getElementById('wbHealthBtn');
  if (pop) pop.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function closeMobileNav() {
  document.body.classList.remove('wb-nav-open');
  const bd = document.getElementById('wbNavBackdrop');
  if (bd) bd.hidden = true;
  const btn = document.getElementById('wbMenuBtn');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function setUpdated() {
  const el = document.getElementById('wbUpdated');
  if (el) el.textContent = `更新于 ${fmtTimeOnly(new Date())}`;
}

function showNotfound(view) {
  view.hidden = false;
  view.innerHTML = `<div class="wb-card" style="padding:46px 20px">${errorBlock('你访问的页面不存在或链接已失效。', { retry: false, title: '页面不存在', extra: '<a class="wb-btn wb-btn--primary wb-btn--sm" href="#/overview" style="margin-top:6px">返回运营总览</a>' })}</div>`;
}

/* ---------------- 路由渲染 ---------------- */

async function applyRoute() {
  const seq = ++current.seq;
  const token = seq;
  const alive = () => current.seq === token;
  runCleanups();
  closeHealthPop();
  closeMobileNav();
  closeOverlay();

  const parsed = parseHash();
  const r = resolveRoute(parsed);
  const navKey = r.nav || 'notfound';
  const meta = r.kind === 'showcase' ? VIEW_META['xhs-showcase'] : (VIEW_META[navKey] || VIEW_META.notfound);

  // 顶栏标题
  const crumb = document.getElementById('wbCrumb'), titleEl = document.getElementById('wbPageTitle'), subEl = document.getElementById('wbPageSub');
  if (crumb) crumb.textContent = meta.crumb;
  const isXhsDetail = r.kind === 'xhs-video' && !!r.id;
  if (titleEl) titleEl.textContent = isXhsDetail ? '图文视频制作 · 任务详情' : meta.title;
  if (subEl) subEl.textContent = isXhsDetail ? '任务详情：6 阶段进度、四图成片与审核' : meta.sub;
  document.title = r.kind === 'xhs-video' && r.id ? '图文视频详情 · 多平台运营工作台' : `${meta.title} · 多平台运营工作台`;
  $$('.wb-nav-item[data-nav]').forEach((a) => {
    const on = a.dataset.nav === navKey;
    a.classList.toggle('is-active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });

  const view = document.getElementById('wbView');
  const content = document.getElementById('wbContent');
  const legacyRoot = document.getElementById('wbLegacyRoot');
  const legacyTabs = document.getElementById('wbLegacyTabs');
  if (legacyTabs) { legacyTabs.hidden = true; legacyTabs.innerHTML = ''; }
  const hostCompare = document.getElementById('hostCompare');
  const hostBiliIp = document.getElementById('hostBiliIp');
  const hostEcommerce = document.getElementById('hostEcommerce');
  view.hidden = true;
  view.innerHTML = '';
  [hostCompare, hostBiliIp, hostEcommerce].forEach((h) => { if (h) h.hidden = true; });
  legacyRoot.hidden = true;
  content.classList.remove('is-frame');

  let refresh = null;
  try {
    switch (r.kind) {
      case 'overview':
        view.hidden = false;
        refresh = await renderOverview(view, { query: parsed.query, alive });
        break;
      case 'xhs-dashboard':
        view.hidden = false;
        refresh = await renderXhsDashboard(view, { query: parsed.query, alive });
        break;
      case 'xhs-trends':
        view.hidden = false;
        refresh = await renderXhsTrends(view, { query: parsed.query, alive });
        break;
      case 'xhs-accounts':
        view.hidden = false;
        refresh = await renderXhsAccounts(view, { query: parsed.query, alive });
        break;
      case 'xhs-platform':
        view.hidden = false;
        refresh = await renderXhsPlatform(view, { query: parsed.query, alive });
        break;
      case 'xhs-studio':
        view.hidden = false;
        refresh = await renderXhsStudio(view, { query: parsed.query, alive });
        break;
      case 'xhs-series':
        view.hidden = false;
        refresh = await renderXhsSeries(view, { query: parsed.query, alive });
        break;
      case 'douyin-studio':
      case 'douyin-review':
      case 'douyin-accounts':
      case 'douyin-dashboard':
        view.hidden = false;
        refresh = await renderDouyin(view, { tab: r.tab, query: parsed.query, alive });
        break;
      case 'bili-ip':
        hostBiliIp.hidden = false;
        refresh = await activateBiliIp(r.tab, { query: parsed.query, alive });
        break;
      case 'bili-plan':
        view.hidden = false;
        refresh = await renderBiliPlan(view, { query: parsed.query, alive });
        break;
      case 'bili-video':
        view.hidden = false;
        refresh = await renderBiliVideo(view, { query: parsed.query, alive });
        break;
      case 'bili-records':
        view.hidden = false;
        refresh = await renderBiliRecords(view, { query: parsed.query, alive });
        break;
      case 'xhs-video':
        view.hidden = false;
        refresh = await renderXhsVideo(view, { id: r.id, query: parsed.query, alive });
        break;
      case 'showcase':
        view.hidden = false;
        refresh = await renderShowcase(view, { query: parsed.query, alive });
        break;
      case 'assets':
        view.hidden = false;
        refresh = await renderAssets(view, { query: parsed.query, alive });
        break;
      case 'tasks':
        view.hidden = false;
        refresh = await renderTasks(view, { query: parsed.query, alive });
        break;
      case 'ecommerce': {
        /* 裸 iframe 铺满内容区，不再套「独立服务嵌入」顶栏 */
        const host = document.getElementById('hostEcommerce');
        if (!host) { showNotfound(view); break; }
        host.hidden = false;
        content.classList.add('is-frame');
        let iframe = host.querySelector('iframe[data-ecommerce]');
        if (!iframe) {
          host.innerHTML = '';
          iframe = document.createElement('iframe');
          iframe.dataset.ecommerce = '1';
          iframe.title = '电商视频运营';
          iframe.className = 'wb-ecommerce-frame';
          iframe.setAttribute('loading', 'eager');
          host.appendChild(iframe);
        }
        const ecomUrl = `${location.origin}/ecommerce/?embed=1`;
        refresh = async () => {
          iframe.src = `${ecomUrl}&_wb=${Date.now()}`;
        };
        if (iframe.dataset.url !== ecomUrl) {
          iframe.dataset.url = ecomUrl;
          iframe.src = ecomUrl;
        }
        break;
      }
      case 'legacy':
        refresh = await showLegacy(r, { alive });
        break;
      default:
        showNotfound(view);
    }
  } catch (e) {
    if (alive()) {
      view.hidden = false;
      [hostCompare, hostBiliIp, hostEcommerce].forEach((h) => { if (h) h.hidden = true; });
      legacyRoot.hidden = true;
      content.classList.remove('is-frame');
      view.innerHTML = `<div class="wb-card">${errorBlock(errorDetail(e, '页面加载失败'), { retry: true, title: '页面加载失败' })}</div>`;
      const btn = view.querySelector('[data-retry]');
      if (btn) btn.addEventListener('click', () => applyRoute());
    }
  }
  if (!alive()) return;
  current.refresh = typeof refresh === 'function' ? refresh : () => applyRoute();
  current.route = r;
  setUpdated();
  content.scrollTop = 0;
  if (r.kind !== 'legacy') closeOverlay();
}

/* ---------------- 原工作台 iframe 路由 ---------------- */

async function showLegacy(r, { alive }) {
  const legacyRoot = document.getElementById('wbLegacyRoot');
  const content = document.getElementById('wbContent');
  content.classList.add('is-frame');
  legacyRoot.hidden = false;
  const legacyTabs = document.getElementById('wbLegacyTabs');
  if (legacyTabs && r.nav === 'bili-records') {
    const isSchedule = r.frameKey === 'schedule';
    legacyTabs.innerHTML = `<a class="wb-tab${!isSchedule ? ' is-active' : ''}" href="#/bili/records"${!isSchedule ? ' aria-current="page"' : ''}>${icon('records')}运行监控</a><a class="wb-tab${isSchedule ? ' is-active' : ''}" href="#/bili/records?tab=schedule"${isSchedule ? ' aria-current="page"' : ''}>${icon('clock')}任务与调度</a><span class="wb-muted" style="margin-left:auto;font-size:11px;padding:0 4px 9px 0">原「阿回运营工作台」· 实时嵌入</span>`;
    legacyTabs.hidden = false;
  }

  let shell = legacyShells.get(r.frameKey);
  if (!shell) {
    shell = createFrameShell({ title: r.title, key: r.frameKey });
    legacyShells.set(r.frameKey, shell);
    legacyRoot.appendChild(shell.el);
  }
  Array.from(legacyRoot.children).forEach((c) => { c.hidden = c !== shell.el; });
  shell.el.hidden = false;

  let url;
  try {
    url = await legacyUrlFor(r.hashPath);
  } catch {
    url = `http://127.0.0.1:9999/?embed=1${r.hashPath}`;
  }
  if (!alive()) return null;
  shell.load(url);
  current.frameKey = r.frameKey;
  return () => shell.reload();
}

/* ---------------- 全局事件 ---------------- */

function bindShell() {
  const refreshBtn = document.getElementById('wbRefreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      if (refreshBtn.disabled) return;
      refreshBtn.disabled = true;
      refreshBtn.classList.add('is-loading');
      const firstIcon = refreshBtn.querySelector('.wb-ico');
      if (firstIcon) firstIcon.style.animation = 'wbSpin .8s linear infinite';
      try {
        if (typeof current.refresh === 'function') await current.refresh();
        await refreshHealth();
        setUpdated();
      } catch (e) {
        showToast(errorDetail(e, '刷新失败，请稍后重试'), 'error');
      } finally {
        refreshBtn.disabled = false;
        refreshBtn.classList.remove('is-loading');
        if (firstIcon) firstIcon.style.animation = '';
      }
    });
  }

  const healthBtn = document.getElementById('wbHealthBtn');
  const healthPop = document.getElementById('wbHealthPop');
  if (healthBtn && healthPop) {
    healthBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = healthPop.hidden;
      healthPop.hidden = !willOpen;
      healthBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) refreshHealth();
    });
    healthPop.addEventListener('click', (e) => {
      const retry = e.target.closest('[data-health-retry]');
      if (retry) {
        retry.disabled = true;
        refreshHealth().finally(() => { retry.disabled = false; });
      }
    });
    document.addEventListener('click', (e) => {
      if (!healthPop.hidden && !e.target.closest('#wbHealth')) closeHealthPop();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHealthPop(); });
  }

  const menuBtn = document.getElementById('wbMenuBtn');
  const backdrop = document.getElementById('wbNavBackdrop');
  if (menuBtn) {
    menuBtn.addEventListener('click', () => {
      const open = !document.body.classList.contains('wb-nav-open');
      document.body.classList.toggle('wb-nav-open', open);
      if (backdrop) backdrop.hidden = !open;
      menuBtn.setAttribute('aria-expanded', String(open));
    });
  }
  if (backdrop) backdrop.addEventListener('click', closeMobileNav);
  $$('.wb-nav-item').forEach((a) => a.addEventListener('click', () => closeMobileNav()));

  document.addEventListener('click', (e) => {
    const audioBtn = e.target.closest('[data-audio-url]');
    if (audioBtn) {
      e.preventDefault();
      toggleAudio(audioBtn, audioBtn.getAttribute('data-audio-url'));
    }
  });

  window.addEventListener('hashchange', () => { applyRoute(); });
  subscribeHealth(paintHealth);
}

/* ---------------- 启动 ---------------- */

async function init() {
  initBiliIp(document.getElementById('hostBiliIp'));
  bindShell();
  paintHealth();
  refreshHealth();
  healthTimer = setInterval(() => {
    if (!document.hidden) refreshHealth();
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - (getHealthState().at || 0) > 30000) refreshHealth();
  });
  if (!location.hash) history.replaceState(null, '', '#/overview');
  await applyRoute();
}

init();
