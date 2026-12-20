import { useEffect, useRef, useState, type RefObject } from 'react';
import { ScanLine, Link2, Check, X } from 'lucide-react';
import { deviceKey } from '../services/session';
import { formatPlaybackTime } from '../components/player/useMediaPlayback';
import { t } from '../i18n';

type Moment = { time: number; image?: string };
function read(key: string): Moment[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(data)
      ? data
          .filter(
            (v) =>
              v &&
              Number.isInteger(v.time) &&
              v.time >= 0 &&
              (!v.image ||
                (typeof v.image === 'string' && v.image.startsWith('data:image/jpeg;base64,'))),
          )
          .slice(0, 24)
      : [];
  } catch {
    return [];
  }
}
function capture(video: HTMLVideoElement) {
  try {
    if (
      !video.videoWidth ||
      !video.videoHeight ||
      !video.currentSrc.startsWith(location.origin + '/')
    )
      return;
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = Math.round((192 * video.videoHeight) / video.videoWidth);
    if (canvas.height > 384) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.68);
  } catch {
    return;
  }
}

export function Moments({
  identity,
  host,
  notify,
}: {
  identity: string;
  host: RefObject<HTMLDivElement | null>;
  notify: (s: string) => void;
}) {
  const key = deviceKey('frame:moments:' + JSON.stringify([null, identity]));
  const [points, setPoints] = useState(() => read(key));
  const [ready, setReady] = useState(false);
  const [feedback, setFeedback] = useState<'save' | 'copy'>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function confirmAction(action: 'save' | 'copy') {
    clearTimeout(timer.current);
    setFeedback(action);
    timer.current = setTimeout(() => setFeedback(undefined), 1800);
  }
  const media = () => host.current?.querySelector<HTMLVideoElement>('.fp-player > video');
  function save(next: Moment[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setPoints(next);
      return true;
    } catch {
      notify(t('Не удалось сохранить момент в браузере'));
      return false;
    }
  }
  function add() {
    const v = media();
    if (!v || v.readyState < 2 || v.seeking) return;
    const time = Math.floor(v.currentTime);
    if (points.some((p) => p.time === time)) {
      notify(t('Момент уже сохранён'));
      return;
    }
    if (points.length >= 24) {
      notify(t('Удали один из 24 моментов, чтобы сохранить новый'));
      return;
    }
    if (save([...points, { time, image: capture(v) }].sort((a, b) => a.time - b.time))) {
      confirmAction('save');
      notify(t('Момент сохранён на устройстве · {time}', { time: formatPlaybackTime(time) }));
    }
  }
  async function share() {
    const video = media();
    if (!video) return;
    const time = Math.floor(video.currentTime);
    const url = new URL(location.href);
    const [route, query] = url.hash.split('?');
    const params = new URLSearchParams(query);
    params.delete('autoplay');
    params.set('t', String(time));
    url.hash = route + '?' + params;
    try {
      await navigator.clipboard.writeText(url.href);
      confirmAction('copy');
      notify(t('Ссылка скопирована · {time}', { time: formatPlaybackTime(time) }));
    } catch {
      window.prompt(t('Ссылка на момент'), url.href);
    }
  }
  useEffect(() => {
    const v = media();
    if (!v) return;
    const update = () => setReady(v.readyState >= 2 && Number.isFinite(v.duration) && !v.error);
    update();
    const events = ['loadeddata', 'canplay', 'emptied', 'error', 'durationchange'];
    events.forEach((e) => v.addEventListener(e, update));
    return () => events.forEach((e) => v.removeEventListener(e, update));
  }, [host]);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (
        !ready ||
        e.defaultPrevented ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector('dialog[open],.fp-settings') ||
        (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')
      )
        return;
      if (e.code === 'KeyB') {
        e.preventDefault();
        add();
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  });
  return (
    <>
      {ready && (
        <div className="moment-actions">
          <button
            onClick={add}
            data-confirmed={feedback === 'save'}
            aria-keyshortcuts="B"
            data-key="B"
            aria-label={t('Сохранить момент')}
          >
            {feedback === 'save' ? <Check size={19} /> : <ScanLine size={19} />}
            <span>{t('Сохранить момент')}</span>
          </button>
          <button
            onClick={share}
            data-confirmed={feedback === 'copy'}
            aria-label={t('Ссылка на момент')}
          >
            {feedback === 'copy' ? <Check size={18} /> : <Link2 size={18} />}
            <span>{t('Ссылка на момент')}</span>
          </button>
        </div>
      )}
      {points.length > 0 && (
        <div className="moment-strip" aria-label={t('Мои моменты')} role="group">
          {points.map((p) => (
            <div key={p.time}>
              <button
                disabled={!ready}
                onClick={() => {
                  const v = media();
                  if (!v) return;
                  v.currentTime = Math.min(p.time, v.duration);
                  v.scrollIntoView({ block: 'nearest' });
                }}
              >
                {p.image && <img src={p.image} alt="" />}
                <span>{formatPlaybackTime(p.time)}</span>
              </button>
              <button
                aria-label={t('Удалить момент {time}', { time: formatPlaybackTime(p.time) })}
                onClick={() => save(points.filter((x) => x !== p))}
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
