import { t } from '../i18n';
import { useState, useEffect, useRef, type FormEvent } from 'react';
import { Film, Upload, UsersRound, X } from 'lucide-react';
import { request } from '../services/session';
import {
  type PlaybackManifest,
  type MediaSource,
  type Show,
  type Episode,
  showSchema,
  playbackSchema,
  sourceSchema,
} from '../services/contracts';
import { TvImport } from './TvImport';

type Catalog = { items: Show[]; playback: PlaybackManifest[] };
type User = { username: string; admin: boolean };
function message(error: unknown) {
  if (error instanceof TypeError || !(error instanceof Error))
    return 'Не удалось выполнить запрос.';
  return error.message;
}

function translateError(error: string) {
  const validation = /^Проверьте поле «([^»]+)»\./.exec(error);
  if (!validation) return t(error);
  const original = `Проверьте поле «${validation[1]}».`;
  const localized = t('Проверьте поле «{field}».', { field: validation[1] });
  return localized === original ? error : localized;
}
const tokens = (value: string) =>
  value
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
const blank = '/assets/fallback.svg';
const key = (v: { season: number; episode: number }) => v.season + '-' + v.episode;
function empty(): Show {
  const id = 'film-' + crypto.randomUUID();
  const e: Episode = {
    id: id + '-1',
    showId: id,
    title: '',
    season: 1,
    episode: 0,
    durationSeconds: null,
    thumbnail: blank,
    availability: 'unavailable',
  };
  return {
    id,
    title: '',
    originalTitle: '',
    duration: 1,
    year: new Date().getFullYear(),
    type: 'movie',
    genres: [],
    cast: [],
    age: '',
    rating: 0,
    description: '',
    tagline: '',
    color: '#e4c49f',
    poster: blank,
    backdrop: blank,
    seasons: 1,
    episodes: [e],
    episodeNames: [],
    availableSeasons: [1],
    visible: true,
  };
}

export async function downloadCatalog() {
  const data = await request<Catalog>('/admin/export');
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'frame-catalog.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Editor({
  item,
  playback,
  save,
  busy,
}: {
  item: Show;
  playback: PlaybackManifest[];
  save: (v: Catalog) => Promise<void>;
  busy: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const sourceRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    formRef.current?.querySelector('input')?.focus({ preventScroll: true });
    formRef.current?.scrollIntoView({ block: 'start' });
  }, [item]);
  const [episodes, setEpisodes] = useState(item.episodes);
  const [selected, select] = useState(item.episodes[0] ? key(item.episodes[0]) : '');
  const [media, setMedia] = useState(playback.filter((p) => p.showId === item.id));
  const [error, fail] = useState('');
  const [type, changeType] = useState(item.type);
  const current = episodes.find((e) => key(e) === selected);
  const manifest = media.find((p) => key(p) === selected);
  function sources(next: MediaSource[]) {
    if (!current) return;
    const rest = media.filter((p) => key(p) !== selected);
    if (next.length)
      rest.push({
        ...manifest,
        showId: item.id,
        season: current.season,
        episode: current.episode,
        title: current.title || item.title,
        durationSeconds: current.durationSeconds,
        isDemo: false,
        tracks: manifest?.tracks ?? [],
        sources: next,
      });
    setMedia(rest);
  }
  function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const src = String(form.get('src')).trim();
    const ext = src.toLowerCase().split(/[?#]/)[0];
    const parsed = sourceSchema.safeParse({
      src,
      type: src.startsWith('magnet:?')
        ? 'application/x-bittorrent'
        : ext.endsWith('.m3u8')
          ? 'application/vnd.apple.mpegurl'
          : ext.endsWith('.webm')
            ? 'video/webm'
            : 'video/mp4',
      label: String(form.get('label')).trim() || undefined,
      file: form.get('file') ? Number(form.get('file')) : undefined,
      height: form.get('height') ? Number(form.get('height')) : undefined,
    });
    if (!parsed.success || src.startsWith('http:'))
      return fail(
        'Укажите HTTPS, путь /media/ или magnet с хешем v1. Индекс файла применим только к раздачам.',
      );
    if (manifest?.sources.some((s) => s.src === src && s.file === parsed.data.file))
      return fail('Этот источник уже есть.');
    sources([...(manifest?.sources || []), parsed.data]);
    fail('');
    event.currentTarget.reset();
  }
  function addEpisode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const season = Number(form.get('season')),
      episode = Number(form.get('episode')) - 1;
    if (sourceRef.current?.value.trim())
      return fail('Сначала прикрепите источник к текущей серии.');
    if (episodes.some((e) => e.season === season && e.episode === episode))
      return fail('Эта серия уже есть.');
    const e: Episode = {
      id: item.id.slice(0, 100) + '-s' + season + '-e' + episode,
      showId: item.id,
      season,
      episode,
      title: String(form.get('name')).trim() || 'Серия ' + (episode + 1),
      thumbnail: item.backdrop,
      availability: 'unavailable',
      durationSeconds: null,
    };
    setEpisodes([...episodes, e].sort((a, b) => a.season - b.season || a.episode - b.episode));
    select(key(e));
    fail('');
    event.currentTarget.reset();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    fail('');
    const form = new FormData(event.currentTarget);
    if (sourceRef.current?.value.trim()) {
      sourceRef.current.focus();
      return fail('Сначала нажмите «Прикрепить источник» или очистите поле видео.');
    }
    const value = (name: string) => String(form.get(name) || '').trim();
    const title = value('title'),
      year = Number(form.get('year')),
      duration = Number(form.get('duration'));
    const poster = value('poster') || blank,
      backdrop = value('backdrop') || poster;
    const mapped = episodes.map((e) => ({
      ...e,
      thumbnail: e.thumbnail === item.backdrop || type === 'movie' ? backdrop : e.thumbnail,
      title: type === 'movie' ? title : e.title || 'Серия ' + (e.episode + 1),
      durationSeconds:
        type === 'movie' && duration !== item.duration ? duration * 60 : e.durationSeconds,
    }));
    const seasons = [...new Set(mapped.map((e) => e.season))];
    const result = showSchema.safeParse({
      ...item,
      type,
      title,
      year,
      duration,
      originalTitle: value('originalTitle') || title,
      description: value('description'),
      age: value('age'),
      rating: Number(value('rating')),
      genres: tokens(value('genres')),
      cast: tokens(value('cast')),
      directors: tokens(value('directors')),
      poster,
      backdrop,
      trailer: value('trailer') || undefined,
      episodes: mapped,
      episodeNames: mapped.map((e) => e.title),
      availableSeasons: seasons,
      seasons: Math.max(item.seasons, ...seasons),
    });
    if (!result.success)
      return fail(
        t('Проверьте поля карточки ({field}).', { field: result.error.issues[0].path.join('.') }),
      );
    const updated = media.map((p) => {
      const e = mapped.find((e) => key(e) === key(p));
      return {
        ...p,
        title: e?.title || title,
        poster: e?.thumbnail ?? backdrop,
        durationSeconds: e?.durationSeconds ?? null,
      };
    });
    if (
      updated.some(
        (p) => !mapped.some((e) => key(e) === key(p)) || !playbackSchema.safeParse(p).success,
      )
    )
      return fail(
        'После обновления не удаётся сопоставить все источники с сериями. Проверьте экспорт JSON.',
      );
    await save({ items: [result.data], playback: updated });
  }
  return (
    <section className="frame-editor" aria-label={t('Редактор карточки')}>
      <h3 className="editor-title">
        {item.title ? t('Редактировать карточку') : t('Новая карточка')}
      </h3>
      <form ref={formRef} id="title-edit" className="frame-form edit-grid" onSubmit={submit}>
        <label>
          {t('Название')}
          <input name="title" defaultValue={item.title} required maxLength={300} />
        </label>
        <label>
          {t('Оригинальное название')}
          <input name="originalTitle" defaultValue={item.originalTitle} />
        </label>
        <label>
          {t('Тип')}
          <select
            value={type}
            disabled={episodes.length > 1 || !!item.title}
            onChange={(e) => changeType(e.target.value as Show['type'])}
          >
            <option value="movie">{t('Фильм')}</option>
            <option value="series">{t('Сериал')}</option>
          </select>
        </label>
        <label>
          {t('Год')}
          <input
            type="number"
            name="year"
            defaultValue={item.year}
            required
            min={1880}
            max={2200}
          />
        </label>
        <label>
          {t('Длительность, мин')}
          <input type="number" name="duration" defaultValue={item.duration} min={1} required />
        </label>
        <label>
          {t('Жанры через запятую')}
          <input name="genres" defaultValue={item.genres.join(', ')} />
        </label>
        <label>
          {t('Рейтинг')}
          <input
            type="number"
            step="0.1"
            min="0"
            max="10"
            name="rating"
            defaultValue={item.rating || ''}
          />
        </label>
        <label>
          {t('Возраст')}
          <input name="age" maxLength={20} defaultValue={item.age} />
        </label>
        <label>
          {t('Режиссёры')}
          <input name="directors" defaultValue={item.directors?.join(', ')} />
        </label>
        <label>
          {t('В ролях')}
          <input name="cast" defaultValue={item.cast.join(', ')} />
        </label>
        <label>
          {t('Постер')}
          <input name="poster" defaultValue={item.poster === blank ? '' : item.poster} />
        </label>
        <label>
          {t('Фон')}
          <input name="backdrop" defaultValue={item.backdrop === blank ? '' : item.backdrop} />
        </label>
        <label>
          {t('Ссылка на трейлер')}
          <input name="trailer" defaultValue={item.trailer} />
        </label>
        <label className="wide">
          {t('Описание')}
          <textarea name="description" rows={3} defaultValue={item.description} />
        </label>
      </form>
      <h3>{t('Источники видео')}</h3>
      {type === 'series' && (
        <>
          <label>
            {t('Серия')}
            <select
              value={selected}
              onChange={(e) => {
                if (sourceRef.current?.value.trim())
                  return fail('Прикрепите источник перед выбором другой серии.');
                select(e.target.value);
              }}
            >
              {episodes.map((e) => (
                <option key={e.id} value={key(e)}>
                  {e.season} × {e.episode + 1} {e.title}
                </option>
              ))}
            </select>
          </label>
          <form className="frame-form edit-grid" onSubmit={addEpisode}>
            <label>
              {t('Сезон')}
              <input
                type="number"
                name="season"
                defaultValue={current?.season || 1}
                required
                min="1"
                max="200"
              />
            </label>
            <label>
              {t('Номер серии')}
              <input type="number" name="episode" min="1" max="10000" required />
            </label>
            <label>
              {t('Название серии')}
              <input name="name" maxLength={300} />
            </label>
            <button className="btn btn-secondary">{t('Добавить серию')}</button>
          </form>
        </>
      )}
      {manifest?.sources.map((s, i) => (
        <div className="source-entry" key={i}>
          <span>
            {s.label || s.type} {s.height && s.height + 'p'}
            <small>
              {s.src.split('?')[0]}
              {s.type === 'application/x-bittorrent' && s.src.split('&')[0].slice(-10)}
            </small>
          </span>
          <button
            type="button"
            className="text-button"
            onClick={() => sources(manifest.sources.filter((_, idx) => idx !== i))}
          >
            {t('Убрать')}
          </button>
        </div>
      ))}
      {current && (
        <form className="frame-form edit-grid" onSubmit={attach}>
          <label className="wide">
            {t('Видео MP4, WebM, HLS или magnet')}
            <input
              ref={sourceRef}
              name="src"
              placeholder={t('https://… или /media/film.mp4')}
              required
              maxLength={4096}
            />
          </label>
          <label>
            {t('Название источника')}
            <input name="label" maxLength={80} placeholder={t('Оригинал')} />
          </label>
          <label>
            {t('Высота в пикселях')}
            <input name="height" type="number" min="1" placeholder="1080" />
          </label>
          <label>
            {t('Индекс файла в раздаче')}
            <input type="number" min={0} name="file" placeholder={t('Авто')} />
          </label>
          <button className="btn btn-secondary">{t('Прикрепить источник')}</button>
        </form>
      )}
      <p>
        {t(
          'Добавляйте только разрешённые материалы. Ссылки будут доступны зрителям. Первая запись открывается по умолчанию.',
        )}
      </p>
      {error && <p role="alert">{translateError(error)}</p>}
      <button type="submit" form="title-edit" className="btn btn-primary" disabled={busy}>
        {t('Сохранить карточку и источники')}
      </button>
    </section>
  );
}

export function Management({ notify }: { notify: (s: string) => void }) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [users, setUsers] = useState<User[]>([]);
  const [page, setPage] = useState('');
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [item, edit] = useState<Show>();
  const picker = useRef<HTMLSelectElement>(null);
  const [revision, bump] = useState(0);
  useEffect(() => {
    if (!page) return;
    const c = new AbortController();
    const params = { signal: c.signal };
    if (page === 'users')
      void request<{ users: User[] }>('/admin/users', undefined, 'GET', params)
        .then((data) => setUsers(data.users))
        .catch((e) => !c.signal.aborted && fail(message(e)));
    else
      void request<Catalog>('/admin/export', undefined, 'GET', params)
        .then(setCatalog)
        .catch((e) => !c.signal.aborted && fail(message(e)));
    return () => c.abort();
  }, [page]);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    fail('');
    try {
      await action();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function save(data: Catalog) {
    if (!data.items?.length || !Array.isArray(data.playback))
      return fail('Нужны массивы items и playback из экспорта Frame.');
    if (
      !item &&
      !confirm(
        t('Загрузить записей: {count}? У совпадающих ID заменятся карточка и все источники.', {
          count: data.items.length,
        }),
      )
    )
      return;
    if (
      item &&
      !catalog?.items.some((s) => s.id === item.id) &&
      catalog?.items.some(
        (s) =>
          s.year === data.items[0].year &&
          s.originalTitle.toLowerCase() === data.items[0].originalTitle.toLowerCase(),
      )
    )
      return fail('Такая запись уже есть. Выберите её в списке.');
    await run(async () => {
      const updated = await request<Catalog>('/admin/import', data);
      setCatalog(updated);
      edit(undefined);
      setPage('');
      window.dispatchEvent(new Event('frame:catalog-updated'));
      notify(t('Каталог сохранён'));
    });
  }
  return (
    <div className="management">
      <div className="manage-tabs">
        {[
          { id: 'sources', label: t('Карточки и источники'), Icon: Film },
          { id: 'import', label: t('Импорт JSON'), Icon: Upload },
          { id: 'users', label: t('Пользователи'), Icon: UsersRound },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            className="btn btn-secondary"
            disabled={busy}
            aria-pressed={page === id}
            onClick={() => {
              fail('');
              edit(undefined);
              setPage(page === id ? '' : id);
            }}
          >
            <Icon aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      {page === 'sources' && catalog && (
        <div className="frame-form manage-panel">
          <div className="manage-picker-bar">
            <label>
              {t('Произведение')}
              <select
                ref={picker}
                value={item?.id || ''}
                onChange={(e) => edit(catalog.items.find((s) => s.id === e.target.value))}
              >
                <option value="">{t('Выберите из каталога')}</option>
                {catalog.items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.year})
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-secondary" onClick={() => edit(empty())}>
              {t('Создать карточку')}
            </button>
          </div>
          <TvImport
            items={catalog.items}
            onSelect={(s) => {
              bump((n) => n + 1);
              edit({ ...s });
            }}
          />
          {item && (
            <div className="manage-editor-sheet">
              <button
                type="button"
                aria-label={t('Закрыть редактор')}
                className="icon-btn manage-editor-close"
                onClick={() => {
                  edit(undefined);
                  picker.current?.focus();
                }}
                disabled={busy}
              >
                <X aria-hidden="true" />
              </button>
              <Editor
                key={item.id + '-' + revision}
                busy={busy}
                item={item}
                playback={catalog.playback}
                save={save}
              />
            </div>
          )}
        </div>
      )}
      {page === 'import' && (
        <label className="frame-form">
          {t('JSON из экспорта Frame')}
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = '';
              if (file.size > 8388608) return fail('Размер файла больше 8 МБ.');
              try {
                await save(JSON.parse(await file.text()));
              } catch {
                fail('Ошибка чтения JSON.');
              }
            }}
          />
        </label>
      )}
      {page === 'users' && (
        <>
          <form
            className="frame-form edit-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              void run(async () => {
                const data = await request<{ user: User }>(
                  '/admin/users',
                  Object.fromEntries(new FormData(form)),
                );
                setUsers([...users, data.user]);
                form.reset();
                notify(t('Пользователь добавлен'));
              });
            }}
          >
            <label>
              {t('Логин')}
              <input
                name="username"
                required
                pattern="[A-Za-z0-9][A-Za-z0-9_.\-]{2,39}"
                placeholder={t('От 3 латинских букв или цифр')}
                autoComplete="off"
              />
            </label>
            <label>
              {t('Пароль')}
              <input
                type="password"
                name="password"
                required
                minLength={12}
                maxLength={200}
                autoComplete="new-password"
                placeholder={t('От 12 символов')}
              />
            </label>
            <button disabled={busy} className="btn btn-primary">
              {t('Создать аккаунт')}
            </button>
          </form>
          {users.map((u) => (
            <div key={u.username} className="source-entry">
              {u.username}
              {u.admin ? (
                ' · ' + t('Администратор')
              ) : (
                <button
                  disabled={busy}
                  className="text-button"
                  onClick={() => {
                    if (
                      confirm(
                        t('Удалить аккаунт {username} с историей и коллекцией?', {
                          username: u.username,
                        }),
                      )
                    )
                      void run(async () => {
                        await request(
                          '/admin/users/' + encodeURIComponent(u.username),
                          undefined,
                          'DELETE',
                        );
                        setUsers(users.filter((v) => v.username !== u.username));
                      });
                  }}
                >
                  {t('Удалить')}
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {error && <p role="alert">{translateError(error)}</p>}
    </div>
  );
}
