import { t } from '../i18n';
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import type { Show } from '../services/contracts';
import {
  findTvmazeMatch,
  loadTvmazeShow,
  searchTvmazeShows,
  tvmazeShowUrl,
  type TvmazeHit,
} from '../services/tvmaze';
import './tv-import.css';

type Props = { items: readonly Show[]; onSelect: (show: Show) => void };
type Phase = 'idle' | 'search' | 'details' | 'success';
const FALLBACK = '/assets/fallback.svg';
function showFallback(event: SyntheticEvent<HTMLImageElement>) {
  if (event.currentTarget.getAttribute('src') !== FALLBACK) event.currentTarget.src = FALLBACK;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.name !== 'ZodError'
    ? error.message
    : 'Не удалось подготовить данные сериала. Попробуйте другой результат.';
}

export function TvImport({ items, onSelect }: Props) {
  const titleId = useId();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [didSearch, setDidSearch] = useState(false);
  const [results, setResults] = useState<TvmazeHit[]>([]);
  const [selected, setSelected] = useState<Show>();
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const previewAction = useRef<HTMLButtonElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  const latestItems = useRef(items);
  latestItems.current = items;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (selected) previewAction.current?.focus();
  }, [selected]);

  function begin(next: 'search' | 'details') {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPhase(next);
    setError('');
    setSelected(undefined);
    return controller;
  }

  async function search() {
    if (query.trim().length < 2) return;
    const controller = begin('search');
    setDidSearch(false);
    setResults([]);
    try {
      const matches = await searchTvmazeShows(query, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setResults(matches);
      setDidSearch(true);
    } catch (error) {
      if (!controller.signal.aborted) setError(errorMessage(error));
    } finally {
      if (active.current === controller) {
        setPhase('idle');
        active.current = null;
      }
    }
  }

  async function load(hit: TvmazeHit, refresh: boolean) {
    const controller = begin('details');
    try {
      const show = await loadTvmazeShow(hit.id, latestItems.current, {
        signal: controller.signal,
        refresh,
      });
      if (controller.signal.aborted) return;
      setSelected(show);
      setPhase('success');
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(errorMessage(error));
        setPhase('idle');
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  function match(hit: TvmazeHit) {
    try {
      return findTvmazeMatch(items, hit.id, hit.name, hit.year);
    } catch {
      return undefined;
    }
  }

  const working = phase === 'search' || phase === 'details';
  return (
    <section className="tv-import" aria-labelledby={titleId}>
      <h2 id={titleId}>{t('Импорт из TVmaze')}</h2>
      <label htmlFor={searchId}>{t('Название сериала')}</label>
      <div className="tv-search">
        <input
          id={searchId}
          type="search"
          ref={queryInput}
          placeholder={t('Например, Во все тяжкие')}
          value={query}
          maxLength={200}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (phase !== 'search') void search();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void search()}
          disabled={query.trim().length < 2 || phase === 'search'}
        >
          {t('Найти')}
        </button>
      </div>
      <div className="tv-note">
        <a href="https://www.tvmaze.com/api" target="_blank" rel="noreferrer">
          TVmaze
        </a>
        {' · '}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
          CC BY-SA
        </a>
        <p>
          {t('Указывайте источник и сохраняйте лицензию при распространении изменённых данных.')}
        </p>
      </div>
      {working && (
        <div className="tv-feedback">
          <span role="status">
            {phase === 'search' ? t('Ищем сериалы…') : t('Загружаем сезоны и актёров…')}
          </span>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              active.current?.abort();
              active.current = null;
              setPhase('idle');
            }}
          >
            {t('Отменить')}
          </button>
        </div>
      )}
      {error && (
        <p className="tv-error" role="alert">
          {t(error)}
        </p>
      )}
      {didSearch && results.length === 0 && (
        <p role="status">{t('Ничего не найдено. Попробуйте оригинальное название.')}</p>
      )}
      {results.length > 0 && !selected && (
        <ul className="tv-results" aria-label={t('Сериалы TVmaze')}>
          {results.map((hit) => {
            const existing = match(hit);
            const label = existing ? t('Обновить данные') : t('Выбрать');
            return (
              <li key={hit.id} className="tv-result">
                <img src={hit.poster ?? FALLBACK} alt="" loading="lazy" onError={showFallback} />
                <div>
                  <strong>{hit.name}</strong>
                  {hit.year && <span>{hit.year}</span>}
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-label={t('{action} «{name}»{year}', {
                    action: label,
                    name: hit.name,
                    year: hit.year ? `, ${hit.year}` : '',
                  })}
                  onClick={() => void load(hit, Boolean(existing))}
                  disabled={working}
                >
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {selected && selected.tvmazeId && (
        <div className="tv-preview">
          <img src={selected.poster} alt="" onError={showFallback} />
          <div>
            <strong>{selected.title}</strong>
            <p>
              {t('{year} · {seasons} сез. · {episodes} сер.', {
                year: selected.year,
                seasons: selected.availableSeasons.length,
                episodes: selected.episodes.length,
              })}
            </p>
            {selected.cast.length > 0 && <p>{selected.cast.slice(0, 4).join(', ')}</p>}
            <a href={tvmazeShowUrl(selected.tvmazeId)} target="_blank" rel="noreferrer">
              {t('Открыть в TVmaze')}
            </a>
            <div className="tv-preview-actions">
              <button
                type="button"
                className="btn btn-secondary"
                ref={previewAction}
                onClick={() => onSelect(selected)}
              >
                {t('Открыть в редакторе')}
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setSelected(undefined);
                  queryInput.current?.focus();
                }}
              >
                {t('К результатам')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
