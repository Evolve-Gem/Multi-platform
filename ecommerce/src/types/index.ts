export interface Option {
  label: string;
  value: string;
  icon?: React.ComponentType<{ className?: string }>;
  withCount?: boolean;
}

// 视频类型
export type VideoType = 'oral' | 'showcase';

// 视频状态
export type VideoStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'expired';

// 视频比例
export type AspectRatio = '9:16' | '1:1' | '16:9';

// 口播风格
export type OralStyle = 'hard_promo' | 'gentle_seed' | 'pro_review' | 'scene_exp';

// 展示风格
export type ShowcaseStyle = 'minimal_premium' | 'dynamic_cool' | 'warm_life' | 'tech_future';

// 特效风格
export type EffectStyle = 'fade' | 'zoom' | 'slide' | 'particle';

// 字幕位置
export type SubtitlePosition = 'bottom' | 'middle';

// 字幕样式预设
export type SubtitleStylePreset = 'style1' | 'style2' | 'style3';

// 口播稿模式
export type ScriptMode = 'custom' | 'ai';

// 场景类型
export type SceneCategory = 'natural' | 'urban' | 'indoor' | 'exotic' | 'lifestyle';

export const SCENE_CATEGORIES: Record<SceneCategory, { name: string; description: string }> = {
  natural: { name: '🌿 自然风光', description: '海边、沙滩、山景、雪景等自然场景' },
  urban: { name: '🏙️ 都市场景', description: '街道、天台、机场、门店等都市场景' },
  indoor: { name: '🏠 室内氛围', description: '客厅、茶室、书店等室内场景' },
  exotic: { name: '🏯 异域特色', description: '古风、摩洛哥、赛博朋克等特色场景' },
  lifestyle: { name: '☕ 生活方式', description: '咖啡厅、画廊、健身房等生活场景' },
};

// 字幕配置
export interface SubtitleConfig {
  enabled: boolean;
  style: SubtitleStylePreset;
  fontColor: string;
  position: SubtitlePosition;
}

// 口播带货配置
export interface OralConfig {
  scriptMode: ScriptMode;
  scriptContent: string;
  oralStyle: OralStyle;
  sceneCategory: string; // 场景分类
  sceneId?: string;      // 具体场景ID
  subtitle: SubtitleConfig;
}

// 产品展示配置
export interface ShowcaseConfig {
  displayStyle: ShowcaseStyle;
  effectStyle: EffectStyle;
  bgMusic: boolean;
}

// 视频生成表单数据
export interface VideoFormData {
  productName: string;
  productImages: string[];
  duration: number;
  videoType: VideoType;
  aspectRatio: AspectRatio;
  oralConfig: OralConfig;
  showcaseConfig: ShowcaseConfig;
}

// 视频记录（数据库）
export interface VideoRecord {
  id: string;
  user_id: string | null;
  product_name: string;
  product_images: string[];
  video_type: VideoType;
  duration: number;
  aspect_ratio: AspectRatio;
  status: VideoStatus;
  video_url: string | null;
  thumbnail_url: string | null;
  config: Record<string, unknown>;
  error_message: string | null;
  task_id: string | null;
  created_at: string;
  updated_at: string;
}

// 本地上传图片对象
export interface UploadedImage {
  id: string;
  file?: File;
  preview: string;
  storageUrl?: string;
  uploading: boolean;
  error?: string;
}

// 图片生成模式
export type ImageGenMode = 'text2img' | 'img2img';

// 图片生成状态
export type ImageStatus = 'pending' | 'processing' | 'completed' | 'failed';

// 图片尺寸
export type ImageSize = '1920x1920' | '2048x2048' | '2560x1440' | '1440x2560';

// 图片记录（数据库）
export interface ImageRecord {
  id: string;
  user_id: string | null;
  mode: ImageGenMode;
  prompt: string;
  ref_image_url: string | null;
  image_url: string | null;
  status: ImageStatus;
  points_cost: number;
  error_message: string | null;
  size: string;
  created_at: string;
  updated_at: string;
}

// 飞书同步产品模板
export interface ProductTemplate {
  id: string;
  model_name: string;
  image_url: string | null;
  image_storage_url: string | null;
  image_urls: string[];
  selling_points: string | null;
  external_id: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
