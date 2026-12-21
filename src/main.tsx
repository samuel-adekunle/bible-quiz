import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import './app/globals.css';
import Home from './app/Home';
import GameRoom from './app/game/[code]/GameRoom';
import { matchGameRoute, navigate, useLocation } from './router';

function App() {
  const { pathname, searchParams } = useLocation();
  const gameCode = matchGameRoute(pathname);

  useEffect(() => {
    if (pathname !== '/' && gameCode === null) {
      navigate('/', { replace: true });
    }
  }, [pathname, gameCode]);

  if (gameCode !== null) {
    const isHost = searchParams.get('host') === 'true';
    return <GameRoom key={gameCode} code={gameCode} isHost={isHost} />;
  }

  return <Home />;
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
