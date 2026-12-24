import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const HOME = process.env.HOME || '';
export const DRAMA_SKILL_ROOT = process.env.JIMENG_DRAMA_SKILL_DIR
  || resolve(HOME, '.agents/skills/jimeng-drama');
/** @deprecated 画布 CLI 已下线；保留路径常量仅防旧引用 */
export const CANVAS_SKILL_ROOT = process.env.JIMENG_CANVAS_SKILL_DIR
  || resolve(HOME, '.agents/skills/dreamina-canvas-cli');

export function readSkillFile(relOrAbs, { root = DRAMA_SKILL_ROOT, maxBytes = 120_000 } = {}) {
  const full = relOrAbs.startsWith('/')
    ? relOrAbs
    : resolve(root, relOrAbs.replace(/^\.\//, ''));
  // 只允许读 drama Skill 根目录内文件，防止任意读盘
  const base = resolve(DRAMA_SKILL_ROOT);
  if (!(full === base || full.startsWith(base + '/'))) {
    throw new Error(`不允许读取 Skill 目录外的文件: ${full}`);
  }
  if (!existsSync(full)) throw new Error(`文件不存在: ${full}`);
  const st = statSync(full);
  if (!st.isFile()) throw new Error(`不是文件: ${full}`);
  if (st.size > maxBytes) {
    return readFileSync(full, 'utf8').slice(0, maxBytes) + `\n\n…(截断，原文件 ${st.size} bytes)`;
  }
  return readFileSync(full, 'utf8');
}

export function listSkillDir(rel = '.', { root = DRAMA_SKILL_ROOT } = {}) {
  const full = resolve(root, rel.replace(/^\.\//, ''));
  if (!full.startsWith(resolve(root))) throw new Error('路径越界');
  if (!existsSync(full)) return [];
  return readdirSync(full).slice(0, 80);
}

/** Agent 启动时最小必读：jimeng-drama + 电商流程（不再加载 dreamina-canvas） */
export function bootstrapSkillContext(_mode = 'drama') {
  const chunks = [];
  try {
    chunks.push('## jimeng-drama/SKILL.md\n' + readSkillFile('SKILL.md', { root: DRAMA_SKILL_ROOT, maxBytes: 50_000 }));
  } catch (e) {
    chunks.push(`## jimeng-drama 读取失败: ${e.message}`);
  }
  try {
    chunks.push('## jimeng-drama/references/ecommerce.md\n' + readSkillFile('references/ecommerce.md', { root: DRAMA_SKILL_ROOT, maxBytes: 40_000 }));
  } catch (e) {
    chunks.push(`## ecommerce.md 读取失败: ${e.message}`);
  }
  return chunks.join('\n\n---\n\n');
}
