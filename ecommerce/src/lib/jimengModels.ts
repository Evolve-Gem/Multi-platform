/**
 * 即梦短剧/画布视频模型选项（展示对齐自由创作；id 为 jimeng-novel 侧常用 canonical）
 * 实扣积分以即梦 credit estimate 为准，下列 pricePerSec 仅作对照观感。
 */
export type JimengVideoModelId =
  | 'seedance2.0_vision'
  | 'seedance2.0_fast_vision'
  | 'Seedance_2.0_mini'
  | 'Seedance_2.5'
  | 'Seedance_2.5_draft';

export interface JimengVideoModelOption {
  id: JimengVideoModelId;
  name: string;
  tag: string;
  tagClass: string;
  desc: string;
  maxDuration: 15 | 30;
  pricePerSec: number;
}

export const JIMENG_VIDEO_MODEL_OPTIONS: JimengVideoModelOption[] = [
  {
    id: 'seedance2.0_vision',
    name: 'Seedance 2.0',
    tag: '标准版',
    tagClass: 'bg-primary/10 text-primary border-primary/20',
    desc: '画质与动态表现佳，适合高品质电商短剧成片',
    maxDuration: 15,
    pricePerSec: 0.99,
  },
  {
    id: 'seedance2.0_fast_vision',
    name: 'Seedance 2.0 Fast',
    tag: '极速版',
    tagClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
    desc: '生成更快，适合快速预览与迭代',
    maxDuration: 15,
    pricePerSec: 0.8,
  },
  {
    id: 'Seedance_2.0_mini',
    name: 'Seedance 2.0 Mini',
    tag: '轻量版',
    tagClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    desc: '轻量高性价比，适合试方向',
    maxDuration: 15,
    pricePerSec: 0.5,
  },
  {
    id: 'Seedance_2.5',
    name: 'Seedance 2.5',
    tag: '加长',
    tagClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20',
    desc: '能力更强；分段时长仍按模型 describe 上限',
    maxDuration: 15,
    pricePerSec: 1.51,
  },
  {
    id: 'Seedance_2.5_draft',
    name: 'Seedance 2.5 样片',
    tag: '样片',
    tagClass: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20',
    desc: '低成本样片预览，看中再转正片',
    maxDuration: 15,
    pricePerSec: 0.4,
  },
];

export const DEFAULT_JIMENG_VIDEO_MODEL: JimengVideoModelId = 'seedance2.0_vision';

export function isJimengVideoModelId(v: unknown): v is JimengVideoModelId {
  return typeof v === 'string' && JIMENG_VIDEO_MODEL_OPTIONS.some((m) => m.id === v);
}
