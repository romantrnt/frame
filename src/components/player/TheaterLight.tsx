import { useEffect, useRef, type RefObject } from 'react';

const sampleInterval = 350;

export function TheaterLight({
  videoRef,
  playing,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  playing: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastDraw = useRef(-Infinity);

  useEffect(() => {
    if (!playing) return;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    let context: CanvasRenderingContext2D | null = null;
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const canSample = () =>
      !document.hidden &&
      !video.paused &&
      !video.ended &&
      !reducedMotion.matches &&
      !document.documentElement.classList.contains('reduce-motion');
    const draw = () => {
      if (!canSample() || video.seeking || video.readyState < 2 || !video.videoWidth) return;
      const now = performance.now();
      if (now - lastDraw.current < sampleInterval - 4) return;
      try {
        context?.drawImage(video, 0, 0, canvas.width, canvas.height);
        lastDraw.current = now;
      } catch {
        // Some protected media cannot be drawn. Keep the room dark.
        stop();
      }
    };
    const synchronize = () => {
      if (!canSample()) {
        stop();
        return;
      }
      if (timer !== undefined) return;
      context ??= canvas.getContext('2d', { alpha: false });
      if (!context) return;
      timer = setInterval(draw, sampleInterval);
      draw();
    };
    synchronize();
    document.addEventListener('visibilitychange', synchronize);
    window.addEventListener('frame:settings-updated', synchronize);
    reducedMotion.addEventListener('change', synchronize);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', synchronize);
      window.removeEventListener('frame:settings-updated', synchronize);
      reducedMotion.removeEventListener('change', synchronize);
    };
  }, [playing, videoRef]);

  return (
    <canvas
      width={16}
      height={9}
      ref={canvasRef}
      className="watch-cinema-light"
      aria-hidden="true"
    />
  );
}
