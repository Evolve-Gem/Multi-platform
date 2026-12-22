import React, { useState } from 'react';
import { FileJson, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import type { AnalysisResult as AnalysisResultType } from '@/types/analysis';
import ShotDetailTab from './ShotDetailTab';
import ScriptTab from './ScriptTab';

interface AnalysisResultProps {
  result: AnalysisResultType;
}

const AnalysisResultView: React.FC<AnalysisResultProps> = ({ result }) => {
  const [activeTab, setActiveTab] = useState('shots');

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `爆款分析_${result.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('JSON 导出成功');
  };

  const exportMarkdown = () => {
    const md = [
      `# 爆款分析报告`,
      ``,
      `**分析时间**: ${new Date(result.createdAt).toLocaleString()}`,
      `**AI 模型**: 千问 (Qwen-VL)`,
      `**目标平台**: ${result.platform}`,
      ``,
      `## 口播文稿`,
      ``,
      result.fullScript || '暂无文稿',
      ``,
      `## 分镜详情`,
      ``,
      ...result.shots.map((shot) => [
        `### ${shot.timeRange}`,
        `- **景别**: ${shot.shotSize}`,
        `- **运镜**: ${shot.cameraMove}`,
        `- **构图**: ${shot.composition}`,
        `- **光线**: ${shot.lighting}`,
        `- **色彩**: ${shot.colorStyle}`,
        `- **节奏**: ${shot.rhythm}`,
        `- **口播**: ${shot.scriptText}`,
        `- **AI 提示词**: ${shot.prompt}`,
        ``,
      ]).flat(),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `爆款分析_${result.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Markdown 导出成功');
  };

  return (
    <div className="space-y-4">
      {/* 导出按钮 */}
      <Card>
        <CardContent className="p-3 flex flex-col md:flex-row items-center justify-between gap-2">
          <div className="text-sm font-medium text-foreground">
            分析完成，共识别 {result.shots?.length ?? 0} 个分镜
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={exportJson}
            >
              <FileJson className="w-3.5 h-3.5" />
              导出 JSON
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={exportMarkdown}
            >
              <FileText className="w-3.5 h-3.5" />
              导出 Markdown
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 两个 Tab */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid grid-cols-2 w-full">
          <TabsTrigger value="shots" className="text-xs">分镜详情</TabsTrigger>
          <TabsTrigger value="script" className="text-xs">口播文稿</TabsTrigger>
        </TabsList>
        <TabsContent value="shots" className="mt-4">
          <ShotDetailTab shots={result.shots} />
        </TabsContent>
        <TabsContent value="script" className="mt-4">
          <ScriptTab segments={result.scriptSegments} fullScript={result.fullScript} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default AnalysisResultView;
