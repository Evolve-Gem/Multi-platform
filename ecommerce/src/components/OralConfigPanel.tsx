import React, { useEffect } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { OralConfig } from '@/types/index';

// 场景分类
const SCENE_CATEGORIES = [
  { value: 'natural', label: '自然风光' },
  { value: 'urban', label: '都市场景' },
  { value: 'indoor', label: '室内氛围' },
  { value: 'exotic', label: '异域特色' },
  { value: 'lifestyle', label: '生活方式' },
];

// 场景ID映射
const SCENES_BY_CATEGORY: Record<string, { id: string; label: string }[]> = {
  natural: [
    { id: '夜晚海边沙滩', label: '夜晚海边沙滩' },
    { id: '云南洱海苍山', label: '云南洱海苍山' },
    { id: '秋日银杏大道', label: '秋日银杏大道' },
    { id: '海边日落', label: '海边日落' },
    { id: '雪景小木屋', label: '雪景小木屋' },
    { id: '星空露营', label: '星空露营' },
  ],
  urban: [
    { id: '夜晚户外街道', label: '夜晚户外街道' },
    { id: '城市天台日落', label: '城市天台日落' },
    { id: '霓虹街角', label: '霓虹街角' },
    { id: '机场候机厅', label: '机场候机厅' },
    { id: '工业风Loft工作室', label: '工业风Loft工作室' },
    { id: '手机门店', label: '手机门店' },
  ],
  indoor: [
    { id: '韩式INS风客厅', label: '韩式INS风客厅' },
    { id: '日式榻榻米茶室', label: '日式榻榻米茶室' },
    { id: '书店阅读角', label: '书店阅读角' },
    { id: '圣诞氛围客厅', label: '圣诞氛围客厅' },
    { id: '热带雨林复古小屋', label: '热带雨林复古小屋' },
  ],
  exotic: [
    { id: '古风庭院', label: '古风庭院' },
    { id: '摩洛哥风庭院', label: '摩洛哥风庭院' },
    { id: '热带植物园温室', label: '热带植物园温室' },
    { id: '复古唱片店', label: '复古唱片店' },
    { id: '赛博朋克霓虹巷', label: '赛博朋克霓虹巷' },
  ],
  lifestyle: [
    { id: '露台咖啡厅', label: '露台咖啡厅' },
    { id: '法式浪漫阳台', label: '法式浪漫阳台' },
    { id: '艺术画廊', label: '艺术画廊' },
    { id: '健身房运动风', label: '健身房运动风' },
  ],
};

interface OralConfigPanelProps {
  config: OralConfig;
  onChange: (config: OralConfig) => void;
  productName: string;
  onGenerateScript: () => void;
  generatingScript: boolean;
}

const OralConfigPanel: React.FC<OralConfigPanelProps> = ({ config, onChange }) => {
  const update = (partial: Partial<OralConfig>) => onChange({ ...config, ...partial });

  // 当 category 改变时，重置场景ID为该分类的第一个
  useEffect(() => {
    const scenes = SCENES_BY_CATEGORY[config.sceneCategory] || [];
    if (scenes.length > 0 && !scenes.find((s) => s.id === config.sceneId)) {
      update({ sceneId: scenes[0].id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.sceneCategory]);

  const handleCategoryChange = (category: string) => {
    update({ sceneCategory: category });
  };

  const handleSceneChange = (sceneId: string) => {
    update({ sceneId });
  };

  return (
    <div className="space-y-5">
      {/* 场景分类选择 */}
      <div className="space-y-3">
        <Label className="text-sm font-medium">场景分类</Label>
        <Select value={config.sceneCategory} onValueChange={handleCategoryChange}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="选择场景分类" />
          </SelectTrigger>
          <SelectContent>
            {SCENE_CATEGORIES.map((cat) => (
              <SelectItem key={cat.value} value={cat.value}>
                {cat.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 具体场景选择 */}
      <div className="space-y-3">
        <Label className="text-sm font-medium">具体场景</Label>
        <Select value={config.sceneId || ''} onValueChange={handleSceneChange}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="选择具体场景" />
          </SelectTrigger>
          <SelectContent>
            {(SCENES_BY_CATEGORY[config.sceneCategory] || []).map((scene) => (
              <SelectItem key={scene.id} value={scene.id}>
                {scene.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 口播稿内容 */}
      <div className="space-y-3">
        <Label className="text-sm font-medium">口播稿内容</Label>
        <div className="relative">
          <textarea
            value={config.scriptContent}
            onChange={(e) => update({ scriptContent: e.target.value })}
            maxLength={500}
            rows={5}
            placeholder="请输入口播稿内容，最多500字..."
            className="w-full px-3 py-2 text-sm rounded-md border border-input bg-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
          />
          <span className="absolute bottom-2 right-3 text-xs text-muted-foreground">
            {config.scriptContent.length}/500
          </span>
        </div>
      </div>
    </div>
  );
};

export default OralConfigPanel;

