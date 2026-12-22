import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/db/supabase';
import {
  consumeOAuthState,
  consumeFeishuLoginFromEmbed,
  feishuRedirectUri,
} from '@/lib/feishuAuth';

/**
 * 飞书 OAuth 回调：校验 state → feishu-auth 换 session
 * 若从工作台 iframe 整页跳出登录，成功后回到工作台电商入口
 */
const FeishuCallback: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [message, setMessage] = useState('正在完成飞书登录…');

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const error = params.get('error');
      const code = params.get('code');
      const state = params.get('state');
      const fromEmbed = consumeFeishuLoginFromEmbed();

      if (error) {
        toast.error('飞书登录已取消或被拒绝');
        navigate('/login?feishu=denied', { replace: true });
        return;
      }
      if (!code) {
        toast.error('缺少授权码，请重新登录');
        navigate('/login?feishu=error', { replace: true });
        return;
      }
      if (!consumeOAuthState(state)) {
        toast.error('登录状态已失效，请重新点击飞书登录');
        navigate('/login?feishu=error', { replace: true });
        return;
      }

      try {
        const { data, error: fnError } = await supabase.functions.invoke('feishu-auth', {
          body: { code, redirect_uri: feishuRedirectUri() },
        });
        if (fnError) {
          const detail = await fnError.context?.text?.().catch(() => '') || fnError.message;
          throw new Error(detail || '飞书登录失败');
        }
        if (data?.error) throw new Error(String(data.error));
        if (!data?.access_token || !data?.refresh_token) {
          throw new Error('未返回有效会话');
        }

        const { error: sessionError } = await supabase.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });
        if (sessionError) throw sessionError;

        if (cancelled) return;
        toast.success(`欢迎，${data.user?.displayName || '已登录'}`);
        // 从工作台 iframe 整页登录回来：回到工作台电商页（iframe 会带上已登录 cookie/localStorage）
        if (fromEmbed) {
          window.location.replace(`${window.location.origin}/#/resources/ecommerce`);
          return;
        }
        navigate('/free?feishu=connected', { replace: true });
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : '飞书登录失败';
        setMessage(msg);
        toast.error(msg);
        navigate(`/login?feishu=error&message=${encodeURIComponent(msg.slice(0, 120))}`, {
          replace: true,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [navigate, params]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background text-foreground">
      <Loader2 className="w-8 h-8 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
};

export default FeishuCallback;
