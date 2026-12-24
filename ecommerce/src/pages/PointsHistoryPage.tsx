import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpCircle, ArrowDownCircle, Coins, Filter } from 'lucide-react';
import AppLayout from '@/components/layouts/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import {
  type PointTransaction, type PointTxType,
  POINT_TX_LABELS,
} from '@/types/types';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;

const TYPE_OPTIONS: { value: 'all' | PointTxType; label: string }[] = [
  { value: 'all',          label: '全部' },
  { value: 'consume',      label: '消耗' },
  { value: 'recharge',     label: '充值' },
  { value: 'gift',         label: '赠送' },
  { value: 'check_in',     label: '签到' },
  { value: 'refund',       label: '退还' },
  { value: 'admin_adjust', label: '管理员调整' },
];

const PointsHistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [records, setRecords]     = useState<PointTransaction[]>([]);
  const [filter, setFilter]       = useState<'all' | PointTxType>('all');
  const [loading, setLoading]     = useState(false);
  const [hasMore, setHasMore]     = useState(true);
  const [cursor, setCursor]       = useState<string | null>(null);

  const load = useCallback(async (reset = false) => {
    if (!user) return;
    setLoading(true);
    let query = supabase
      .from('point_transactions')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (filter !== 'all') query = query.eq('type', filter);
    if (!reset && cursor) query = query.lt('created_at', cursor);

    const { data } = await query;
    const rows = Array.isArray(data) ? (data as PointTransaction[]) : [];
    setRecords(reset ? rows : (prev) => [...prev, ...rows]);
    setHasMore(rows.length === PAGE_SIZE);
    if (rows.length > 0) setCursor(rows[rows.length - 1].created_at);
    if (reset) setCursor(rows.length > 0 ? rows[rows.length - 1].created_at : null);
    setLoading(false);
  }, [user, filter, cursor]);

  useEffect(() => {
    if (!user) navigate('/login', { state: { from: '/points-history' } });
    else { setCursor(null); load(true); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, filter]);

  const typeIcon = (type: PointTxType, amount: number) => {
    if (amount > 0) return <ArrowUpCircle className="w-4 h-4 text-green-500" />;
    return <ArrowDownCircle className="w-4 h-4 text-red-400" />;
  };

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-5">
        {/* 积分概览 */}
        <div className="bg-card border border-border rounded-2xl p-5 card-shadow flex gap-4">
          <div className="flex-1 text-center">
            <p className="text-xs text-muted-foreground">当前积分</p>
            <p className="text-xl font-bold text-foreground">{(profile?.points ?? 0).toLocaleString()}</p>
          </div>
          <div className="w-px bg-border" />
          <div className="flex-1 text-center">
            <p className="text-xs text-muted-foreground">累计充值</p>
            <p className="text-xl font-bold text-green-600">+{(profile?.total_recharged ?? 0).toLocaleString()}</p>
          </div>
          <div className="w-px bg-border" />
          <div className="flex-1 text-center">
            <p className="text-xs text-muted-foreground">累计消耗</p>
            <p className="text-xl font-bold text-red-500">-{(profile?.total_consumed ?? 0).toLocaleString()}</p>
          </div>
        </div>

        {/* 筛选 */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <Filter className="w-4 h-4 text-muted-foreground shrink-0" />
          {TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setFilter(opt.value)}
              className={cn(
                'shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all',
                filter === opt.value
                  ? 'bg-primary text-white'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* 流水列表 */}
        <div className="bg-card border border-border rounded-2xl card-shadow divide-y divide-border/50">
          {records.length === 0 && !loading && (
            <div className="py-12 text-center">
              <Coins className="w-10 h-10 text-muted-foreground/30 mx-auto mb-2" />
              <p className="text-xs text-muted-foreground">暂无记录</p>
            </div>
          )}
          {records.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-5 py-3.5">
              {typeIcon(r.type, r.amount)}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-foreground truncate">{r.description}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {POINT_TX_LABELS[r.type]} · {new Date(r.created_at).toLocaleString('zh-CN')}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className={cn('text-sm font-semibold', r.amount > 0 ? 'text-green-600' : 'text-red-500')}>
                  {r.amount > 0 ? `+${r.amount}` : r.amount}
                </p>
                <p className="text-xs text-muted-foreground">余 {r.balance_after.toLocaleString()}</p>
              </div>
            </div>
          ))}
          {loading && (
            <div className="py-6 text-center text-xs text-muted-foreground">加载中…</div>
          )}
          {!loading && hasMore && records.length > 0 && (
            <div className="py-3 text-center">
              <button
                type="button"
                onClick={() => load(false)}
                className="text-xs text-primary hover:underline"
              >
                加载更多
              </button>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
};

export default PointsHistoryPage;
