import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Volume2, Download, Loader2, Mic, Trash2, Upload, CheckCircle, Clock, AlertCircle, Coins } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/db/supabase';
import { usePermission } from '@/utils/permission';
import { useAuth } from '@/contexts/AuthContext';
import { POINTS_COST } from '@/types/types';
import InsufficientPointsModal from '@/components/common/InsufficientPointsModal';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// =========================================================
// 音色数据
// =========================================================
interface Voice {
  id: string;
  name: string;
  desc: string;
}

interface VoiceGroup {
  label: string;
  voices: Voice[];
}

const VOICE_GROUPS: VoiceGroup[] = [
  {
    label: '标准音色',
    voices: [
      { id: 'Cherry', name: '芊悦', desc: '阳光积极、亲切自然小姐姐' },
      { id: 'Serena', name: '苏瑶', desc: '温柔小姐姐' },
      { id: 'Ethan', name: '晨煦', desc: '阳光、温暖、活力男生' },
      { id: 'Chelsie', name: '千雪', desc: '二次元虚拟女友' },
      { id: 'Momo', name: '茉兔', desc: '撒娇搞怪' },
      { id: 'Moon', name: '月白', desc: '率性帅气男生' },
      { id: 'Maia', name: '四月', desc: '知性与温柔' },
      { id: 'Kai', name: '凯', desc: '耳朵的SPA' },
      { id: 'Nofish', name: '不吃鱼', desc: '不会翘舌音的设计师' },
      { id: 'Bella', name: '萌宝', desc: '小萝莉' },
      { id: 'Neil', name: '阿闻', desc: '专业新闻主持人' },
      { id: 'Vincent', name: '田叔', desc: '沙哑烟嗓' },
      { id: 'Bunny', name: '萌小姬', desc: '萌属性小萝莉' },
      { id: 'Nini', name: '邻家妹妹', desc: '又软又黏的嗓音' },
      { id: 'Seren', name: '小婉', desc: '温和舒缓助眠' },
    ],
  },
  {
    label: '方言音色',
    voices: [
      { id: 'Dylan', name: '北京-晓东', desc: '北京胡同少年' },
      { id: 'Jada', name: '上海-阿珍', desc: '沪上阿姐' },
      { id: 'Sunny', name: '四川-晴儿', desc: '甜到心里的川妹子' },
      { id: 'Eric', name: '四川-程川', desc: '成都男子' },
      { id: 'Li', name: '南京-老李', desc: '耐心瑜伽老师' },
      { id: 'Peter', name: '天津-李彼得', desc: '天津相声捧哏' },
      { id: 'Marcus', name: '陕西-秦川', desc: '老陕的味道' },
      { id: 'Roy', name: '闽南-阿杰', desc: '台湾哥仔' },
      { id: 'Rocky', name: '粤语-阿强', desc: '幽默风趣' },
      { id: 'Kiki', name: '粤语-阿清', desc: '甜美港妹' },
    ],
  },
  {
    label: '其他语言',
    voices: [
      { id: 'Jennifer', name: '詹妮弗', desc: '品牌级美语女声' },
      { id: 'Ryan', name: '甜茶', desc: '戏感炸裂' },
      { id: 'Aiden', name: '艾登', desc: '美语大男孩' },
      { id: 'Bodega', name: '博德加', desc: '西班牙大叔' },
      { id: 'Sohee', name: '素熙', desc: '韩国欧尼' },
      { id: 'Ono Anna', name: '小野杏', desc: '日本青梅竹马' },
      { id: 'Emilien', name: '埃米尔安', desc: '法国大哥哥' },
      { id: 'Lenn', name: '莱恩', desc: '德国青年' },
      { id: 'Alek', name: '阿列克', desc: '俄罗斯风格' },
      { id: 'Dolce', name: '多尔切', desc: '意大利大叔' },
    ],
  },
];

const MAX_CHARS = 512;

// =========================================================
// 自定义音色类型
// =========================================================
interface CustomVoice {
  id: string;
  voice_id: string;
  voice_name: string;
  target_model: string;
  audio_file_name: string | null;
  audio_duration: number | null;
  status: string;
  created_at: string;
}

const LANGUAGE_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英文' },
  { value: 'de', label: '德语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语' },
  { value: 'fr', label: '法语' },
  { value: 'ru', label: '俄语' },
];

const VOICE_NAME_REGEX = /^[a-zA-Z0-9_]+$/;

// 音色状态标签
const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-[#5E7A4A] bg-[#9CAF88]/12 px-2 py-0.5 rounded-full">
        <CheckCircle className="w-3 h-3" />
        可用
      </span>
    );
  }
  if (status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
        <Clock className="w-3 h-3" />
        处理中
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-destructive bg-destructive/10 px-2 py-0.5 rounded-full">
      <AlertCircle className="w-3 h-3" />
      {status}
    </span>
  );
};

const TTSPage: React.FC = () => {
  // ---- 权限相关 ----
  const { checkPoints } = usePermission();
  const { profile, refreshProfile } = useAuth();

  // ---- 声音合成 状态 ----
  const [text, setText] = useState('');
  const [voiceId, setVoiceId] = useState('Cherry');
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioLength, setAudioLength] = useState<number>(0);
  const audioRef = useRef<HTMLAudioElement>(null);

  // ---- 积分弹窗状态 ----
  const [insufficientModal, setInsufficientModal] = useState({ open: false, current: 0, required: 0 });
  const [confirmOpen, setConfirmOpen] = useState(false);

  // ---- 声音复刻 状态 ----
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [cloneFileDuration, setCloneFileDuration] = useState<number | null>(null);
  const [cloneName, setCloneName] = useState('');
  const [cloneLanguage, setCloneLanguage] = useState('zh');
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [cloneSuccess, setCloneSuccess] = useState<string | null>(null);
  const [customVoices, setCustomVoices] = useState<CustomVoice[]>([]);
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedVoice = VOICE_GROUPS.flatMap((g) => g.voices).find((v) => v.id === voiceId);

  // =========================================================
  // 声音合成逻辑
  // =========================================================

  // 权限入口：登录 + 积分检查 → 确认弹窗
  const startGenerate = useCallback(() => {
    if (!text.trim()) {
      setError('请输入要合成的文字内容');
      return;
    }
    const check = checkPoints(POINTS_COST.TTS);
    if (check === null) return; // 未登录已跳转
    if (!check.enough) {
      setInsufficientModal({ open: true, current: check.current, required: check.required });
      return;
    }
    setConfirmOpen(true);
  }, [text, checkPoints]);

  // 确认后：扣积分 → 生成 → 失败退还
  const handleGenerate = useCallback(async () => {
    setConfirmOpen(false);
    const required = POINTS_COST.TTS;

    // 扣积分
    const { error: deductError } = await supabase.rpc('deduct_points', {
      p_user_id:     profile!.id,
      p_amount:      required,
      p_type:        'consume',
      p_description: '声音生成',
      p_related_id:  null,
    });
    if (deductError) {
      console.error('[TTSPage] 积分扣除失败:', deductError);
      setError(`积分扣除失败：${deductError.message}`);
      return;
    }
    await refreshProfile();

    setLoading(true);
    setError(null);
    setAudioUrl(null);

    try {
      const { data, error: fnError } = await supabase.functions.invoke('tts-generate', {
        body: { text: text.trim(), voice_id: voiceId },
      });

      if (fnError) {
        const errMsg = await fnError?.context?.text?.().catch(() => null);
        throw new Error(errMsg || fnError.message || '生成失败');
      }

      if (!data?.audioUrl) throw new Error('未返回音频地址');

      setAudioUrl(data.audioUrl);
      setAudioLength(data.audioLength ?? 0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '声音生成失败，请重试';
      setError(msg);
      // 失败退还积分
      await supabase.rpc('deduct_points', {
        p_user_id:     profile!.id,
        p_amount:      -required,
        p_type:        'refund',
        p_description: '声音生成失败退还',
        p_related_id:  null,
      });
      await refreshProfile();
    } finally {
      setLoading(false);
    }
  }, [text, voiceId, profile, refreshProfile]);

  const handleDownload = async () => {
    if (!audioUrl || downloading) return;
    setDownloading(true);
    try {
      // 使用 fetch 获取 Blob，避免跨域 URL 导致 <a download> 失效（直接打开新标签页）
      const response = await fetch(audioUrl);
      if (!response.ok) throw new Error(`下载失败: HTTP ${response.status}`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `声音合成_${voiceId}_${Date.now()}.mp3`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '下载失败，请重试';
      setError(msg);
    } finally {
      setDownloading(false);
    }
  };

  const formatDuration = (ms: number) => {
    if (!ms) return '';
    const s = Math.round(ms / 1000);
    return s >= 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s}秒`;
  };

  // =========================================================
  // 声音复刻逻辑
  // =========================================================

  // 加载自定义音色列表
  const fetchCustomVoices = useCallback(async () => {
    setVoicesLoading(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke('voice-list', {
        method: 'GET',
      });
      if (fnError) {
        const errMsg = await fnError?.context?.text?.().catch(() => null);
        throw new Error(errMsg || fnError.message || '获取音色列表失败');
      }
      setCustomVoices(Array.isArray(data?.voices) ? data.voices : []);
    } catch (err) {
      console.error('[voice-list]', err);
      setCustomVoices([]);
    } finally {
      setVoicesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCustomVoices();
  }, [fetchCustomVoices]);

  // 选择音频文件并读取时长
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setCloneFile(null);
    setCloneFileDuration(null);
    setCloneError(null);
    if (!file) return;

    const allowed = ['audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a'];
    const extOk = /\.(wav|mp3|m4a)$/i.test(file.name);
    if (!allowed.includes(file.type) && !extOk) {
      setCloneError('仅支持 WAV、MP3、M4A 格式');
      return;
    }

    // 读取音频时长
    const url = URL.createObjectURL(file);
    const audio = new Audio(url);
    audio.onloadedmetadata = () => {
      const dur = audio.duration;
      URL.revokeObjectURL(url);
      if (dur < 10 || dur > 20) {
        setCloneError(`音频时长须在 10～20 秒之间（当前 ${dur.toFixed(1)} 秒）`);
        return;
      }
      setCloneFile(file);
      setCloneFileDuration(dur);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      setCloneError('无法读取音频文件，请检查文件是否完整');
    };
  };

  // 创建音色
  const handleClone = async () => {
    if (!cloneFile) { setCloneError('请先上传音频文件'); return; }
    if (!cloneName.trim()) { setCloneError('请输入音色名称'); return; }
    if (!VOICE_NAME_REGEX.test(cloneName)) { setCloneError('音色名称仅允许数字、英文字母和下划线'); return; }

    setCloning(true);
    setCloneError(null);
    setCloneSuccess(null);

    try {
      const formData = new FormData();
      formData.append('audio_file', cloneFile);
      formData.append('voice_name', cloneName.trim());
      formData.append('language', cloneLanguage);

      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/voice-clone`,
        {
          method: 'POST',
          headers: {
            apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: formData,
        },
      );

      if (!resp.ok) {
        const errText = await resp.text().catch(() => `HTTP ${resp.status}`);
        throw new Error(errText);
      }

      setCloneSuccess('音色创建成功！');
      setCloneFile(null);
      setCloneFileDuration(null);
      setCloneName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await fetchCustomVoices();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '创建失败，请重试';
      setCloneError(msg);
    } finally {
      setCloning(false);
    }
  };

  // 删除音色
  const handleDeleteVoice = async (voice: CustomVoice) => {
    setDeletingId(voice.id);
    try {
      const { error: fnError } = await supabase.functions.invoke('voice-delete', {
        method: 'DELETE',
        body: { voice_id: voice.voice_id },
      });
      if (fnError) {
        const errMsg = await fnError?.context?.text?.().catch(() => null);
        throw new Error(errMsg || fnError.message || '删除失败');
      }
      await fetchCustomVoices();
    } catch (err) {
      console.error('[voice-delete]', err);
    } finally {
      setDeletingId(null);
    }
  };

  // 使用自定义音色合成（切换到合成 Tab）
  const handleUseCustomVoice = (voice: CustomVoice) => {
    setVoiceId(voice.voice_id);
  };

  const formatSeconds = (s: number) =>
    s >= 60 ? `${Math.floor(s / 60)}分${Math.round(s % 60)}秒` : `${s.toFixed(1)}秒`;

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      {/* 页面标题 */}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Mic className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold text-foreground">声音生成</h1>
        </div>
        <p className="text-sm text-muted-foreground">输入文字，选择音色，一键合成高质量语音</p>
      </div>

      <Tabs defaultValue="synthesis">
        <TabsList className="w-full">
          <TabsTrigger value="synthesis" className="flex-1">声音合成</TabsTrigger>
          <TabsTrigger value="clone" className="flex-1">声音复刻</TabsTrigger>
        </TabsList>

        {/* ===== 声音合成 Tab ===== */}
        <TabsContent value="synthesis" className="space-y-4 mt-4">
          {/* 输入区域 */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">文字内容</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Textarea
                  placeholder="请输入要合成的文字内容，最多 512 字符…"
                  value={text}
                  onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
                  rows={5}
                  className="resize-none text-sm px-3"
                />
                <div className="text-right text-xs text-muted-foreground">
                  {text.length} / {MAX_CHARS}
                </div>
              </div>

              {/* 音色选择 */}
              <div className="space-y-1.5">
                <Label className="text-sm font-normal">选择音色</Label>
                <Select value={voiceId} onValueChange={setVoiceId}>
                  <SelectTrigger className="w-full text-sm">
                    <SelectValue placeholder="请选择音色">
                      {selectedVoice
                        ? `${selectedVoice.name} · ${selectedVoice.desc}`
                        : voiceId}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {VOICE_GROUPS.map((group) => (
                      <SelectGroup key={group.label}>
                        <SelectLabel className="text-xs text-muted-foreground px-2 py-1.5">
                          {group.label}
                        </SelectLabel>
                        {group.voices.map((voice) => (
                          <SelectItem key={voice.id} value={voice.id} className="text-sm">
                            <span className="font-medium">{voice.name}</span>
                            <span className="text-muted-foreground ml-1.5 text-xs">· {voice.desc}</span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                    {/* 我的音色（始终显示分组） */}
                    <SelectGroup>
                      <SelectLabel className="text-xs text-muted-foreground px-2 py-1.5">
                        我的音色
                      </SelectLabel>
                      {customVoices.length === 0 ? (
                        <SelectItem value="__no_custom__" disabled className="text-sm text-muted-foreground">
                          暂无自定义音色
                        </SelectItem>
                      ) : (
                        customVoices.map((v) => (
                          <SelectItem key={v.id} value={v.voice_id} className="text-sm pr-2">
                            <div className="flex items-center justify-between w-full gap-2 min-w-0">
                              <span className="font-medium truncate">{v.voice_name}</span>
                              <span
                                role="button"
                                aria-label={`删除 ${v.voice_name}`}
                                className="shrink-0 ml-auto flex items-center justify-center w-5 h-5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                                onPointerDown={(e) => {
                                  // 阻止 Radix Select 捕获 pointerdown，防止触发选中
                                  e.stopPropagation();
                                  e.preventDefault();
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  handleDeleteVoice(v);
                                }}
                              >
                                {deletingId === v.id
                                  ? <Loader2 className="w-3 h-3 animate-spin" />
                                  : <Trash2 className="w-3 h-3" />}
                              </span>
                            </div>
                          </SelectItem>
                        ))
                      )}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              {/* 生成按钮 */}
              <Button
                className="w-full gap-2"
                onClick={startGenerate}
                disabled={loading || !text.trim()}
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在合成…
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4" />
                    生成声音（{POINTS_COST.TTS} 积分）
                  </>
                )}
              </Button>

              {/* 错误提示 */}
              {error && (
                <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
                  {error}
                </p>
              )}
            </CardContent>
          </Card>

          {/* 音频播放区域 */}
          {audioUrl && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">合成结果</CardTitle>
                  {audioLength > 0 && (
                    <span className="text-xs text-muted-foreground">
                      时长 {formatDuration(audioLength)}
                    </span>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {selectedVoice && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Mic className="w-3.5 h-3.5 shrink-0" />
                    <span>{selectedVoice.name} · {selectedVoice.desc}</span>
                  </div>
                )}
                <audio
                  ref={audioRef}
                  src={audioUrl}
                  controls
                  className="w-full h-10"
                  style={{ minWidth: 0 }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full gap-2"
                  onClick={handleDownload}
                  disabled={downloading}
                >
                  {downloading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      下载中…
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      下载音频
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ===== 声音复刻 Tab ===== */}
        <TabsContent value="clone" className="space-y-4 mt-4">
          {/* 上传区域 */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">创建专属音色</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* 音频上传 */}
              <div className="space-y-1.5">
                <Label className="text-sm font-normal">上传参考音频</Label>
                <p className="text-xs text-muted-foreground">支持 WAV / MP3 / M4A，时长 10～20 秒</p>
                <div
                  className="border-2 border-dashed border-border rounded-lg p-6 text-center cursor-pointer hover:bg-muted/40 transition-colors"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {cloneFile ? (
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground truncate">{cloneFile.name}</p>
                      {cloneFileDuration !== null && (
                        <p className="text-xs text-muted-foreground">
                          时长 {formatSeconds(cloneFileDuration)}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Upload className="w-6 h-6 text-muted-foreground mx-auto" />
                      <p className="text-sm text-muted-foreground">点击选择音频文件</p>
                    </div>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".wav,.mp3,.m4a,audio/wav,audio/mpeg,audio/mp4,audio/x-m4a"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>

              {/* 音色名称 */}
              <div className="space-y-1.5">
                <Label className="text-sm font-normal">音色名称</Label>
                <Input
                  placeholder="仅允许数字、英文字母和下划线，最多 16 字符"
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value.slice(0, 16))}
                  className="text-sm px-3"
                />
                <p className="text-xs text-muted-foreground">
                  {cloneName.length}/16
                  {cloneName && !VOICE_NAME_REGEX.test(cloneName) && (
                    <span className="text-destructive ml-2">仅允许数字、英文字母和下划线</span>
                  )}
                </p>
              </div>

              {/* 语言选择 */}
              <div className="space-y-1.5">
                <Label className="text-sm font-normal">参考音频语言</Label>
                <Select value={cloneLanguage} onValueChange={setCloneLanguage}>
                  <SelectTrigger className="w-full text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LANGUAGE_OPTIONS.map((lang) => (
                      <SelectItem key={lang.value} value={lang.value} className="text-sm">
                        {lang.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 创建按钮 */}
              <Button
                className="w-full gap-2"
                onClick={handleClone}
                disabled={cloning || !cloneFile || !cloneName.trim() || !VOICE_NAME_REGEX.test(cloneName)}
              >
                {cloning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在创建…
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    创建音色
                  </>
                )}
              </Button>

              {/* 错误/成功提示 */}
              {cloneError && (
                <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
                  {cloneError}
                </p>
              )}
              {cloneSuccess && (
                <p className="text-sm text-[#5E7A4A] bg-[#9CAF88]/12 rounded-md px-3 py-2">
                  {cloneSuccess}
                </p>
              )}
            </CardContent>
          </Card>

          {/* 我的音色列表 */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">我的音色</CardTitle>
                <Button variant="ghost" size="sm" onClick={fetchCustomVoices} disabled={voicesLoading} className="h-7 text-xs text-muted-foreground">
                  {voicesLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : '刷新'}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {voicesLoading ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                </div>
              ) : customVoices.length === 0 ? (
                <div className="text-center py-8 text-sm text-muted-foreground">
                  暂无自定义音色，上传音频创建吧
                </div>
              ) : (
                <div className="space-y-2">
                  {customVoices.map((voice) => (
                    <div
                      key={voice.id}
                      className="flex items-center gap-3 p-3 rounded-lg border border-border bg-muted/20 hover:bg-muted/40 transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-foreground truncate">
                            {voice.voice_name}
                          </span>
                          <StatusBadge status={voice.status} />
                        </div>
                        <div className="flex items-center gap-3 mt-0.5">
                          <span className="text-xs text-muted-foreground">
                            {formatDate(voice.created_at)}
                          </span>
                          {voice.audio_duration !== null && (
                            <span className="text-xs text-muted-foreground">
                              {formatSeconds(voice.audio_duration)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {voice.status === 'active' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => handleUseCustomVoice(voice)}
                          >
                            使用
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteVoice(voice)}
                          disabled={deletingId === voice.id}
                        >
                          {deletingId === voice.id
                            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            : <Trash2 className="w-3.5 h-3.5" />}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 积分不足弹窗 */}
      <InsufficientPointsModal
        isOpen={insufficientModal.open}
        onClose={() => setInsufficientModal((s) => ({ ...s, open: false }))}
        currentPoints={insufficientModal.current}
        requiredPoints={insufficientModal.required}
      />

      {/* 确认消耗积分弹窗 */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Coins className="w-5 h-5 text-primary" />
              确认生成声音
            </AlertDialogTitle>
            <AlertDialogDescription>
              本次声音合成将消耗 <span className="font-semibold text-foreground">{POINTS_COST.TTS} 积分</span>，
              当前余额 <span className="font-semibold text-foreground">{profile?.points ?? 0} 积分</span>。
              生成失败将自动退还积分。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleGenerate}>确认生成</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TTSPage;
