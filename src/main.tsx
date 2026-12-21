import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './app/globals.css';
import Home from './app/Home';
import GameRoom from './app/game/[code]/GameRoom';
import { ensureAnonymousAuth, firebaseConfigError } from './lib/firebase';
import { matchGameRoute, navigate, useLocation } from './router';

function App() {
  const { pathname } = useLocation();
  const gameCode = matchGameRoute(pathname);
  const [uid, setUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(!firebaseConfigError);

  const connect = useCallback(() => {
    if (firebaseConfigError) return;
    setAuthLoading(true);
    setAuthError(null);
    ensureAnonymousAuth()
      .then((resolvedUid) => {
        setUid(resolvedUid);
        setAuthLoading(false);
      })
      .catch((err: unknown) => {
        console.error(err);
        setAuthError(err instanceof Error ? err.message : 'Unable to start anonymous session.');
        setAuthLoading(false);
      });
  }, []);

  useEffect(() => {
    connect();
  }, [connect]);

  useEffect(() => {
    if (pathname !== '/' && gameCode === null) {
      navigate('/', { replace: true });
    }
  }, [pathname, gameCode]);

  if (firebaseConfigError) {
    return (
      <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '1.5rem' }}>
        <div className="glass-panel" style={{ padding: '2rem', maxWidth: '460px', width: '100%', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', marginBottom: '0.75rem' }}>Setup Required</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>{firebaseConfigError}</p>
        </div>
      </main>
    );
  }

  if (authError) {
    return (
      <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '1.5rem' }}>
        <div className="glass-panel" style={{ padding: '2rem', maxWidth: '460px', width: '100%', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', marginBottom: '0.75rem', color: 'var(--error)' }}>Connection Failed</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginBottom: '1.25rem' }}>{authError}</p>
          <button type="button" className="btn btn-primary" onClick={connect}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (authLoading || !uid) {
    return (
      <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '1.5rem' }}>
        <p style={{ color: 'var(--text-secondary)' }}>Connecting...</p>
      </main>
    );
  }

  if (gameCode !== null) {
    return <GameRoom key={gameCode} code={gameCode} uid={uid} />;
  }

  return <Home uid={uid} />;
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
