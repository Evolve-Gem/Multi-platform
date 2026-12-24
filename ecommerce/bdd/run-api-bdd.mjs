#!/usr/bin/env node
/**
 * BDD API 层可执行用例（对应 ecommerce-video.feature 中 @api / 部分 @e2e）
 * 输出机器可读 JSON 报告到 bdd/report-api.json
 */
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
// 支持服务器：SUPABASE_URL / SUPABASE_ANON_KEY；默认仍为本机本地栈
const BASE = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
console.log(`[bdd-api] BASE=${BASE}`);

const results = [];

function record(id, name, status, evidence) {
  results.push({ id, name, status, evidence, at: new Date().toISOString() });
  const mark = status === 'PASS' ? 'PASS' : status === 'FAIL' ? 'FAIL' : status;
  console.log(`[${mark}] ${id} ${name}`);
  if (evidence) console.log('       ', typeof evidence === 'string' ? evidence : JSON.stringify(evidence).slice(0, 300));
}

async function rest(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${ANON}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* ignore */
  }
  return { status: res.status, text, json };
}

async function fn(name, body) {
  const res = await fetch(`${BASE}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ANON}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* ignore */
  }
  return { status: res.status, text, json };
}

async function scenarioAnonSelectHistory() {
  const id = 'API-01';
  const name = '未登录可查询历史记录';
  try {
    const { status, json } = await rest('/rest/v1/video_records?select=id,status,created_at&order=created_at.desc&limit=5');
    if (status !== 200 || !Array.isArray(json)) {
      record(id, name, 'FAIL', { status, json });
      return;
    }
    record(id, name, 'PASS', { status, count: json.length });
  } catch (e) {
    record(id, name, 'FAIL', String(e));
  }
}

async function scenarioAnonInsert() {
  const id = 'API-02';
  const name = '未登录可插入自由创作记录';
  try {
    const marker = `bdd-insert-${Date.now()}`;
    const { status, json } = await rest('/rest/v1/video_records', {
      method: 'POST',
      body: {
        product_name: marker,
        product_images: [],
        video_type: 'showcase',
        duration: 5,
        aspect_ratio: '9:16',
        status: 'pending',
        config: { source: 'free_creation', bdd: true },
      },
    });
    if (status !== 201 || !json?.[0]?.id) {
      record(id, name, 'FAIL', { status, json });
      return;
    }
    // cleanup
    await rest(`/rest/v1/video_records?id=eq.${json[0].id}`, { method: 'DELETE' });
    record(id, name, 'PASS', { status, id: json[0].id });
  } catch (e) {
    record(id, name, 'FAIL', String(e));
  }
}

async function scenarioGeneratePipeline() {
  const id = 'E2E-01';
  const name = '无登录可发起生成并获得 task_id';
  let recordId = null;
  try {
    const marker = `bdd-gen-${Date.now()}`;
    const ins = await rest('/rest/v1/video_records', {
      method: 'POST',
      body: {
        product_name: marker,
        product_images: [],
        video_type: 'showcase',
        duration: 5,
        aspect_ratio: '9:16',
        status: 'processing',
        config: {
          source: 'free_creation',
          free: { prompt: '一只橙色猫咪在阳光下缓慢走过木地板，电影感，无字幕', imageNames: [], model: 'doubao-seedance-2-0-mini-260615' },
          model: 'doubao-seedance-2-0-mini-260615',
          bdd: true,
        },
      },
    });
    if (ins.status !== 201 || !ins.json?.[0]?.id) {
      record(id, name, 'FAIL', { step: 'insert', ...ins });
      return;
    }
    recordId = ins.json[0].id;

    const gen = await fn('free-generate', {
      recordId,
      prompt: '一只橙色猫咪在阳光下缓慢走过木地板，电影感，无字幕',
      images: [],
      imageNames: [],
      duration: 5,
      ratio: '9:16',
      model: 'doubao-seedance-2-0-mini-260615',
    });
    if (gen.status !== 200 || !gen.json?.taskId) {
      record(id, name, 'FAIL', { step: 'free-generate', status: gen.status, body: gen.json || gen.text });
      return;
    }

    // confirm DB has task_id
    const got = await rest(`/rest/v1/video_records?id=eq.${recordId}&select=id,status,task_id`);
    const row = got.json?.[0];
    if (!row?.task_id) {
      record(id, name, 'FAIL', { step: 'db-task_id', row, gen: gen.json });
      return;
    }
    record(id, name, 'PASS', { recordId, taskId: row.task_id, status: row.status });
    return recordId;
  } catch (e) {
    record(id, name, 'FAIL', String(e));
    return null;
  }
}

async function scenarioPollAdvances(recordId) {
  const id = 'E2E-02';
  const name = 'poll-video-tasks 推进 processing 记录状态';
  if (!recordId) {
    record(id, name, 'SKIP', '无上游 recordId');
    return;
  }
  const deadline = Date.now() + 8 * 60 * 1000; // 8 分钟
  let last = null;
  try {
    while (Date.now() < deadline) {
      await fn('poll-video-tasks', {});
      const got = await rest(`/rest/v1/video_records?id=eq.${recordId}&select=id,status,task_id,video_url,error_message`);
      last = got.json?.[0];
      if (last && (last.status === 'completed' || last.status === 'failed')) {
        record(id, name, 'PASS', {
          recordId,
          finalStatus: last.status,
          video_url: last.video_url,
          error_message: last.error_message,
        });
        return;
      }
      await new Promise((r) => setTimeout(r, 15000));
    }
    record(id, name, 'FAIL', { reason: '8分钟内未完成', last });
  } catch (e) {
    record(id, name, 'FAIL', String(e));
  }
}

async function scenarioFunctionsAlive() {
  const id = 'API-00';
  const name = 'free-generate / poll-video-tasks 进程可达';
  try {
    const opt = await fetch(`${BASE}/functions/v1/free-generate`, { method: 'OPTIONS' });
    const poll = await fn('poll-video-tasks', {});
    if (opt.status >= 400) {
      record(id, name, 'FAIL', { freeOptions: opt.status });
      return;
    }
    if (poll.status !== 200) {
      record(id, name, 'FAIL', { poll });
      return;
    }
    record(id, name, 'PASS', { freeOptions: opt.status, poll: poll.json });
  } catch (e) {
    record(id, name, 'FAIL', String(e));
  }
}

const recordId = await (async () => {
  await scenarioFunctionsAlive();
  await scenarioAnonSelectHistory();
  await scenarioAnonInsert();
  return await scenarioGeneratePipeline();
})();
await scenarioPollAdvances(recordId);

const summary = {
  total: results.length,
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
  skip: results.filter((r) => r.status === 'SKIP').length,
  results,
};
const out = resolve(__dirname, 'report-api.json');
writeFileSync(out, JSON.stringify(summary, null, 2));
console.log('\n=== API BDD SUMMARY ===');
console.log(JSON.stringify({ total: summary.total, pass: summary.pass, fail: summary.fail, skip: summary.skip, report: out }));
process.exit(summary.fail > 0 ? 1 : 0);
