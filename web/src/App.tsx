import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import SerendipityBanner from './components/SerendipityBanner';
import StageLoader from './components/StageLoader';
import Moderation from './components/Moderation';
import NavBar from './components/NavBar';
import AdmirersPage from './pages/AdmirersPage';
import AuthPage from './pages/AuthPage';
import ChatPage from './pages/ChatPage';
import DiscoverPage from './pages/DiscoverPage';
import FreeTimePage from './pages/FreeTimePage';
import MatchesPage from './pages/MatchesPage';
import OnboardingPage from './pages/OnboardingPage';
import ProfilePage from './pages/ProfilePage';
import { cue } from './sound';
import { useAuth } from './state';

const Entrance = lazy(() => import('./entrance/Entrance'));

export default function App() {
  const { ready, signedIn, profile, moderator } = useAuth();

  const { pathname } = useLocation();
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (!status) return;
    cue('like');
    const timer = window.setTimeout(() => setStatus(''), 2100);
    return () => clearTimeout(timer);
  }, [status]);
  const notice = status && <div className="session-notice" role="status">✓ {status}</div>;

  if (!ready) {
    return (
      <div className="boot">
        <StageLoader label="UIT Match" />
      </div>
    );
  }

  if (!signedIn) {
    return (
      <Suspense
        fallback={
          <div className="boot">
            <StageLoader label="Opening UIT Match…" />
          </div>
        }
      >
        <Entrance>
          <AuthPage onSuccess={setStatus} />
        </Entrance>
      </Suspense>
    );
  }
  if (!profile?.isComplete) return <>{notice}<OnboardingPage /></>;

  return (
    <div className="site">
      {notice}
      <NavBar />
      <SerendipityBanner />
      <main key={pathname} className="stage">
        <Routes>
          <Route path="/" element={<Navigate to="/discover" replace />} />
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/admirers" element={<AdmirersPage />} />
          <Route path="/matches" element={<MatchesPage />} />
          <Route path="/matches/:id" element={<ChatPage />} />
          <Route path="/free-time" element={<FreeTimePage />} />
          {moderator && <Route path="/moderation" element={<Moderation />} />}
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/discover" replace />} />
        </Routes>
      </main>
    </div>
  );
}
