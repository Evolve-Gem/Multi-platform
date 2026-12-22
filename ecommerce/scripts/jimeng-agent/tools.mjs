import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync, renameSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { readSkillFile, listSkillDir, DRAMA_SKILL_ROOT } from './skills.mjs';

const PATH_ENV = [
  `${process.env.HOME || ''}/.local/bin`,
  '/usr/local/bin',
  process.env.PATH || '',
].filter(Boolean).join(':');

/** compose 依赖 ffmpeg：优先环境变量，否则尝试 imageio-ffmpeg 自带二进制 */
export function ensureFfmpegEnv() {
  if (process.env.FFMPEG?.trim()) return process.env.FFMPEG.trim();
  try {
    const bin = execFileSync(
      'python3',
      ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],
      { encoding: 'utf8', timeout: 5000 },
    ).trim();
    if (bin && existsSync(bin)) {
      process.env.FFMPEG = bin;
      return bin;
    }
  } catch { /* ignore */ }
  return null;
}

/** 若子路径被 CLI 写成了文件（如 cast 变成 png），挪到 old/ 再建成目录 */
function ensureSubdir(workspace, name) {
  const p = join(workspace, name);
  if (existsSync(p) && !statSync(p).isDirectory()) {
    const oldDir = join(workspace, 'old');
    mkdirSync(oldDir, { recursive: true });
    let dest = join(oldDir, `${name}.bad`);
    let n = 1;
    while (existsSync(dest)) dest = join(oldDir, `${name}.bad.${n++}`);
    renameSync(p, dest);
    console.log(`[jimeng-agent] repaired ${name}: was file → ${dest}`);
  }
  mkdirSync(p, { recursive: true });
}

export function ensureWorkspace(dir) {
  mkdirSync(dir, { recursive: true });
  for (const sub of ['source', 'story', 'cast', 'shots', 'out', 'review', 'old']) {
    ensureSubdir(dir, sub);
  }
  return dir;
}

/**
 * 纠正危险 --out：禁止单独 --out cast/（CLI 会把 cast 目录挤成文件）。
 * download 时改为 --out cast/<节点名>.png
 */
export function normalizeJimengNovelArgs(rawArgs, workspace) {
  ensureWorkspace(workspace);
  const args = Array.isArray(rawArgs) ? [...rawArgs] : [];
  let key = null;
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === '--key') key = String(args[i + 1] || '');
  }
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] !== '--out') continue;
    const out = String(args[i + 1] || '').replace(/\\/g, '/');
    const bare = out.replace(/\/$/, '');
    if (bare === 'cast' || bare === 'out') {
      const leaf = key && key.includes('/') ? basename(key) : null;
      if (leaf) {
        args[i + 1] = `${bare}/${leaf}.png`.replace(/\.png\.png$/i, '.png');
      } else {
        args[i + 1] = `${bare}/`;
      }
      console.log(`[jimeng-agent] rewrite --out ${out} → ${args[i + 1]}`);
    }
  }
  return args;
}

function assertInWorkspace(workspace, filePath) {
  const full = resolve(workspace, filePath);
  if (!(full === workspace || full.startsWith(workspace + '/'))) {
    throw new Error(`只能读写本会话工作区: ${filePath}`);
  }
  return full;
}

export function runCli(bin, args, { cwd, timeoutMs = 8 * 60 * 1000 } = {}) {
  ensureFfmpegEnv();
  return new Promise((resolvePromise) => {
    const child = spawn(bin, args, {
      cwd,
      env: { ...process.env, PATH: PATH_ENV, NODE_OPTIONS: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolvePromise({ ok: false, code: -1, stdout, stderr, error: `timeout ${timeoutMs}ms` });
    }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolvePromise({ ok: false, code: -1, stdout, stderr, error: String(err) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({ ok: code === 0, code, stdout, stderr });
    });
  });
}

export const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'read_skill',
      description: '读取即梦短剧 Skill 文档（jimeng-drama）。按当前阶段按需读取，不要一次读完。',
      parameters: {
        type: 'object',
        properties: {
          skill: { type: 'string', enum: ['drama'], description: '仅 drama=短剧/电商/文生图' },
          path: { type: 'string', description: '相对 SKILL 根目录的路径，如 SKILL.md 或 references/ecommerce.md' },
        },
        required: ['skill', 'path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_skill_dir',
      description: '列出 Skill 目录下的文件名，便于找该读哪份文档',
      parameters: {
        type: 'object',
        properties: {
          skill: { type: 'string', enum: ['drama'] },
          path: { type: 'string', description: '相对目录，默认 .' },
        },
        required: ['skill'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_workspace_file',
      description: '写入本会话剧目录文件（README/story/cast/shots 等）',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_workspace_file',
      description: '读取本会话剧目录文件',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_jimeng_novel',
      description: '执行 jimeng-novel CLI（短剧/电商/文生图唯一 CLI）。在会话工作区 cwd 下运行。',
      parameters: {
        type: 'object',
        properties: {
          args: { type: 'array', items: { type: 'string' }, description: '参数数组，不要包含二进制名' },
          timeout_sec: { type: 'number' },
        },
        required: ['args'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_stage',
      description: '更新站内可见的当前 Skill 阶段进度',
      parameters: {
        type: 'object',
        properties: {
          stage: { type: 'string', description: '如 cp1_direction / cp2_script / cp3_assets / cp4_shoot / s9_compose / done' },
          label: { type: 'string', description: '给用户看的中文阶段名' },
        },
        required: ['stage', 'label'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'message_user',
      description:
        '向用户发送一条可见回复，并可附带工作区里的图/视频文件（会上传并显示在对话里）。选方向、确认剧本、同意消耗、资产图/分段视频/成片交付给人审，都用这个。本站：--out 落盘不等于已发给用户；审图/抽帧后必须把 cast/*.png 等路径放进 files 发出，wait_for_user 默认 true，交付后等用户再继续。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          files: {
            type: 'array',
            items: { type: 'string' },
            description: '工作区相对路径，如 cast/小夏.默认.png、out/E01/S01.mp4；Skill 要求发给用户的产物必须列在这里',
          },
          wait_for_user: {
            type: 'boolean',
            description: '是否暂停等用户下一条消息；交付审片/确认消耗时必须 true。默认 true',
          },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish',
      description: '本轮或整条流程告一段落',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          canvas_url: { type: 'string' },
          project_id: { type: 'string' },
        },
        required: ['summary'],
      },
    },
  },
];

/**
 * @returns {Promise<{ result: any, control?: { type: string, payload?: any } }>}
 */
export async function executeTool(name, rawArgs, ctx) {
  const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {});
  switch (name) {
    case 'read_skill': {
      // 画布 CLI/Skill 已下线，只读 jimeng-drama
      const text = readSkillFile(args.path || 'SKILL.md', { root: DRAMA_SKILL_ROOT });
      return { result: { ok: true, path: args.path, text } };
    }
    case 'list_skill_dir': {
      return { result: { ok: true, entries: listSkillDir(args.path || '.', { root: DRAMA_SKILL_ROOT }) } };
    }
    case 'write_workspace_file': {
      const full = assertInWorkspace(ctx.workspace, args.path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, args.content ?? '', 'utf8');
      return { result: { ok: true, path: args.path } };
    }
    case 'read_workspace_file': {
      const full = assertInWorkspace(ctx.workspace, args.path);
      if (!existsSync(full)) return { result: { ok: false, error: 'not found' } };
      return { result: { ok: true, path: args.path, content: readFileSync(full, 'utf8') } };
    }
    case 'run_jimeng_novel': {
      const cliArgs = normalizeJimengNovelArgs(args.args || [], ctx.workspace);
      const out = await runCli('jimeng-novel', cliArgs, {
        cwd: ctx.workspace,
        timeoutMs: Math.min(Math.max(Number(args.timeout_sec || 480) * 1000, 30_000), 15 * 60_000),
      });
      return {
        result: {
          ok: out.ok,
          code: out.code,
          stdout: (out.stdout || '').slice(-12_000),
          stderr: (out.stderr || '').slice(-6_000),
          error: out.error || null,
          args_used: cliArgs,
        },
      };
    }
    case 'run_dreamina_canvas':
      // 画布 CLI 已下线：拒绝调用，避免误导用户去授权 dreamina-canvas
      return {
        result: {
          ok: false,
          error: 'dreamina-canvas 已停用。请只用 run_jimeng_novel 完成文生图与短剧出片。',
        },
      };
    case 'set_stage':
      return {
        result: { ok: true },
        control: { type: 'set_stage', payload: { stage: args.stage, label: args.label } },
      };
    case 'message_user': {
      // 默认等用户：避免 Agent 说完方向还继续空转烧轮次
      const wait = args.wait_for_user === false ? false : true;
      const files = Array.isArray(args.files)
        ? args.files.map((f) => String(f || '').trim()).filter(Boolean)
        : [];
      return {
        result: { ok: true, wait_for_user: wait, files },
        control: {
          type: 'message_user',
          payload: { text: args.text, files, wait_for_user: wait },
        },
      };
    }
    case 'finish':
      return {
        result: { ok: true },
        control: {
          type: 'finish',
          payload: {
            summary: args.summary,
            canvas_url: args.canvas_url || null,
            project_id: args.project_id || null,
          },
        },
      };
    default:
      return { result: { ok: false, error: `unknown tool ${name}` } };
  }
}
