import { bootstrapSkillContext } from './skills.mjs';
import { TOOL_DEFS, executeTool } from './tools.mjs';

const DEEPSEEK_URL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/chat/completions';
const MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
const MAX_ROUNDS = Number(process.env.JIMENG_AGENT_MAX_ROUNDS || 80);

function systemPrompt(_mode) {
  return `你是电商视频运营站内的「即梦 Agent」。
能力完全来自 jimeng-drama Skill（短剧/带货 + 文生图），必须用工具读取并遵循，禁止凭记忆跳过检查点、禁止自造阉割流程。
已下线：dreamina-canvas-cli / run_dreamina_canvas。禁止再读 canvas Skill，禁止让用户去授权画布 CLI。

当前模式: 短剧/带货（jimeng-drama + ecommerce；纯文生图也走本模式 + jimeng-novel）

硬规则：
- 对用户说话用中文、产品语言；不要提 CLI 命令名、Worker、内部路径、P0/P1、接口名。
- 能力与阶段门禁以 Skill 为准；壳只提供工具，禁止自造第二套流程。
- 本站交付：工作区/--out 落盘不等于已发给用户。资产图、分段视频、成片要让用户看见，必须 message_user，files 列出工作区相对路径，wait_for_user=true。审图/抽帧之后仍须带图发出并等待；禁止只写「已生成」文字、禁止落盘后只查节点/再读 Skill 空转不发。
- 下载落盘：--out 用 cast/<名>.png 或 out/E01/<名>.mp4，禁止单独 --out cast/（会破坏 cast 目录）。同一 CLI 失败不要原样重试。
- 需要用户拍板或 Skill 要求交付审片时：只用 message_user（默认 wait_for_user=true）；交付后停下等用户说重做或继续。
- 电商带货：严格按 ecommerce 检查点推进，禁止首轮直接建画布狂出视频。
- 每推进一阶段必须 set_stage（中文 label）；stage 用 cp1/cp2/cp3/cp4/s5/s7/s8/s9/t2i 等可识别码，不要只写 running。
- 生图与生视频一律只用 run_jimeng_novel（含纯文生图 / 图生图）；禁止调用或暗示 dreamina-canvas。
- 用户消息里若带「系统偏好」视频模型，建视频节点必须显式使用该 --model。
- 结果不明只查不重提（遵循 Skill 铁律）；同一查询已成功则不得重复再查。
- 工作区文件用 write_workspace_file / read_workspace_file 维护剧目录。

下面是启动时加载的 Skill 摘要；细节仍请用 read_skill 按阶段补读。`;
}

async function deepseekChat({ apiKey, messages }) {
  const resp = await fetch(DEEPSEEK_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      messages,
      tools: TOOL_DEFS,
      tool_choice: 'auto',
      temperature: 0.3,
    }),
  });
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!resp.ok) {
    throw new Error(`DeepSeek HTTP ${resp.status}: ${text.slice(0, 500)}`);
  }
  return json;
}

/**
 * 跑一轮 Agent（可能因 wait_user / credits / finish 提前结束）
 */
function summarizeToolArgs(name, argStr) {
  let args = {};
  try {
    args = typeof argStr === 'string' ? JSON.parse(argStr || '{}') : (argStr || {});
  } catch {
    return { parse_error: true, raw: String(argStr || '').slice(0, 200) };
  }
  if (name === 'run_jimeng_novel') {
    return { args: Array.isArray(args.args) ? args.args.slice(0, 12) : args.args };
  }
  if (name === 'read_skill' || name === 'list_skill_dir') {
    return { skill: args.skill, path: args.path };
  }
  if (name === 'write_workspace_file' || name === 'read_workspace_file') {
    return { path: args.path, bytes: args.content != null ? String(args.content).length : undefined };
  }
  if (name === 'message_user') {
    return {
      wait_for_user: args.wait_for_user !== false,
      files: args.files,
      text_len: String(args.text || '').length,
    };
  }
  if (name === 'set_stage') return { stage: args.stage, label: args.label };
  if (name === 'finish') return { summary: String(args.summary || '').slice(0, 120) };
  return Object.fromEntries(Object.entries(args).slice(0, 8));
}

function logToolCall({ jobId, sessionId, round, name, argStr, result, ms }) {
  const ok = result?.ok !== false && !result?.error;
  const line = {
    ts: new Date().toISOString(),
    jobId: jobId || null,
    sessionId: sessionId || null,
    round,
    tool: name,
    args: summarizeToolArgs(name, argStr),
    ok,
    ms,
    err: result?.error || result?.stderr?.slice?.(-200) || null,
  };
  console.log(`[jimeng-agent:tool] ${JSON.stringify(line)}`);
}

/**
 * 跑一轮 Agent（可能因 wait_user / credits / finish 提前结束）
 */
export async function runAgentTurn({
  apiKey,
  mode,
  workspace,
  userText,
  history = [],
  onEvent = async () => {},
  jobId = null,
  sessionId = null,
}) {
  // 画布模式已下线：一律按 drama 启动
  const boot = bootstrapSkillContext('drama');
  // 仅使用聊天记录作上下文，不含工具流水
  const messages = [
    { role: 'system', content: systemPrompt('drama') + '\n\n' + boot },
    // 最近约 40 轮可见对话（80 条）
    ...history.slice(-80).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    })),
  ];

  if (userText) {
    messages.push({ role: 'user', content: userText });
  }

  const toolCtx = { workspace };
  let lastAssistantText = '';
  // 同一失败命令死磕熔断（本次事故：cast 非目录仍重试 download 70+ 次）
  let failStreak = { sig: '', n: 0 };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const data = await deepseekChat({ apiKey, messages });
    const choice = data?.choices?.[0]?.message;
    if (!choice) throw new Error('DeepSeek 无 message');

    messages.push(choice);

    const toolCalls = choice.tool_calls || [];
    if (!toolCalls.length) {
      const content = choice.content || '';
      lastAssistantText = content;
      if (content.trim()) {
        await onEvent({ type: 'message_user', payload: { text: content, wait_for_user: false } });
      }
      return {
        status: 'idle',
        messages,
        assistantText: content,
      };
    }

    for (const call of toolCalls) {
      const name = call.function?.name;
      const argStr = call.function?.arguments || '{}';
      const t0 = Date.now();
      let exec;
      try {
        exec = await executeTool(name, argStr, toolCtx);
      } catch (e) {
        exec = { result: { ok: false, error: String(e?.message || e) } };
      }
      logToolCall({
        jobId,
        sessionId,
        round,
        name,
        argStr,
        result: exec.result,
        ms: Date.now() - t0,
      });

      const failed = exec.result && (exec.result.ok === false || exec.result.error);
      if (failed) {
        const errBit = String(exec.result.error || exec.result.stderr || '').slice(0, 240);
        const sig = `${name}|${argStr}|${errBit}`;
        if (sig === failStreak.sig) failStreak.n += 1;
        else failStreak = { sig, n: 1 };
        if (failStreak.n >= 3) {
          const stopText =
            `处理中断：同一命令连续失败 ${failStreak.n} 次，已停止死磕重试。\n` +
            `最近错误：${errBit || '未知'}\n` +
            `请换写法（如下载用 --out cast/角色名.png，并保证 cast 是文件夹），或说明如何继续。`;
          exec.result = {
            ...exec.result,
            ok: false,
            error: stopText,
            fail_streak: failStreak.n,
            hint: '禁止再执行同一条失败命令；有成品图则 message_user 带 files 发出。',
          };
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(exec.result).slice(0, 20_000),
          });
          await onEvent({
            type: 'message_user',
            payload: { text: stopText, wait_for_user: true },
          });
          return {
            status: 'waiting_user',
            messages,
            assistantText: stopText,
          };
        }
      } else {
        failStreak = { sig: '', n: 0 };
      }

      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: JSON.stringify(exec.result).slice(0, 20_000),
      });

      const control = exec.control;
      if (!control) continue;

      await onEvent(control);

      if (control.type === 'message_user' && control.payload?.wait_for_user) {
        return {
          status: 'waiting_user',
          messages,
          assistantText: control.payload.text,
        };
      }
      if (control.type === 'finish') {
        return {
          status: 'completed',
          messages,
          finish: control.payload,
          assistantText: control.payload.summary,
        };
      }
      if (control.type === 'set_stage') {
        // 已 onEvent，继续循环
      }
    }
  }

  return {
    status: 'failed',
    messages,
    error: `超过最大轮次 ${MAX_ROUNDS}`,
    assistantText: lastAssistantText,
  };
}
