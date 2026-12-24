const fs = await import('node:fs/promises');
const results = [];
function rec(id, name, status, evidence) {
  results.push({ id, name, status, evidence, at: new Date().toISOString() });
  console.log(`[${status}] ${id} ${name}`);
  if (evidence) {
    const s = typeof evidence === 'string' ? evidence : JSON.stringify(evidence);
    console.log('       ' + s.slice(0, 600));
  }
}

const spaceName = `bdd-ui-${Date.now()}`;
const task = await createTaskSpace(spaceName);
const page = await task.newPage();

try {
  // UI-01
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const url1 = await page.url();
  const genVisible = await page.evaluate(() => document.body.innerText.includes('开始生成视频'));
  const loginCount = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('button,a')).filter(
      (b) => (b.textContent || '').replace(/\s+/g, '') === '登录'
    ).length;
  });
  if (url1.includes('/free') && genVisible && loginCount === 0) {
    rec('UI-01', '打开根路径应跳转到自由创作且无登录按钮', 'PASS', { url1, genVisible, loginCount });
  } else {
    rec('UI-01', '打开根路径应跳转到自由创作且无登录按钮', 'FAIL', { url1, genVisible, loginCount });
  }

  // UI-02
  await page.click('loc=role:button[name="历史记录"]');
  await page.waitForTimeout(1500);
  const url2 = await page.url();
  const body2 = await page.evaluate(() => document.body.innerText.slice(0, 1000));
  const blocked = body2.includes('请先登录') || body2.includes('用户未登录') || body2.includes('跳转登录');
  if (url2.includes('/history') && !blocked) {
    rec('UI-02', '顶栏可进入历史记录且无登录拦截', 'PASS', { url2, preview: body2.slice(0, 240) });
  } else {
    rec('UI-02', '顶栏可进入历史记录且无登录拦截', 'FAIL', { url2, blocked, body2 });
  }

  // UI-03
  await page.click('loc=role:button[name="自由创作"]');
  await page.waitForTimeout(1200);
  const url3 = await page.url();
  if (url3.includes('/free')) {
    rec('UI-03', '历史页可回到自由创作', 'PASS', { url3 });
  } else {
    rec('UI-03', '历史页可回到自由创作', 'FAIL', { url3 });
  }

  // UI-04 空提示词
  const ANON =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
  const beforeCount = await page.evaluate(async (key) => {
    const r = await fetch('http://127.0.0.1:54321/rest/v1/video_records?select=id&status=eq.processing', {
      headers: { apikey: key, Authorization: 'Bearer ' + key },
    });
    const j = await r.json();
    return Array.isArray(j) ? j.length : -1;
  }, ANON);
  await page.evaluate(() => {
    const ed = document.querySelector('[contenteditable=true]');
    if (ed) {
      ed.innerHTML = '';
      ed.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await page.click('loc=role:button[name="开始生成视频"]');
  await page.waitForTimeout(1500);
  const toastOrErr = await page.evaluate(() => ({
    hasPromptErr: document.body.innerText.includes('请输入视频提示词'),
    textSample: document.body.innerText.slice(0, 800),
  }));
  const afterCount = await page.evaluate(async (key) => {
    const r = await fetch('http://127.0.0.1:54321/rest/v1/video_records?select=id&status=eq.processing', {
      headers: { apikey: key, Authorization: 'Bearer ' + key },
    });
    const j = await r.json();
    return Array.isArray(j) ? j.length : -1;
  }, ANON);
  if (toastOrErr.hasPromptErr && afterCount === beforeCount) {
    rec('UI-04', '空提示词禁止生成', 'PASS', { beforeCount, afterCount });
  } else {
    rec('UI-04', '空提示词禁止生成', 'FAIL', { beforeCount, afterCount, toastOrErr });
  }

  // UI-05 填写提示词发起生成
  const marker = `BDD浏览器-${Date.now()}黄狗奔跑`;
  await page.evaluate((text) => {
    const ed = document.querySelector('[contenteditable=true]');
    if (!ed) throw new Error('no contenteditable');
    ed.focus();
    ed.innerHTML = '';
    ed.textContent = text;
    ed.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }, marker);
  await page.waitForTimeout(400);
  const contentCheck = await page.evaluate(() => {
    const ed = document.querySelector('[contenteditable=true]');
    return ed ? ed.textContent : null;
  });
  await page.click('loc=role:button[name="开始生成视频"]');
  await page.waitForTimeout(8000);
  const afterGen = await page.evaluate(() => {
    const t = document.body.innerText;
    return {
      hasPoints: t.includes('扣除积分') || t.includes('确认生成视频'),
      hasLoginToast: t.includes('用户未登录') || t.includes('请先登录'),
      hasGenerating: t.includes('生成中') || t.includes('生成预览'),
      sample: t.slice(0, 800),
    };
  });
  const dbHit = await page.evaluate(async (key) => {
    const r = await fetch(
      'http://127.0.0.1:54321/rest/v1/video_records?select=id,status,task_id,product_name,config&order=created_at.desc&limit=10',
      { headers: { apikey: key, Authorization: 'Bearer ' + key } }
    );
    return await r.json();
  }, ANON);
  const match = Array.isArray(dbHit)
    ? dbHit.find(
        (r) =>
          (r.product_name || '').includes('黄狗') ||
          (r.product_name || '').includes('BDD浏览器') ||
          JSON.stringify(r.config || {}).includes('黄狗')
      )
    : null;
  if (
    !afterGen.hasPoints &&
    !afterGen.hasLoginToast &&
    match &&
    (match.task_id || ['processing', 'completed', 'failed'].includes(match.status))
  ) {
    rec('UI-05', '无登录填写提示词可发起生成', 'PASS', { contentCheck, afterGen, match });
  } else {
    rec('UI-05', '无登录填写提示词可发起生成', 'FAIL', { contentCheck, afterGen, dbHit });
  }

  await page.screenshot();
} catch (e) {
  rec('UI-XX', '浏览器用例异常中断', 'FAIL', String((e && e.stack) || e));
}

const summary = {
  total: results.length,
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
  results,
};
await fs.writeFile(
  '/Users/a161960/Documents/电商视频工具迁移/app/bdd/report-ui.json',
  JSON.stringify(summary, null, 2)
);
console.log('=== UI BDD SUMMARY ===');
console.log(JSON.stringify({ total: summary.total, pass: summary.pass, fail: summary.fail, spaceName }));
await task.finish({ keep: [] });
if (summary.fail > 0) process.exit(1);
