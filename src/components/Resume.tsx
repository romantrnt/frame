import type { HistoryEntry } from '../data';
export function PlayLabel({ resume }: { resume?: HistoryEntry }) {
  if (!resume) return <>Смотреть</>;
  const seconds = Math.floor(resume.currentTime ?? 0);
  const clock = [
    ...(seconds >= 3600 ? [Math.floor(seconds / 3600)] : []),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n, i) => (i ? String(n).padStart(2, '0') : String(n)))
    .join(':');
  return <span className="play-label">Продолжить{seconds > 0 && <small>с {clock}</small>}</span>;
}
