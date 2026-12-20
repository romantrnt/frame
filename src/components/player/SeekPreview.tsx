import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ScanSearch } from 'lucide-react';
import { formatPlaybackTime } from './useMediaPlayback';

export type SeekTarget = { time: number; percent: number; fine?: boolean };
const allowPreview = () => {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  return !connection?.saveData && !connection?.effectiveType?.includes('2g');
};

export function SeekPreview({ target, src }: { target: SeekTarget; src?: string }) {
  const [loadPreview, setLoadPreview] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const timeRef = useRef(target.time);
  timeRef.current = target.time;
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!src || !allowPreview()) return;
    const timer = setTimeout(() => setLoadPreview(true), 165);
    return () => clearTimeout(timer);
  }, [src]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    return () => {
      video.removeAttribute('src');
      video.load();
    };
  }, [loadPreview]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tick = () => {
      if (video.seeking || video.readyState < 1 || !Number.isFinite(video.duration)) return;
      const at = Math.min(timeRef.current, Math.max(0, video.duration - 0.1));
      if (Math.abs(video.currentTime - at) > 0.06) video.currentTime = at;
    };
    const timer = setInterval(tick, 105);
    return () => clearInterval(timer);
  }, [loadPreview]);

  return (
    <div
      aria-hidden="true"
      className="fp-seek-preview"
      style={{ '--preview-x': `${target.percent}%` } as CSSProperties}
    >
      {loadPreview && src && (
        <video
          ref={videoRef}
          src={src}
          playsInline
          muted
          preload="metadata"
          className={frameReady ? 'fp-preview-ready' : undefined}
          onLoadedMetadata={() => {
            const video = videoRef.current;
            if (video && Number.isFinite(video.duration)) {
              video.currentTime = Math.min(target.time, Math.max(0, video.duration - 0.1));
            }
          }}
          onLoadedData={() => setFrameReady(true)}
          onSeeked={() => setFrameReady(true)}
          onError={() => setFrameReady(false)}
        />
      )}
      <span className="fp-preview-time">
        {target.fine && <ScanSearch size={13} />}
        {formatPlaybackTime(target.time)}
        {target.fine ? '.' + Math.floor((target.time % 1) * 10) : ''}
      </span>
    </div>
  );
}
