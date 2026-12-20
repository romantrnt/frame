import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { t } from '../../i18n';

type Option = { id: string; label: string };
export type SettingsSection = {
  id: string;
  label: string;
  icon: ReactNode;
  options?: Option[];
  value?: string;
  select?: (id: string) => void;
  content?: ReactNode;
  notice?: string;
};

export function PlayerSettings({
  sections,
  notices,
  compact,
  panelRef,
  close,
}: {
  sections: SettingsSection[];
  notices: string[];
  compact: boolean;
  panelRef: RefObject<HTMLDivElement | null>;
  close: () => void;
}) {
  const [sectionId, setSectionId] = useState<string | null>(null);
  const returnTo = useRef<string | null>(null);
  const section = sections.find((item) => item.id === sectionId);
  const activeId = section?.id;

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.scrollTop = 0;
    const options = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-setting-row]'));
    const target = activeId
      ? (options.find((button) => button.getAttribute('aria-pressed') === 'true') ??
        options[0] ??
        panel.querySelector<HTMLButtonElement>('.fp-settings-back'))
      : (options.find((button) => button.dataset.settingRow === returnTo.current) ?? options[0]);
    if (target) {
      target.focus({ preventScroll: true });
      panel.scrollTop = Math.max(0, target.offsetTop + target.offsetHeight - panel.clientHeight);
    }
  }, [activeId, panelRef]);

  const back = () => {
    returnTo.current = activeId ?? null;
    setSectionId(null);
  };

  return (
    <div
      ref={panelRef}
      className={compact ? 'fp-settings fp-settings-compact' : 'fp-settings'}
      tabIndex={-1}
      id="playback-settings"
      role="dialog"
      aria-label={t('Настройки воспроизведения')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (section) back();
          else close();
          return;
        }
        const rows = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>('[data-setting-row]'),
        );
        const index = rows.indexOf(event.target as HTMLElement);
        if (index < 0) return;
        const speed = section?.id === 'speed';
        const next = {
          ArrowLeft: speed ? Math.max(0, index - 1) : undefined,
          ArrowRight: speed ? Math.min(rows.length - 1, index + 1) : undefined,
          ArrowDown: (index + 1) % rows.length,
          ArrowUp: (index + rows.length - 1) % rows.length,
          Home: 0,
          End: rows.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        rows[next]?.focus();
        if (speed && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
          rows[next]?.click();
      }}
    >
      <div className="fp-settings-heading">
        {section && (
          <button className="fp-settings-back" type="button" aria-label={t('Назад')} onClick={back}>
            <ChevronLeft size={19} />
          </button>
        )}
        <strong>{section?.label ?? t('Настройки')}</strong>
        <button type="button" aria-label={t('Закрыть настройки')} onClick={close}>
          <X size={18} />
        </button>
      </div>
      {section ? (
        <>
          {section.options?.map((option) => (
            <button
              key={option.id}
              className="fp-setting-row fp-setting-choice"
              type="button"
              data-setting-row={option.id}
              aria-pressed={option.id === section.value}
              onClick={() => section.select?.(option.id)}
            >
              <span>{option.label}</span>
              {option.id === section.value && <Check size={17} />}
            </button>
          ))}
          {section.content}
          {section.notice && (
            <p className="fp-track-notice" role="status">
              {section.notice}
            </p>
          )}
        </>
      ) : (
        <>
          {sections.map((item) => (
            <button
              key={item.id}
              className="fp-setting-row fp-setting-category"
              type="button"
              data-setting-row={item.id}
              aria-label={item.label}
              aria-description={item.options?.find((option) => option.id === item.value)?.label}
              onClick={() => setSectionId(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
              <span className="fp-setting-current">
                {item.options?.find((option) => option.id === item.value)?.label}
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          {notices.map((notice) => (
            <p className="fp-track-notice" role="status" key={notice}>
              {notice}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
