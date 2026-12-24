import React from 'react';
import { Clock, MessageSquare, Hash, Gauge } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { ScriptSegment, ScriptTag, RhetoricTag } from '@/types/analysis';

interface ScriptTabProps {
  segments: ScriptSegment[];
  fullScript: string;
}

const tagColors: Record<ScriptTag, string> = {
  '钩子': 'bg-red-100 text-red-700',
  '卖点': 'bg-[#9CAF88]/15 text-[#5E7A4A]',
  '信任构建': 'bg-[#9CAF88]/12 text-[#5E7A4A]',
  'CTA': 'bg-amber-100 text-amber-700',
};

const rhetoricColors: Record<RhetoricTag, string> = {
  '对比': 'bg-purple-100 text-purple-700',
  '反问': 'bg-cyan-100 text-cyan-700',
  '数字': 'bg-[#9CAF88]/15 text-[#5E7A4A]',
  '紧迫感': 'bg-orange-100 text-orange-700',
};

const ScriptTab: React.FC<ScriptTabProps> = ({ segments, fullScript }) => {
  const totalWords = fullScript.length;
  const avgSpeed = segments.length > 0
    ? (segments.reduce((s, seg) => s + seg.wordsPerSecond, 0) / segments.length).toFixed(1)
    : '0';

  return (
    <div className="space-y-4">
      {/* 统计卡片 */}
      <div className="grid grid-cols-3 gap-3">
        <Card>
          <CardContent className="p-3 flex flex-col items-center">
            <Hash className="w-4 h-4 text-muted-foreground mb-1" />
            <p className="text-lg font-semibold text-foreground">{totalWords}</p>
            <p className="text-xs text-muted-foreground">总字数</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex flex-col items-center">
            <MessageSquare className="w-4 h-4 text-muted-foreground mb-1" />
            <p className="text-lg font-semibold text-foreground">{segments.length}</p>
            <p className="text-xs text-muted-foreground">分段数</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex flex-col items-center">
            <Gauge className="w-4 h-4 text-muted-foreground mb-1" />
            <p className="text-lg font-semibold text-foreground">{avgSpeed}</p>
            <p className="text-xs text-muted-foreground">字/秒</p>
          </CardContent>
        </Card>
      </div>

      {/* 完整文稿 */}
      <Card>
        <CardContent className="p-4">
          <h4 className="text-sm font-medium text-foreground mb-3">完整口播文稿</h4>
          <p className="text-sm text-foreground leading-relaxed text-pretty whitespace-pre-wrap bg-muted/50 rounded-lg p-3">
            {fullScript}
          </p>
        </CardContent>
      </Card>

      {/* 分段详情 */}
      <div className="space-y-3">
        <h4 className="text-sm font-medium text-foreground">分段详情</h4>
        {segments.map((seg) => (
          <Card key={seg.id}>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <span className="text-xs font-mono text-muted-foreground">{seg.timeRange}</span>
                <Badge variant="outline" className="text-xs">
                  {seg.wordsPerSecond} 字/秒
                </Badge>
              </div>
              <p className="text-sm text-foreground leading-relaxed text-pretty">{seg.text}</p>
              <div className="flex gap-1 flex-wrap">
                {seg.tags.map((tag) => (
                  <span key={tag} className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${tagColors[tag]}`}>
                    {tag}
                  </span>
                ))}
                {seg.rhetoricTags.map((rt) => (
                  <span key={rt} className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${rhetoricColors[rt]}`}>
                    {rt}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default ScriptTab;
