import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

/** 积分不足时的返回值 */
export interface PointsCheckResult {
  enough: boolean;
  current: number;
  required: number;
}

export function usePermission() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();

  /** 检查登录状态，未登录则跳转 /login，返回 false */
  const checkLogin = (): boolean => {
    if (!user || !profile) {
      navigate('/login');
      return false;
    }
    return true;
  };

  /**
   * 检查积分是否足够
   * - 未登录：跳转登录页，返回 null
   * - 已登录但积分不足：返回 { enough: false, current, required }
   * - 已登录且积分足够：返回 { enough: true, current, required }
   */
  const checkPoints = (requiredPoints: number): PointsCheckResult | null => {
    if (!checkLogin()) return null;
    const current = profile!.points;
    return {
      enough:   current >= requiredPoints,
      current,
      required: requiredPoints,
    };
  };

  return { checkLogin, checkPoints, profile, isAuthenticated: !!user };
}
