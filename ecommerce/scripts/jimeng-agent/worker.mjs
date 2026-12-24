#!/usr/bin/env node
/**
 * 即梦 Agent Worker：认领 queued 任务，按双 Skill 跑 DeepSeek 工具循环。
 * 需要用户拍板时写回 waiting_user，等对话下一条消息再继续。
 */
import { createClient } from '@supabase/supabase-js';
import { join, resolve } from 'node:path';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, basename } from 'node:path';
import { ensureWorkspace, ensureFfmpegEnv } from './tools.mjs';
import { runAgentTurn } from './agent-loop.mjs';
import { publishWorkspaceFiles, publishWorkspaceVideos } from './publish-outputs.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PUBLIC_BASE = process.env.SUPABASE_PUBLIC_URL || SUPABASE_URL;
const POLL_MS = Number(process.env.JIMENG_AGENT_POLL_MS || 2500);
const WORKSPACES = process.env.JIMENG_WORKSPACES_DIR || join(ROOT, 'jimeng-workspaces');

function loadDeepseekKey() {
  if (process.env.DEEPSEEK_API_KEY?.trim()) return process.env.DEEPSEEK_API_KEY.trim();
  const candidates = [
    join(ROOT, 'secrets/deepseek.env'),
    join(ROOT, 'supabase/.env.local'),
    join(ROOT, 'supabase/functions/.env'),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    const line = readFileSync(p, 'utf8').split(/\r?\n/).find((l) => l.startsWith('DEEPSEEK_API_KEY='));
    if (line) {
      const v = line.slice('DEEPSEEK_API_KEY='.length).trim();
      if (v) return v;
    }
  }
  return '';
}

if (!SERVICE_KEY) {
  console.error('[jimeng-agent] 缺少 SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const apiKey = loadDeepseekKey();
if (!apiKey) {
  console.error('[jimeng-agent] 缺少 DEEPSEEK_API_KEY');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);
mkdirSync(WORKSPACES, { recursive: true });

async function claimJob() {
  const { data: rows, error } = await supabase
    .from('jimeng_jobs')
    .select('*')
    .eq('status', 'queued')
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw error;
  const job = rows?.[0];
  if (!job) return null;
  const { data: claimed, error: upErr } = await supabase
    .from('jimeng_jobs')
    .update({ status: 'running', error_message: null })
    .eq('id', job.id)
    .eq('status', 'queued')
    .select('*')
    .maybeSingle();
  if (upErr) throw upErr;
  return claimed;
}

async function loadSession(sessionId) {
  const { data, error } = await supabase
    .from('jimeng_sessions')
    .select('*')
    .eq('id', sessionId)
    .single();
  if (error) throw error;
  return data;
}

async function loadHistory(sessionId) {
  const { data, error } = await supabase
    .from('jimeng_messages')
    .select('role, content')
    .eq('session_id', sessionId)
    .in('role', ['user', 'assistant'])
    .order('created_at', { ascending: true })
    .limit(60);
  if (error) throw error;
  // 给模型的上下文只要人话；库里的 data URL 大图不塞进模型（图已在 source/）
  return (data || []).map((m) => ({
    role: m.role,
    content: String(m.content || '').replace(
      /!\[[^\]]*\]\(data:image\/[^;]+;base64,[^)]+\)/g,
      '（图片已在工作区 source/）',
    ),
  }));
}

async function insertMessage({ sessionId, userId, role, content, jobId }) {
  await supabase.from('jimeng_messages').insert({
    session_id: sessionId,
    user_id: userId,
    role,
    content,
    job_id: jobId || null,
  });
}

async function patchSession(sessionId, patch) {
  await supabase.from('jimeng_sessions').update(patch).eq('id', sessionId);
}

/** 将前端上传的附件落到会话工作区 source/，并清掉任务里的 base64 */
async function materializeAttachments(job, workspace) {
  const atts = job.result_json?.attachments;
  if (!Array.isArray(atts) || atts.length === 0) return [];

  const sourceDir = join(workspace, 'source');
  mkdirSync(sourceDir, { recursive: true });
  const saved = [];

  for (const a of atts) {
    const rawName = basename(String(a.filename || 'product.jpg')).replace(/[^\w.\u4e00-\u9fff-]+/g, '_');
    const name = rawName || `product_${saved.length + 1}.jpg`;
    const dest = join(sourceDir, name);
    writeFileSync(dest, Buffer.from(String(a.base64 || ''), 'base64'));
    saved.push(`source/${name}`);
  }

  const nextJson = { ...(job.result_json || {}) };
  delete nextJson.attachments;
  nextJson.saved_attachments = saved;
  await supabase.from('jimeng_jobs').update({ result_json: nextJson }).eq('id', job.id);
  console.log(`[jimeng-agent] saved attachments job=${job.id} → ${saved.join(', ')}`);
  return saved;
}

async function processJob(job) {
  console.log(`[jimeng-agent] running job=${job.id} intent=${job.intent}`);
  const session = await loadSession(job.session_id);
  const workspace = session.workspace_dir
    || join(WORKSPACES, session.id);
  ensureWorkspace(workspace);
  if (!session.workspace_dir) {
    await patchSession(session.id, { workspace_dir: workspace });
  }

  const savedAttachments = await materializeAttachments(job, workspace);

  const agentState = session.agent_state || {};
  // 上下文只用站内聊天记录（人话）；禁止把工具流水账塞回模型
  const history = await loadHistory(session.id);
  const videoModel = agentState.video_model || 'seedance2.0_vision';
  const skillMode = job.skill || session.skill || 'drama';

  // 粗阶段兜底：便于前端能力卡高亮；顺手清掉历史误存的工具流水
  const stageNow = String(session.stage || 'idle').toLowerCase();
  if (!stageNow || stageNow === 'idle' || stageNow === 'running' || agentState.messages) {
    const cleaned = { ...agentState };
    delete cleaned.messages;
    await patchSession(session.id, {
      stage: (!stageNow || stageNow === 'idle' || stageNow === 'running')
        ? (skillMode === 'drama' ? 'cp1' : 't2i')
        : session.stage,
      agent_state: {
        ...cleaned,
        stage_label: cleaned.stage_label || (skillMode === 'drama' ? '选题与方向' : '创作中'),
        video_model: videoModel,
      },
    });
  }

  // 用户本轮输入（含拍板/同意消耗）
  let userText = job.prompt || '';

  if (savedAttachments.length) {
    userText = `${userText}\n\n用户上传的图片已保存到工作区：${savedAttachments.join('、')}。请用工具读取/质检这些文件后继续（电商流程优先看 source/ 下商品图）。`.trim();
  }

  // 用户在页面选的视频模型：建视频节点时必须显式 --model 用这个 id（除非用户改口）
  userText = `${userText}\n\n（系统偏好）视频生成模型请优先使用：${videoModel}。创建视频节点时显式传该 --model，并 set_stage 推进阶段。`.trim();

  // 本回合交付物（message_user 附图/片时累加）
  let deliverables = Array.isArray(session.agent_state?.deliverables)
    ? [...session.agent_state.deliverables]
    : [];

  const onEvent = async (control) => {
    if (control.type === 'set_stage') {
      const { data: fresh } = await supabase
        .from('jimeng_sessions')
        .select('agent_state')
        .eq('id', session.id)
        .maybeSingle();
      const prev = fresh?.agent_state || agentState || {};
      await patchSession(session.id, {
        stage: control.payload.stage,
        agent_state: {
          ...prev,
          stage_label: control.payload.label,
          video_model: prev.video_model || videoModel,
          deliverables,
        },
      });
      return;
    }
    if (control.type === 'message_user') {
      let content = String(control.payload?.text || '').trim();
      const files = Array.isArray(control.payload?.files) ? control.payload.files : [];
      if (!content && !files.length) return;
      if (!content) content = '请查看以下内容：';
      if (files.length) {
        try {
          const published = await publishWorkspaceFiles({
            supabase,
            workspace,
            session,
            job,
            publicBase: PUBLIC_BASE,
            relativePaths: files,
            prevDeliverables: deliverables,
          });
          deliverables = published.deliverables;
          if (published.markdown) content = `${content}\n\n${published.markdown}`;
          // 同步产出区，不等回合结束
          const { data: fresh } = await supabase
            .from('jimeng_sessions')
            .select('agent_state')
            .eq('id', session.id)
            .maybeSingle();
          const prev = fresh?.agent_state || agentState || {};
          const cleaned = { ...prev, deliverables, video_model: prev.video_model || videoModel };
          delete cleaned.messages;
          await patchSession(session.id, { agent_state: cleaned });
        } catch (e) {
          console.error('[jimeng-agent] publish message files', e);
          content = `${content}\n\n（系统：有文件未能上传到对话，请稍后重试）`;
        }
      }
      await insertMessage({
        sessionId: session.id,
        userId: job.user_id,
        role: 'assistant',
        content,
        jobId: job.id,
      });
    }
  };

  let turn;
  try {
    turn = await runAgentTurn({
      apiKey,
      // 画布 CLI 已下线：历史 canvas 会话也按 drama + jimeng-novel 跑
      mode: 'drama',
      workspace,
      userText,
      history,
      onEvent,
      jobId: job.id,
      sessionId: session.id,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.from('jimeng_jobs').update({
      status: 'failed',
      error_message: msg.slice(0, 2000),
    }).eq('id', job.id);
    await insertMessage({
      sessionId: session.id,
      userId: job.user_id,
      role: 'system',
      content: `处理失败：${msg}`,
      jobId: job.id,
    });
    return;
  }

  // 回合结束兜底：扫 out/ 视频上云（分段交付应已在 message_user.files 里发过）
  try {
    const published = await publishWorkspaceVideos({
      supabase,
      workspace,
      session: { ...session, agent_state: { ...(session.agent_state || {}), deliverables } },
      job,
      publicBase: PUBLIC_BASE,
    });
    deliverables = published.deliverables;
    if (published.newly.length) {
      const lines = published.newly
        .map((d) => (d.kind === 'image' ? `![${d.name}](${d.url})` : `[${d.name}](${d.url})`))
        .join('\n\n');
      await insertMessage({
        sessionId: session.id,
        userId: job.user_id,
        role: 'assistant',
        content: `成片已保存，可在本页「产出」播放/下载，也会出现在站内「历史」：\n\n${lines}`,
        jobId: job.id,
      });
    }
  } catch (e) {
    console.error('[jimeng-agent] publish outputs', e);
  }

  // 只持久化阶段/产出等状态；不把工具流水写入 agent_state
  const nextState = {
    ...(session.agent_state || {}),
    deliverables,
    updatedAt: new Date().toISOString(),
  };
  delete nextState.messages;

  if (turn.status === 'waiting_user') {
    await patchSession(session.id, { agent_state: nextState, stage: session.stage || 'waiting_user' });
    await supabase.from('jimeng_jobs').update({
      status: 'waiting_user',
      result_json: { reason: 'wait_for_user' },
      error_message: null,
    }).eq('id', job.id);
    console.log(`[jimeng-agent] waiting_user job=${job.id}`);
    return;
  }

  if (turn.status === 'completed') {
    await patchSession(session.id, {
      agent_state: nextState,
      stage: 'done',
      canvas_web_url: turn.finish?.canvas_url || session.canvas_web_url,
      canvas_project_id: turn.finish?.project_id || session.canvas_project_id,
    });
    await supabase.from('jimeng_jobs').update({
      status: 'completed',
      web_url: turn.finish?.canvas_url || null,
      project_id: turn.finish?.project_id || null,
      result_json: turn.finish || null,
      error_message: null,
    }).eq('id', job.id);
    if (turn.finish?.summary) {
      await insertMessage({
        sessionId: session.id,
        userId: job.user_id,
        role: 'assistant',
        content: turn.finish.summary,
        jobId: job.id,
      });
    }
    console.log(`[jimeng-agent] completed job=${job.id}`);
    return;
  }

  if (turn.status === 'idle') {
    await patchSession(session.id, { agent_state: nextState });
    await supabase.from('jimeng_jobs').update({
      status: 'completed',
      result_json: { idle: true },
      error_message: null,
    }).eq('id', job.id);
    console.log(`[jimeng-agent] idle-complete job=${job.id}`);
    return;
  }

  await patchSession(session.id, { agent_state: nextState });
  await supabase.from('jimeng_jobs').update({
    status: 'failed',
    error_message: (turn.error || 'agent failed').slice(0, 2000),
  }).eq('id', job.id);
  await insertMessage({
    sessionId: session.id,
    userId: job.user_id,
    role: 'system',
    content: `处理未完成：${turn.error || '未知错误'}`,
    jobId: job.id,
  });
}

async function loop() {
  const ffmpeg = ensureFfmpegEnv();
  console.log(`[jimeng-agent] start url=${SUPABASE_URL} workspaces=${WORKSPACES} ffmpeg=${ffmpeg || 'MISSING'}`);
  for (;;) {
    try {
      const job = await claimJob();
      if (!job) {
        await sleep(POLL_MS);
        continue;
      }
      await processJob(job);
    } catch (e) {
      console.error('[jimeng-agent] loop error', e);
      await sleep(POLL_MS);
    }
  }
}

loop();
