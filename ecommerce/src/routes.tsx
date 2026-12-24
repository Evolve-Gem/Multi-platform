import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import HistoryPage from './pages/HistoryPage';
import FreeCreatePage from './pages/FreeCreatePage';
import JimengPage from './pages/JimengPage';
import LoginPage from './pages/LoginPage';
import FeishuCallback from './pages/FeishuCallback';
import AppLayout from './components/layouts/AppLayout';
import { ProtectedRoute } from './components/common/ProtectedRoute';

/** 即梦页：生产已开放（上线 2026-12-22） */
const jimengRoute = {
  name: '即梦',
  path: '/jimeng',
  element: (
    <ProtectedRoute>
      <AppLayout>
        <JimengPage />
      </AppLayout>
    </ProtectedRoute>
  ),
  public: true,
};

export interface RouteConfig {
  name: string;
  path: string;
  element: ReactNode;
  visible?: boolean;
  public?: boolean;
}

/** 自由创作 + 历史记录；飞书鉴权由 ProtectedRoute 按开关决定是否强制登录 */
export const routes: RouteConfig[] = [
  {
    name: '首页',
    path: '/',
    element: <Navigate to="/free" replace />,
    public: true,
    visible: false,
  },
  {
    name: '自由创作',
    path: '/free',
    element: (
      <ProtectedRoute>
        <AppLayout>
          <FreeCreatePage />
        </AppLayout>
      </ProtectedRoute>
    ),
    public: true,
  },
  {
    name: '历史记录',
    path: '/history',
    element: (
      <ProtectedRoute>
        <AppLayout>
          <HistoryPage />
        </AppLayout>
      </ProtectedRoute>
    ),
    public: true,
  },
  jimengRoute,
  {
    name: '登录',
    path: '/login',
    element: <LoginPage />,
    public: true,
    visible: false,
  },
  {
    name: '飞书回调',
    path: '/auth/feishu/callback',
    element: <FeishuCallback />,
    public: true,
    visible: false,
  },
];
