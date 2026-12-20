import { t } from './i18n';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { CatalogProvider } from './hooks/useCatalog';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import './styles.css';
import './cinema.css';
import './pages/shelves.css';
import { bootstrap } from './services/session';
async function start() {
  try {
    await bootstrap();
  } catch {
    const root = document.getElementById('root')!;
    root.innerHTML =
      '<div class="page-container"><h1>' +
      t('Сервер не отвечает') +
      '</h1><p>' +
      t('Проверьте подключение к Frame и повторите попытку.') +
      '</p><button class="btn btn-primary">' +
      t('Повторить') +
      '</button></div>';
    root.querySelector('button')!.onclick = () => location.reload();
    return;
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <HashRouter>
          <CatalogProvider>
            <App />
          </CatalogProvider>
        </HashRouter>
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
void start();
