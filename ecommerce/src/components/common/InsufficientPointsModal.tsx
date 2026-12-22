import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Coins, X, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

interface InsufficientPointsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPoints: number;
  requiredPoints: number;
}

const InsufficientPointsModal: React.FC<InsufficientPointsModalProps> = ({
  isOpen,
  onClose,
  currentPoints,
  requiredPoints,
}) => {
  const navigate = useNavigate();
  const gap = requiredPoints - currentPoints;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div
        className="bg-card border border-border rounded-2xl w-full max-w-[calc(100%-2rem)] md:max-w-sm shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-destructive/10 flex items-center justify-center">
              <Coins className="w-4 h-4 text-destructive" />
            </div>
            <h3 className="text-base font-semibold text-foreground">积分不足</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 内容 */}
        <div className="px-5 py-5 space-y-4">
          <div className="rounded-xl bg-muted/50 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">当前积分</span>
              <span className="font-semibold text-foreground">{currentPoints.toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">所需积分</span>
              <span className="font-semibold text-destructive">{requiredPoints.toLocaleString()}</span>
            </div>
            <div className="border-t border-border pt-2 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">还需</span>
              <span className={cn('font-bold text-base', 'text-destructive')}>
                {gap.toLocaleString()} 积分
              </span>
            </div>
          </div>

          <p className="text-xs text-muted-foreground text-pretty">
            积分不足，无法执行此操作。请前往充值页面获取更多积分，或通过每日签到获得免费积分。
          </p>

          {/* 操作按钮 */}
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-10 rounded-xl border border-border text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-all"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => { onClose(); navigate('/check-in'); }}
              className="flex-1 h-10 rounded-xl border border-primary/30 text-sm font-semibold text-primary hover:bg-primary/5 transition-all flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />去签到
            </button>
            <button
              type="button"
              onClick={() => { onClose(); navigate('/recharge'); }}
              className="flex-1 h-10 rounded-xl btn-gradient text-white text-sm font-semibold flex items-center justify-center gap-1.5 shadow-sm hover:shadow-md transition-all"
            >
              <Coins className="w-3.5 h-3.5" />去充值
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default InsufficientPointsModal;
