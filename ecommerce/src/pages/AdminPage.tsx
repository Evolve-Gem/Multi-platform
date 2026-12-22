import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Users, Activity, Shield, Ban, ChevronLeft,
  Search, RefreshCw, User, Edit2, Check, X,
  Coins, TrendingDown, TrendingUp, CalendarDays, Crown,
  ArrowUpCircle, ArrowDownCircle, FileText, BarChart2, Download,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import { Input } from '@/components/ui/input';
import AppLayout from '@/components/layouts/AppLayout';
import type { Profile, PointTransaction } from '@/types/types';
import { POINT_TX_LABELS } from '@/types/types';
import type { ProductTemplate } from '@/types';
import { cn } from '@/lib/utils';

// ── 统计卡片 ──────────────────────────────────────────────────────────────────
interface StatCardProps { label: string; value: number | string; icon: React.ReactNode; color?: string }
const StatCard: React.FC<StatCardProps> = ({ label, value, icon, color }) => (
  <div className="bg-card border border-border rounded-xl p-4 card-shadow text-center h-full">
    <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center mx-auto mb-2', color ?? 'bg-primary/10')}>
      {icon}
    </div>
    <p className="text-xl font-bold text-foreground">{value}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
  </div>
);

// ── 每行内联编辑 ──────────────────────────────────────────────────────────────
interface EditCellProps {
  value: string | number;
  onSave: (v: string) => Promise<void>;
  type?: 'text' | 'number';
}
const EditCell: React.FC<EditCellProps> = ({ value, onSave, type = 'text' }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(String(value));
  const [saving, setSaving]   = useState(false);
  const handleSave = async () => {
    setSaving(true);
    await onSave(draft);
    setSaving(false);
    setEditing(false);
  };
  if (!editing) return (
    <span className="flex items-center gap-1 group cursor-pointer" onClick={() => { setDraft(String(value)); setEditing(true); }}>
      {value}
      <Edit2 className="w-3 h-3 opacity-0 group-hover:opacity-60 transition-opacity" />
    </span>
  );
  return (
    <span className="flex items-center gap-1">
      <Input
        type={type}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="h-7 text-xs w-24 px-2 rounded"
        autoFocus
      />
      <button type="button" disabled={saving} onClick={handleSave}
        className="w-6 h-6 rounded bg-primary text-white flex items-center justify-center">
        <Check className="w-3 h-3" />
      </button>
      <button type="button" onClick={() => setEditing(false)}
        className="w-6 h-6 rounded border border-border text-muted-foreground flex items-center justify-center">
        <X className="w-3 h-3" />
      </button>
    </span>
  );
};

// ── AdminPage ─────────────────────────────────────────────────────────────────
type AdminTab = 'users' | 'transactions' | 'adjust' | 'audit' | 'stats' | 'products';

// 审计日志类型
interface AuditLog {
  id: string;
  operator_id: string;
  action: string;
  target_id: string | null;
  target_name: string | null;
  detail: Record<string, unknown>;
  created_at: string;
  operator?: { nickname?: string; phone?: string };
}

// 月度统计类型
interface UserVideoStat {
  user_id: string;
  nickname?: string;
  phone?: string;
  email?: string;
  total: number;
  avg_per_day: number;
}
interface MonthlyStats {
  year: number;
  month: number;
  days: number;
  total: number;
  avg_per_day: number;
  per_user: UserVideoStat[];
}

const AdminPage: React.FC = () => {
  const navigate = useNavigate();
  const { profile: myProfile, isSuperAdmin } = useAuth();

  const [tab, setTab]             = useState<AdminTab>('users');
  const [users, setUsers]         = useState<Profile[]>([]);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'user' | 'admin' | 'monitor' | 'super_admin'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'banned'>('all');

  // 统计
  const [stats, setStats] = useState({
    total: 0, todayNew: 0, totalConsumed: 0, todayConsumed: 0, totalPaidAmount: 0,
  });

  // 积分流水
  const [txLoading, setTxLoading]   = useState(false);
  const [txSearch, setTxSearch]     = useState('');
  const [transactions, setTransactions] = useState<(PointTransaction & { profile?: { nickname?: string; phone?: string } })[]>([]);

  // 积分调整
  const [adjustUserId, setAdjustUserId] = useState('');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjusting, setAdjusting]       = useState(false);

  // 审计日志
  const [auditLogs, setAuditLogs]       = useState<AuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // 产品型号模板
  const [products, setProducts] = useState<ProductTemplate[]>([]);
  const [productLoading, setProductLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // 月度数据统计
  const now = new Date();
  const [statsYear,  setStatsYear]  = useState(now.getFullYear());
  const [statsMonth, setStatsMonth] = useState(now.getMonth() + 1);
  const [monthlyStats, setMonthlyStats]   = useState<MonthlyStats | null>(null);
  const [statsLoading, setStatsLoading]   = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) { toast.error('获取用户列表失败'); setLoading(false); return; }
    const list = (data ?? []) as Profile[];
    setUsers(list);

    // 拉取管理员统计视图
    const { data: statsData } = await supabase.from('admin_stats').select('*').maybeSingle();
    if (statsData) {
      setStats({
        total:            Number(statsData.total_users ?? 0),
        todayNew:         Number(statsData.today_new_users ?? 0),
        totalConsumed:    Number(statsData.total_consumed ?? 0),
        todayConsumed:    Number(statsData.today_consumed ?? 0),
        totalPaidAmount:  Number(statsData.total_paid_amount ?? 0),
      });
    }
    setLoading(false);
  }, []);

  const fetchTransactions = useCallback(async () => {
    setTxLoading(true);
    const { data } = await supabase
      .from('point_transactions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    const rows = (Array.isArray(data) ? data : []) as PointTransaction[];
    // 批量拉取对应用户信息
    const userIds = [...new Set(rows.map((r) => r.user_id))];
    let profileMap: Record<string, { nickname?: string; phone?: string }> = {};
    if (userIds.length > 0) {
      const { data: profileData } = await supabase
        .from('profiles')
        .select('id, nickname, phone')
        .in('id', userIds);
      (Array.isArray(profileData) ? profileData : []).forEach((p: { id: string; nickname?: string; phone?: string }) => {
        profileMap[p.id] = { nickname: p.nickname ?? undefined, phone: p.phone ?? undefined };
      });
    }
    setTransactions(rows.map((r) => ({ ...r, profile: profileMap[r.user_id] })));
    setTxLoading(false);
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);
  useEffect(() => { if (tab === 'transactions') fetchTransactions(); }, [tab, fetchTransactions]);

  // 拉取审计日志
  const fetchAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    const { data, error } = await supabase
      .from('admin_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) { toast.error('获取审计日志失败'); setAuditLoading(false); return; }
    const rows = (Array.isArray(data) ? data : []) as AuditLog[];
    // 批量拉取操作人信息
    const opIds = [...new Set(rows.map((r) => r.operator_id))].filter(Boolean);
    let opMap: Record<string, { nickname?: string; phone?: string }> = {};
    if (opIds.length > 0) {
      const { data: opData } = await supabase.from('profiles').select('id, nickname, phone').in('id', opIds);
      (Array.isArray(opData) ? opData : []).forEach((p: { id: string; nickname?: string; phone?: string }) => {
        opMap[p.id] = { nickname: p.nickname, phone: p.phone };
      });
    }
    setAuditLogs(rows.map((r) => ({ ...r, operator: opMap[r.operator_id] })));
    setAuditLoading(false);
  }, []);

  // 拉取月度视频统计
  const fetchMonthlyStats = useCallback(async (year: number, month: number) => {
    setStatsLoading(true);
    const { data, error } = await supabase.rpc('get_monthly_video_stats', { p_year: year, p_month: month });
    setStatsLoading(false);
    if (error) { toast.error('获取统计数据失败'); return; }
    const result = data as MonthlyStats & { error?: string };
    if (result.error) { toast.error(result.error); return; }
    setMonthlyStats(result);
  }, []);

  // 产品型号模板
  const fetchProducts = useCallback(async () => {
    setProductLoading(true);
    const { data, error } = await supabase
      .from('product_templates')
      .select('id, model_name, selling_points, image_url, image_storage_url, image_urls, external_id, is_active, updated_at')
      .order('model_name');
    setProductLoading(false);
    if (error) { toast.error('获取产品型号失败'); return; }
    setProducts((data ?? []) as ProductTemplate[]);
  }, []);

  const syncProducts = useCallback(async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke('sync-feishu-products', { body: {} });
      if (error) throw error;
      toast.success(`同步成功：新增 ${data.inserted ?? 0}，更新 ${data.updated ?? 0}`);
      await fetchProducts();
    } catch (e) {
      const msg = e instanceof Error ? e.message : '同步失败';
      toast.error(msg);
    } finally {
      setSyncing(false);
    }
  }, [fetchProducts]);

  useEffect(() => { if (tab === 'audit' && isSuperAdmin) fetchAuditLogs(); }, [tab, isSuperAdmin, fetchAuditLogs]);
  useEffect(() => { if (tab === 'stats') fetchMonthlyStats(statsYear, statsMonth); }, [tab, statsYear, statsMonth, fetchMonthlyStats]);
  useEffect(() => { if (tab === 'products' && isSuperAdmin) fetchProducts(); }, [tab, isSuperAdmin, fetchProducts]);

  // ── 操作函数 ────────────────────────────────────────────────────────────────
  const updateUser = async (id: string, patch: Partial<Profile>) => {
    const { error } = await supabase
      .from('profiles')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) { toast.error('操作失败'); return; }
    setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));
    toast.success('已更新');
  };

  // 判断当前用户是否可以操作目标用户
  const canOperate = (target: Profile): boolean => {
    // super_admin 可操作任何人，包括自己
    if (isSuperAdmin) return true;
    // 不能操作自己
    if (target.id === myProfile?.id) return false;
    // 普通 admin 不能操作 admin 或 super_admin
    return target.role !== 'admin' && target.role !== 'super_admin';
  };

  const toggleBan = (u: Profile) =>
    updateUser(u.id, { status: u.status === 'active' ? 'banned' : 'active' });

  // 角色切换逻辑
  // super_admin 可设置：user ↔ monitor ↔ admin（循环），但不能将别人设为 super_admin
  // admin 只能在 user ↔ monitor 间切换
  const cycleRole = (u: Profile) => {
    if (isSuperAdmin) {
      const next = u.role === 'user' ? 'monitor' : u.role === 'monitor' ? 'admin' : 'user';
      updateUser(u.id, { role: next });
    } else {
      // admin 只能 user ↔ monitor
      const next = u.role === 'user' ? 'monitor' : 'user';
      updateUser(u.id, { role: next });
    }
  };

  const roleNextLabel = (u: Profile): string => {
    if (isSuperAdmin) {
      return u.role === 'user' ? '设监控' : u.role === 'monitor' ? '设管理员' : '降为用户';
    }
    return u.role === 'user' ? '设监控' : '降为用户';
  };

  const handleAdjust = async () => {
    if (!adjustUserId) { toast.error('请选择用户'); return; }
    const amount = parseInt(adjustAmount);
    if (!amount || isNaN(amount)) { toast.error('请输入有效的调整数量'); return; }
    if (!adjustReason.trim()) { toast.error('请填写调整原因'); return; }
    setAdjusting(true);
    const { data, error } = await supabase.rpc('admin_adjust_points', {
      p_user_id:     adjustUserId,
      p_amount:      amount,
      p_description: adjustReason.trim(),
    });
    setAdjusting(false);
    if (error) { toast.error(error.message); return; }
    const result = data as { success: boolean; error?: string; balance_after?: number };
    if (!result.success) { toast.error(result.error ?? '调整失败'); return; }
    toast.success(`调整成功，调整后余额：${result.balance_after?.toLocaleString()}`);
    setAdjustAmount('');
    setAdjustReason('');
    fetchUsers();
  };

  // ── CSV 导出工具 ─────────────────────────────────────────────────────────────
  const downloadCSV = (filename: string, headers: string[], rows: (string | number)[][]) => {
    const bom = '\uFEFF'; // 解决 Excel 中文乱码
    const lines = [headers, ...rows].map((r) =>
      r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')
    );
    const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportAuditLogs = () => {
    if (!auditLogs.length) { toast.error('暂无审计日志可导出'); return; }
    downloadCSV(`审计日志_${new Date().toLocaleDateString()}.csv`,
      ['时间', '操作人', '操作类型', '目标用户', '详情'],
      auditLogs.map((l) => [
        new Date(l.created_at).toLocaleString(),
        l.operator?.nickname || l.operator?.phone || l.operator_id.slice(0, 8),
        l.action,
        l.target_name || l.target_id || '-',
        JSON.stringify(l.detail),
      ])
    );
  };

  const exportMonthlyStats = () => {
    if (!monthlyStats) { toast.error('暂无统计数据可导出'); return; }
    const label = `${monthlyStats.year}年${monthlyStats.month}月`;
    downloadCSV(`视频统计_${label}.csv`,
      ['用户', '手机号', '邮箱', '生成总量', '日均生成量'],
      monthlyStats.per_user.map((u) => [
        u.nickname || (u.user_id ? u.user_id.slice(0, 8) : '已注销用户'),
        u.phone || '-',
        u.email || '-',
        u.total,
        u.avg_per_day,
      ])
    );
  };

  // ── 格式化审计操作名 ─────────────────────────────────────────────────────────
  const ACTION_LABELS: Record<string, string> = {
    adjust_points: '积分调整',
  };

  // ── 筛选 ────────────────────────────────────────────────────────────────────
  const filtered = users.filter((u) => {
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      u.nickname?.toLowerCase().includes(q) ||
      u.phone?.includes(q) ||
      u.email?.toLowerCase().includes(q);
    const matchRole   = roleFilter   === 'all' || u.role   === roleFilter;
    const matchStatus = statusFilter === 'all' || u.status === statusFilter;
    return matchSearch && matchRole && matchStatus;
  });

  const filteredTx = transactions.filter((t) => {
    const q = txSearch.toLowerCase();
    if (!q) return true;
    return (
      t.description.toLowerCase().includes(q) ||
      t.profile?.nickname?.toLowerCase().includes(q) ||
      t.profile?.phone?.includes(q)
    );
  });

  const TABS: { key: AdminTab; label: string }[] = [
    { key: 'users',        label: '用户管理' },
    ...(isSuperAdmin ? [{ key: 'adjust' as AdminTab, label: '积分调整' }] : []),
    { key: 'transactions', label: '积分流水' },
    ...(isSuperAdmin ? [{ key: 'audit'  as AdminTab, label: '审计日志' }] : []),
    { key: 'stats',        label: '数据统计' },
    ...(isSuperAdmin ? [{ key: 'products' as AdminTab, label: '产品同步' }] : []),
  ];

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto px-4 md:px-6 py-6">
        {/* 顶部 */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="w-8 h-8 rounded-lg border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-xl font-semibold text-foreground flex items-center gap-2">
                {isSuperAdmin
                  ? <Crown className="w-5 h-5 text-amber-500" />
                  : <Shield className="w-5 h-5 text-primary" />
                }
                {isSuperAdmin ? '超级管理员后台' : '管理员后台'}
              </h1>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                当前：{myProfile?.nickname || myProfile?.email}
                {isSuperAdmin && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 text-xs font-medium">
                    <Crown className="w-2.5 h-2.5" />超管
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchUsers}
            disabled={loading}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border h-8 px-3 rounded-lg hover:bg-muted transition-colors"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />刷新
          </button>
        </div>

        {/* 统计卡片 */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          <StatCard label="总用户数"   value={stats.total}                          icon={<Users         className="w-4 h-4 text-primary" />}           color="bg-primary/10" />
          <StatCard label="今日新增"   value={stats.todayNew}                       icon={<CalendarDays  className="w-4 h-4 text-[#9CAF88]" />}          color="bg-[#9CAF88]/10" />
          <StatCard label="今日消耗积分" value={stats.todayConsumed.toLocaleString()} icon={<TrendingDown  className="w-4 h-4 text-red-400" />}           color="bg-red-50" />
          <StatCard label="累计消耗积分" value={stats.totalConsumed.toLocaleString()} icon={<Activity      className="w-4 h-4 text-[#A49CAF]" />}          color="bg-[#A49CAF]/10" />
          <StatCard label="累计充值金额" value={`¥${(stats.totalPaidAmount / 100).toFixed(0)}`} icon={<Coins className="w-4 h-4 text-[#C4A4A4]" />} color="bg-[#C4A4A4]/10" />
        </div>

        {/* Tab 切换 */}
        <div className="flex gap-1 p-1 bg-muted rounded-xl mb-5 w-fit">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'px-4 py-2 rounded-lg text-xs font-semibold transition-all',
                tab === t.key ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ── 用户管理 ── */}
        {tab === 'users' && (
          <>
            <div className="bg-card border border-border rounded-xl p-4 mb-4 card-shadow">
              <div className="flex flex-col md:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    placeholder="搜索昵称、手机号或邮箱…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-8 text-xs pl-8 rounded-lg"
                  />
                </div>
                <div className="flex gap-2 shrink-0">
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
                    className="h-8 text-xs px-2 rounded-lg border border-border bg-background text-foreground"
                  >
                    <option value="all">全部角色</option>
                    <option value="user">普通用户</option>
                    <option value="monitor">监控者</option>
                    <option value="admin">管理员</option>
                    {isSuperAdmin && <option value="super_admin">超级管理员</option>}
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                    className="h-8 text-xs px-2 rounded-lg border border-border bg-background text-foreground"
                  >
                    <option value="all">全部状态</option>
                    <option value="active">正常</option>
                    <option value="banned">已封禁</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl card-shadow overflow-hidden min-w-0">
              <div className="overflow-x-auto w-full max-w-full">
                <table className="w-full min-w-max">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      {['用户', '手机/邮箱', '角色', '状态', '当前积分', '累计充值', '累计消耗', '今日/限额', '注册时间', '操作'].map((h) => (
                        <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={10} className="text-center py-12 text-xs text-muted-foreground">加载中…</td></tr>
                    ) : filtered.length === 0 ? (
                      <tr><td colSpan={10} className="text-center py-12 text-xs text-muted-foreground">暂无数据</td></tr>
                    ) : (
                      filtered.map((u) => {
                        const operable = canOperate(u);
                        const isSelf   = u.id === myProfile?.id;
                        return (
                          <tr key={u.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 overflow-hidden">
                                  {u.avatar ? <img src={u.avatar} alt="" className="w-full h-full object-cover" /> : <User className="w-3.5 h-3.5 text-primary" />}
                                </div>
                                {operable
                                  ? <EditCell value={u.nickname ?? '—'} onSave={async (v) => updateUser(u.id, { nickname: v })} />
                                  : <span className="text-sm">{u.nickname ?? '—'}</span>
                                }
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{u.phone ?? u.email ?? '—'}</td>
                            <td className="px-4 py-3">
                              <span className={cn(
                                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium',
                                u.role === 'super_admin' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400' :
                                u.role === 'admin'       ? 'bg-primary/10 text-primary' :
                                u.role === 'monitor'     ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                                'bg-muted text-muted-foreground'
                              )}>
                                {u.role === 'super_admin' && <Crown className="w-3 h-3" />}
                                {u.role === 'super_admin' ? '超级管理员' :
                                 u.role === 'admin'       ? '管理员' :
                                 u.role === 'monitor'     ? '监控者' : '用户'}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium', u.status === 'active' ? 'badge-success' : 'bg-destructive/10 text-destructive')}>
                                {u.status === 'active' ? '正常' : '已封禁'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold text-foreground whitespace-nowrap">
                              <span className="flex items-center gap-1"><Coins className="w-3 h-3 text-primary" />{u.points.toLocaleString()}</span>
                            </td>
                            <td className="px-4 py-3 text-xs text-green-600 whitespace-nowrap">+{u.total_recharged.toLocaleString()}</td>
                            <td className="px-4 py-3 text-xs text-red-500 whitespace-nowrap">-{u.total_consumed.toLocaleString()}</td>
                            <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                              <span>{u.used_today}</span><span className="mx-1">/</span>
                              {operable
                                ? <EditCell value={u.daily_limit} type="number" onSave={async (v) => updateUser(u.id, { daily_limit: Math.max(1, parseInt(v) || 10) })} />
                                : <span>{u.daily_limit}</span>
                              }
                            </td>
                            <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                              {new Date(u.created_at).toLocaleDateString('zh-CN')}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5">
                                {/* 封禁/解封 */}
                                <button
                                  type="button"
                                  onClick={() => toggleBan(u)}
                                  disabled={!operable}
                                  title={!operable
                                    ? (isSelf ? '不能操作自己' : '无权限操作此用户')
                                    : (u.status === 'active' ? '封禁用户' : '解封用户')}
                                  className={cn(
                                    'h-7 px-2.5 rounded-lg text-xs font-medium transition-all border',
                                    !operable
                                      ? 'opacity-30 cursor-not-allowed border-border text-muted-foreground'
                                      : u.status === 'active'
                                        ? 'border-destructive/40 text-destructive hover:bg-destructive hover:text-white'
                                        : 'border-[#9CAF88]/50 text-[#9CAF88] hover:bg-[#9CAF88] hover:text-white'
                                  )}
                                >
                                  <Ban className="w-3 h-3 inline mr-1" />{u.status === 'active' ? '封禁' : '解封'}
                                </button>
                                {/* 角色切换 */}
                                <button
                                  type="button"
                                  onClick={() => cycleRole(u)}
                                  disabled={!operable}
                                  title={!operable
                                    ? (isSelf ? '不能操作自己' : '无权限操作此用户')
                                    : roleNextLabel(u)}
                                  className={cn(
                                    'h-7 px-2.5 rounded-lg text-xs font-medium transition-all border',
                                    !operable
                                      ? 'opacity-30 cursor-not-allowed border-border text-muted-foreground'
                                      : 'border-primary/40 text-primary hover:bg-primary hover:text-white'
                                  )}
                                >
                                  <Shield className="w-3 h-3 inline mr-1" />{roleNextLabel(u)}
                                </button>
                                {/* 积分调整：仅 super_admin 可操作 */}
                                {isSuperAdmin && operable && (
                                  <button
                                    type="button"
                                    onClick={() => { setAdjustUserId(u.id); setTab('adjust'); }}
                                    className="h-7 px-2.5 rounded-lg text-xs font-medium border border-[#A49CAF]/40 text-[#A49CAF] hover:bg-[#A49CAF] hover:text-white transition-all"
                                  >
                                    <Coins className="w-3 h-3 inline mr-1" />积分
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {filtered.length > 0 && (
                <div className="px-4 py-2.5 border-t border-border bg-muted/20 text-xs text-muted-foreground">
                  共 {filtered.length} 条记录
                </div>
              )}
            </div>
          </>
        )}

        {/* ── 积分调整（仅 super_admin） ── */}
        {tab === 'adjust' && (
          isSuperAdmin ? (
          <div className="max-w-lg space-y-4">
            <div className="bg-card border border-border rounded-2xl p-6 card-shadow space-y-4">
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Coins className="w-4 h-4 text-primary" />积分调整
              </h2>

              {/* 选择用户 */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">选择用户</label>
                <select
                  value={adjustUserId}
                  onChange={(e) => setAdjustUserId(e.target.value)}
                  className="w-full h-9 text-xs px-3 rounded-lg border border-border bg-background text-foreground"
                >
                  <option value="">-- 请选择用户 --</option>
                  {users.filter((u) => canOperate(u)).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nickname || u.phone || u.email || u.id.slice(0, 8)} · 当前 {u.points} 积分
                    </option>
                  ))}
                </select>
              </div>

              {/* 调整数量 */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">调整数量（正数增加，负数减少）</label>
                <Input
                  type="number"
                  placeholder="例：100 或 -50"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="h-9 text-sm px-3 rounded-lg"
                />
              </div>

              {/* 调整原因 */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">调整原因</label>
                <Input
                  placeholder="请填写调整原因"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="h-9 text-sm px-3 rounded-lg"
                />
              </div>

              {/* 预览 */}
              {adjustUserId && adjustAmount && (
                <div className="rounded-xl bg-muted/40 px-4 py-3 text-xs text-muted-foreground space-y-1">
                  {(() => {
                    const u = users.find((x) => x.id === adjustUserId);
                    const amt = parseInt(adjustAmount);
                    if (!u || isNaN(amt)) return null;
                    return (
                      <>
                        <p>用户：<span className="text-foreground font-medium">{u.nickname || u.phone || u.id.slice(0, 8)}</span></p>
                        <p>当前积分：<span className="text-foreground font-medium">{u.points}</span></p>
                        <p>变动：<span className={cn('font-semibold', amt > 0 ? 'text-green-600' : 'text-red-500')}>{amt > 0 ? `+${amt}` : amt}</span></p>
                        <p>调整后：<span className="text-foreground font-semibold">{u.points + amt}</span></p>
                      </>
                    );
                  })()}
                </div>
              )}

              <button
                type="button"
                onClick={handleAdjust}
                disabled={adjusting}
                className={cn(
                  'w-full h-10 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all',
                  adjusting ? 'bg-muted text-muted-foreground cursor-not-allowed' : 'btn-gradient text-white shadow-sm hover:shadow-md'
                )}
              >
                {adjusting ? '处理中…' : '确认调整'}
              </button>
            </div>
          </div>
          ) : (
            <div className="max-w-lg">
              <div className="bg-card border border-border rounded-2xl p-10 card-shadow flex flex-col items-center gap-3 text-center">
                <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Shield className="w-6 h-6 text-destructive" />
                </div>
                <p className="text-sm font-semibold text-foreground">权限不足</p>
                <p className="text-xs text-muted-foreground">仅超级管理员可以进行积分调整操作</p>
              </div>
            </div>
          )
        )}

        {/* ── 审计日志（仅 super_admin） ── */}
        {tab === 'audit' && (
          isSuperAdmin ? (
            <>
              <div className="mb-4 flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />仅记录超级管理员的敏感操作
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={fetchAuditLogs}
                    className="h-8 px-3 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                    <RefreshCw className={cn('w-3.5 h-3.5', auditLoading && 'animate-spin')} />
                  </button>
                  <button type="button" onClick={exportAuditLogs}
                    className="h-8 px-3 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" />导出 CSV
                  </button>
                </div>
              </div>
              <div className="bg-card border border-border rounded-xl card-shadow overflow-hidden min-w-0">
                <div className="overflow-x-auto w-full max-w-full">
                  <table className="w-full min-w-max">
                    <thead>
                      <tr className="border-b border-border bg-muted/40">
                        {['时间', '操作人', '操作类型', '目标用户', '详情'].map((h) => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {auditLoading ? (
                        <tr><td colSpan={5} className="text-center py-10 text-xs text-muted-foreground">加载中…</td></tr>
                      ) : auditLogs.length === 0 ? (
                        <tr><td colSpan={5} className="text-center py-10 text-xs text-muted-foreground">暂无审计记录</td></tr>
                      ) : auditLogs.map((l) => (
                        <tr key={l.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {new Date(l.created_at).toLocaleString('zh-CN')}
                          </td>
                          <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">
                            {l.operator?.nickname || l.operator?.phone || l.operator_id.slice(0, 8)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                              {ACTION_LABELS[l.action] ?? l.action}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">
                            {l.target_name || l.target_id?.slice(0, 8) || '-'}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {l.action === 'adjust_points' && typeof l.detail === 'object' ? (
                              <span className={cn('font-semibold', (l.detail.amount as number) > 0 ? 'text-green-600' : 'text-red-500')}>
                                {(l.detail.amount as number) > 0 ? `+${l.detail.amount}` : String(l.detail.amount)}
                                <span className="text-muted-foreground font-normal ml-1">→ 余额 {String(l.detail.balance_after)}</span>
                              </span>
                            ) : (
                              <span className="max-w-xs truncate block">{JSON.stringify(l.detail)}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {auditLogs.length > 0 && (
                  <div className="px-4 py-2.5 border-t border-border bg-muted/20 text-xs text-muted-foreground">
                    共 {auditLogs.length} 条记录
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="max-w-lg">
              <div className="bg-card border border-border rounded-2xl p-10 card-shadow flex flex-col items-center gap-3 text-center">
                <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Shield className="w-6 h-6 text-destructive" />
                </div>
                <p className="text-sm font-semibold text-foreground">权限不足</p>
                <p className="text-xs text-muted-foreground">仅超级管理员可查看审计日志</p>
              </div>
            </div>
          )
        )}

        {/* ── 数据统计 ── */}
        {tab === 'stats' && (
          <>
            {/* 月份选择器 + 操作栏 */}
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted-foreground whitespace-nowrap">选择月份：</label>
                <select
                  value={statsYear}
                  onChange={(e) => setStatsYear(Number(e.target.value))}
                  className="h-8 text-xs px-2 rounded-lg border border-border bg-background text-foreground"
                >
                  {[now.getFullYear() - 1, now.getFullYear()].map((y) => (
                    <option key={y} value={y}>{y} 年</option>
                  ))}
                </select>
                <select
                  value={statsMonth}
                  onChange={(e) => setStatsMonth(Number(e.target.value))}
                  className="h-8 text-xs px-2 rounded-lg border border-border bg-background text-foreground"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>{m} 月</option>
                  ))}
                </select>
              </div>
              <button type="button" onClick={() => fetchMonthlyStats(statsYear, statsMonth)}
                className="h-8 px-3 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                <RefreshCw className={cn('w-3.5 h-3.5', statsLoading && 'animate-spin')} />
              </button>
              {isSuperAdmin && (
                <button type="button" onClick={exportMonthlyStats}
                  className="h-8 px-3 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5" />导出 CSV
                </button>
              )}
            </div>

            {statsLoading ? (
              <div className="text-center py-16 text-xs text-muted-foreground">加载中…</div>
            ) : !monthlyStats ? (
              <div className="text-center py-16 text-xs text-muted-foreground">暂无数据</div>
            ) : (
              <>
                {/* 汇总卡片 */}
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-6">
                  <div className="bg-card border border-border rounded-xl p-4 card-shadow text-center h-full">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center mx-auto mb-2 bg-primary/10">
                      <BarChart2 className="w-4 h-4 text-primary" />
                    </div>
                    <p className="text-xl font-bold text-foreground">{monthlyStats.total}</p>
                    <p className="text-xs text-muted-foreground">{monthlyStats.year}年{monthlyStats.month}月总生成量</p>
                  </div>
                  <div className="bg-card border border-border rounded-xl p-4 card-shadow text-center h-full">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center mx-auto mb-2 bg-[#9CAF88]/10">
                      <TrendingUp className="w-4 h-4 text-[#9CAF88]" />
                    </div>
                    <p className="text-xl font-bold text-foreground">{monthlyStats.avg_per_day}</p>
                    <p className="text-xs text-muted-foreground">全站日均生成（共 {monthlyStats.days} 天）</p>
                  </div>
                  <div className="bg-card border border-border rounded-xl p-4 card-shadow text-center h-full col-span-2 md:col-span-1">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center mx-auto mb-2 bg-[#A49CAF]/10">
                      <Users className="w-4 h-4 text-[#A49CAF]" />
                    </div>
                    <p className="text-xl font-bold text-foreground">{monthlyStats.per_user.length}</p>
                    <p className="text-xs text-muted-foreground">活跃用户数</p>
                  </div>
                </div>

                {/* 用户明细表 */}
                <div className="bg-card border border-border rounded-xl card-shadow overflow-hidden min-w-0">
                  <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                    <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-muted-foreground" />各用户生成明细
                    </p>
                  </div>
                  <div className="overflow-x-auto w-full max-w-full">
                    <table className="w-full min-w-max">
                      <thead>
                        <tr className="border-b border-border bg-muted/40">
                          {['排名', '用户', '手机号', '生成总量', '日均生成量'].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {monthlyStats.per_user.length === 0 ? (
                          <tr><td colSpan={5} className="text-center py-10 text-xs text-muted-foreground">本月暂无视频生成记录</td></tr>
                        ) : monthlyStats.per_user.map((u, idx) => (
                          <tr key={u.user_id ?? idx} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                            <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                              {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                            </td>
                            <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">
                              {u.nickname || (u.user_id ? u.user_id.slice(0, 8) : '已注销用户')}
                            </td>
                            <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{u.phone || '-'}</td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className="text-xs font-bold text-primary">{u.total}</span>
                              <span className="text-xs text-muted-foreground ml-1">条</span>
                            </td>
                            <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">{u.avg_per_day} 条/天</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {tab === 'products' && (
          <>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-foreground">飞书产品型号同步</h2>
                <p className="text-xs text-muted-foreground">从飞书多维表格拉取最新产品型号、图片与卖点</p>
              </div>
              <button
                type="button"
                onClick={syncProducts}
                disabled={syncing}
                className={cn(
                  'flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold transition-all',
                  syncing
                    ? 'bg-muted text-muted-foreground cursor-not-allowed'
                    : 'btn-gradient text-white shadow-sm hover:shadow-md'
                )}
              >
                <RefreshCw className={cn('w-3.5 h-3.5', syncing && 'animate-spin')} />
                {syncing ? '同步中…' : '立即同步'}
              </button>
            </div>

            <div className="bg-card border border-border rounded-xl card-shadow overflow-hidden min-w-0">
              <div className="overflow-x-auto w-full max-w-full">
                <table className="w-full min-w-max">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      {['机型名称', '卖点', '图片', '更新时间', '状态'].map((h) => (
                        <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {productLoading ? (
                      <tr><td colSpan={5} className="text-center py-12 text-xs text-muted-foreground">加载中…</td></tr>
                    ) : products.length === 0 ? (
                      <tr><td colSpan={5} className="text-center py-12 text-xs text-muted-foreground">暂无数据，点击右上角同步</td></tr>
                    ) : (
                      products.map((p) => (
                        <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                          <td className="px-4 py-3 text-sm text-foreground whitespace-nowrap">{p.model_name}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground max-w-xs truncate">{p.selling_points || '—'}</td>
                          <td className="px-4 py-3">
                            {p.image_storage_url ? (
                              <div className="relative">
                                <img src={p.image_storage_url} alt={p.model_name} className="w-12 h-12 object-cover rounded-lg border border-border" />
                                {(p.image_urls?.length || 0) > 1 && (
                                  <span className="absolute -bottom-1 -right-1 inline-flex items-center justify-center w-4 h-4 text-[10px] font-medium bg-primary text-primary-foreground rounded-full">
                                    {p.image_urls.length}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{new Date(p.updated_at).toLocaleString('zh-CN')}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">已启用</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === 'transactions' && (
          <>
            <div className="mb-4 flex gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder="搜索用户昵称/手机号/描述…"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  className="h-8 text-xs pl-8 rounded-lg"
                />
              </div>
              <button type="button" onClick={fetchTransactions} className="h-8 px-3 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                <RefreshCw className={cn('w-3.5 h-3.5', txLoading && 'animate-spin')} />
              </button>
            </div>

            <div className="bg-card border border-border rounded-xl card-shadow overflow-hidden min-w-0">
              <div className="overflow-x-auto w-full max-w-full">
                <table className="w-full min-w-max">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      {['用户', '类型', '变动', '余额', '描述', '时间'].map((h) => (
                        <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {txLoading ? (
                      <tr><td colSpan={6} className="text-center py-10 text-xs text-muted-foreground">加载中…</td></tr>
                    ) : filteredTx.length === 0 ? (
                      <tr><td colSpan={6} className="text-center py-10 text-xs text-muted-foreground">暂无数据</td></tr>
                    ) : filteredTx.map((t) => (
                      <tr key={t.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                        <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">{t.profile?.nickname || t.profile?.phone || t.user_id.slice(0, 8)}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{POINT_TX_LABELS[t.type]}</span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={cn('flex items-center gap-1 text-xs font-semibold', t.amount > 0 ? 'text-green-600' : 'text-red-500')}>
                            {t.amount > 0 ? <TrendingUp className="w-3 h-3" /> : <ArrowDownCircle className="w-3 h-3" />}
                            {t.amount > 0 ? `+${t.amount}` : t.amount}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">
                          <span className="flex items-center gap-1"><ArrowUpCircle className="w-3 h-3 text-muted-foreground" />{t.balance_after.toLocaleString()}</span>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground max-w-xs truncate">{t.description}</td>
                        <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                          {new Date(t.created_at).toLocaleString('zh-CN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredTx.length > 0 && (
                <div className="px-4 py-2.5 border-t border-border bg-muted/20 text-xs text-muted-foreground">
                  共 {filteredTx.length} 条记录
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
};

export default AdminPage;
