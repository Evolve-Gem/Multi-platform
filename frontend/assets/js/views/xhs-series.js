/* 小红书官方号「系列视频制作」· 系列 / 剧集 / 资产 / 分镜 / 版本 / 任务 / 费用
   独立于五账号共用 xhs-studio；仅以新路由和独立 API 接入工作台。 */
import {
  esc, icon, api, errorDetail, showToast, fmtDateTime, fmtDuration, fmtCny, onCleanup,
} from '../core.js';

const API = '/api/wb/xhs-series';
const STAGE = { tts: '配音', fit: '时长校验', keyframe: '关键帧', clip: 'Seedance 视频', compose: '合成' };
const RUN_STATUS = { queued: '排队中', running: '运行中', succeeded: '已完成', failed: '失败', cancelled: '已取消' };
const EP_STATUS = { draft: '未拆镜', planned: '分镜就绪', generating: '生成中', ready: '待业务审核', failed: '生成失败' };
const ITEM_STATUS = { queued: '等待', running: '进行中', succeeded: '完成', failed: '失败' };
const KINDS = { host: '小π出镜', kitchen: '厨房 AI 镜头', card: '图文 / 符号卡' };
const TEMPLATES = { flow: '四步流程', focus: '中心焦点', pair: '两栏对比', list: '列表要点', quote: '大字金句' };

let S = null;
let HOST = null;
let alive = true;
let pollTimer = 0;
let styleInjected = false;

function ensureCss() {
  if (styleInjected || document.getElementById('xss-css')) { styleInjected = true; return; }
  styleInjected = true;
  const l = document.createElement('link');
  l.id = 'xss-css';
  l.rel = 'stylesheet';
  l.href = '/static/assets/xhs-series.css';
  document.head.appendChild(l);
}

function opt(value, selected, label, disabled = false) {
  return `<option value="${esc(value)}" ${String(selected ?? '') === String(value ?? '') ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${esc(label)}</option>`;
}
function badgeHtml(s){return `<span class="xss-chip xss-chip--${esc(s)}">${esc(EP_STATUS[s] || RUN_STATUS[s] || s || '—')}</span>`;}
function modelName(id){const m=S.catalog.models.find(x=>x.id===id);return m?m.name:(id||'—');}
function voiceName(id){const v=S.catalog.voices.find(x=>x.id===id);return v?v.label:(id||'—');}
function assetName(a){return a?`${a.name}`:'';}
function shotLabel(id){const s=S.run&&(S.run.shots||[]).find(x=>x.shot_id===id);const ep=S.ep&&(S.ep.shots||[]).find(x=>x.id===id);return (s||ep||{}).label||id||'—';}
function nowString(){return new Date().toLocaleString('zh-CN',{hour12:false});}
function busyNow(){return !!(S.ep && (S.ep.busy || (S.run && ['queued','running'].includes(S.run.status))));}
function scrollHost(){return document.getElementById('wbContent') || document.scrollingElement || document.body;}
function rerender(){const top=scrollHost().scrollTop;if(HOST && S) HOST.innerHTML=renderAll();scrollHost().scrollTop=top;}
function setParams(){
  if(!S.seriesId)return;
  const p=new URLSearchParams();
  if(S.seriesId)p.set('series',S.seriesId);
  if(S.epId)p.set('episode',S.epId);
  try{history.replaceState(null,'','#/xhs/series'+(p.toString()?'?'+p.toString():''));}catch(e){}
}
function refreshMetaFrom(m){
  S.meta=m;S.catalog=m.catalog;S.series=m.series||[];S.episodes=m.episodes||[];
}
async function loadMeta(){
  const m=await api(`${API}/meta`,{timeout:30000});
  refreshMetaFrom(m);
}
async function loadAssets(){
  if(!S.seriesId){S.assets=[];return;}
  const a=await api(`${API}/assets?series_id=${encodeURIComponent(S.seriesId)}`);
  S.assets=a.items||[];
}
async function loadEpisode(eid,{keepPreview=false}={}){
  if(!eid){S.ep=null;S.epId='';S.run=null;return;}
  const ep=await api(`${API}/episodes/${encodeURIComponent(eid)}`,{timeout:30000});
  S.ep=ep;S.epId=eid;
  if(!keepPreview || (S.previewVersionId && !(ep.versions||[]).some(v=>v.id===S.previewVersionId))){
    S.previewVersionId=(ep.versions||[]).find(v=>v.id===ep.current_version_id)?.id || (ep.versions||[])[0]?.id || '';
  }
  let rid=ep.active_run_id||ep.last_run_id||'';
  S.run=null;
  if(rid){try{S.run=await api(`${API}/runs/${encodeURIComponent(rid)}`);}catch(e){S.run=null;}}
  schedulePoll();
}
function schedulePoll(){
  clearTimeout(pollTimer);pollTimer=0;
  if(!alive)return;
  if(S.run && ['queued','running'].includes(S.run.status)) pollTimer=setTimeout(pollTick,1800);
  else if(S.ep && S.ep.busy) pollTimer=setTimeout(pollTick,1800);
}
async function pollTick(){
  if(!alive)return;
  const rid=(S.run&&S.run.id)||(S.ep&&(S.ep.active_run_id||S.ep.last_run_id));
  if(!rid){return;}
  const prev=S.run&&S.run.status;
  try{
    const run=await api(`${API}/runs/${encodeURIComponent(rid)}`);
    if(!alive)return;
    S.run=run;
    if(['queued','running'].includes(run.status)){
      rerender();
      schedulePoll();
      return;
    }
    if(prev!==run.status){
      await Promise.all([loadMeta().catch(()=>null),loadEpisode(S.epId,{keepPreview:true})]);
      if(run.status==='succeeded'){
        if(run.result_version_id)S.previewVersionId=run.result_version_id;
        if(alive)rerender();
        showToast('成片已合成，进入待业务审核；没有自动发布','ok',4200);
      }
      else if(run.status==='failed')showToast('生成失败：已成功的镜头和费用已保留，可只重试未完成项','error',4600);
    }
    if(!alive)return;
    rerender();
  }catch(e){
    if(alive){setTimeout(()=>{if(alive)pollTick();},3200);}
  }
}
async function chooseSeries(sid,eid=''){
  S.seriesId=sid||'';
  S.previewVersionId='';
  const eps=S.episodes.filter(e=>e.series_id===sid).sort((a,b)=>Number(a.number)-Number(b.number));
  const wanted=eid&&eps.some(e=>e.id===eid)?eid:(eps[0]&&eps[0].id)||'';
  S.epId=wanted;
  await Promise.all([loadAssets(),wanted?loadEpisode(wanted):Promise.resolve()]);
  setParams();
}
async function chooseEpisode(eid){
  if(busyNow()){showToast('本集正在生成，请等待当前任务结束','info');return;}
  S.epId=eid;S.previewVersionId='';
  await loadEpisode(eid);
  setParams();
}
function readOptions(){
  const v=(id)=>{const e=document.getElementById(id);return e?e.value:'';};
  const num=(id,fallback)=>{const x=Number(v(id));return Number.isFinite(x)&&v(id)!==''?x:fallback;};
  const lo=num('xs-duration-lo',80),hi=num('xs-duration-hi',95);
  if(lo<20||hi>200||lo>=hi)throw new Error('时长目标需满足 20≤下限<上限≤200 秒');
  return {
    style_id:v('xs-style')||'A',presence:v('xs-presence')||'key_moments',voice_id:v('xs-voice')||'pi_f5',
    model_id:v('xs-model')||'seedance-mini',resolution:v('xs-resolution')||'720p',ratio:v('xs-ratio')||'9:16',
    budget_limit_cny:num('xs-budget',80),duration_target:[lo,hi],
  };
}
async function saveOptions(silent=false){
  if(!S.ep)return null;
  const options=readOptions();
  const ep=await api(`${API}/episodes/${encodeURIComponent(S.epId)}`,{method:'PATCH',body:{options}});
  S.ep=ep;
  if(!silent)showToast('方案已保存','ok');
  return ep;
}
async function readBase64(file){
  const dataUrl=await new Promise((resolve,reject)=>{const fr=new FileReader();fr.onload=()=>resolve(String(fr.result||''));fr.onerror=()=>reject(new Error('文件读取失败'));fr.readAsDataURL(file);});
  const i=dataUrl.indexOf(',');if(i<0)throw new Error('文件读取失败');return {mime:(dataUrl.slice(5,i).split(';')[0]||''),data_base64:dataUrl.slice(i+1)};
}
function progressItemsHtml(run){
  if(!run)return '';
  const items=run.items||[];
  return `<div class="xss-progress-grid">${items.map(it=>`<div class="xss-progress-item xss-progress-item--${esc(it.status||'queued')}">
    <div class="xss-progress-top"><b>${esc(shotLabel(it.shot_id))}</b><span>${esc(STAGE[it.stage]||it.stage)}</span></div>
    <div class="xss-progress-state">${it.status==='running'?'<span class="wb-spinner"></span>':''}${esc(ITEM_STATUS[it.status]||it.status||'—')}${it.error?`<span class="xss-err" title="${esc(it.error)}">!</span>`:''}</div>
    ${it.provider_task_id?`<small title="${esc(it.provider_task_id)}">任务 ${esc(String(it.provider_task_id).slice(0,18))}…</small>`:''}
  </div>`).join('')}</div>`;
}
function runPanelHtml(){
  const run=S.run;
  if(!run)return `<div class="xss-empty-line">还没有生成任务。先保存方案，然后点「开始生成整集」。</div>`;
  const active=['queued','running'].includes(run.status);
  const successCost=(run.items||[]).filter(it=>it.status==='succeeded').reduce((a,it)=>a+Number(it.cost_cny||0),0);
  return `<div class="xss-run-head">
      <div><b>任务 ${esc(run.id)}</b><span class="xss-status-pill xss-status-pill--${esc(run.status)}">${run.status==='running'?'<span class="wb-spinner"></span>':''}${esc(RUN_STATUS[run.status]||run.status)}</span></div>
      <div class="xss-run-meta">${run.kind==='rework'?'单镜返工':'整集生成'} · 已花/本期 <b>${fmtCny(run.cost_cny||successCost)}</b> · 预估 ${fmtCny((run.quote||{}).total_cny)}</div>
    </div>
    ${run.error?`<div class="xss-error-banner"><b>没有完成：</b>${esc(run.error)}</div>`:''}
    ${run.status==='failed'?`<div class="xss-run-actions"><button class="wb-btn wb-btn--primary wb-btn--sm" data-act="retry-run" ${S.busy?'disabled':''}>${icon('refresh')} 只重试未完成项</button><span>已成功镜头不会重做，也不会重复付视频费；配音有缓存。</span></div>`:''}
    ${progressItemsHtml(run)}
    <details class="xss-details"><summary>查看任务日志（${(run.log||[]).length}）</summary><div class="xss-log">${(run.log||[]).slice(-14).map(x=>`<div><span>${esc(fmtDateTime(x.at,{seconds:true}))}</span>${esc(x.message)}</div>`).join('')||'—'}</div></details>`;
}
function versionsHtml(){
  const versions=(S.ep.versions||[]);
  if(!versions.length)return `<div class="xss-empty-line">还没有合成版本。生成完成前，旧版本不会被覆盖。</div>`;
  const cur=versions.find(v=>v.id===S.previewVersionId)||versions.find(v=>v.is_current)||versions[0];
  const busy=busyNow();
  return `<div class="xss-version-preview">
      <div class="xss-version-video"><video controls playsinline preload="metadata" src="${esc(cur.video_url)}" poster="${esc(cur.poster_url)}"></video></div>
      <div class="xss-version-info">
        <div class="xss-version-title">${cur.is_current?'<span class="xss-current">当前版本</span>':'<span class="xss-oldver">历史版本预览</span>'}<b>${esc(fmtDuration(cur.duration_s))}</b></div>
        <div class="xss-kv"><span>生成时间</span><b>${esc(fmtDateTime(cur.created_at))}</b></div>
        <div class="xss-kv"><span>本次生成成本</span><b>${fmtCny(cur.run_cost_cny)}</b></div>
        <div class="xss-kv"><span>类型</span><b>${cur.run_kind==='rework'?'单镜返工 + 重新合成':'整集生成'}</b></div>
        <div class="xss-kv"><span>状态</span><b>${cur.is_current?'待业务审核 · 未自动发布':'仅历史版本'}</b></div>
        <div class="xss-version-links"><a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(cur.video_url)}" target="_blank" rel="noopener">${icon('download')} 打开成片</a>${cur.srt_url?`<a class="wb-btn wb-btn--ghost wb-btn--sm" href="${esc(cur.srt_url)}" target="_blank" rel="noopener">字幕 SRT</a>`:''}</div>
      </div>
    </div>
    <div class="xss-version-list">${versions.map(v=>`<div class="xss-version-row ${v.id===cur.id?'is-picked':''}">
      <div><b>${v.is_current?'当前 · ':''}${esc(fmtDateTime(v.created_at))}</b><span>${fmtDuration(v.duration_s)} · ${fmtCny(v.run_cost_cny)} · ${v.run_kind==='rework'?'返工':'整集'}</span></div>
      <div class="xss-version-actions"><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="preview-version" data-version="${esc(v.id)}">预览</button>${v.is_current?'':`<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="activate-version" data-version="${esc(v.id)}" ${busy?'disabled':''}>设为当前</button>`}</div>
    </div>`).join('')}</div>`;
}
function assetPreview(a){
  const v=a.current||{};const mime=a.mime||v.mime||'';
  if(mime.startsWith('image/'))return `<img class="xss-asset-img" src="${esc(v.url||'')}" alt="${esc(a.name||'')}" loading="lazy">`;
  if(mime.startsWith('video/'))return `<video class="xss-asset-video" controls preload="metadata" src="${esc(v.url||'')}"></video>`;
  return `<div class="xss-asset-fileicon">${icon(a.kind==='voice'?'volume':'assets')}<span>${esc(v.filename||a.mime||a.kind)}</span></div>`;
}
function assetsHtml(){
  const kinds=S.meta.asset_kinds||S.catalog.asset_kinds||[];
  return `<section class="xss-card">
    <div class="xss-card-head"><div><h2>系列素材库</h2><p>同一系列所有剧集共用；替换会新增版本，旧版本仍保留并可供旧成片回看。</p></div><button class="wb-btn wb-btn--ghost wb-btn--sm" data-act="tab" data-tab="episodes">${icon('film')} 回到剧集制作</button></div>
    <div class="xss-upload-row">
      <label class="xss-field xss-field--file"><span>上传素材（≤20MB）</span><input id="xs-asset-file" type="file" accept=".png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.mp4,.mov,.json,.txt"></label>
      <label class="xss-field"><span>类型</span><select id="xs-asset-kind">${kinds.map(k=>opt(k.id,'scene',k.label)).join('')}</select></label>
      <label class="xss-field"><span>素材名称（可留空）</span><input id="xs-asset-name" type="text" placeholder="例如：第2集 · 案板近景"></label>
      <label class="xss-field xss-field--wide"><span>说明（可留空）</span><input id="xs-asset-desc" type="text" placeholder="来源、用途或授权口径"></label>
      <button class="wb-btn wb-btn--primary" data-act="upload-asset" ${busyNow()||S.assetBusy?'disabled':''}>${S.assetBusy?'上传中…':icon('plus')+' 上传到本系列'}</button>
    </div>
    <div class="xss-asset-grid">${(S.assets||[]).map(a=>`<article class="xss-asset">
      <div class="xss-asset-preview">${assetPreview(a)}</div>
      <div class="xss-asset-meta"><div class="xss-asset-name"><b>${esc(a.name)}</b><span class="xss-kind">${esc(a.kind_label||a.kind)}</span></div>
      <div class="xss-asset-desc">${esc(a.description||'—')}</div>
      <div class="xss-asset-foot">v${esc(a.current_version)} · ${a.current&&a.current.width?`${a.current.width}×${a.current.height} · `:''}${esc((a.current&&a.current.filename)||'')}${a.version_count>1?` · ${a.version_count} 个版本`:''}</div>
      <div class="xss-asset-actions"><label class="xss-replace">替换为新版本<input type="file" data-replace-asset="${esc(a.id)}" accept=".png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.mp4,.mov,.json,.txt"></label></div></div>
    </article>`).join('')||`<div class="xss-empty-line">本系列还没有素材。先上传一张厨房图或人物参考图，或直接使用已有系列资产。</div>`}</div>
  </section>`;
}
function optionFieldsHtml(opts,busy){
  const c=S.catalog;
  return `<div class="xss-form-grid">
    <label class="xss-field"><span>视觉方向</span><select id="xs-style" ${busy?'disabled':''}>${c.styles.map(x=>opt(x.id,opts.style_id,`${x.name}（${x.id}）`)).join('')}</select></label>
    <label class="xss-field"><span>人物出镜</span><select id="xs-presence" ${busy?'disabled':''}>${c.presences.map(x=>opt(x.id,opts.presence,x.label)).join('')}</select></label>
    <label class="xss-field"><span>默认声音</span><select id="xs-voice" ${busy?'disabled':''}>${c.voices.map(x=>opt(x.id,opts.voice_id,x.label+(x.confirmed?'':'（未确认）'))).join('')}</select></label>
    <label class="xss-field"><span>默认视频模型（可逐镜覆盖）</span><select id="xs-model" ${busy?'disabled':''}>${c.models.map(x=>opt(x.id,opts.model_id,x.name+(x.verified?' · 已验证':' · 需账号验证'))).join('')}</select></label>
    <label class="xss-field"><span>生成画质</span><select id="xs-resolution" ${busy?'disabled':''}>${c.resolutions.map(x=>opt(x.id,opts.resolution,x.label,!x.verified&&x.id!==opts.resolution)).join('')}</select></label>
    <label class="xss-field"><span>画面比例</span><select id="xs-ratio" ${busy?'disabled':''}>${c.ratios.map(x=>opt(x.id,opts.ratio,x.label,!x.verified&&x.id!==opts.ratio)).join('')}</select></label>
    <label class="xss-field"><span>预算上限（元）</span><input id="xs-budget" type="number" min="1" max="500" step="1" value="${esc(opts.budget_limit_cny||80)}" ${busy?'disabled':''}></label>
    <div class="xss-field"><span>时长目标（秒，本系列规范 80–95）</span><div class="xss-range"><input id="xs-duration-lo" type="number" min="20" max="200" step="1" value="${esc((opts.duration_target||[80,95])[0])}" ${busy?'disabled':''}><span>到</span><input id="xs-duration-hi" type="number" min="20" max="200" step="1" value="${esc((opts.duration_target||[80,95])[1])}" ${busy?'disabled':''}></div></div>
  </div>`;
}
function shotFormHtml(sh,ep,opts,busy,assets){
  const locked=!!sh.locked,dis=busy||locked?'disabled':'';
  const lockedClass=locked?'is-locked':'';
  const kf=sh.keyframe||{}, video=sh.video||{}, vis=sh.visual||{};
  const kind=sh.kind||'card';
  const imgAssets=assets.filter(a=>(a.mime||'').startsWith('image/')||['character','scene','prop'].includes(a.kind));
  const assetOpts=(selVal)=>`<option value="">（未选择）</option>`+imgAssets.map(a=>`<option value="${esc(a.id)}" ${String(selVal||'')===String(a.id)?'selected':''}>${esc(a.name)}${a.version_count>1?' · v'+a.current_version:''}</option>`).join('');
  const kfCurrent=kf.asset_id||'';
  const bgCurrent=vis.background_asset_id||'';
  let adv='';
  if(kind==='card'){
    const itemText=(vis.items||[]).map(it=>{if(typeof it==='string')return it;return `${it.label||it.title||''}｜${it.desc||it.text||''}`;}).join('\n');
    adv=`<div class="xss-adv-grid">
      <label class="xss-field"><span>卡片模板</span><select data-f="card_template" ${dis}>${Object.entries(TEMPLATES).map(([k,v])=>opt(k,vis.template||'list',v)).join('')}</select></label>
      <label class="xss-field"><span>卡片背景素材</span><select data-f="bg_asset" ${dis}>${assetOpts(bgCurrent)}</select></label>
      <label class="xss-field"><span>眉题 / 小标签</span><input type="text" data-f="card_kicker" value="${esc(vis.kicker||'')}" ${dis}></label>
      <label class="xss-field"><span>主标题</span><input type="text" data-f="card_title" value="${esc(vis.title||'')}" ${dis}></label>
      <label class="xss-field xss-field--wide"><span>副标题</span><input type="text" data-f="card_subtitle" value="${esc(vis.subtitle||'')}" ${dis}></label>
      <label class="xss-field xss-field--wide"><span>大字正文（quote 用）</span><textarea data-f="card_text" rows="2" ${dis}>${esc(vis.text||'')}</textarea></label>
      <label class="xss-field xss-field--wide"><span>要点（每行一条，用「｜」分隔标题和说明）</span><textarea data-f="card_items" rows="4" ${dis}>${esc(itemText)}</textarea></label>
      <label class="xss-field xss-field--wide"><span>卡片脚注</span><input type="text" data-f="card_foot" value="${esc(vis.foot||'')}" ${dis}></label>
    </div>`;
  }else{
    adv=`<div class="xss-adv-grid">
      <label class="xss-field"><span>关键帧来源</span><select data-f="kf_mode" ${dis}>${opt('asset',kf.mode||'asset','使用系列素材')}${opt('generate',kf.mode||'asset','由本镜提示词生成 Seedream 关键帧')}</select></label>
      <label class="xss-field"><span>关键帧素材（使用素材时）</span><select data-f="kf_asset" ${dis}>${assetOpts(kfCurrent)}</select></label>
      <label class="xss-field xss-field--wide"><span>关键帧提示词（生成模式用）</span><textarea data-f="kf_prompt" rows="3" ${dis}>${esc(kf.prompt||'')}</textarea></label>
      <label class="xss-field xss-field--wide"><span>Seedance 镜头提示词</span><textarea data-f="video_prompt" rows="4" ${dis}>${esc(video.prompt||'')}</textarea></label>
    </div>`;
  }
  const now=(S.run&&(S.run.items||[]).filter(it=>it.shot_id===sh.id)||[]);
  const stages=now.length?`<div class="xss-shot-stages">${now.map(it=>`<span class="xss-mini-stage xss-mini-stage--${esc(it.status)}">${esc(STAGE[it.stage]||it.stage)} ${it.status==='running'?'…':it.status==='succeeded'?'✓':it.status==='failed'?'!':'·'}</span>`).join('')}</div>`:'';
  return `<article class="xss-shot ${lockedClass}" data-shot-card="${esc(sh.id)}">
    <div class="xss-shot-head">
      <div class="xss-shot-title"><span class="xss-shot-no">${String(sh.order||'').padStart(2,'0')}</span><b>${esc(sh.label||'镜头')}</b><span class="xss-kind">${esc(KINDS[kind]||kind)}</span>${sh.current_take?`<span class="xss-take-tag">已有 ${sh.take_count||1} 个 Take${locked?' · 已锁定':''}</span>`:'<span class="xss-take-tag xss-take-tag--none">未生成</span>'}${stages}</div>
      <div class="xss-shot-tools"><span class="xss-duration-chip">${esc(sh.current_take&&sh.current_take.duration_s?fmtDuration(sh.current_take.duration_s):fmtDuration(sh.estimated_duration_s||sh.duration_s))}</span><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="toggle-lock" data-shot="${esc(sh.id)}" ${busy?'disabled':''}>${locked?'解除锁定':'锁定此镜'}</button></div>
    </div>
    ${sh.current_take&&sh.current_take.clip_url?`<div class="xss-shot-preview"><video controls playsinline preload="metadata" src="${esc(sh.current_take.clip_url)}"></video>${sh.current_take.audio_url?`<audio controls preload="none" src="${esc(sh.current_take.audio_url)}"></audio>`:''}<span>当前 Take 预览（${sh.current_take.origin==='seed_verified'?'复用已验收样片':sh.current_take.origin||'生成'}）</span></div>`:''}
    <div class="xss-shot-main">
      <label class="xss-field xss-field--label"><span>镜头名称</span><input type="text" data-f="label" value="${esc(sh.label||'')}" ${dis}></label>
      <label class="xss-field xss-field--kind"><span>类型</span><select data-f="kind" ${dis}>${Object.entries(KINDS).map(([k,v])=>opt(k,kind,v)).join('')}</select></label>
      ${kind!=='card'?`<label class="xss-field xss-field--model"><span>本镜模型</span><select data-f="model_id" ${dis}><option value="" ${!sh.model_id?'selected':''}>继承全片（${esc(modelName(opts.model_id))}）</option>${S.catalog.models.map(m=>opt(m.id,sh.model_id||'',m.name+(m.verified?'':' · 需验证'))).join('')}</select></label>`:''}
      <p class="xss-shot-voice-note">${kind==='card'?'图文/符号卡由程序绘制，不计 Seedance 视频费。':'声音：'+esc(voiceName(sh.voice_id||opts.voice_id))+(kind==='host'?' · 小π出镜使用参考图 + 本镜参考音驱动口型':' · 无人厨房镜头')}</p>
      <label class="xss-field xss-field--wide"><span>本镜台词 / 字幕文本</span><textarea data-f="text" rows="2" ${dis}>${esc(sh.text||'')}</textarea></label>
    </div>
    <details class="xss-details"><summary>高级编辑：${kind==='card'?'卡片版式与文案':'关键帧 / 镜头提示词'}</summary>${adv}</details>
    <div class="xss-shot-foot">${sh.current_take?`<span>当前 Take：${esc(fmtCny(sh.current_take.cost_cny))} · ${esc(fmtDateTime(sh.current_take.created_at))}${sh.current_take.origin==='seed_verified'?' · 本轮复用不重复扣费':''}</span>`:`<span>尚无 Take；首次生成按 ${fmtCny(sh.estimate_cny)} 预估</span>`}<span class="xss-grow"></span>${locked?'':`<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="save-shot" data-shot="${esc(sh.id)}" ${busy?'disabled':''}>保存此镜</button>`}<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="redo-shot" data-shot="${esc(sh.id)}" ${busy||locked?'disabled':''}>${icon('refresh')} 只重做此镜</button></div>
  </article>`;
}
function shotsHtml(ep,opts,busy){
  const shots=ep.shots||[];
  if(!shots.length)return `<section class="xss-card"><div class="xss-empty-panel">还没有分镜。先在上方保存方案并「生成分镜」，也可以重新导入剧本。</div></section>`;
  return `<section class="xss-card"><div class="xss-card-head"><div><h2>分镜与逐镜返工</h2><p>${shots.length} 个镜头。改文字、模型或素材后先「保存此镜」；「只重做此镜」会再生成一条新 Take，旧版本不会丢。${busy?' <b>当前正在生成，编辑已锁定。</b>':''}</p></div></div>
    <div class="xss-shot-list">${shots.map(sh=>shotFormHtml(sh,ep,opts,busy,S.assets||[])).join('')}</div></section>`;
}
function episodeViewHtml(){
  const ep=S.ep;
  if(!ep)return `<div class="xss-card"><div class="xss-empty-panel">还没有选择剧集。</div></div>`;
  const opts=ep.options||S.catalog.defaults;const busy=busyNow();
  const shots=ep.shots||[];
  const q=ep.quote||{rows:[],total_cny:0};
  const costRows=(q.rows||[]).slice(0,4).map(r=>`<span>${esc(r.label||r.shot_id)}：${r.skipped?'复用':fmtCny(r.total_cny)}</span>`).join('');
  return `<div class="${busy?'xss-busy':''}">
    <section class="xss-card xss-ep-head">
      <div class="xss-ep-head-top"><div><span class="xss-kicker">第 ${esc(ep.number)} 集 · ${esc(ep.metaphor||'')}</span><h2>${esc(ep.title)}</h2><p>${esc(ep.memory||'')}</p></div><div class="xss-ep-status">${badgeHtml(ep.status)}<span>AI生成 · 科普演绎</span></div></div>
      <div class="xss-script-meta"><span>标题 / 封面：${esc(ep.title_cover||ep.publish_title||'—')}</span><span>节奏：${esc((ep.rhythm||[]).join(' → ')||'—')}</span></div>
      ${Number(ep.run_count||0)>0?`<div class="xss-ep-total-cost">本集累计实际生成成本 <b>${fmtCny(ep.total_cost_cny)}</b><span>· ${ep.run_count} 次生成/返工，含失败与重抽；按接口 usage 估算，不是供应商账单</span></div>`:''}
      <details class="xss-details"><summary>${icon('doc')} 查看本集原文（只读；编辑会单独保存）</summary><div class="xss-script-text">${esc(ep.full_text||'')}</div></details>
    </section>
    <section class="xss-card">
      <div class="xss-card-head"><div><h2>1 · 选择方案</h2><p>默认已按确认的 A 暖光绘本厨房 + F5 小π声音配置；AI 推荐会使用当前保存的方案作参考，推荐后仍可手工修改任何字段。</p></div><button class="wb-btn wb-btn--soft wb-btn--sm" data-act="recommend" ${busy||S.busy?'disabled':''}>${icon('spark')} AI 一键推荐</button></div>
      <div class="xss-form">${optionFieldsHtml(opts,busy)}</div>
      <div class="xss-option-actions"><button type="button" class="wb-btn wb-btn--primary" data-act="save-options" ${busy||S.busy?'disabled':''}>保存方案</button>${!busy&&!shots.length?`<button type="button" class="wb-btn wb-btn--ghost" data-act="plan" data-replace="0" ${S.busy?'disabled':''}>${icon('spark')} 保存并生成分镜</button>`:''}${!busy&&shots.length?`<button type="button" class="wb-btn wb-btn--ghost" data-act="plan" data-replace="1" ${S.busy?'disabled':''}>重新生成分镜</button>`:''}<span class="xss-cost-preview">当前基础预估 <b>${fmtCny(q.total_cny)}</b><span>（未锁定镜头，重抽另计；以实际 usage 为准）</span></span></div>
      ${ep.recommendation?`<div class="xss-recommend">${icon('spark')}<div><b>推荐说明</b><p>${esc(ep.recommendation)}</p></div></div>`:''}
      ${costRows?`<div class="xss-cost-rows">${costRows}<span>预算上限：${fmtCny(opts.budget_limit_cny)}</span></div>`:''}
    </section>
    <section class="xss-card xss-run-card">
      <div class="xss-card-head"><div><h2>2 · 生成进度与费用</h2><p>一次生成 13 个镜头中已放开的那些；请求前先算价，实际用量写进每次 Take。断网/重启后从任务 ID 续查，配音有缓存。</p></div><button class="wb-btn wb-btn--primary" data-act="start-run" ${busy||S.busy||!shots.length?'disabled':''}>${busy?'<span class="wb-spinner"></span>生成中…':icon('play')+' 开始生成整集'}</button></div>
      ${runPanelHtml()}
    </section>
    ${shotsHtml(ep,opts,busy)}
    <section class="xss-card xss-version-card">
      <div class="xss-card-head"><div><h2>3 · 成片版本与审核</h2><p>每次合成产生一个不可变版本。正式发布由业务审核后另行确认；本模块不会自动发帖。</p></div></div>
      ${versionsHtml()}
    </section>
  </div>`;
}
function sidebarHtml(){
  const selSeries=S.series.find(s=>s.id===S.seriesId);
  const eps=(S.episodes||[]).filter(e=>e.series_id===S.seriesId).sort((a,b)=>Number(a.number)-Number(b.number));
  return `<aside class="xss-side">
    <div class="xss-side-head">
      <div class="xss-side-kicker">小红书官方号 · 独立模块</div>
      <h1>系列视频制作</h1>
      <p>手机里的一间厨房 · 业务自助工作台</p>
      ${S.series.length>1?`<label class="xss-series-select"><span>切换系列</span><select id="xs-series-select">${S.series.map(s=>opt(s.id,S.seriesId,s.title)).join('')}</select></label>`:''}
      <button type="button" class="wb-btn wb-btn--ghost wb-btn--sm xss-wide-btn" data-act="toggle-import">${icon('plus')} 导入新剧本</button>
    </div>
    <div class="xss-side-note"><b>${selSeries?esc(selSeries.title):'还没有系列'}</b><span>${selSeries?`${selSeries.episode_count} 集 · ${selSeries.source?.revision?`飞书修订 ${selSeries.source.revision}`:'导入数据'}`:'粘贴或上传剧本文本开始'}</span></div>
    <div class="xss-ep-list">${eps.map(e=>`<button type="button" class="xss-ep-item ${e.id===S.epId?'is-active':''}" data-act="select-episode" data-episode="${esc(e.id)}">
      <span class="xss-ep-no">${String(e.number).padStart(2,'0')}</span><span class="xss-ep-body"><b>${esc(e.title)}</b><small>${esc(e.memory||'')}</small></span><span class="xss-ep-dot xss-ep-dot--${esc(e.status)}" title="${esc(EP_STATUS[e.status]||e.status)}"></span>
    </button>`).join('')||'<div class="xss-empty-line">导入剧本后，这里会出现剧集。</div>'}</div>
  </aside>`;
}
function importHtml(){
  return `<section class="xss-card xss-import-card">
    <div class="xss-card-head"><div><h2>导入剧本</h2><p>先把飞书文档或单集文本粘贴进来（或上传 .md / .txt）。系统按「第 N 集」和字段表自动拆出系列、标题、厨房比喻、记忆点、全文和镜头节奏；导入后可再改。</p></div>${S.series.length?`<button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="close-import">${icon('x')} 关闭</button>`:''}</div>
    <div class="xss-import-tools"><label class="wb-btn wb-btn--ghost wb-btn--sm xss-file-btn">${icon('doc')} 选择 .md / .txt 文件<input id="xs-import-file" type="file" accept=".md,.txt,text/plain,text/markdown"></label><label class="xss-field xss-inline-field"><span>系列标题（可留空）</span><input id="xs-import-title" type="text" placeholder="留空则按剧本里的系列名"></label></div>
    <textarea id="xs-import-text" class="xss-import-text" rows="12" placeholder="粘贴飞书剧本全文或单集文本…">${esc(S.importText||'')}</textarea>
    <div class="xss-import-foot"><span>同一系列后续补充剧集可在接口传 series_id；页面上的「导入新剧本」默认新建一个系列，不会覆盖旧系列。</span><button type="button" class="wb-btn wb-btn--primary" data-act="submit-import" ${S.importBusy?'disabled':''}>${S.importBusy?'正在解析拆集…':icon('spark')+' 导入并拆集'}</button></div>
  </section>`;
}
function emptyHtml(){
  return `<div class="xss-empty"><div class="xss-empty-mark">${icon('film')}</div><h2>从一份剧本，开始一间厨房</h2><p>把飞书《手机里的一间厨房》总脚本或任意单集文本粘贴进来。系统保留原字段，并让业务自己选风格、人物、声音、模型和预算。</p><ul><li>第 1 步：导入剧本，选择剧集</li><li>第 2 步：AI 推荐或高级编辑，保存分镜</li><li>第 3 步：生成、逐镜返工、看版本；只到待审，不自动发布</li></ul></div>`;
}
function renderAll(){
  if(!S.catalog)return `<div class="xss-card xss-loading"><span class="wb-spinner"></span>正在加载系列视频制作…</div>`;
  if(S.importOpen || !S.series.length){
    return `<div class="xss-page xss-page--import">${sidebarHtml()}<main class="xss-main">${!S.series.length?emptyHtml():''}${importHtml()}</main></div>`;
  }
  const ep=S.ep;
  const assetCount=(S.assets||[]).length;
  return `<div class="xss-page">${sidebarHtml()}<main class="xss-main">
    <div class="xss-topbar"><div><span class="xss-kicker">系列视频制作 · A / B 视觉方向</span><h1>${esc(S.series.find(s=>s.id===S.seriesId)?.title||'系列')}</h1></div><div class="xss-top-actions"><button type="button" class="xss-tab ${S.tab==='episodes'?'is-active':''}" data-act="tab" data-tab="episodes">${icon('film')} 剧集制作</button><button type="button" class="xss-tab ${S.tab==='assets'?'is-active':''}" data-act="tab" data-tab="assets">${icon('assets')} 素材库 <em>${assetCount}</em></button><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="reload">${icon('refresh')} 刷新</button></div></div>
    ${S.error?`<div class="xss-error-banner">${esc(S.error)}</div>`:''}
    ${S.tab==='assets'?assetsHtml():episodeViewHtml()}
  </main></div>`;
}

/* ---------------- events ---------------- */
async function act(btn){
  const a=btn.dataset.act;
  if(!a)return;
  if(a==='reload'){await initData();return;}
  if(a==='toggle-import'){S.importOpen=!S.importOpen;S.importText='';rerender();return;}
  if(a==='close-import'){S.importOpen=false;S.importText='';rerender();return;}
  if(a==='tab'){S.tab=btn.dataset.tab||'episodes';rerender();return;}
  if(a==='select-episode'){await chooseEpisode(btn.dataset.episode);if(alive)rerender();return;}
  if(S.busy && !['reload'].includes(a))return;
  if(a==='save-options'){S.busy='save';try{await saveOptions(false);await loadMeta();rerender();}catch(e){showToast(errorDetail(e,'保存方案失败'),'error');}finally{S.busy='';if(alive)rerender();}return;}
  if(a==='recommend'){S.busy='recommend';try{await saveOptions(true);await api(`${API}/episodes/${encodeURIComponent(S.epId)}/recommend`,{method:'POST',body:{}});await loadEpisode(S.epId,{keepPreview:true});await loadMeta();showToast('AI 推荐已应用，可继续改','ok');}catch(e){showToast(errorDetail(e,'AI 推荐失败'),'error');}finally{S.busy='';if(alive)rerender();}return;}
  if(a==='plan'){const replaceBtn=btn.dataset.replace==='1';if(replaceBtn&&!window.confirm('按当前剧本重新自动拆分会替换当前分镜（旧版本和旧 Take 文件会保留在版本记录里，不会被删除）。确认继续？'))return;S.busy='plan';try{await saveOptions(true);await api(`${API}/episodes/${encodeURIComponent(S.epId)}/plan`,{method:'POST',body:{replace_existing:replaceBtn}});await loadEpisode(S.epId);await loadMeta();showToast('分镜已更新；可在下方编辑','ok');}catch(e){showToast(errorDetail(e,'拆分镜失败'),'error');}finally{S.busy='';if(alive)rerender();}return;}
  if(a==='start-run'){S.busy='run';try{await saveOptions(true);const run=await api(`${API}/episodes/${encodeURIComponent(S.epId)}/runs`,{method:'POST',body:{}});S.run=run;await loadEpisode(S.epId,{keepPreview:true});showToast('已开始整集生成；页面会自动刷新进度','ok');}catch(e){showToast(errorDetail(e,'开始生成失败'),'error');}finally{S.busy='';if(alive)rerender();}return;}
  if(a==='retry-run'){S.busy='retry';try{const run=await api(`${API}/runs/${encodeURIComponent(S.run.id)}/retry`,{method:'POST',body:{}});S.run=run;schedulePoll();showToast('已只重排未完成项','ok');}catch(e){showToast(errorDetail(e,'重试失败'),'error');}finally{S.busy='';if(alive)rerender();}return;}
  if(a==='save-shot'){await saveShot(btn.dataset.shot,false);return;}
  if(a==='redo-shot'){await saveShot(btn.dataset.shot,true);return;}
  if(a==='toggle-lock'){S.busy='lock';try{const shot=(S.ep.shots||[]).find(x=>x.id===btn.dataset.shot);await api(`${API}/episodes/${encodeURIComponent(S.epId)}/shots/${encodeURIComponent(btn.dataset.shot)}`,{method:'PATCH',body:{locked:!shot.locked}});await loadEpisode(S.epId,{keepPreview:true});}catch(e){showToast(errorDetail(e,'锁定状态修改失败'),'error');}finally{S.busy='';if(alive)rerender();}return;}
  if(a==='preview-version'){S.previewVersionId=btn.dataset.version||'';rerender();return;}
  if(a==='activate-version'){if(!window.confirm('把该历史版本设为当前？镜头 Take 和时长会跟随该版本，文件不会删除。'))return;S.busy='activate';try{await api(`${API}/episodes/${encodeURIComponent(S.epId)}/versions/${encodeURIComponent(btn.dataset.version)}/activate`,{method:'POST',body:{}});await loadEpisode(S.epId,{keepPreview:true});showToast('已切换到该版本','ok');}catch(e){showToast(errorDetail(e,'切换版本失败'),'error');}finally{S.busy='';if(alive)rerender();}return;}
  if(a==='upload-asset'){await uploadAssetFromForm();return;}
  if(a==='submit-import'){
    const ta=document.getElementById('xs-import-text');const text=ta?ta.value:(S.importText||'');
    const title=(document.getElementById('xs-import-title')?.value||'').trim();
    if(!text.trim()){showToast('请先粘贴剧本文本或选择文件','info');return;}
    S.importBusy=true;rerender();
    try{
      const res=await api(`${API}/import`,{method:'POST',body:{text,title},timeout:60000});
      refreshMetaFrom(res.meta);
      S.importOpen=false;S.importText='';S.importBusy=false;S.tab='episodes';
      const sid=res.series_id;
      S.seriesId=sid;S.episodes=S.meta.episodes;
      await chooseSeries(sid);
      showToast(`已导入 ${res.imported?.length||0} 集，${res.updated?.length?`更新 ${res.updated.length} 集，`:''}${res.skipped?.length?`跳过 ${res.skipped.length} 集（已有分镜/版本）：`:''}新系列已建立`,'ok',4600);
    }catch(e){S.importBusy=false;S.error=errorDetail(e,'导入失败');showToast(S.error,'error');}
    if(alive)rerender();return;
  }
}
async function saveShot(shotId,thenRedo){
  const card=HOST.querySelector(`[data-shot-card="${CSS.escape(shotId)}"]`);if(!card)return;
  const val=(f)=>{const el=card.querySelector(`[data-f="${f}"]`);return el?el.value:'';};
  const kind=val('kind');
  const shot=(S.ep.shots||[]).find(x=>x.id===shotId);if(!shot)return;
  const payload={label:val('label'),kind,text:val('text')};
  if(kind!=='card'){const m=val('model_id');payload.model_id=m||null;payload.keyframe={mode:val('kf_mode')||'asset',asset_id:val('kf_asset')||'',prompt:val('kf_prompt')||''};payload.video={prompt:val('video_prompt')||''};}
  else{
    const itemsLines=String(val('card_items')||'').split(/\n/).map(x=>x.trim()).filter(Boolean);
    payload.visual={template:val('card_template')||'list',kicker:val('card_kicker'),title:val('card_title'),subtitle:val('card_subtitle'),text:val('card_text'),foot:val('card_foot'),background_asset_id:val('bg_asset')||'',background_asset_key:'',items:itemsLines.map(line=>{const i=line.indexOf('｜')>=0?line.indexOf('｜'):line.indexOf('|');return i>=0?{label:line.slice(0,i).trim(),desc:line.slice(i+1).trim()}:{label:line.trim(),desc:''};})};
  }
  S.busy='save-shot';try{
    await api(`${API}/episodes/${encodeURIComponent(S.epId)}/shots/${encodeURIComponent(shotId)}`,{method:'PATCH',body:payload});
    await loadEpisode(S.epId,{keepPreview:true});
    if(thenRedo){const run=await api(`${API}/episodes/${encodeURIComponent(S.epId)}/shots/${encodeURIComponent(shotId)}/regenerate`,{method:'POST',body:{}});S.run=run;await loadEpisode(S.epId,{keepPreview:true});showToast('已提交这一镜重做；其余镜头复用当前 Take','ok');}
    else showToast('此镜已保存','ok');
  }catch(e){showToast(errorDetail(e,thenRedo?'重做此镜失败':'保存此镜失败'),'error');}
  finally{S.busy='';if(alive)rerender();}
}
async function uploadAssetFromForm(){
  const file=document.getElementById('xs-asset-file')?.files?.[0];if(!file){showToast('先选择一个素材文件','info');return;}
  const kind=document.getElementById('xs-asset-kind')?.value||'scene';
  const name=(document.getElementById('xs-asset-name')?.value||'').trim()||file.name.replace(/\.[^.]+$/,'');
  const desc=(document.getElementById('xs-asset-desc')?.value||'').trim();
  if(file.size>20*1024*1024){showToast('文件超过 20MB 上限','error');return;}
  S.assetBusy=true;rerender();
  try{
    const b=await readBase64(file);
    await api(`${API}/assets`,{method:'POST',body:{series_id:S.seriesId,kind,name,description:desc,filename:file.name,mime:b.mime,data_base64:b.data_base64},timeout:120000});
    await loadAssets();showToast('素材已上传到本系列','ok');
  }catch(e){showToast(errorDetail(e,'上传失败'),'error');}
  finally{S.assetBusy=false;if(alive)rerender();}
}
async function replaceAssetFile(aid,file){
  if(!file)return;
  if(file.size>20*1024*1024){showToast('文件超过 20MB 上限','error');return;}
  S.assetBusy=true;rerender();
  try{
    const b=await readBase64(file);
    await api(`${API}/assets/${encodeURIComponent(aid)}/versions`,{method:'POST',body:{filename:file.name,mime:b.mime,data_base64:b.data_base64,note:'业务替换；旧版本仍保留'},timeout:120000});
    await loadAssets();showToast('已生成新素材版本，旧版仍可回看','ok');
  }catch(e){showToast(errorDetail(e,'替换失败'),'error');}
  finally{S.assetBusy=false;if(alive)rerender();}
}
async function onClick(e){
  const t=e.target.closest('[data-act]');if(!t||!HOST.contains(t))return;
  if(t.disabled)return;
  try{await act(t);}catch(err){showToast(errorDetail(err,'操作失败'),'error');}
}
async function onChange(e){
  const t=e.target;
  if(t.id==='xs-series-select'){await chooseSeries(t.value);if(alive)rerender();return;}
  if(t.id==='xs-style'){
    if(t.value==='B'){const p=document.getElementById('xs-presence');if(p)p.value='voice_only';}
    return;
  }
  if(t.id==='xs-import-file'){
    const f=t.files&&t.files[0];if(!f)return;
    try{const txt=await f.text();S.importText=txt;const ta=document.getElementById('xs-import-text');if(ta)ta.value=txt;const ti=document.getElementById('xs-import-title');if(ti&&!ti.value)ti.value=f.name.replace(/\.[^.]+$/,'');}catch(err){showToast('读取文件失败','error');}
    return;
  }
  if(t.matches&&t.matches('input[data-replace-asset]')){const f=t.files&&t.files[0];if(f){const aid=t.dataset.replaceAsset;if(!window.confirm('用这个文件替换为新素材版本？旧版本会保留，但当前剧集以后重做会使用新版本。'))return;await replaceAssetFile(aid,f);}return;}
}
async function onInput(e){
  if(e.target.id==='xs-import-text'){S.importText=e.target.value;}
}
async function initData(){
  const meta=await api(`${API}/meta`,{timeout:30000});
  refreshMetaFrom(meta);
  const wantS=String((ctxQuery.get('series')||'')).trim(), wantE=String((ctxQuery.get('episode')||'')).trim();
  if(!S.series.length){S.seriesId='';S.ep=null;S.assets=[];return;}
  let sid=S.series.some(s=>s.id===wantS)?wantS:(S.series.some(s=>s.id===S.seriesId)?S.seriesId:S.series[0].id);
  await chooseSeries(sid,wantE);
}

/* ---------------- entry ---------------- */
let ctxQuery = new URLSearchParams();
export async function renderXhsSeries(host, ctx) {
  HOST=host;alive=true;ensureCss();
  ctxQuery=(ctx&&ctx.query)?ctx.query:new URLSearchParams();
  S={meta:null,series:[],episodes:[],catalog:null,seriesId:'',epId:'',ep:null,assets:[],run:null,tab:'episodes',importOpen:false,importText:'',importBusy:false,busy:'',error:'',assetBusy:false,previewVersionId:''};
  host.onclick=onClick;host.onchange=onChange;host.oninput=onInput;
  onCleanup(()=>{alive=false;clearTimeout(pollTimer);host.onclick=null;host.onchange=null;host.oninput=null;});
  host.innerHTML=`<div class="xss-card xss-loading"><span class="wb-spinner"></span>正在加载系列视频制作…</div>`;
  try{await initData();if(!alive)return;if(!S.series.length)S.importOpen=true;rerender();if(S.run&&['queued','running'].includes(S.run.status))schedulePoll();}
  catch(e){if(alive)host.innerHTML=`<div class="xss-card xss-loading"><b>系列视频制作加载失败</b><p>${esc(errorDetail(e,'接口请求失败'))}</p><button type="button" class="wb-btn wb-btn--ghost wb-btn--sm" data-act="reload">${icon('refresh')} 重新加载</button></div>`;}
  return async()=>{clearTimeout(pollTimer);};
}
