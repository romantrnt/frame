import { publicPath } from '../../publicPath.ts';
import { useLayoutEffect, useRef } from 'react';
import { t } from '../../i18n';
import './intro.css';

const duration = 3800;
const frames = 72;
const stills = ['spring-229', 'charge-73', 'sintel-92', 'elephants-dream-209'];
const two = (value: number) => String(value).padStart(2, '0');

/** Three seconds at 24 frames per second. Advance from a clock, never from a count of browser paints. */
export default function CinemaIntro({ onComplete }: { onComplete: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const counter = useRef<HTMLSpanElement>(null);
  const done = useRef(onComplete);
  const stop = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    done.current = onComplete;
  }, [onComplete]);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const focus = document.activeElement;
    const overflow = document.body.style.overflow;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let active = true,
      animation = 0,
      deadline = 0;
    function cleanup() {
      active = false;
      clearTimeout(deadline);
      cancelAnimationFrame(animation);
      observer.disconnect();
      motion.removeEventListener('change', check);
      document.removeEventListener('visibilitychange', check);
      if (dialog.open) dialog.close();
      document.body.style.overflow = overflow;
      if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
    }
    function finish() {
      if (!active) return;
      cleanup();
      done.current();
    }
    function check() {
      if (
        document.visibilityState === 'hidden' ||
        motion.matches ||
        document.documentElement.classList.contains('reduce-motion')
      )
        finish();
    }
    const observer = new MutationObserver(check);
    stop.current = finish;
    check();
    if (!active) return;
    try {
      dialog.showModal();
    } catch {
      finish();
      return;
    }
    document.body.style.overflow = 'hidden';
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    motion.addEventListener('change', check);
    document.addEventListener('visibilitychange', check);
    const start = performance.now();
    let last = -1;
    function tick(now: number) {
      const frame = Math.min(frames, Math.floor(((now - start) * 24) / 1000));
      if (frame !== last && counter.current) {
        last = frame;
        const left = frames - frame;
        counter.current.textContent = two(Math.floor(left / 24)) + ':' + two(left % 24);
        dialog.style.setProperty('--turn', frame / 24 + 'turn');
        dialog.dataset.shot = String(Math.min(3, Math.floor(frame / 18)));
        if (!left) dialog.dataset.end = 'true';
      }
      if (frame < frames) animation = requestAnimationFrame(tick);
    }
    tick(start);
    deadline = window.setTimeout(finish, duration);
    return cleanup;
  }, []);
  return (
    <dialog
      ref={dialogRef}
      className="cinema-intro"
      aria-label={t('Заставка FRAME')}
      onCancel={(event) => {
        event.preventDefault();
        stop.current();
      }}
    >
      <div className="leader" aria-hidden="true">
        {stills.map((name) => (
          <img key={name} alt="" src={publicPath('films/scenes/') + name + '.webp'} />
        ))}
        <div className="leader-dial">
          <span ref={counter}>03:00</span>
        </div>
        <strong>frame.</strong>
      </div>
      <button type="button" autoFocus onClick={() => stop.current()}>
        {t('Пропустить')}
      </button>
    </dialog>
  );
}
