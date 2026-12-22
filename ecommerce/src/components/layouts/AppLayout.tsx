import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { History, Menu, PenLine, LogIn, LogOut, User, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { useAuth } from '@/contexts/AuthContext';
import { feishuAuthEnabled, startFeishuLogin, isEmbedded } from '@/lib/feishuAuth';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface NavItem {
  path: string;
  label: string;
  icon: React.ReactNode;
}

/** 独立服务顶栏（即梦已随 2026-12-22 上线开放） */
const navItems: NavItem[] = [
  { path: '/free', label: '自由创作', icon: <PenLine className="w-4 h-4" /> },
  { path: '/history', label: '历史记录', icon: <History className="w-4 h-4" /> },
  { path: '/jimeng', label: '即梦', icon: <Sparkles className="w-4 h-4" /> },
];

interface AppLayoutProps {
  children: React.ReactNode;
}

const AppLayout: React.FC<AppLayoutProps> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, profile, signOut } = useAuth();
  const authOn = feishuAuthEnabled();
  // 工作台 iframe 嵌入：精简顶栏，去掉重复品牌与页脚
  const embedded = isEmbedded() || new URLSearchParams(location.search).get('embed') === '1';

  const isActive = (path: string) => location.pathname === path;

  const handleFeishuLogin = () => {
    try {
      startFeishuLogin();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '无法发起飞书登录');
      navigate('/login');
    }
  };

  const handleSignOut = async () => {
    await signOut();
    toast.success('已退出');
    if (authOn) navigate('/login', { replace: true });
  };

  const accountLabel = profile?.nickname || profile?.phone || '已登录';

  const tabSearch = embedded ? '?embed=1' : '';

  return (
    <div className={cn('flex flex-col bg-background text-foreground', embedded ? 'min-h-0 h-full' : 'min-h-screen')}>
      <header className="sticky top-0 z-40 w-full bg-card/95 backdrop-blur-sm border-b border-border">
        <div
          className={cn(
            'mx-auto flex items-center justify-between gap-4',
            embedded ? 'max-w-none px-4 h-12' : 'max-w-7xl px-6 md:px-10 lg:px-16 h-16'
          )}
        >
          {!embedded && (
            <Link to="/free" className="flex items-center gap-3 shrink-0">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-primary shadow-sm">
                <PenLine className="w-4 h-4 text-primary-foreground" />
              </div>
              <div className="hidden md:flex flex-col leading-tight">
                <span className="font-semibold text-base text-foreground tracking-tight">电商视频运营工具</span>
                <span className="text-xs text-muted-foreground">自由创作 · 历史记录</span>
              </div>
              <span className="font-semibold text-sm md:hidden text-foreground">电商视频</span>
            </Link>
          )}

          <nav className={cn('hidden md:flex shrink-0 items-center gap-1 bg-muted rounded-xl p-1', embedded && 'ml-0')}>
            {navItems.map((item) => (
              <Link key={item.path} to={`${item.path}${tabSearch}`}>
                <button
                  type="button"
                  className={cn(
                    'flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200',
                    isActive(item.path)
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-card'
                  )}
                >
                  {item.icon}
                  {item.label}
                </button>
              </Link>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-2 shrink-0">
            {authOn && (
              user ? (
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-muted-foreground">
                    <User className="w-3.5 h-3.5 text-primary" />
                    <span className="max-w-[100px] truncate text-foreground">{accountLabel}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-muted-foreground hover:bg-muted"
                  >
                    <LogOut className="w-3.5 h-3.5" />退出
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleFeishuLogin}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold shadow-sm"
                >
                  <LogIn className="w-3.5 h-3.5" />飞书登录
                </button>
              )
            )}
          </div>

          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden">
                <Menu className="w-5 h-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72 pt-14">
              <div className="flex flex-col gap-1">
                {navItems.map((item) => (
                  <Link key={item.path} to={`${item.path}${tabSearch}`} onClick={() => setMobileOpen(false)}>
                    <button
                      type="button"
                      className={cn(
                        'w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium min-h-12',
                        isActive(item.path)
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:bg-muted'
                      )}
                    >
                      {item.icon}
                      {item.label}
                    </button>
                  </Link>
                ))}
                {authOn && !user && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      handleFeishuLogin();
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold bg-primary text-primary-foreground min-h-12"
                  >
                    <LogIn className="w-4 h-4" />飞书登录
                  </button>
                )}
                {authOn && user && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      void handleSignOut();
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-muted-foreground hover:bg-muted min-h-12"
                  >
                    <LogOut className="w-4 h-4" />退出
                  </button>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      <main className="flex-1 min-w-0 min-h-0 overflow-auto">{children}</main>

      {!embedded && (
        <footer className="border-t border-border bg-card py-6">
          <div className="max-w-7xl mx-auto px-6 md:px-10 flex flex-col md:flex-row items-center justify-between gap-3">
            <span className="font-semibold text-sm text-foreground">电商视频运营工具</span>
            <p className="text-xs text-muted-foreground">
              独立服务 · Seedance 驱动 · 与工作台后端隔离
            </p>
          </div>
        </footer>
      )}
    </div>
  );
};

export default AppLayout;
