import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { CatalogProvider } from './hooks/useCatalog';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import './styles.css';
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
