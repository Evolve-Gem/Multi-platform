import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Coins, CheckCircle2, Clock, Loader2, QrCode, RefreshCw } from 'lucide-react';
import AppLayout from '@/components/layouts/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import { RECHARGE_PACKAGES, type RechargeOrder } from '@/types/types';
import { cn } from '@/lib/utils';

interface QRModalProps {
  order: RechargeOrder;
  onClose: () => void;
  onPaid: () => void;
}

const QRModal: React.FC<QRModalProps> = ({ order, onClose, onPaid }) => {
  const [polling, setPolling] = useState(true);

  useEffect(() => {
    if (!polling) return;
    const interval = setInterval(async () => {
      const { data } = await supabase
        .from('recharge_orders')
        .select('status')
        .eq('order_no', order.order_no)
        .maybeSingle();
      if (data?.status === 'paid') {
        setPolling(false);
        clearInterval(interval);
        onPaid();
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [polling, order.order_no, onPaid]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-sm shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-base font-semibold text-foreground">微信扫码支付</h3>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground text-lg leading-none">✕</button>
        </div>
        <div className="flex flex-col items-center gap-4">
          <div className="w-44 h-44 rounded-xl border-2 border-border bg-muted flex items-center justify-center">
            {order.wechat_pay_url ? (
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?data=${encodeURIComponent(order.wechat_pay_url)}&size=176x176`}
                alt="支付二维码"
                className="w-full h-full rounded-xl"
              />
            ) : (
              <QrCode className="w-12 h-12 text-muted-foreground" />
            )}
          </div>
          <div className="text-center space-y-1">
            <p className="text-xl font-bold text-foreground">¥{(order.amount / 100).toFixed(2)}</p>
            <p className="text-xs text-muted-foreground">{order.package_name} · {order.points.toLocaleString()} 积分</p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground animate-pulse">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            等待支付中…
          </div>
          <p className="text-xs text-muted-foreground text-center">请使用微信扫描上方二维码完成支付</p>
        </div>
      </div>
    </div>
  );
};

const RechargePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();
  const [selectedPkg, setSelectedPkg] = useState(RECHARGE_PACKAGES[2].id);
  const [loading, setLoading]         = useState(false);
  const [activeOrder, setActiveOrder] = useState<RechargeOrder | null>(null);
  const [orders, setOrders]           = useState<RechargeOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const loadOrders = useCallback(async () => {
    if (!user) return;
    setLoadingOrders(true);
    const { data } = await supabase
      .from('recharge_orders')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(10);
    setOrders(Array.isArray(data) ? data as RechargeOrder[] : []);
    setLoadingOrders(false);
  }, [user]);

  useEffect(() => {
    if (!user) navigate('/login', { state: { from: '/recharge' } });
    else loadOrders();
  }, [user, navigate, loadOrders]);

  const handlePay = async () => {
    if (!user) { navigate('/login'); return; }
    setLoading(true);
    const { data, error } = await supabase.functions.invoke('create-payment-order', {
      body: { user_id: user.id, package_id: selectedPkg },
    });
    setLoading(false);
    if (error) {
      const msg = await error?.context?.text?.().catch(() => '');
      toast.error(msg || '创建订单失败，请稍后重试');
      return;
    }
    const result = data as { success: boolean; error?: string; order_no?: string; qr_url?: string; amount?: number; points?: number; package_name?: string };
    if (!result.success) {
      toast.error(result.error || '创建订单失败');
      return;
    }
    // 获取完整订单
    const { data: orderData } = await supabase
      .from('recharge_orders')
      .select('*')
      .eq('order_no', result.order_no)
      .maybeSingle();
    if (orderData) setActiveOrder(orderData as RechargeOrder);
    loadOrders();
  };

  const handlePaid = async () => {
    setActiveOrder(null);
    await refreshProfile();
    await loadOrders();
    toast.success('支付成功！积分已到账 🎉');
  };

  const statusBadge = (status: string) => {
    const map: Record<string, { label: string; cls: string }> = {
      pending:  { label: '待支付', cls: 'bg-yellow-100 text-yellow-700' },
      paid:     { label: '已支付', cls: 'bg-green-100 text-green-700' },
      failed:   { label: '失败',   cls: 'bg-red-100   text-red-700'   },
      refunded: { label: '已退款', cls: 'bg-muted text-muted-foreground' },
    };
    const s = map[status] ?? { label: status, cls: 'bg-muted text-muted-foreground' };
    return <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium', s.cls)}>{s.label}</span>;
  };

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        {/* 当前积分 */}
        <div className="bg-card border border-border rounded-2xl p-5 card-shadow flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <Coins className="w-6 h-6 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground">当前积分</p>
            <p className="text-2xl font-bold text-foreground">{(profile?.points ?? 0).toLocaleString()}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/points-history')}
            className="text-xs text-primary hover:underline shrink-0"
          >
            查看明细
          </button>
        </div>

        {/* 套餐选择 */}
        <div className="bg-card border border-border rounded-2xl p-5 card-shadow">
          <h2 className="text-sm font-semibold text-foreground mb-4">选择充值套餐</h2>
          <div className="grid grid-cols-2 gap-3">
            {RECHARGE_PACKAGES.map((pkg) => (
              <button
                key={pkg.id}
                type="button"
                onClick={() => setSelectedPkg(pkg.id)}
                className={cn(
                  'relative rounded-xl border-2 p-4 text-left transition-all duration-200',
                  selectedPkg === pkg.id
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:border-primary/40 bg-background'
                )}
              >
                {pkg.tag && (
                  <span className="absolute -top-2 right-3 text-xs px-2 py-0.5 rounded-full bg-primary text-white font-medium">
                    {pkg.tag}
                  </span>
                )}
                <p className="text-sm font-semibold text-foreground">{pkg.name}</p>
                <p className="text-lg font-bold text-primary mt-1">{pkg.points.toLocaleString()} 积分</p>
                <p className="text-xs text-muted-foreground mt-0.5">¥{pkg.amount}</p>
                <p className="text-xs text-muted-foreground">
                  ≈ ¥{(pkg.amount / pkg.points * 1000).toFixed(2)}/千积分
                </p>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handlePay}
            disabled={loading}
            className={cn(
              'mt-5 w-full h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all',
              loading
                ? 'bg-muted text-muted-foreground cursor-not-allowed'
                : 'btn-gradient text-white shadow-sm hover:shadow-md'
            )}
          >
            {loading ? <><Loader2 className="w-4 h-4 animate-spin" />创建订单中…</> : '立即充值'}
          </button>
        </div>

        {/* 近期订单 */}
        <div className="bg-card border border-border rounded-2xl p-5 card-shadow">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-foreground">近期订单</h2>
            <button type="button" onClick={loadOrders} className="text-muted-foreground hover:text-foreground">
              <RefreshCw className={cn('w-4 h-4', loadingOrders && 'animate-spin')} />
            </button>
          </div>
          {orders.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">暂无充值记录</p>
          ) : (
            <div className="space-y-2">
              {orders.map((o) => (
                <div key={o.id} className="flex items-center gap-3 py-2.5 border-b border-border/50 last:border-0">
                  {o.status === 'paid'
                    ? <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
                    : <Clock className="w-4 h-4 text-muted-foreground shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-foreground">{o.package_name} · +{o.points.toLocaleString()} 积分</p>
                    <p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleString('zh-CN')}</p>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <span className="text-xs font-semibold text-foreground">¥{(o.amount / 100).toFixed(2)}</span>
                    {statusBadge(o.status)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 支付弹窗 */}
      {activeOrder && (
        <QRModal
          order={activeOrder}
          onClose={() => setActiveOrder(null)}
          onPaid={handlePaid}
        />
      )}
    </AppLayout>
  );
};

export default RechargePage;
