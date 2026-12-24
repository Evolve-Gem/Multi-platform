#!/usr/bin/env node
/**
 * 本机即梦 CLI Worker：只处理 status=queued 的 jimeng_jobs。
 * 用法：
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   node scripts/jimeng-worker.mjs
 *
 * 只认领 queued；拍板在对话里完成（jimeng-agent Worker）。
 * 首版烟测：dreamina-canvas 建画布 + 文生图（会员默认 seedream_5.5 / 2K）。
 */

import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const POLL_MS = Number(process.env.JIMENG_WORKER_POLL_MS || 4000);
const CANVAS_BIN = process.env.DREAMINA_CANVAS_BIN || 'dreamina-canvas';

if (!SERVICE_KEY) {
  console.error('[jimeng-worker] 缺少 SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

function runCli(args, { timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(CANVAS_BIN, [...args, '--non-interactive', '--format', 'json'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ ok: false, error: `timeout ${timeoutMs}ms`, stdout, stderr, code: -1 });
    }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed = null;
      const line = stdout.trim().split('\n').filter(Boolean).pop() || '';
      try { parsed = line ? JSON.parse(line) : null; } catch { /* keep raw */ }
      resolve({ ok: code === 0 && parsed?.ok !== false, code, stdout, stderr, parsed });
    });
  });
}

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

async function failJob(job, message) {
  await supabase
    .from('jimeng_jobs')
    .update({ status: 'failed', error_message: String(message).slice(0, 2000) })
    .eq('id', job.id);
  await supabase.from('jimeng_messages').insert({
    session_id: job.session_id,
    user_id: job.user_id,
    role: 'system',
    content: `出片失败：${message}`,
    job_id: job.id,
  });
}

async function completeJob(job, patch) {
  await supabase
    .from('jimeng_jobs')
    .update({
      status: 'completed',
      project_id: patch.projectId,
      web_url: patch.webUrl,
      submit_id: patch.submitId || null,
      result_json: patch.resultJson || null,
      error_message: null,
    })
    .eq('id', job.id);

  if (patch.projectId || patch.webUrl) {
    await supabase
      .from('jimeng_sessions')
      .update({
        canvas_project_id: patch.projectId || null,
        canvas_web_url: patch.webUrl || null,
      })
      .eq('id', job.session_id);
  }

  await supabase.from('jimeng_messages').insert({
    session_id: job.session_id,
    user_id: job.user_id,
    role: 'assistant',
    content: patch.webUrl
      ? `出片完成。画布：${patch.webUrl}`
      : '出片完成。',
    job_id: job.id,
  });
}

async function ensureCanvas(job) {
  if (job.project_id) {
    return { projectId: job.project_id, webUrl: job.web_url || null };
  }

  const { data: session } = await supabase
    .from('jimeng_sessions')
    .select('canvas_project_id, canvas_web_url')
    .eq('id', job.session_id)
    .maybeSingle();

  if (session?.canvas_project_id) {
    return { projectId: session.canvas_project_id, webUrl: session.canvas_web_url || null };
  }

  const title = `电商即梦-${job.id.slice(0, 8)}`;
  const created = await runCli(['canvas', 'create', title, '--use']);
  if (!created.ok) {
    throw new Error(`canvas create 失败: ${created.stderr || created.stdout}`);
  }
  const projectId = created.parsed?.data?.project?.projectId;
  const webUrl = created.parsed?.data?.project?.webUrl || null;
  if (!projectId) throw new Error('canvas create 未返回 projectId');
  return { projectId, webUrl };
}

async function runT2i(job, projectId) {
  const model = process.env.JIMENG_DEFAULT_IMAGE_MODEL || 'seedream_5.5';
  const ratio = process.env.JIMENG_DEFAULT_RATIO || '9:16';
  const created = await runCli([
    'node', 'create', 'image',
    '--project-id', projectId,
    '--mode', 't2i',
    '--model', model,
    '--ratio', ratio,
    '--resolution', '2K',
    '--count', '1',
    '--prompt', job.prompt,
    '--title', `job-${job.id.slice(0, 8)}`,
    '--run',
  ], { timeoutMs: 3 * 60 * 1000 });

  if (!created.ok) {
    // 积分闸：CLI 可能返回需要确认；原样失败，不擅自 --yes 绕过
    throw new Error(`node create image 失败: ${created.stderr || created.stdout}`);
  }

  const submitId =
    created.parsed?.data?.submission?.submitId ||
    created.parsed?.data?.submitId ||
    null;

  if (!submitId) {
    return { submitId: null, resultJson: created.parsed };
  }

  const waited = await runCli(
    ['operation', 'wait', submitId, '--project-id', projectId],
    { timeoutMs: 10 * 60 * 1000 },
  );
  if (!waited.ok) {
    throw new Error(`operation wait 失败: ${waited.stderr || waited.stdout}`);
  }
  return { submitId, resultJson: waited.parsed };
}

async function processJob(job) {
  console.log(`[jimeng-worker] running ${job.id} intent=${job.intent}`);
  if (job.cli_tool !== 'dreamina-canvas') {
    throw new Error(`首版仅支持 dreamina-canvas，收到 ${job.cli_tool}`);
  }

  const canvas = await ensureCanvas(job);
  const gen = await runT2i(job, canvas.projectId);
  await completeJob(job, {
    projectId: canvas.projectId,
    webUrl: canvas.webUrl,
    submitId: gen.submitId,
    resultJson: gen.resultJson,
  });
  console.log(`[jimeng-worker] completed ${job.id} project=${canvas.projectId}`);
}

async function loop() {
  console.log(`[jimeng-worker] start url=${SUPABASE_URL} poll=${POLL_MS}ms bin=${CANVAS_BIN}`);
  for (;;) {
    try {
      const job = await claimJob();
      if (!job) {
        await sleep(POLL_MS);
        continue;
      }
      try {
        await processJob(job);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error('[jimeng-worker] job failed', job.id, msg);
        await failJob(job, msg);
      }
    } catch (e) {
      console.error('[jimeng-worker] loop error', e);
      await sleep(POLL_MS);
    }
  }
}

loop();
