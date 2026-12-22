import React, { useState } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Sparkles, LogIn } from 'lucide-react';
import { startFeishuLogin, feishuAuthEnabled, feishuAppId } from '@/lib/feishuAuth';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

/**
 * 飞书登录页（只认人，无积分）
 * iframe 嵌入时走整页跳转，避免回调无法嵌在框内
 */
const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [signingIn, setSigningIn] = useState(false);

  const from = (location.state as { from?: string })?.from ?? '/free';
  const feishuStatus = params.get('feishu');
  const enabled = feishuAuthEnabled();

  React.useEffect(() => {
    if (user) navigate(from, { replace: true });
  }, [user, from, navigate]);

  const handleFeishuLogin = () => {
    try {
      setSigningIn(true);
      startFeishuLogin();
    } catch (e) {
      setSigningIn(false);
      toast.error(e instanceof Error ? e.message : '无法发起飞书登录');
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center shadow-sm mb-4">
            <Sparkles className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-xl font-semibold text-foreground">电商视频运营工具</h1>
          <p className="text-xs text-muted-foreground mt-1">飞书登录后开始使用</p>
        </div>

        <div className="bg-card border border-border rounded-2xl p-6 card-shadow space-y-4">
          {!enabled && (
            <p className="text-sm text-muted-foreground leading-relaxed">
              飞书鉴权目前关闭（成员范围未定）。可直接访问自由创作 / 历史记录；开放平台与成员名单就绪后，把{' '}
              <code className="text-xs">VITE_FEISHU_AUTH_ENABLED=true</code> 打开即可启用。
            </p>
          )}

          {enabled && (feishuStatus === 'error' || feishuStatus === 'denied') && (
            <p className="text-sm text-destructive">飞书登录未完成，请重新登录。</p>
          )}

          {enabled && !feishuAppId() && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              已开鉴权开关，但尚未配置 <code className="text-xs">VITE_FEISHU_APP_ID</code>
              。请勿在成员范围未定前去开放平台乱提申请。
            </p>
          )}

          <button
            type="button"
            disabled={signingIn || (enabled && !feishuAppId())}
            onClick={handleFeishuLogin}
            className={cn(
              'w-full h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all',
              'bg-primary text-primary-foreground shadow-sm hover:shadow-md disabled:opacity-50 disabled:cursor-not-allowed'
            )}
          >
            <LogIn className="w-4 h-4" />
            {signingIn ? '跳转中…' : '飞书登录'}
          </button>

          {!enabled && (
            <button
              type="button"
              onClick={() => navigate('/free')}
              className="w-full h-10 rounded-xl text-sm font-medium border border-border text-muted-foreground hover:bg-muted"
            >
              暂不登录，进入自由创作
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
