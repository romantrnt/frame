import { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { t } from '../i18n';

export const recoveryCodePattern = /^frame-[A-Za-z0-9_-]{43}$/;

function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = '';
}

export function AccessRecovery({ code, onDone }: { code?: string; onDone: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const manual = useRef<HTMLElement>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'manual'>('idle');

  useEffect(() => {
    const element = modal.current;
    element?.showModal();
    heading.current?.focus();
    if (code) window.addEventListener('beforeunload', warnBeforeUnload);
    return () => {
      if (element?.open) element.close();
      window.removeEventListener('beforeunload', warnBeforeUnload);
    };
  }, [code]);

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopyStatus('copied');
    } catch {
      const element = manual.current;
      const selection = window.getSelection();
      if (element && selection) {
        const range = document.createRange();
        range.selectNodeContents(element);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setCopyStatus('manual');
    }
  }

  function finish() {
    window.removeEventListener('beforeunload', warnBeforeUnload);
    modal.current?.close();
    onDone();
  }

  return (
    <dialog
      ref={modal}
      className="account-dialog recovery-receipt"
      aria-labelledby="recovery-title"
      aria-describedby="recovery-help"
      onCancel={(event) => event.preventDefault()}
    >
      <h2 ref={heading} id="recovery-title" tabIndex={-1}>
        {t('Код восстановления')}
      </h2>
      <p id="recovery-help" className="account-dialog-description">
        {code
          ? t(
              'Сохраните этот код в менеджере паролей. Он показывается один раз. Код позволяет сменить пароль.',
            )
          : t(
              'Код не удалось показать. Откройте аккаунт и выпустите новый код, чтобы восстановить доступ в будущем.',
            )}
      </p>
      {code && (
        <code ref={manual} className="recovery-secret" aria-label={t('Код восстановления')}>
          {code}
        </code>
      )}
      <p className="recovery-feedback" role="status">
        {copyStatus === 'copied'
          ? t('Код скопирован.')
          : copyStatus === 'manual'
            ? t('Скопируйте выделенный код вручную.')
            : ''}
      </p>
      <div className="account-dialog-actions">
        {code && (
          <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
            <Copy aria-hidden="true" />
            {t('Скопировать код')}
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={finish}>
          {t('Готово')}
        </button>
      </div>
    </dialog>
  );
}
