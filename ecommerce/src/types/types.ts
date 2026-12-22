export type UserRole   = 'user' | 'admin' | 'monitor' | 'super_admin';
export type PermissionLevel = 'user' | 'monitor' | 'admin';
export type UserStatus = 'active' | 'banned';

export interface Profile {
  id: string;
  email: string | null;
  phone: string | null;
  feishu_openid: string | null;
  nickname: string | null;
  avatar: string | null;
  role: UserRole;
  permission_level: PermissionLevel;
  status: UserStatus;
  daily_limit: number;
  used_today: number;
  last_reset_date: string | null;
  // 积分字段
  points: number;
  total_recharged: number;
  total_consumed: number;
  created_at: string;
  updated_at: string;
}

export interface LoginLog {
  id: string;
  user_id: string;
  login_type: string;
  ip_address: string | null;
  created_at: string;
}

export interface AccessLog {
  id: string;
  user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface UsageLog {
  id: string;
  user_id: string;
  action: string;
  created_at: string;
}

// ── 积分系统 ──────────────────────────────────────────────────────────────────
export type PointTxType = 'consume' | 'recharge' | 'gift' | 'admin_adjust' | 'check_in' | 'refund';

export const POINT_TX_LABELS: Record<PointTxType, string> = {
  consume:      '消耗',
  recharge:     '充值',
  gift:         '赠送',
  admin_adjust: '管理员调整',
  check_in:     '签到',
  refund:       '退还',
};

export interface PointTransaction {
  id: string;
  user_id: string;
  type: PointTxType;
  amount: number;
  balance_after: number;
  description: string;
  related_id: string | null;
  created_at: string;
}

export type RechargeStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export interface RechargeOrder {
  id: string;
  order_no: string;
  user_id: string;
  package_name: string;
  points: number;
  amount: number; // 分
  status: RechargeStatus;
  payment_method: string;
  wechat_pay_url: string | null;
  transaction_id: string | null;
  created_at: string;
  paid_at: string | null;
  updated_at: string;
}

export interface CheckInRecord {
  id: string;
  user_id: string;
  check_in_date: string;
  points_earned: number;
  created_at: string;
}

// 充值套餐定义
export interface RechargePackage {
  id: string;
  name: string;
  points: number;
  amount: number;   // 元
  amountFen: number; // 分
  tag?: string;
}

export const RECHARGE_PACKAGES: RechargePackage[] = [
  { id: 'trial',   name: '体验包', points: 1000,  amount: 15,  amountFen: 1500  },
  { id: 'basic',   name: '基础包', points: 5000,  amount: 68,  amountFen: 6800  },
  { id: 'pro',     name: '专业包', points: 15000, amount: 188, amountFen: 18800, tag: '热门' },
  { id: 'team',    name: '团队包', points: 50000, amount: 568, amountFen: 56800, tag: '超值' },
];

// 功能积分消耗配置
export const POINTS_COST = {
  VIDEO_PER_SECOND: 150, // 视频生成 150积分/秒
  ANALYSIS:         30,  // 爆款分析 30积分/次
  TTS:              20,  // 声音处理 20积分/次
  CHECK_IN:         50,  // 签到奖励 50积分
} as const;
