import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import IntersectObserver from '@/components/common/IntersectObserver';
import { AuthProvider } from '@/contexts/AuthContext';
import { routes } from './routes';

const App: React.FC = () => {
  // Vite base 形如 "/ecommerce/"；Router basename 去掉尾斜杠
  const basename = (import.meta.env.BASE_URL || "/").replace(/\/$/, "") || "/";
  const embedded =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('embed') === '1' ||
      window.self !== window.top);

  useEffect(() => {
    if (!embedded) return;
    document.documentElement.classList.add('ecom-embed');
    return () => document.documentElement.classList.remove('ecom-embed');
  }, [embedded]);

  return (
    <Router basename={basename === "/" ? undefined : basename}>
      <AuthProvider>
        <IntersectObserver />
        <div className={embedded ? 'flex flex-col h-full min-h-0' : 'flex flex-col min-h-screen'}>
          <main className={embedded ? 'flex-1 min-h-0 flex flex-col' : 'flex-grow'}>
            <Routes>
              {routes.map((route, index) => (
                <Route key={index} path={route.path} element={route.element} />
              ))}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </AuthProvider>
    </Router>
  );
};

export default App;
