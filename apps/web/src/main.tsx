import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { isAppHash, useHash } from './app/router';
import './index.css';

// O app financeiro só é baixado quando alguém abre #/app; a landing segue leve.
const FinanceApp = lazy(() => import('./app/FinanceApp'));

// Antes do app carregar ainda não há provedor de idioma: lemos a mesma preferência dele.
function bootLabel(): string {
  try { return localStorage.getItem('valyra_lang') === 'en' ? 'Loading Valyra…' : 'Carregando Valyra…'; } catch { return 'Carregando Valyra…'; }
}

function Root() {
  const hash = useHash();
  if (isAppHash(hash)) {
    return <Suspense fallback={<p className="app-boot">{bootLabel()}</p>}><FinanceApp /></Suspense>;
  }
  return <App />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
