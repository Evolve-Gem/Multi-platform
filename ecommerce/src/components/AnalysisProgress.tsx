import React from 'react';
import { Mic, Eye, Wand2, Check } from 'lucide-react';
import type { AnalysisStatus } from '@/types/analysis';

interface AnalysisProgressProps {
  status: AnalysisStatus;
}

const steps = [
  { id: 1, name: '提取音频 → 语音识别口播文稿', icon: <Mic className="w-4 h-4" /> },
  { id: 2, name: '视频视觉分析 → 六维度结构化拆解', icon: <Eye className="w-4 h-4" /> },
  { id: 3, name: '组装提示词 + 识别爆款模式', icon: <Wand2 className="w-4 h-4" /> },
];

const AnalysisProgress: React.FC<AnalysisProgressProps> = ({ status }) => {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        <span>分析进度</span>
        <span className="text-xs text-muted-foreground">({status.progress}%)</span>
      </div>

      {/* 步骤条 */}
      <div className="relative">
        {/* 连接线 */}
        <div className="absolute top-[18px] left-6 right-6 h-0.5 bg-muted">
          <div
            className="h-full bg-primary transition-all duration-500"
            style={{ width: `${((status.step - 1) / 2) * 100}%` }}
          />
        </div>

        <div className="flex justify-between relative z-10">
          {steps.map((s) => {
            const isActive = status.step >= s.id;
            const isCurrent = status.step === s.id && status.status === 'processing';
            const isDone = status.step > s.id || (status.step === s.id && status.status === 'completed');

            return (
              <div key={s.id} className="flex flex-col items-center gap-2 w-1/3">
                <div
                  className={`
                    w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold
                    transition-all duration-300 border-2
                    ${isDone
                      ? 'bg-primary border-primary text-primary-foreground'
                      : isActive
                        ? 'bg-primary border-primary text-primary-foreground'
                        : 'bg-background border-muted text-muted-foreground'
                    }
                  `}
                >
                  {isDone ? <Check className="w-4 h-4" /> : s.icon}
                </div>
                <div className="text-center">
                  <p
                    className={`
                      text-xs font-medium
                      ${isActive ? 'text-foreground' : 'text-muted-foreground'}
                    `}
                  >
                    步骤{s.id}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight px-1">
                    {s.name}
                  </p>
                </div>
                {isCurrent && (
                  <div className="w-full h-1 bg-muted rounded-full mt-1 overflow-hidden">
                    <div className="h-full bg-primary animate-[progress-pulse_1.5s_ease-in-out_infinite] rounded-full" style={{ width: '60%' }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default AnalysisProgress;
