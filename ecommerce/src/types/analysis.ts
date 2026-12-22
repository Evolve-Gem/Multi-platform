// AI 模型选项
export type AiModel = 'qwen';

// 目标平台选项
export type TargetPlatform = 'seedance' | 'kling' | 'jimeng' | 'runway';

// 景别
export type ShotSize = '特写' | '近景' | '中景' | '全景';

// 运镜方式
export type CameraMove = '固定' | '推' | '拉' | '摇' | '移' | '跟' | '升降';

// 构图方式
export type Composition =
  | '中心构图'
  | '三分法'
  | '对角线'
  | '对称构图'
  | '框架构图'
  | '留白';

// 光线类型
export type LightingType = '自然光' | '柔光' | '硬光' | '侧光' | '逆光' | '顶光' | '底光';

// 色彩风格
export type ColorStyle = '暖色调' | '冷色调' | '高饱和' | '低饱和' | '黑白' | '复古' | '电影感';

// 节奏描述
export type Rhythm = '极快' | '快' | '中速' | '慢' | '极慢';

// 文稿结构标签
export type ScriptTag = '钩子' | '卖点' | '信任构建' | 'CTA';

// 措辞技巧标签
export type RhetoricTag = '对比' | '反问' | '数字' | '紧迫感';

// 分镜信息
export interface ShotInfo {
  id: string;
  timeRange: string;        // 如 "0:00-0:03"
  startTime: number;        // 秒
  endTime: number;          // 秒
  shotSize: ShotSize;
  cameraMove: CameraMove;
  composition: Composition;
  lighting: LightingType;
  colorStyle: ColorStyle;
  rhythm: Rhythm;
  scriptText: string;       // 该分镜对应的口播文字
  prompt: string;           // AI 视频生成提示词
}

// 文稿片段
export interface ScriptSegment {
  id: string;
  timeRange: string;
  text: string;
  tags: ScriptTag[];
  rhetoricTags: RhetoricTag[];
  wordsPerSecond: number;
}

// 分析结果
export interface AnalysisResult {
  id: string;
  videoUrl: string;
  model: AiModel;
  platform: TargetPlatform;
  status: 'analyzing' | 'completed' | 'failed';
  shots: ShotInfo[];
  scriptSegments: ScriptSegment[];
  fullScript: string;
  errorMessage?: string;
  createdAt: string;
}

// 分析请求
export interface AnalyzeRequest {
  videoUrl: string;
  model: AiModel;
  platform: TargetPlatform;
  qwenApiKey?: string;
}

// 分析状态
export interface AnalysisStatus {
  step: 1 | 2 | 3;
  stepName: string;
  progress: number;         // 0-100
  status: 'pending' | 'processing' | 'completed' | 'failed';
}
