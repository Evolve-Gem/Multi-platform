/* 参数对比制作：原样挂载图库「型号参数对比」模块 param-compare 2.9.0，
   仅通过 ctx.fetch 映射 model_params.json 路径，并在预览弹窗注入「用于图文视频制作 →」。 */
import { esc, icon, api, showToast, errorDetail } from '../core.js';

const MODULE_BASE = '/static/gallery-modules/param-compare';
const SUMMARY_PATH = '/api/v1/param-compare/summary';

let moduleApi = null;
let mountRoot = null;
let lastSummaryReq = null;   // { left, right, params, at }
let lastPrefillKey = '';
let stylePromise = null;

function ensureStyle(href, id) {
  if (document.getElementById(id)) return Promise.resolve();
  if (stylePromise) return stylePromise;
  stylePromise = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => { stylePromise = null; link.remove(); reject(new Error('模块样式加载失败')); };
    document.head.appendChild(link);
  });
  return stylePromise;
}

/* 传给原版模块的 ctx.fetch：只把 /static/model_params.json 指到 /gallery-static/，其余原样同源 */
async function ctxFetch(input, init) {
  let url = typeof input === 'string' ? input : (input && input.url) || String(input);
  if (url === '/static/model_params.json' || url.split('?')[0] === '/static/model_params.json') {
    url = '/gallery-static/model_params.json';
  }
  const isSummary = url.split('?')[0] === SUMMARY_PATH && (!init || !init.method || String(init.method).toUpperCase() === 'POST');
  if (isSummary) {
    let req = null;
    try {
      const body = init && init.body ? JSON.parse(init.body) : null;
      if (body && body.left != null && body.right != null) {
        req = { left: String(body.left), right: String(body.right), params: Array.isArray(body.params) ? body.params.map(String) : [], at: Date.now(), summary: '', respLeft: '', respRight: '' };
        lastSummaryReq = req;
      }
    } catch { /* 非关键：解析失败不影响原模块 */ }
    const res = await window.fetch(url, init);
    if (req) {
      try {
        const data = await res.clone().json();
        if (data && typeof data === 'object') {
          req.summary = String(data.summary || '');
          req.respLeft = String(data.left && data.left.name || '');
          req.respRight = String(data.right && data.right.name || '');
        }
      } catch { /* 忽略解析失败 */ }
    }
    return res;
  }
  return window.fetch(url, init);
}

function bannerHtml() {
  return `<div class="wb-module-banner">
      <span class="wb-banner-ico">${icon('compare')}</span>
      <div><strong>原版「型号参数对比」模块</strong> <span class="wb-muted">param-compare 2.9.0</span> <span class="wb-badge wb-badge--jade" style="margin-left:4px">原样挂载</span></div>
      <span class="wb-banner-spacer"></span>
      <span class="wb-banner-steps">选主型号 <i>→</i> 选对比型号 <i>→</i> 勾参数 <i>→</i> 生成对比图 <i>→</i> 用于图文视频制作</span>
    </div>
    <div class="wb-compare-tip">${icon('info', 'wb-ico--xs')} 默认模板已切到「小红书场景对比」；在预览弹窗点击「用于图文视频制作 →」，会带入当前预览图、已勾选参数与对比结论。</div>`;
}

function modalFootHtml() {
  return `<div class="pc-modal-foot">
        <span class="pc-muted">预览图就是下载的图片；点击图片可放大查看原图。</span>
        <a class="pc-btn pc-btn-primary" id="pcDownload" download>下载 PNG</a>
      </div>`;
}

function injectCarryButton() {
  if (!mountRoot) return;
  const modal = mountRoot.querySelector('#pcModal');
  const foot = modal && modal.querySelector('.pc-modal-foot');
  if (!foot || foot.querySelector('#pcCarryBtn')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'pcCarryBtn';
  btn.className = 'pc-btn pc-btn-primary wb-carry-btn';
  btn.textContent = '用于图文视频制作 →';
  btn.title = '把当前预览图、已勾选参数与对比结论带入小红书图文视频制作';
  const msg = document.createElement('span');
  msg.id = 'pcCarryMsg';
  msg.className = 'wb-carry-note';
  msg.setAttribute('role', 'status');
  foot.appendChild(btn);
  foot.appendChild(msg);
  btn.addEventListener('click', onCarryClick);
  // 弹窗每次打开时清掉上一次的错误提示
  const mo = new MutationObserver(() => {
    if (!modal.hidden) { msg.textContent = ''; }
  });
  mo.observe(modal, { attributes: true, attributeFilter: ['hidden'] });
}

function setCarryMsg(text, isError = false) {
  const msg = mountRoot && mountRoot.querySelector('#pcCarryMsg');
  if (!msg) return;
  msg.textContent = text || '';
  msg.style.color = isError ? 'var(--wb-red)' : 'var(--wb-ink-3)';
}

function normalize(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(new Error('读取预览图失败'));
    fr.readAsDataURL(blob);
  });
}

function formatLookupName(name) {
  // 机型名大小写/空格差异的兜底比较
  return normalize(name).toLowerCase().replace(/\s+/g, '');
}

async function lookupModelIds(leftName, rightName) {
  const names = [leftName, rightName];
  const result = new Map();
  const queries = names.map(async (name) => {
    try {
      const data = await api('/api/v1/coverage-module/model-asset-table?category=phone&q=' + encodeURIComponent(name) + '&limit=60', { timeout: 20000 });
      const items = Array.isArray(data.items) ? data.items : [];
      let hit = items.find((it) => normalize(it.model) === normalize(name))
        || items.find((it) => formatLookupName(it.model) === formatLookupName(name))
        || items.find((it) => it.model_id === name);
      if (hit) { result.set(name, { id: String(hit.model_id), name: hit.model }); return; }
    } catch { /* 继续尝试 model_params.json */ }
    try {
      const res = await fetch('/gallery-static/model_params.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const payload = await res.json();
      const models = payload && payload.models ? payload.models : {};
      for (const [id, raw] of Object.entries(models)) {
        if (!raw || typeof raw !== 'object') continue;
        if (normalize(raw.model_name) === normalize(name)) { result.set(name, { id: String(id), name: raw.model_name }); return; }
      }
      for (const [id, raw] of Object.entries(models)) {
        if (!raw || typeof raw !== 'object') continue;
        if (formatLookupName(raw.model_name) === formatLookupName(name)) { result.set(name, { id: String(id), name: raw.model_name }); return; }
      }
    } catch { /* 查询失败，下面统一报错 */ }
  });
  await Promise.all(queries);
  return { left: result.get(leftName) || null, right: result.get(rightName) || null };
}

async function imageToDataUrl(img) {
  if (!img || !img.src) throw new Error('未找到预览图');
  if (img.src.startsWith('data:')) return img.src;
  try {
    const res = await fetch(img.src);
    if (res.ok) {
      const blob = await res.blob();
      return await blobToDataUrl(blob);
    }
  } catch { /* 走 canvas 兜底 */ }
  try {
    await (img.decode ? img.decode() : Promise.resolve());
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const c = canvas.getContext('2d');
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    throw new Error('预览图读取失败，请重新生成后再试');
  }
}

async function shrinkIfNeeded(dataUrl, img) {
  const comma = dataUrl.indexOf(',');
  const approxRaw = Math.floor((dataUrl.length - comma - 1) * 3 / 4);
  if (approxRaw <= 18 * 1024 * 1024) return dataUrl;
  // 超过后端 20MB 上限时才进一步压缩：优先 PNG 保真，仍过大则转 JPEG
  try {
    await (img.decode ? img.decode() : Promise.resolve());
    let scale = 1;
    for (let i = 0; i < 4; i += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
      const c = canvas.getContext('2d');
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      let out = canvas.toDataURL('image/png');
      if (Math.floor((out.length - out.indexOf(',') - 1) * 3 / 4) <= 18 * 1024 * 1024) return out;
      out = canvas.toDataURL('image/jpeg', 0.9);
      if (Math.floor((out.length - out.indexOf(',') - 1) * 3 / 4) <= 18 * 1024 * 1024) return out;
      scale *= 0.72;
    }
  } catch { /* 压缩失败则原样提交，由后端校验 */ }
  return dataUrl;
}

function sameParamSet(a, b) {
  const x = new Set((a || []).map(String));
  const y = new Set((b || []).map(String));
  if (x.size !== y.size) return false;
  for (const v of x) if (!y.has(v)) return false;
  return true;
}

async function onCarryClick() {
  const btn = mountRoot && mountRoot.querySelector('#pcCarryBtn');
  if (!btn || btn.disabled) return;
  setCarryMsg('');
  const category = mountRoot.querySelector('#pcCategory')?.value || 'phone';
  if (category !== 'phone') {
    setCarryMsg('图文视频制作目前支持手机机型，请先切回「手机」品类再生成对比图。', true);
    showToast('图文视频制作目前支持手机机型，请切回「手机」品类', 'error');
    return;
  }
  const leftName = normalize(mountRoot.querySelector('#pcLeftName')?.textContent);
  const rightName = normalize(mountRoot.querySelector('#pcRightName')?.textContent);
  if (!leftName || !rightName || leftName === '点击下面型号填入' || rightName === '点击下面型号填入') {
    setCarryMsg('请先选好主型号与对比型号，并生成对比图。', true);
    showToast('请先选好主型号与对比型号并生成对比图', 'error');
    return;
  }
  // 原模块的参数勾选框只在「已选参数」浮层展开时才渲染到 DOM；先展开 → 读取 checked → 再收起。
  const pop = mountRoot.querySelector('#pcParamPop');
  const paramBtn = mountRoot.querySelector('#pcParamBtn');
  let openedByUs = false;
  if (pop && pop.hidden && paramBtn && !paramBtn.disabled) { paramBtn.click(); openedByUs = true; }
  let params = Array.from(mountRoot.querySelectorAll('#pcParamPop input[type="checkbox"][data-pc-param]:checked')).map((el) => el.dataset.pcParam).filter(Boolean);
  if (openedByUs) { const b = mountRoot.querySelector('#pcParamBtn'); if (b) b.click(); }
  if (!params.length) {
    // 兜底：对比表里展示的行就是当前已勾选的参数
    params = Array.from(mountRoot.querySelectorAll('#pcTableBody tr th')).map((el) => el.textContent.trim()).filter(Boolean);
  }
  if (!params.length) {
    setCarryMsg('至少勾选一个对比参数。', true);
    showToast('至少勾选一个对比参数', 'error');
    return;
  }
  const img = mountRoot.querySelector('#pcModalBody img');
  if (!img || !img.src) {
    setCarryMsg('未找到预览图，请重新生成对比图。', true);
    showToast('未找到预览图，请重新生成对比图', 'error');
    return;
  }

  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = '正在带入…';
  try {
    // 1) 机型 ID：优先复用刚刚生成对比图时的请求，否则按机型名精确查找
    let leftId = '';
    let rightId = '';
    const recapNamesMatch = lastSummaryReq
      && (!lastSummaryReq.respLeft || normalize(lastSummaryReq.respLeft) === leftName)
      && (!lastSummaryReq.respRight || normalize(lastSummaryReq.respRight) === rightName);
    if (lastSummaryReq && recapNamesMatch) {
      if (lastSummaryReq.left && lastSummaryReq.right) { leftId = lastSummaryReq.left; rightId = lastSummaryReq.right; }
    }
    if (!leftId || !rightId) {
      const found = await lookupModelIds(leftName, rightName);
      if (!found.left || !found.right) {
        throw new Error(`未能匹配机型 ID（${leftName} / ${rightName}），请重新选择机型并生成对比图`);
      }
      leftId = found.left.id; rightId = found.right.id;
    }

    // 2) 用当前勾选参数重新获取结论（同参数同机型走缓存，不会重复调用大模型）
    let summary = '';
    let finalLeft = leftId, finalRight = rightId;
    try {
      const s = await api(SUMMARY_PATH, { method: 'POST', body: { left: leftId, right: rightId, params }, timeout: 120000 });
      summary = String(s.summary || '');
      if (s.left && s.left.model_id) finalLeft = String(s.left.model_id);
      if (s.right && s.right.model_id) finalRight = String(s.right.model_id);
    } catch (e) {
      if (lastSummaryReq && recapNamesMatch && sameParamSet(lastSummaryReq.params, params) && lastSummaryReq.summary) {
        // 结论接口偶发失败时，仍可用生成预览图时捕获到的同一份结论
        summary = lastSummaryReq.summary;
      } else {
        throw new Error('获取对比结论失败：' + errorDetail(e, '请稍后重试'));
      }
    }
    if (!summary) {
      const noteText = mountRoot.querySelector('#pcNote')?.textContent || '';
      if (noteText && /生成失败|失败/.test(noteText)) throw new Error('对比结论尚未生成成功，请重新生成对比图后再带入');
    }

    // 3) 当前预览图 blob → dataURL
    const rawDataUrl = await imageToDataUrl(img);
    const imageDataUrl = await shrinkIfNeeded(rawDataUrl, img);

    // 4) 保存带入记录
    const payload = { left_id: finalLeft, right_id: finalRight, left: leftName, right: rightName, params, summary, image_data_url: imageDataUrl };
    const saved = await api('/api/wb/compare-carry', { method: 'POST', body: payload, timeout: 60000 });
    if (!saved || !saved.id) throw new Error('带入记录保存失败：响应缺少 id');

    showToast('已带入对比结果，正在打开图文视频制作', 'ok', 2400);
    // 关闭弹窗（避免返回参数对比页时残留遮罩）
    mountRoot.querySelector('#pcModal [data-pc-close]')?.click();
    location.hash = '#/xhs/video?carry=' + encodeURIComponent(saved.id);
  } catch (e) {
    const msg = errorDetail(e, '带入失败，请重试');
    setCarryMsg('带入失败：' + msg, true);
    showToast('带入失败：' + msg, 'error', 5200);
  } finally {
    if (btn.isConnected) { btn.disabled = false; btn.textContent = original; }
  }
}

/* 兼容按机型快捷预选：?left=<id>&left_name=... [&right=<id>&right_name=...]（外部链接可调用，保留） */
async function applyPrefill(query) {
  if (!mountRoot) return;
  const leftId = query.get('left') || '';
  const rightId = query.get('right') || '';
  if (!leftId && !rightId) { lastPrefillKey = ''; return; }
  const key = [leftId, query.get('left_name') || '', rightId, query.get('right_name') || ''].join('|');
  if (key === lastPrefillKey) return;
  lastPrefillKey = key;
  // 等型号数据渲染出来
  const started = Date.now();
  while (!mountRoot.querySelector('#pcModels [data-pc-pick]') && Date.now() - started < 15000) {
    await new Promise((r) => setTimeout(r, 200));
  }
  const listReady = !!mountRoot.querySelector('#pcModels [data-pc-pick]');
  if (!listReady) { showToast('参数库尚未加载完成，未能自动预选机型，请手动选择', 'info'); return; }

  const search = mountRoot.querySelector('#pcModelSearch');
  const brandAll = mountRoot.querySelector('#pcBrands [data-pc-brand=""]');
  async function pick(slot, id, name) {
    if (!id && !name) return true;
    const slotBtn = mountRoot.querySelector(slot === 'left' ? '#pcSlotLeft' : '#pcSlotRight');
    if (slotBtn) slotBtn.click();
    if (brandAll) brandAll.click();
    let card = null;
    if (id) card = mountRoot.querySelector(`#pcModels [data-pc-pick="${CSS.escape(id)}"]`);
    if (!card && name) {
      if (search) {
        search.value = name;
        search.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
      }
      if (id) card = mountRoot.querySelector(`#pcModels [data-pc-pick="${CSS.escape(id)}"]`);
      if (!card) {
        // 搜索“品牌 型号”或去掉空格再试
        const compact = name.replace(/\s+/g, '');
        if (search && compact !== name) {
          search.value = compact;
          search.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 80));
          if (id) card = mountRoot.querySelector(`#pcModels [data-pc-pick="${CSS.escape(id)}"]`);
        }
      }
    }
    if (card) {
      card.click();
      // 清空搜索，恢复完整型号列表
      if (search) { search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true })); }
      return true;
    }
    return false;
  }
  // 先保证当前是「手机 + 小红书场景对比」
  const cat = mountRoot.querySelector('#pcCategory');
  if (cat && cat.value !== 'phone') { cat.value = 'phone'; cat.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 30)); }
  const tpl = mountRoot.querySelector('#pcTemplate');
  if (tpl && [...tpl.options].some((o) => o.value === 'xiaohongshu')) tpl.value = 'xiaohongshu';

  const leftName = query.get('left_name') || '';
  const rightName = query.get('right_name') || '';
  const okL = await pick('left', leftId, leftName);
  const okR = await pick('right', rightId, rightName);
  if (!okL || !okR) {
    showToast('未能自动预选全部机型，请手动选择后再生成对比图', 'info', 4200);
  } else {
    showToast('已按指定机型预选，点击「生成对比图」即可', 'ok', 3000);
  }
}

export async function activateCompare(host, ctx) {
  if (!host.dataset.ready) {
    host.innerHTML = `${bannerHtml()}<div id="pcMountRoot"><div class="wb-card wb-module-loading"><span class="wb-spinner"></span>正在加载原版「型号参数对比」模块与参数库（约 3 MB，首次稍慢）…</div></div>`;
    try {
      await ensureStyle(`${MODULE_BASE}/module.css`, 'wb-pc-css');
      const [htmlRes, mod] = await Promise.all([
        fetch(`${MODULE_BASE}/index.html`, { cache: 'no-store' }),
        import(`${MODULE_BASE}/module.js`),
      ]);
      if (!htmlRes.ok) throw new Error(`模块页面加载失败（HTTP ${htmlRes.status}）`);
      const html = await htmlRes.text();
      mountRoot = host.querySelector('#pcMountRoot');
      mountRoot.innerHTML = html;
      if (typeof mod.mount !== 'function') throw new Error('原版模块缺少 mount 导出');
      moduleApi = mod.mount(mountRoot, { fetch: ctxFetch }) || {};
      host.dataset.ready = '1';

      // 默认模板：小红书场景对比（可随时切回京东参数对比）
      const tpl = mountRoot.querySelector('#pcTemplate');
      if (tpl && [...tpl.options].some((o) => o.value === 'xiaohongshu')) tpl.value = 'xiaohongshu';
      // 用户从笔记本切回手机时，保持默认小红书模板
      const cat = mountRoot.querySelector('#pcCategory');
      if (cat) {
        cat.addEventListener('change', () => {
          if (cat.value === 'phone') {
            const t = mountRoot.querySelector('#pcTemplate');
            if (t && [...t.options].some((o) => o.value === 'xiaohongshu')) t.value = 'xiaohongshu';
          }
        });
      }
      injectCarryButton();
      if (typeof moduleApi.activate === 'function') {
        try { await moduleApi.activate(); } catch { /* 模块内部会显示加载失败与重试 */ }
      }
    } catch (e) {
      host.dataset.ready = '';
      const msg = errorDetail(e, '参数对比模块加载失败');
      host.innerHTML = `${bannerHtml()}<div class="wb-card">${''}
        <div class="wb-error" role="alert">
          <span class="wb-empty-icon">${icon('alert')}</span>
          <strong>参数对比模块加载失败</strong>
          <p>${esc(msg)}。请确认工作台网关与图库数据接口正常后重试。</p>
          <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" id="pcHostRetry">${icon('refresh')} 重新加载模块</button>
        </div></div>`;
      const retry = host.querySelector('#pcHostRetry');
      if (retry) retry.addEventListener('click', () => { host.dataset.ready = ''; activateCompare(host, ctx); });
      return async () => { host.dataset.ready = ''; await activateCompare(host, ctx); };
    }
  }
  if (ctx && ctx.query) await applyPrefill(ctx.query);
  return async () => {
    if (moduleApi && typeof moduleApi.activate === 'function') {
      try { await moduleApi.activate(); } catch { /* 模块内部自行提示 */ }
    }
  };
}
