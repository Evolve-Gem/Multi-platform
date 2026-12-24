import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = resolve(here, '../..');
export const WORKSPACES_ROOT = join(APP_ROOT, 'jimeng-workspaces');

export const SKILL_DRAMA = join(homedir(), '.agents/skills/jimeng-drama');
export const SKILL_CANVAS = join(homedir(), '.agents/skills/dreamina-canvas-cli');

export const DRAMA_SKILL_MD = join(SKILL_DRAMA, 'SKILL.md');
export const CANVAS_SKILL_MD = join(SKILL_CANVAS, 'SKILL.md');
export const ECOMMERCE_MD = join(SKILL_DRAMA, 'references/ecommerce.md');
