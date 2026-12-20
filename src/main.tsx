import { t, loadAccountLanguage } from './i18n';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { CatalogProvider } from './hooks/useCatalog';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import './styles.css';
import './cinema.css';
import './pages/shelves.css';
import './components/ui/navigation.css';
import './pages/edition.css';
import { Projectionist } from './components/Projectionist';
import { bootstrap } from './services/session';
const root = ReactDOM.createRoot(document.getElementById('root')!);
async function start() {
  const slow = window.setTimeout(
    () =>
      root.render(
        <main className="session-wait" role="status">
          <Projectionist />
          <p>{t('Загрузка…')}</p>
        </main>,
      ),
    350,
  );
  try {
    await bootstrap();
    loadAccountLanguage();
  } catch {
    root.render(
      <main className="session-wait" role="alert">
        <Projectionist />
        <h1>{t('Сервер не отвечает')}</h1>
        <p>{t('Проверьте подключение к Frame и повторите попытку.')}</p>
        <button
          className="btn btn-primary"
          onClick={() => {
            root.render(
              <main className="session-wait" role="status">
                <Projectionist />
                <p>{t('Загрузка…')}</p>
              </main>,
            );
            void start();
          }}
        >
          {t('Повторить')}
        </button>
      </main>,
    );
    return;
  } finally {
    window.clearTimeout(slow);
  }

  root.render(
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
