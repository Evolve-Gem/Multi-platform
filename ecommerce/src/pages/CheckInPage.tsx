import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { CalendarCheck, Coins, Sparkles, CheckCircle2, Loader2 } from 'lucide-react';
import AppLayout from '@/components/layouts/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import { POINTS_COST } from '@/types/types';
import { cn } from '@/lib/utils';

const CheckInPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();
  const [checkedIn, setCheckedIn]   = useState(false);
  const [loading, setLoading]       = useState(false);
  const [checking, setChecking]     = useState(true);
  const [streak, setStreak]         = useState(0);
  const [recentDates, setRecentDates] = useState<string[]>([]);

  useEffect(() => {
    if (!user) { navigate('/login', { state: { from: '/check-in' } }); return; }
    (async () => {
      setChecking(true);
      const today = new Date().toISOString().split('T')[0];
      // 检查今日签到状态
      const { data: todayRecord } = await supabase
        .from('check_in_records')
        .select('id')
        .eq('user_id', user.id)
        .eq('check_in_date', today)
        .maybeSingle();
      setCheckedIn(!!todayRecord);

      // 获取近7天签到记录
      const { data: recent } = await supabase
        .from('check_in_records')
        .select('check_in_date')
        .eq('user_id', user.id)
        .order('check_in_date', { ascending: false })
        .limit(30);

      const dates = (Array.isArray(recent) ? recent : []).map((r: { check_in_date: string }) => r.check_in_date);
      setRecentDates(dates);

      // 计算连签天数
      let s = 0;
      const d = new Date();
      for (let i = 0; i < 30; i++) {
        const ds = d.toISOString().split('T')[0];
        if (dates.includes(ds)) { s++; d.setDate(d.getDate() - 1); }
        else break;
      }
      setStreak(s);
      setChecking(false);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleCheckIn = async () => {
    if (!user) return;
    setLoading(true);
    const { data, error } = await supabase.functions.invoke('points-checkin', {
      body: { user_id: user.id },
    });
    setLoading(false);
    if (error) {
      const msg = await error?.context?.text?.().catch(() => '');
      toast.error(msg || '签到失败，请稍后重试');
      return;
    }
    const result = data as { success: boolean; already_checked_in?: boolean; points_earned?: number; balance_after?: number; error?: string };
    if (!result.success) { toast.error(result.error || '签到失败'); return; }
    if (result.already_checked_in) { toast.info('今日已签到'); setCheckedIn(true); return; }
    toast.success(`签到成功！获得 ${result.points_earned} 积分 🎉`);
    setCheckedIn(true);
    setStreak((s) => s + 1);
    const today = new Date().toISOString().split('T')[0];
    setRecentDates((prev) => [today, ...prev]);
    await refreshProfile();
  };

  // 渲染近7天
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return d.toISOString().split('T')[0];
  });

  return (
    <AppLayout>
      <div className="max-w-md mx-auto px-4 py-10 space-y-5">
        {/* 主签到卡片 */}
        <div className="bg-card border border-border rounded-2xl p-7 card-shadow text-center space-y-5">
          <div className="flex flex-col items-center gap-3">
            <div className={cn(
              'w-20 h-20 rounded-2xl flex items-center justify-center transition-all duration-300',
              checkedIn ? 'bg-green-100' : 'bg-primary/10'
            )}>
              {checkedIn
                ? <CheckCircle2 className="w-10 h-10 text-green-500" />
                : <CalendarCheck className="w-10 h-10 text-primary" />}
            </div>
            <div>
              <h1 className="text-lg font-bold text-foreground text-balance">
                {checkedIn ? '今日已签到' : '每日签到'}
              </h1>
              <p className="text-xs text-muted-foreground mt-1">
                {checkedIn ? `已连签 ${streak} 天` : `签到可获得 ${POINTS_COST.CHECK_IN} 积分`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCheckIn}
            disabled={loading || checking || checkedIn}
            className={cn(
              'w-full h-12 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all',
              loading || checking
                ? 'bg-muted text-muted-foreground cursor-not-allowed'
                : checkedIn
                  ? 'bg-green-100 text-green-600 cursor-not-allowed'
                  : 'btn-gradient text-white shadow-sm hover:shadow-md hover:-translate-y-0.5'
            )}
          >
            {loading || checking
              ? <><Loader2 className="w-4 h-4 animate-spin" />{checking ? '检查中…' : '签到中…'}</>
              : checkedIn
                ? <><CheckCircle2 className="w-4 h-4" />今日已签到</>
                : <><Sparkles className="w-4 h-4" />立即签到</>}
          </button>
        </div>

        {/* 近7天签到日历 */}
        <div className="bg-card border border-border rounded-2xl p-5 card-shadow">
          <h2 className="text-sm font-semibold text-foreground mb-4">近7天签到</h2>
          <div className="grid grid-cols-7 gap-2">
            {last7.map((date) => {
              const done = recentDates.includes(date);
              const isToday = date === new Date().toISOString().split('T')[0];
              const day = new Date(date + 'T00:00:00').getDate();
              return (
                <div key={date} className="flex flex-col items-center gap-1">
                  <div className={cn(
                    'w-9 h-9 rounded-xl flex items-center justify-center text-xs font-semibold transition-all',
                    done ? 'bg-primary text-white shadow-sm' : isToday ? 'border-2 border-primary text-primary' : 'bg-muted text-muted-foreground'
                  )}>
                    {done ? '✓' : day}
                  </div>
                  <span className="text-xs text-muted-foreground">{['日', '一', '二', '三', '四', '五', '六'][new Date(date + 'T00:00:00').getDay()]}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 积分概览 */}
        <div className="bg-card border border-border rounded-2xl p-5 card-shadow flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <Coins className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground">当前积分</p>
            <p className="text-xl font-bold text-foreground">{(profile?.points ?? 0).toLocaleString()}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/recharge')}
            className="shrink-0 text-xs px-3 py-1.5 rounded-lg border border-primary/30 text-primary hover:bg-primary/5 font-medium transition-colors"
          >
            去充值
          </button>
        </div>
      </div>
    </AppLayout>
  );
};

export default CheckInPage;
