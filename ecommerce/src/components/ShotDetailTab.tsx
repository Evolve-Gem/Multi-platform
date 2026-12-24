import React from 'react';
import { Copy, Clock, Camera, Move, Frame, Sun, Palette, Gauge } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import type { ShotInfo } from '@/types/analysis';

interface ShotDetailTabProps {
  shots: ShotInfo[];
}

const dimensionLabels: Record<string, { label: string; icon: React.ReactNode }> = {
  shotSize: { label: '景别', icon: <Camera className="w-3.5 h-3.5" /> },
  cameraMove: { label: '运镜', icon: <Move className="w-3.5 h-3.5" /> },
  composition: { label: '构图', icon: <Frame className="w-3.5 h-3.5" /> },
  lighting: { label: '光线', icon: <Sun className="w-3.5 h-3.5" /> },
  colorStyle: { label: '色彩', icon: <Palette className="w-3.5 h-3.5" /> },
  rhythm: { label: '节奏', icon: <Gauge className="w-3.5 h-3.5" /> },
};

const ShotDetailTab: React.FC<ShotDetailTabProps> = ({ shots }) => {
  const copyPrompt = (prompt: string) => {
    navigator.clipboard.writeText(prompt).then(() => {
      toast.success('提示词已复制');
    }).catch(() => {
      toast.error('复制失败');
    });
  };

  return (
    <div className="space-y-4">
      {shots.map((shot) => (
        <Card key={shot.id} className="overflow-hidden">
          <CardContent className="p-4 space-y-3">
            {/* 顶部：时间 + 口播 */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                <Badge variant="outline" className="text-xs font-mono">
                  {shot.timeRange}
                </Badge>
              </div>
              {shot.scriptText && (
                <p className="text-sm text-foreground flex-1 text-right text-pretty">
                  {shot.scriptText}
                </p>
              )}
            </div>

            {/* 六维度分析 */}
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
              {Object.entries(dimensionLabels).map(([key, { label, icon }]) => {
                const value = shot[key as keyof ShotInfo] as string;
                return (
                  <div
                    key={key}
                    className="bg-muted rounded-lg px-2 py-1.5 text-center"
                  >
                    <div className="flex items-center justify-center gap-1 text-muted-foreground mb-0.5">
                      {icon}
                      <span className="text-[10px]">{label}</span>
                    </div>
                    <p className="text-xs font-medium text-foreground">{value}</p>
                  </div>
                );
              })}
            </div>

            {/* AI 提示词 */}
            <div className="bg-muted/50 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">AI 视频生成提示词</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 text-xs px-2"
                  onClick={() => copyPrompt(shot.prompt)}
                >
                  <Copy className="w-3 h-3" />
                  复制
                </Button>
              </div>
              <p className="text-xs text-foreground leading-relaxed text-pretty">
                {shot.prompt}
              </p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
};

export default ShotDetailTab;
