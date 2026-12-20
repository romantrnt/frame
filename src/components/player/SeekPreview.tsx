import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { formatPlaybackTime } from './useMediaPlayback';

export type SeekTarget = { time: number; percent: number };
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
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!src || !allowPreview()) return;
    const timer = setTimeout(() => setLoadPreview(true), 300);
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
    const timer = setTimeout(() => {
      if (video.readyState < 1 || !Number.isFinite(video.duration)) return;
      video.currentTime = Math.min(target.time, Math.max(0, video.duration - 0.1));
    }, 200);
    return () => clearTimeout(timer);
  }, [target.time, loadPreview]);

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
          onSeeking={() => setFrameReady(false)}
          onSeeked={() => setFrameReady(true)}
          onError={() => setFrameReady(false)}
        />
      )}
      <span>{formatPlaybackTime(target.time)}</span>
    </div>
  );
}
