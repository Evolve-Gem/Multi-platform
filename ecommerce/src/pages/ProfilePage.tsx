import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  User, LogOut, Shield, Phone, BarChart2, Calendar,
  Coins, ChevronRight, Pencil, Check, X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import { Input } from '@/components/ui/input';
import AppLayout from '@/components/layouts/AppLayout';
import { cn } from '@/lib/utils';

const ProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile, signOut, refreshProfile } = useAuth();

  const [editingNickname, setEditingNickname] = useState(false);
  const [nickname, setNickname]               = useState(profile?.nickname ?? '');
  const [saving, setSaving]                   = useState(false);

  const handleSaveNickname = async () => {
    if (!nickname.trim()) { toast.error('昵称不能为空'); return; }
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ nickname: nickname.trim(), updated_at: new Date().toISOString() })
      .eq('id', user!.id);
    setSaving(false);
    if (error) { toast.error('保存失败'); return; }
    await refreshProfile();
    setEditingNickname(false);
    toast.success('昵称已更新');
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const roleLabel = profile?.role === 'admin' ? '管理员' : '普通用户';
  const statusLabel = profile?.status === 'active' ? '正常' : '已封禁';
  const displayName = profile?.nickname || profile?.phone || profile?.email || '未设置';

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-4 md:px-6 py-6 md:py-8">
        <h1 className="text-xl font-semibold text-foreground mb-6">个人中心</h1>

        {/* 用户卡片 */}
        <div className="bg-card border border-border rounded-2xl p-6 card-shadow mb-4">
          <div className="flex items-center gap-4 mb-6">
            {/* 头像 */}
            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0 overflow-hidden">
              {profile?.avatar ? (
                <img src={profile.avatar} alt="头像" className="w-full h-full object-cover" />
              ) : (
                <User className="w-8 h-8 text-primary" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              {/* 昵称编辑 */}
              {editingNickname ? (
                <div className="flex items-center gap-2">
                  <Input
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    maxLength={20}
                    className="h-8 text-sm rounded-lg px-2 flex-1"
                    autoFocus
                  />
                  <button
                    type="button" onClick={handleSaveNickname} disabled={saving}
                    className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center shrink-0"
                  ><Check className="w-3.5 h-3.5" /></button>
                  <button
                    type="button" onClick={() => { setEditingNickname(false); setNickname(profile?.nickname ?? ''); }}
                    className="w-8 h-8 rounded-lg border border-border text-muted-foreground flex items-center justify-center shrink-0"
                  ><X className="w-3.5 h-3.5" /></button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-base font-semibold text-foreground truncate">{displayName}</span>
                  <button
                    type="button" onClick={() => { setNickname(profile?.nickname ?? ''); setEditingNickname(true); }}
                    className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
                  ><Pencil className="w-3.5 h-3.5" /></button>
                </div>
              )}
              <div className="flex items-center gap-2 mt-1.5">
                <span className={cn(
                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium',
                  profile?.role === 'admin'
                    ? 'bg-primary/10 text-primary'
                    : 'bg-muted text-muted-foreground'
                )}>
                  <Shield className="w-3 h-3" />{roleLabel}
                </span>
                <span className={cn(
                  'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium',
                  profile?.status === 'active'
                    ? 'badge-success'
                    : 'bg-destructive/10 text-destructive'
                )}>
                  {statusLabel}
                </span>
              </div>
            </div>
          </div>

          {/* 账号信息 */}
          <div className="space-y-3 border-t border-border pt-4">
            {profile?.phone && (
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground"><Phone className="w-4 h-4" />手机号</span>
                <span className="text-foreground font-medium">{profile.phone}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground"><Calendar className="w-4 h-4" />注册时间</span>
              <span className="text-foreground font-medium">
                {profile?.created_at ? new Date(profile.created_at).toLocaleDateString('zh-CN') : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* 积分统计 */}
        <div className="bg-card border border-border rounded-2xl p-6 card-shadow mb-4">
          <h2 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
            <Coins className="w-4 h-4 text-primary" />积分账户
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-muted/50 rounded-xl p-4 text-center">
              <p className="text-2xl font-bold text-primary">{profile?.points ?? 0}</p>
              <p className="text-xs text-muted-foreground mt-1">当前积分</p>
            </div>
            <div className="bg-muted/50 rounded-xl p-4 text-center">
              <BarChart2 className="w-5 h-5 text-muted-foreground mx-auto mb-1" />
              <p className="text-xs text-muted-foreground">今日生成</p>
              <p className="text-lg font-bold text-foreground">{profile?.used_today ?? 0} 次</p>
            </div>
          </div>
        </div>

        {/* 管理员入口 */}
        {profile?.role === 'admin' && (
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="w-full flex items-center justify-between bg-card border border-primary/30 rounded-xl p-4 mb-4 hover:bg-primary/5 transition-colors card-shadow"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Shield className="w-4 h-4" />进入管理员后台
            </span>
            <ChevronRight className="w-4 h-4 text-primary" />
          </button>
        )}

        {/* 退出登录 */}
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full h-10 rounded-xl text-sm font-semibold border border-border text-muted-foreground hover:text-destructive hover:border-destructive transition-all duration-200 flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" />退出登录
        </button>
      </div>
    </AppLayout>
  );
};

export default ProfilePage;
