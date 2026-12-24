import React from 'react';
import { Label } from '@/components/ui/label';
import type { ShowcaseConfig, ShowcaseStyle } from '@/types/index';

interface ShowcaseConfigPanelProps {
  config: ShowcaseConfig;
  onChange: (config: ShowcaseConfig) => void;
}

const displayStyleOptions: { value: ShowcaseStyle; label: string; desc: string }[] = [
  { value: 'minimal_premium', label: '简约高级', desc: '清雅极简，突出品质感' },
  { value: 'dynamic_cool', label: '动感炫酷', desc: '活力四射，吸引年轻用户' },
  { value: 'warm_life', label: '温馨生活', desc: '温暖日常，贴近真实场景' },
  { value: 'tech_future', label: '科技未来', desc: '科技感十足，展现创新力' },
];

const ShowcaseConfigPanel: React.FC<ShowcaseConfigPanelProps> = ({ config, onChange }) => {
  const update = (partial: Partial<ShowcaseConfig>) => onChange({ ...config, ...partial });

  return (
    <div className="space-y-5">
      {/* 展示风格 */}
      <div className="space-y-2">
        <Label className="text-sm font-medium">展示风格</Label>
        <div className="grid grid-cols-2 gap-2">
          {displayStyleOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => update({ displayStyle: opt.value })}
              className={`p-3 rounded-lg border-2 text-left transition-colors ${
                config.displayStyle === opt.value
                  ? 'border-primary bg-accent'
                  : 'border-border bg-card hover:border-primary/50'
              }`}
            >
              <p className="text-sm font-medium text-foreground">{opt.label}</p>
              <p className="text-xs text-muted-foreground mt-0.5 leading-snug">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default ShowcaseConfigPanel;
