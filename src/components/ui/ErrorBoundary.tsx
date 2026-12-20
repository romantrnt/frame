import { t } from '../../i18n';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCw } from 'lucide-react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error(error, info.componentStack);
    window.dispatchEvent(new CustomEvent('frame:error', { detail: { message: error.message } }));
  }
  render() {
    if (this.state.failed)
      return (
        <section className="page-container empty-state" role="alert">
          <h1>{t('Не удалось открыть страницу')}</h1>
          <p>{t('Попробуй перезагрузить её. Сохранённые фильмы останутся в коллекции.')}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            <RotateCw size={18} />
            {t('Перезагрузить')}
          </button>
        </section>
      );
    return this.props.children;
  }
}
