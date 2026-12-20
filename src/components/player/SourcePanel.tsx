import { useEffect, useId, useState } from 'react';
import { canUseWebTorrent, hasServerEngine, type Transport } from './transports';
import type { MediaSource } from '../../services/contracts';

export function sourceLabel(source: MediaSource, index: number) {
  const label = [
    source.label,
    source.height && !source.label?.includes(source.height + 'p') ? source.height + 'p' : null,
    source.language?.toUpperCase(),
  ]
    .filter(Boolean)
    .join(' · ');
  if (label) return label;
  if (source.type === 'application/x-bittorrent') return `Раздача ${index + 1}`;
  if (source.type === 'application/vnd.apple.mpegurl') return 'Поток HLS';
  return `${source.type === 'video/webm' ? 'WebM' : 'MP4'} ${index + 1}`;
}

export function SourcePanel({
  chooseMode,
  chooseDirect,
}: {
  chooseMode: (mode: Transport, token?: string) => void;
  chooseDirect?: () => void;
}) {
  const [mode, setMode] = useState<Transport>(() => (canUseWebTorrent() ? 'browser' : 'local'));
  const [server, setServer] = useState(false);
  const [token, setToken] = useState('');
  const id = useId();
  const browser = canUseWebTorrent();
  useEffect(() => {
    const controller = new AbortController();
    void hasServerEngine(controller.signal).then((available) => {
      if (!controller.signal.aborted) setServer(available);
    });
    return () => controller.abort();
  }, []);
  return (
    <form
      className="fp-source-panel"
      aria-labelledby={id}
      onSubmit={(event) => {
        event.preventDefault();
        if (mode === 'local' && !token.trim()) return;
        chooseMode(mode, mode === 'local' ? token.trim() : undefined);
        setToken('');
      }}
    >
      <h2 id={id}>Способ воспроизведения</h2>
      <fieldset>
        <legend className="sr-only">Подключение к раздаче</legend>
        {browser && (
          <label>
            <input
              type="radio"
              name={id}
              checked={mode === 'browser'}
              onChange={() => setMode('browser')}
            />
            <span>
              <strong>В браузере</strong>Через WebRTC. Для источника нужны совместимые раздающие.
            </span>
          </label>
        )}
        <label>
          <input
            type="radio"
            name={id}
            checked={mode === 'local'}
            onChange={() => setMode('local')}
          />
          <span>
            <strong>На этом устройстве</strong>Через установленный движок Frame для BitTorrent.
          </span>
        </label>
        {server && (
          <label>
            <input
              type="radio"
              name={id}
              checked={mode === 'server'}
              onChange={() => setMode('server')}
            />
            <span>
              <strong>На сервере</strong>Движок на сервере скачивает и передаёт видео. Учитывается
              трафик сервера.
            </span>
          </label>
        )}
      </fieldset>
      {mode === 'local' && (
        <label className="fp-engine-code">
          Код подключения
          <input
            type="password"
            required
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
            maxLength={256}
          />
        </label>
      )}
      <p>
        {mode === 'server'
          ? 'Трекер и раздающие видят IP-адрес сервера. Сервер может отдавать скачанные части другим участникам.'
          : 'Трекер и раздающие видят ваш IP-адрес. Устройство может отдавать скачанные части другим участникам.'}
      </p>
      <div className="fp-source-actions">
        <button type="submit">Подключиться к раздаче</button>
        {chooseDirect && (
          <button type="button" onClick={chooseDirect}>
            Использовать прямой поток
          </button>
        )}
      </div>
    </form>
  );
}
