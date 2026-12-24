import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Eye,
  Download,
  Trash2,
  RefreshCw,
  History,
  Video,
  Image as ImageIcon,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  RotateCcw,
  Search,
  LayoutGrid,
  List,
  User,
  CalendarDays,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/db/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { VideoRecord, VideoStatus, ImageRecord } from '@/types/index';
import { cn, downloadFile } from '@/lib/utils';
import { useDebounce } from '@/hooks/use-debounce';

const statusConfig: Record<VideoStatus, { label: string; icon: React.ReactNode; variant: string }> = {
  pending: { label: '等待中', icon: <Clock className="w-3 h-3" />, variant: 'secondary' },
  processing: { label: '生成中', icon: <Loader2 className="w-3 h-3 animate-spin" />, variant: 'secondary' },
  completed: { label: '已完成', icon: <CheckCircle2 className="w-3 h-3" />, variant: 'default' },
  failed: { label: '失败', icon: <XCircle className="w-3 h-3" />, variant: 'destructive' },
  expired: { label: '已过期', icon: <AlertCircle className="w-3 h-3" />, variant: 'secondary' },
};

const videoTypeLabel: Record<string, string> = {
  oral: '口播带货',
  showcase: '产品展示',
};

/** 历史筛选项：折叠屏/模板入口已下线，仅保留现用渠道 */
type VideoSource = 'free_creation' | 'jimeng' | 'legacy';

function getVideoSource(config: Record<string, unknown>): VideoSource {
  if (config?.source === 'jimeng' || config?.jimeng) return 'jimeng';
  if (config?.source === 'free_creation' || config?.free) return 'free_creation';
  // 旧折叠屏/模板等记录归入 legacy，只在「全部」可见，不再单独筛
  return 'legacy';
}

const sourceConfig: Record<VideoSource, { label: string; className: string }> = {
  free_creation: {
    label: '自由创作',
    className: 'bg-[#A49CAF]/15 text-[#7A6E87] border-[#A49CAF]/30',
  },
  jimeng: {
    label: '即梦',
    className: 'bg-primary/10 text-primary border-primary/30',
  },
  legacy: {
    label: '其他',
    className: 'bg-muted text-muted-foreground border-border',
  },
};

type SourceFilter = 'all' | 'free_creation' | 'jimeng';
type ViewMode = 'card' | 'list';

const sourceFilterOptions: { value: SourceFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'free_creation', label: '自由创作' },
  { value: 'jimeng', label: '即梦' },
];

export type ExtendedVideoRecord = VideoRecord & {
  profiles?: { id: string; phone?: string | null; nickname?: string | null };
};

const HistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const { profile, isAdmin, isMonitor } = useAuth();
  const canViewAll = isAdmin || isMonitor;
  const [records, setRecords] = useState<ExtendedVideoRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [activeTab, setActiveTab] = useState<'video' | 'image'>('video');

  // 图片记录
  const [imageRecords, setImageRecords] = useState<ImageRecord[]>([]);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageDeletingId, setImageDeletingId] = useState<string | null>(null);

  const debouncedSearch = useDebounce(searchQuery, 300);

  useEffect(() => {
    setDayFilter('all');
  }, [monthFilter]);

  // 从记录中动态提取可用月份，降序排列
  const availableMonths = useMemo(() => {
    const monthSet = new Set<string>();
    records.forEach((r) => {
      const d = new Date(r.created_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthSet.add(key);
    });
    return Array.from(monthSet).sort((a, b) => b.localeCompare(a));
  }, [records]);

  const formatMonthLabel = (key: string) => {
    const [y, m] = key.split('-');
    return `${y}年${parseInt(m)}月`;
  };

  // 从记录中动态提取当前选中月份下的可用日期，降序排列
  const availableDays = useMemo(() => {
    if (monthFilter === 'all') return [];
    const daySet = new Set<string>();
    records.forEach((r) => {
      const d = new Date(r.created_at);
      const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (mKey === monthFilter) {
        daySet.add(String(d.getDate()).padStart(2, '0'));
      }
    });
    return Array.from(daySet).sort((a, b) => b.localeCompare(a));
  }, [records, monthFilter]);

  // 从记录中提取唯一用户列表（管理员专用）
  const availableUsers = useMemo(() => {
    const userMap = new Map<string, { id: string; phone: string; nickname: string }>();
    records.forEach((r) => {
      if (r.profiles?.id) {
        userMap.set(r.profiles.id, {
          id: r.profiles.id,
          phone: r.profiles.phone || '未知手机号',
          nickname: r.profiles.nickname || '未命名',
        });
      }
    });
    return Array.from(userMap.values());
  }, [records]);

  // 按人隔离：普通人只看自己的；admin/monitor 可看全部
  const fetchRecords = useCallback(async (silent = false) => {
    if (!profile?.id && !canViewAll) {
      setRecords([]);
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    let query = supabase
      .from('video_records')
      .select('*, profiles:user_id (id, phone, nickname)')
      .order('created_at', { ascending: false })
      .limit(500);

    if (!canViewAll) {
      query = query.eq('user_id', profile!.id);
    }

    const { data, error } = await query;
    if (error) {
      if (!silent) toast.error('加载历史记录失败');
    } else {
      setRecords((data as any[]) ?? []);
    }
    if (!silent) setLoading(false);
  }, [canViewAll, profile?.id]);

  const fetchImageRecords = useCallback(async () => {
    if (!profile?.id && !canViewAll) {
      setImageRecords([]);
      setImageLoading(false);
      return;
    }
    setImageLoading(true);
    let query = supabase
      .from('image_records')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);

    if (!canViewAll) {
      query = query.eq('user_id', profile!.id);
    }

    const { data, error } = await query;
    if (error) {
      toast.error('加载图片记录失败');
    } else {
      setImageRecords((data as any[]) ?? []);
    }
    setImageLoading(false);
  }, [canViewAll, profile?.id]);

  useEffect(() => {
    fetchRecords();
    fetchImageRecords();
  }, [fetchRecords, fetchImageRecords]);

  // 存在「生成中」记录时静默轮询，及时反映定时任务的处理结果
  useEffect(() => {
    const hasProcessing = records.some((r) => r.status === 'processing');
    if (!hasProcessing) return;
    const timer = setInterval(() => fetchRecords(true), 15000);
    return () => clearInterval(timer);
  }, [records, fetchRecords]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    const target = records.find((r) => r.id === id);
    // 若视频在 storage 中，联动清理对应的 storage 文件，避免残留孤立文件
    if (target?.video_url && target.video_url.includes('video-outputs/')) {
      try {
        const parts = target.video_url.split('video-outputs/');
        if (parts[1]) {
          const filePath = decodeURIComponent(parts[1].split('?')[0]);
          await supabase.storage.from('video-outputs').remove([filePath]);
        }
      } catch (storageErr) {
        console.warn('联动清理 Storage 文件异常:', storageErr);
      }
    }

    const { error } = await supabase.from('video_records').delete().eq('id', id);
    if (error) {
      toast.error('删除失败');
    } else {
      setRecords((prev) => prev.filter((r) => r.id !== id));
      toast.success('已删除');
    }
    setDeletingId(null);
  };

  const handleDeleteImage = async (id: string) => {
    setImageDeletingId(id);
    const { error } = await supabase.from('image_records').delete().eq('id', id);
    if (error) {
      toast.error('删除失败');
    } else {
      setImageRecords((prev) => prev.filter((r) => r.id !== id));
      toast.success('已删除');
    }
    setImageDeletingId(null);
  };

  const formatTime = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // 先按月份、日期和用户过滤（供来源筛选计数和最终列表共用）
  const baseFilteredRecords = records.filter((r) => {
    // 月份过滤
    let monthMatch = true;
    let dayMatch = true;
    const d = new Date(r.created_at);
    
    if (monthFilter !== 'all') {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthMatch = key === monthFilter;
      
      // 日期过滤（仅在选中月份时生效）
      if (dayFilter !== 'all') {
        const dayStr = String(d.getDate()).padStart(2, '0');
        dayMatch = dayStr === dayFilter;
      }
    }
    
    // 用户过滤
    let userMatch = true;
    if (canViewAll && userFilter !== 'all') {
      userMatch = r.user_id === userFilter;
    }
    
    return monthMatch && dayMatch && userMatch;
  });

  // 筛选 + 搜索
  const filteredRecords = baseFilteredRecords
    .filter((r) => sourceFilter === 'all' || getVideoSource(r.config) === sourceFilter)
    .filter((r) => {
      if (!debouncedSearch.trim()) return true;
      const q = debouncedSearch.toLowerCase();
      const prompt = (r.config?.prompt as string) ?? '';
      return (
        r.product_name?.toLowerCase().includes(q) ||
        prompt.toLowerCase().includes(q) ||
        (canViewAll && r.profiles?.phone?.includes(q)) ||
        (canViewAll && r.profiles?.nickname?.toLowerCase().includes(q))
      );
    });

  const handleReuseRecord = (rec: VideoRecord) => {
    navigate('/free', { state: { reuseRecord: rec } });
  };

  // 操作按钮（卡片/列表共用）
  const renderActions = (rec: VideoRecord, compact = false) => {
    const src = getVideoSource(rec.config);
    const isExpired = rec.status === 'expired' || (rec.status === 'completed' && !rec.video_url);

    return (
      <div className={cn('flex gap-2 flex-wrap', compact ? 'shrink-0' : '')}>
        {rec.status === 'completed' && rec.video_url && (
          <>
            <a href={rec.video_url} target="_blank" rel="noopener noreferrer">
              <button
                type="button"
                className={cn(
                  'flex items-center justify-center gap-1.5 font-semibold rounded-xl transition-all duration-200 btn-gradient text-white',
                  compact ? 'text-xs px-3 py-1.5' : 'text-sm px-4 py-2.5 shadow-sm'
                )}
              >
                <Eye className={compact ? 'w-3 h-3' : 'w-4 h-4'} />
                {!compact && '预览'}
              </button>
            </a>
            <button
              type="button"
              onClick={async () => {
                try {
                  await downloadFile(rec.video_url!, `${rec.product_name}.mp4`);
                  toast.success('视频下载已开始');
                } catch {
                  toast.error('视频下载失败，请重试');
                }
              }}
              className={cn(
                'flex items-center justify-center gap-1.5 font-semibold rounded-xl border border-border text-muted-foreground hover:bg-muted transition-all duration-200',
                compact ? 'text-xs px-3 py-1.5' : 'text-sm px-3 py-2.5'
              )}
            >
              <Download className={compact ? 'w-3 h-3' : 'w-4 h-4'} />
            </button>
          </>
        )}
        {isExpired && (
          <button
            type="button"
            onClick={() => toast.info('视频已超过 15 天有效期，已从云端清理')}
            className={cn(
              'flex items-center justify-center gap-1.5 font-medium rounded-xl border border-dashed border-border text-muted-foreground/70 hover:text-foreground transition-all duration-200',
              compact ? 'text-xs px-2.5 py-1.5' : 'text-sm px-3.5 py-2.5'
            )}
            title="该视频已超过 15 天有效期，已从云端清理"
          >
            <AlertCircle className={compact ? 'w-3 h-3 text-amber-500' : 'w-4 h-4 text-amber-500'} />
            <span>已过期</span>
          </button>
        )}
        {src === 'free_creation' && (
          <button
            type="button"
            className={cn(
              'flex items-center gap-1.5 font-semibold rounded-xl border border-primary text-primary hover:bg-primary hover:text-white hover:border-transparent transition-all duration-200',
              compact ? 'text-xs px-3 py-1.5' : 'text-sm px-3 py-2.5'
            )}
            onClick={() => handleReuseRecord(rec)}
          >
            <RotateCcw className={compact ? 'w-3 h-3' : 'w-4 h-4'} />
            {!compact && '复用'}
          </button>
        )}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button
              type="button"
              className={cn(
                'flex items-center justify-center rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors',
                compact ? 'px-2 py-1.5' : 'px-3 py-2.5'
              )}
              disabled={deletingId === rec.id}
            >
              {deletingId === rec.id ? (
                <Loader2 className={cn('animate-spin', compact ? 'w-3 h-3' : 'w-4 h-4')} />
              ) : (
                <Trash2 className={compact ? 'w-3 h-3' : 'w-4 h-4'} />
              )}
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
            <AlertDialogHeader>
              <AlertDialogTitle>确认删除</AlertDialogTitle>
              <AlertDialogDescription>
                确定要删除「{rec.product_name}」的生成记录吗？此操作不可恢复。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => handleDelete(rec.id)}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                删除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-6 md:px-10 lg:px-16 py-10 md:py-14">
      {/* 大标题 */}
      <div className="mb-10 md:mb-14">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-12 h-12 md:w-14 md:h-14 rounded-2xl flex items-center justify-center shadow-sm shrink-0 bg-[#0000008a] bg-none">
                <History className="w-6 h-6 md:w-7 md:h-7 text-white" />
              </div>
              <div>
                <span className="text-xs font-semibold text-muted-foreground tracking-widest uppercase block">生成记录</span>
                <h1 className="text-3xl md:text-4xl lg:text-5xl font-light tracking-normal leading-none text-balance">
                  <span className="text-[#0000008a]">历史</span>
                  <span className="text-foreground">记录</span>
                </h1>
              </div>
            </div>
            <p className="text-base md:text-lg text-muted-foreground max-w-xl">
              {isAdmin ? '管理员视图：查看所有用户的生成记录（云端视频保留15天）' : isMonitor ? '监控者视图：只读查看所有用户的生成记录（云端视频保留15天）' : '查看自己生成的视频记录，支持预览、下载和复用（云端视频保留15天）'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => fetchRecords()}
            disabled={loading}
            className="flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors h-11 px-5 rounded-xl hover:bg-muted border border-border shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            刷新记录
          </button>
        </div>
      </div>
      {/* Tab 切换：视频 / 图片 */}
      <div className="flex gap-1 bg-muted p-1 rounded-xl self-start mb-4">
        <button
          type="button"
          onClick={() => setActiveTab('video')}
          className={cn(
            'flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
            activeTab === 'video'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Video className="w-4 h-4" />
          视频记录
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('image')}
          className={cn(
            'flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
            activeTab === 'image'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <ImageIcon className="w-4 h-4" />
          图片记录
        </button>
      </div>

      {/* 搜索框 + 月份筛选 + 视图切换 */}
      <div className="flex flex-col md:flex-row gap-4 mb-8">
        {/* 搜索框 */}
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={canViewAll ? "搜索提示词、手机号、昵称..." : "搜索提示词..."}
            className="w-full pl-11 pr-4 py-3 bg-muted rounded-xl border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50 transition-all duration-200"
          />
        </div>

        {/* 用户筛选 (管理员可见) */}
        {canViewAll && (
          <Select value={userFilter} onValueChange={setUserFilter}>
            <SelectTrigger className="w-full md:w-48 h-[46px] rounded-xl border-border bg-card shrink-0">
              <User className="w-4 h-4 text-muted-foreground shrink-0" />
              <SelectValue placeholder="选择用户" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">所有用户</SelectItem>
              {availableUsers.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.nickname || u.phone || '未命名用户'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* 月份筛选 */}
        <Select value={monthFilter} onValueChange={setMonthFilter}>
          <SelectTrigger className="w-full md:w-40 h-[46px] rounded-xl border-border bg-card shrink-0">
            <CalendarDays className="w-4 h-4 text-muted-foreground shrink-0" />
            <SelectValue placeholder="选择月份" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部月份</SelectItem>
            {availableMonths.map((m) => (
              <SelectItem key={m} value={m}>{formatMonthLabel(m)}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* 日期筛选 */}
        {monthFilter !== 'all' && (
          <Select value={dayFilter} onValueChange={setDayFilter}>
            <SelectTrigger className="w-full md:w-36 h-[46px] rounded-xl border-border bg-card shrink-0">
              <CalendarDays className="w-4 h-4 text-muted-foreground shrink-0" />
              <SelectValue placeholder="选择日期" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部日期</SelectItem>
              {availableDays.map((d) => (
                <SelectItem key={d} value={d}>{`${parseInt(d, 10)}日`}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* 视图切换按钮组 */}
        <div className="flex items-center gap-1 bg-muted p-1 rounded-lg shrink-0 self-start">
          <button
            type="button"
            onClick={() => setViewMode('card')}
            className={cn(
              'flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium transition-all duration-200',
              viewMode === 'card'
                ? 'bg-background shadow-sm text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <LayoutGrid className="w-4 h-4" />
            <span className="hidden md:inline">卡片</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={cn(
              'flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium transition-all duration-200',
              viewMode === 'list'
                ? 'bg-background shadow-sm text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <List className="w-4 h-4" />
            <span className="hidden md:inline">列表</span>
          </button>
        </div>
      </div>
      {/* 来源筛选器（仅视频记录 Tab） */}
      {activeTab === 'video' && (
      <div className="flex items-center gap-3 mb-8 overflow-x-auto whitespace-nowrap pb-1">
        {sourceFilterOptions.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => setSourceFilter(opt.value)}
            className={cn(
              'px-5 py-2.5 rounded-full text-sm font-semibold transition-all duration-200 shrink-0 border',
              sourceFilter === opt.value
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground border-border hover:bg-muted bg-card'
            )}
          >
            {opt.label}
            {!loading && (
              <span className={`ml-2 text-xs ${sourceFilter === opt.value ? 'opacity-80' : 'opacity-50'}`}>
                ({opt.value === 'all'
                  ? baseFilteredRecords.length
                  : baseFilteredRecords.filter((r) => getVideoSource(r.config) === opt.value).length})
              </span>
            )}
          </button>
        ))}
      </div>
      )}

      {/* ========== 视频记录 Tab ========== */}
      {activeTab === 'video' && (
      <>
      {/* 加载骨架 */}
      {loading && (
        <div className={cn(
          viewMode === 'card'
            ? 'columns-1 md:columns-2 lg:columns-3 gap-8'
            : 'flex flex-col gap-3'
        )}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            viewMode === 'card' ? (
              <div key={i} className="break-inside-avoid mb-8 bg-card rounded-2xl border border-border p-6 card-shadow space-y-4">
                <div className="skeleton-shimmer w-full aspect-video rounded-xl" />
                <div className="skeleton-shimmer h-5 w-3/4 rounded" />
                <div className="skeleton-shimmer h-4 w-1/2 rounded" />
                <div className="skeleton-shimmer h-9 w-full rounded-xl" />
              </div>
            ) : (
              <div key={i} className="bg-card rounded-xl border border-border p-4 card-shadow flex items-center gap-4">
                <div className="skeleton-shimmer w-16 h-16 rounded-lg shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                  <div className="skeleton-shimmer h-3 w-1/3 rounded" />
                </div>
              </div>
            )
          ))}
        </div>
      )}
      {/* 空状态 */}
      {!loading && filteredRecords.length === 0 && (
        <div className="bg-card rounded-2xl border border-border p-16 card-shadow text-center">
          <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-6">
            <Video className="w-10 h-10 text-primary" />
          </div>
          <p className="text-xl font-semibold text-muted-foreground mb-2">
            {debouncedSearch
              ? `未找到包含「${debouncedSearch}」的记录`
              : monthFilter !== 'all'
                ? `${formatMonthLabel(monthFilter)}${dayFilter !== 'all' ? `${parseInt(dayFilter, 10)}日` : ''}暂无记录`
                : sourceFilter === 'all'
                  ? '暂无生成记录'
                  : `暂无「${sourceFilterOptions.find(o => o.value === sourceFilter)?.label}」记录`}
          </p>
          <p className="text-base text-muted-foreground mb-8">
            {debouncedSearch ? '换个关键词试试吧' : '去生成页面创建第一个电商视频吧'}
          </p>
          {!debouncedSearch && (
            <a href="/" className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full btn-gradient text-white text-sm font-bold shadow-sm">
              开始生成
            </a>
          )}
        </div>
      )}
      {/* 卡片模式 */}
      {!loading && filteredRecords.length > 0 && viewMode === 'card' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredRecords.map((rec) => {
            const st = statusConfig[rec.status];
            const src = getVideoSource(rec.config);
            const sc = sourceConfig[src];
            return (
              <div key={rec.id} className="h-full bg-card rounded-2xl border border-border overflow-hidden card-shadow hover:border-primary/25 hover:shadow-md transition-all duration-300 flex flex-col">
                {/* 缩略图 */}
                <div className="w-full aspect-video bg-muted relative overflow-hidden shrink-0">
                  {rec.product_images?.[0] ? (
                    <img
                      src={rec.product_images[0]}
                      alt={rec.product_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Video className="w-10 h-10 text-muted-foreground" />
                    </div>
                  )}
                  <span className={cn(
                    'absolute top-3 left-3 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold border backdrop-blur-sm',
                    rec.status === 'completed' ? 'badge-success' : '',
                    rec.status === 'failed' ? 'bg-destructive/80 text-white border-destructive/30' : '',
                    rec.status === 'processing' ? 'badge-info' : '',
                    rec.status === 'pending' ? 'bg-black/40 text-white border-white/20' : '',
                    rec.status === 'expired' ? 'bg-black/50 text-amber-200 border-amber-500/30' : ''
                  )}>
                    {st.icon}{st.label}
                  </span>
                  <span className={cn(
                    'absolute top-3 right-3 inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold backdrop-blur-sm',
                    sc.className
                  )}>
                    {sc.label}
                  </span>
                </div>

                {/* 内容 */}
                <div className="p-6 flex flex-col flex-1">
                  <h3 className="text-lg font-semibold text-foreground truncate mb-2">{rec.product_name}</h3>
                  <div className="flex flex-wrap gap-2 mb-3">
                    <span className="text-xs px-2.5 py-1 rounded-full bg-muted text-muted-foreground font-medium">
                      {videoTypeLabel[rec.video_type] || rec.video_type}
                    </span>
                    <span className="text-xs px-2.5 py-1 rounded-full bg-muted text-muted-foreground font-medium">
                      {rec.duration}秒
                    </span>
                    <span className="text-xs px-2.5 py-1 rounded-full bg-muted text-muted-foreground font-medium">
                      {rec.aspect_ratio}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground mb-5">{formatTime(rec.created_at)}</p>
                  {/* 管理员视图：显示所属用户 */}
                  {canViewAll && rec.profiles && (
                    <p className="text-xs text-muted-foreground mb-3 flex items-center gap-1">
                      <User className="w-3 h-3 shrink-0" />
                      {rec.profiles.nickname || rec.profiles.phone || (rec.user_id?.slice(0, 8) + '…')}
                    </p>
                  )}
                  <div className="mt-auto">{renderActions(rec)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* 列表模式 */}
      {!loading && filteredRecords.length > 0 && viewMode === 'list' && (
        <div className="bg-card rounded-2xl border border-border card-shadow overflow-hidden">
          {filteredRecords.map((rec, idx) => {
            const st = statusConfig[rec.status];
            const src = getVideoSource(rec.config);
            const sc = sourceConfig[src];
            const prompt = (rec.config?.prompt as string) ?? '';
            return (
              <div
                key={rec.id}
                className={cn(
                  'flex items-center gap-4 px-5 py-3 hover:bg-muted/60 transition-colors duration-150',
                  idx < filteredRecords.length - 1 ? 'border-b border-border' : ''
                )}
              >
                {/* 缩略图 */}
                <div className="w-16 h-16 rounded-lg bg-muted overflow-hidden shrink-0 relative">
                  {rec.product_images?.[0] ? (
                    <img
                      src={rec.product_images[0]}
                      alt={rec.product_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Video className="w-6 h-6 text-muted-foreground" />
                    </div>
                  )}
                </div>

                {/* 主要信息 */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <p className="text-sm font-semibold text-foreground truncate">{rec.product_name}</p>
                    <span className={cn(
                      'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium border shrink-0',
                      rec.status === 'completed' ? 'badge-success' : '',
                      rec.status === 'failed' ? 'bg-destructive/10 text-destructive border-destructive/20' : '',
                      rec.status === 'processing' ? 'badge-info' : '',
                      rec.status === 'pending' ? 'bg-muted text-muted-foreground border-border' : '',
                      rec.status === 'expired' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' : ''
                    )}>
                      {st.icon}{st.label}
                    </span>
                    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium shrink-0', sc.className)}>
                      {sc.label}
                    </span>
                  </div>
                  {prompt && (
                    <p className="text-xs text-muted-foreground truncate max-w-md">{prompt}</p>
                  )}
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-xs text-muted-foreground">{formatTime(rec.created_at)}</span>
                    <span className="text-xs text-muted-foreground">{videoTypeLabel[rec.video_type] || rec.video_type}</span>
                    <span className="text-xs text-muted-foreground">{rec.duration}秒 · {rec.aspect_ratio}</span>
                    {/* 管理员视图：显示所属用户 */}
                    {canViewAll && rec.profiles && (
                      <span className="text-xs text-muted-foreground flex items-center gap-0.5">
                        <User className="w-3 h-3 shrink-0" />
                        {rec.profiles.nickname || rec.profiles.phone || (rec.user_id?.slice(0, 8) + '…')}
                      </span>
                    )}
                  </div>
                </div>

                {/* 操作按钮 */}
                {renderActions(rec, true)}
              </div>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* ========== 图片记录 Tab ========== */}
      {activeTab === 'image' && (
        <>
          {imageLoading && (
            <div className="flex flex-col gap-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-card rounded-xl border border-border p-4 card-shadow flex items-center gap-4">
                  <div className="skeleton-shimmer w-16 h-16 rounded-lg shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                    <div className="skeleton-shimmer h-3 w-1/3 rounded" />
                  </div>
                </div>
              ))}
            </div>
          )}
          {!imageLoading && imageRecords.length === 0 && (
            <div className="bg-card rounded-2xl border border-border p-16 card-shadow text-center">
              <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-6">
                <ImageIcon className="w-10 h-10 text-primary" />
              </div>
              <p className="text-xl font-semibold text-muted-foreground mb-2">暂无图片生成记录</p>
              <p className="text-base text-muted-foreground mb-8">去图片生成页面创建你的第一张 AI 图片吧</p>
              <a href="/generate-image" className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full btn-gradient text-white text-sm font-bold shadow-sm">
                开始生成
              </a>
            </div>
          )}
          {!imageLoading && imageRecords.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {imageRecords.map((rec) => {
                const imgStatus: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
                  completed: { label: '已完成', className: 'badge-success', icon: <CheckCircle2 className="w-3 h-3" /> },
                  failed: { label: '失败', className: 'bg-destructive/80 text-white border-destructive/30', icon: <XCircle className="w-3 h-3" /> },
                  processing: { label: '生成中', className: 'badge-info', icon: <Loader2 className="w-3 h-3 animate-spin" /> },
                  pending: { label: '等待中', className: 'bg-black/40 text-white border-white/20', icon: <Clock className="w-3 h-3" /> },
                };
                const st = imgStatus[rec.status] ?? imgStatus.pending;
                return (
                  <div key={rec.id} className="h-full bg-card rounded-2xl border border-border overflow-hidden card-shadow hover:border-primary/25 hover:shadow-md transition-all duration-300 flex flex-col">
                    <div className="w-full aspect-square bg-muted relative overflow-hidden shrink-0">
                      {rec.image_url ? (
                        <img src={rec.image_url} alt={rec.prompt} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon className="w-10 h-10 text-muted-foreground" />
                        </div>
                      )}
                      <span className={cn('absolute top-2 left-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold border backdrop-blur-sm', st.className)}>
                        {st.icon}{st.label}
                      </span>
                      <span className="absolute top-2 right-2 inline-flex items-center rounded-full bg-primary/10 text-primary border-primary/20 border px-2 py-1 text-xs font-semibold backdrop-blur-sm">
                        {rec.mode === 'text2img' ? '文生图' : '图生图'}
                      </span>
                    </div>
                    <div className="p-4 flex flex-col flex-1">
                      <p className="text-sm text-foreground line-clamp-2 text-pretty mb-2">{rec.prompt}</p>
                      <p className="text-xs text-muted-foreground mb-3">{formatTime(rec.created_at)}</p>
                      <div className="mt-auto flex gap-2">
                        {rec.status === 'completed' && rec.image_url && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await downloadFile(rec.image_url!, `seedream_${rec.id}.jpg`);
                                  toast.success('图片下载已开始');
                                } catch {
                                  toast.error('下载失败');
                                }
                              }}
                              className="flex-1 flex items-center justify-center gap-1.5 text-xs py-2 rounded-lg border border-border text-muted-foreground hover:bg-muted transition-all font-semibold"
                            >
                              <Download className="w-3.5 h-3.5" />
                              下载
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={async () => { if (confirm('确定删除此图片记录？')) handleDeleteImage(rec.id); }}
                          className="flex items-center justify-center px-2 py-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                          disabled={imageDeletingId === rec.id}
                        >
                          {imageDeletingId === rec.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default HistoryPage;
