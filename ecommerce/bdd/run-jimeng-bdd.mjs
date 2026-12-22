#!/usr/bin/env node
/**
 * 即梦本地 BDD：真调 jimeng-chat（Skill Agent 入队）+ 会话 CRUD
 * 硬限制：默认不烧即梦积分；发送后立刻取消 queued，避免 Worker 长跑。
 * 需要真出片时：JIMENG_BDD_RUN_CLI=1（仍走旧 CLI 烟测路径，慎用）
 */
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const RUN_CLI = process.env.JIMENG_BDD_RUN_CLI === '1';
const EMAIL = 'jimeng_local_test@feishu.local';
const PASS = 'jimeng-test-pass-123';

const results = [];
function record(id, name, status, evidence) {
  results.push({ id, name, status, evidence, at: new Date().toISOString() });
  console.log(`[${status}] ${id} ${name}`);
  if (evidence) console.log('       ', typeof evidence === 'string' ? evidence : JSON.stringify(evidence).slice(0, 400));
}

async function authJson(path, { method = 'GET', body, token, key = ANON } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token || key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, text, json };
}

async function ensureUser() {
  await authJson('/auth/v1/admin/users', {
    method: 'POST',
    key: SERVICE,
    token: SERVICE,
    body: { email: EMAIL, password: PASS, email_confirm: true },
  });
  const tok = await authJson('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: EMAIL, password: PASS },
  });
  if (!tok.json?.access_token) throw new Error(`login failed: ${tok.text}`);
  return tok.json.access_token;
}

async function jimeng(token, body) {
  return authJson('/functions/v1/jimeng-chat', { method: 'POST', token, body });
}

async function cancelJob(jobId, reason) {
  return authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}`, {
    method: 'PATCH',
    key: SERVICE,
    token: SERVICE,
    body: { status: 'cancelled', error_message: reason },
  });
}

function runCli(args, timeoutMs = 10 * 60 * 1000) {
  return new Promise((resolve) => {
    const bin = process.env.DREAMINA_CANVAS_BIN || 'dreamina-canvas';
    const pathEnv = [
      `${process.env.HOME || ''}/.local/bin`,
      '/usr/local/bin',
      process.env.PATH || '',
    ].filter(Boolean).join(':');
    const child = spawn(bin, [...args, '--non-interactive', '--format', 'json'], {
      env: { ...process.env, PATH: pathEnv, NODE_OPTIONS: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ ok: false, reason: `timeout ${timeoutMs}`, stdout, stderr });
    }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, reason: String(err), stdout, stderr });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed = null;
      const line = stdout.trim().split('\n').filter(Boolean).pop() || '';
      try { parsed = line ? JSON.parse(line) : null; } catch { /* ignore */ }
      resolve({
        ok: code === 0 && parsed?.ok !== false,
        code,
        stdout,
        stderr,
        parsed,
      });
    });
  });
}

/** 单次烟测：不经常驻 worker，BDD 进程内直接跑 CLI（最多 1 次出片） */
async function runOneQueuedJobInline(jobId) {
  const claim = await authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}&status=eq.queued`, {
    method: 'PATCH',
    key: SERVICE,
    token: SERVICE,
    body: { status: 'running', error_message: null },
  });
  const job = claim.json?.[0];
  if (!job) return { ok: false, reason: 'claim failed', claim };

  const title = `bdd-${jobId.slice(0, 8)}`;
  console.log(`[bdd-jimeng] CLI canvas create ${title}`);
  const created = await runCli(['canvas', 'create', title, '--use']);
  if (!created.ok) {
    await authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}`, {
      method: 'PATCH', key: SERVICE, token: SERVICE,
      body: { status: 'failed', error_message: `canvas create: ${(created.stderr || created.stdout).slice(0, 500)}` },
    });
    return { ok: false, reason: 'canvas create failed', created };
  }
  const projectId = created.parsed?.data?.project?.projectId;
  const webUrl = created.parsed?.data?.project?.webUrl || null;
  if (!projectId) {
    await authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}`, {
      method: 'PATCH', key: SERVICE, token: SERVICE,
      body: { status: 'failed', error_message: 'no projectId' },
    });
    return { ok: false, reason: 'no projectId', created };
  }

  console.log(`[bdd-jimeng] CLI node create image project=${projectId}`);
  const image = await runCli([
    'node', 'create', 'image',
    '--project-id', projectId,
    '--mode', 't2i',
    '--model', process.env.JIMENG_DEFAULT_IMAGE_MODEL || 'seedream_5.5',
    '--ratio', '9:16',
    '--resolution', '2K',
    '--count', '1',
    '--prompt', job.prompt,
    '--title', title,
    '--run',
  ], 3 * 60 * 1000);

  if (!image.ok) {
    await authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}`, {
      method: 'PATCH', key: SERVICE, token: SERVICE,
      body: {
        status: 'failed',
        project_id: projectId,
        web_url: webUrl,
        error_message: `image: ${(image.stderr || image.stdout).slice(0, 800)}`,
      },
    });
    return { ok: false, reason: 'image create failed', projectId, webUrl, image };
  }

  const submitId =
    image.parsed?.data?.submission?.submitId ||
    image.parsed?.data?.submitId ||
    null;

  let wait = null;
  if (submitId) {
    console.log(`[bdd-jimeng] CLI operation wait ${submitId}`);
    wait = await runCli(
      ['operation', 'wait', submitId, '--project-id', projectId],
      10 * 60 * 1000,
    );
    if (!wait.ok) {
      await authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}`, {
        method: 'PATCH', key: SERVICE, token: SERVICE,
        body: {
          status: 'failed',
          project_id: projectId,
          web_url: webUrl,
          submit_id: submitId,
          error_message: `wait: ${(wait.stderr || wait.stdout).slice(0, 800)}`,
        },
      });
      return { ok: false, reason: 'wait failed', projectId, webUrl, submitId, wait };
    }
  }

  await authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}`, {
    method: 'PATCH', key: SERVICE, token: SERVICE,
    body: {
      status: 'completed',
      project_id: projectId,
      web_url: webUrl,
      submit_id: submitId,
      result_json: wait?.parsed || image.parsed,
      error_message: null,
    },
  });
  await authJson(`/rest/v1/jimeng_sessions?id=eq.${job.session_id}`, {
    method: 'PATCH', key: SERVICE, token: SERVICE,
    body: { canvas_project_id: projectId, canvas_web_url: webUrl },
  });

  return { ok: true, projectId, webUrl, submitId };
}

async function main() {
  console.log(`[bdd-jimeng] BASE=${BASE} RUN_CLI=${RUN_CLI}`);

  // JM-00 函数可达
  try {
    const opt = await fetch(`${BASE}/functions/v1/jimeng-chat`, { method: 'OPTIONS' });
    record('JM-00', 'jimeng-chat OPTIONS 可达', opt.status < 400 ? 'PASS' : 'FAIL', { status: opt.status });
  } catch (e) {
    record('JM-00', 'jimeng-chat OPTIONS 可达', 'FAIL', String(e));
  }

  let token;
  try {
    token = await ensureUser();
    record('JM-01', '测试用户登录', 'PASS', { email: EMAIL });
  } catch (e) {
    record('JM-01', '测试用户登录', 'FAIL', String(e));
    return finish();
  }

  // JM-02 未登录拒
  {
    const r = await jimeng(ANON, { action: 'send', text: 'hi', skill: 'drama' });
    const ok = r.status === 401 || Boolean(r.json?.error);
    record('JM-02', '未登录调用被拒', ok ? 'PASS' : 'FAIL', { status: r.status, body: r.json });
  }

  // JM-03 新建会话
  let sessionId = null;
  {
    const r = await jimeng(token, { action: 'create_session', skill: 'drama' });
    sessionId = r.json?.session?.id || null;
    const ok = r.status === 200 && !!sessionId && r.json?.session?.title === '新对话';
    record('JM-03', 'create_session 新建对话', ok ? 'PASS' : 'FAIL', {
      status: r.status,
      sessionId,
      title: r.json?.session?.title,
      error: r.json?.error,
    });
  }

  // JM-04 历史列表含新会话
  {
    const r = await jimeng(token, { action: 'list_sessions', skill: 'drama' });
    const list = r.json?.sessions || [];
    const ok = r.status === 200 && Array.isArray(list) && list.some((s) => s.id === sessionId);
    record('JM-04', 'list_sessions 含新建会话', ok ? 'PASS' : 'FAIL', {
      status: r.status,
      count: list.length,
      hasSession: list.some((s) => s.id === sessionId),
    });
  }

  // JM-05 send → Skill Agent 入队（立刻取消防烧）
  let jobId = null;
  {
    const r = await jimeng(token, {
      action: 'send',
      sessionId,
      skill: 'drama',
      text: 'BDD自检：只验证入队，不要生成视频',
    });
    sessionId = r.json?.session?.id || sessionId;
    jobId = r.json?.job?.id || null;
    const ok =
      r.status === 200
      && r.json?.agentSource === 'skill-agent'
      && r.json?.job?.status === 'queued'
      && r.json?.job?.intent === 'agent_turn';
    record('JM-05', 'send 入队 skill-agent / agent_turn', ok ? 'PASS' : 'FAIL', {
      status: r.status,
      agentSource: r.json?.agentSource,
      jobStatus: r.json?.job?.status,
      intent: r.json?.job?.intent,
      jobId,
      error: r.json?.error,
    });

    if (jobId && !RUN_CLI) {
      const c = await cancelJob(jobId, 'BDD 默认取消：防 Agent/积分');
      const cancelled = c.status < 300 && (c.json?.[0]?.status === 'cancelled' || c.json?.status === 'cancelled');
      // Prefer return=representation may be array
      const rowStatus = Array.isArray(c.json) ? c.json[0]?.status : c.json?.status;
      record('JM-05b', '取消 queued 防烧积分', (c.status < 300 && rowStatus === 'cancelled') ? 'PASS' : 'FAIL', {
        status: c.status,
        rowStatus,
        cancelled,
      });
    }
  }

  // JM-06：独立积分确认已废除；approve_job 必须 410，拍板只走对话
  if (!RUN_CLI) {
    const r = await jimeng(token, { action: 'approve_job', jobId: jobId || '00000000-0000-0000-0000-000000000000', creditCeiling: 20 });
    const ok = r.status === 410;
    record('JM-06', 'approve_job 已废除 → 410', ok ? 'PASS' : 'FAIL', {
      status: r.status,
      error: r.json?.error,
    });
  } else if (jobId) {
    await authJson('/rest/v1/jimeng_jobs?status=eq.queued&id=neq.' + jobId, {
      method: 'PATCH', key: SERVICE, token: SERVICE,
      body: { status: 'cancelled', error_message: 'BDD 单次限额：取消其它 queued' },
    });
    const w = await runOneQueuedJobInline(jobId);
    const got = await authJson(`/rest/v1/jimeng_jobs?id=eq.${jobId}&select=id,status,web_url,project_id,error_message,submit_id`, {
      key: SERVICE,
      token: SERVICE,
    });
    const row = got.json?.[0];
    const ok = w.ok && row?.status === 'completed' && !!row.project_id;
    record('JM-06', '单次 CLI 出片烟测', ok ? 'PASS' : 'FAIL', {
      inline: { ok: w.ok, reason: w.reason || null, projectId: w.projectId || null },
      row,
    });
  } else {
    record('JM-06', 'approve_job 已废除 → 410', 'SKIP', '无条件');
  }

  // JM-07 get_session
  if (sessionId) {
    const r = await jimeng(token, { action: 'get_session', sessionId, skill: 'drama' });
    const ok = r.status === 200 && Array.isArray(r.json?.messages) && r.json.messages.length >= 2;
    record('JM-07', 'get_session 回读消息', ok ? 'PASS' : 'FAIL', {
      status: r.status,
      msgCount: r.json?.messages?.length,
      jobCount: r.json?.jobs?.length,
      title: r.json?.session?.title,
    });
  } else {
    record('JM-07', 'get_session 回读消息', 'SKIP', '无 sessionId');
  }

  // JM-08 删除会话
  if (sessionId) {
    const r = await jimeng(token, { action: 'delete_session', sessionId, purgeOutputs: true });
    const list = await jimeng(token, { action: 'list_sessions', skill: 'drama' });
    const gone = !(list.json?.sessions || []).some((s) => s.id === sessionId);
    const ok = r.status === 200 && r.json?.ok === true && gone;
    record('JM-08', 'delete_session 删除对话', ok ? 'PASS' : 'FAIL', {
      status: r.status,
      deletedId: r.json?.deletedId,
      gone,
      listCount: list.json?.sessions?.length,
    });
  } else {
    record('JM-08', 'delete_session 删除对话', 'SKIP', '无 sessionId');
  }

  return finish();
}

function finish() {
  const summary = {
    total: results.length,
    pass: results.filter((r) => r.status === 'PASS').length,
    fail: results.filter((r) => r.status === 'FAIL').length,
    skip: results.filter((r) => r.status === 'SKIP').length,
    runCli: RUN_CLI,
    results,
  };
  const out = resolve(__dirname, 'report-jimeng.json');
  writeFileSync(out, JSON.stringify(summary, null, 2));
  console.log('\n=== JIMENG BDD SUMMARY ===');
  console.log(JSON.stringify({
    total: summary.total,
    pass: summary.pass,
    fail: summary.fail,
    skip: summary.skip,
    report: out,
    runCli: RUN_CLI,
  }));
  process.exit(summary.fail > 0 ? 1 : 0);
}

await main();
