import { useEffect, useRef } from 'react';

/** Hand-drawn camera. Both reels turn when a different film is picked. */
export function Projectionist({ small = false }: { small?: boolean }) {
  const eyes = useRef<SVGGElement>(null);
  useEffect(() => {
    const element = eyes.current;
    if (!element || !matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches)
      return;
    let frame = 0;
    const look = (e: PointerEvent) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = element.ownerSVGElement!.getBoundingClientRect();
        const dx = e.clientX - box.left - box.width / 2,
          dy = e.clientY - box.top - box.height / 2;
        const scale = 2.75 / Math.max(Math.hypot(dx, dy), 48);
        element.setAttribute('transform', `translate(${dx * scale} ${dy * scale})`);
      });
    };
    window.addEventListener('pointermove', look, { passive: true });
    return () => {
      window.removeEventListener('pointermove', look);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <svg
      viewBox={small ? '10 0 82 70' : '0 0 100 89'}
      className="little-director"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={small ? 5.2 : 3.35}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {!small && (
        <>
          <path d="M39 63q-6 5-6 13-12-1-12 5 10 3 16-1l6-14m11-1q-3 9 2 16l16-1q-1-6-10-5l1-13" />
          <path
            className="wave"
            d="M24 46Q10 55 9 37q-6 0-6-6l4 1Q4 20 9 30q1-11 4 1l4-3q2 6-4 9"
          />
          <path d="M71 50q9 0 13 8t-7 8m-1 1q-8-4-8 2l4 1q-6 2-2 4l5-1q3 2 4-4" />
        </>
      )}
      <g transform="rotate(-5 50 39)" fill="var(--bg)">
        <g className="reel">
          <path d="M22 18C21 1 48 0 48 18C48 34 21 35 22 18Z" />
          <path d="M35 11v2m-6 7 1-1m11 3-1-1" strokeWidth="5" />
        </g>
        <g className="reel">
          <path d="M49 17C49-2 78 0 76 18S48 34 49 17Z" />
          <path d="m61 10 1 2m-7 8 1-1m12 3-1-1" strokeWidth="5" />
        </g>
        <path d="M70 41q6 0 16-8l1 27-16-7" />
        <path d="M22 37q0-7 8-7l35-1q9 0 8 8l-1 20q0 8-8 8l-34 1q-9 0-8-8Z" />
        <g ref={eyes} strokeWidth="4.7">
          <path d="M39 41v4m15-4v4" />
        </g>
        <path d="M39 53q6 7 16-1" />
      </g>
    </svg>
  );
}

export function Moviegoer({ right = false }: { right?: boolean }) {
  return (
    <svg
      className={'moviegoer ' + (right ? 'right' : 'left')}
      viewBox="0 0 69 84"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {right ? (
        <>
          <path d="M23 12q3-6 9-4 5-8 11-2 8-3 10 6 10 4 4 13l-7-3-2-6q-9 6-21 2M24 17c-7 18 21 31 28 7" />
          <path d="M42 25v1m-11-3v1m1 4 4 3" />
        </>
      ) : (
        <>
          <path d="M16 22C12 4 39 2 46 14l10-1q-14 8-40 12m1-1c4 21 35 14 29-6" />
          <path d="M33 23v1m9-3v1m-8 7q4 3 6-1" />
        </>
      )}
      <path d="M34 36C9 39-3 69 26 77m5-22q6 8 22 0l4 6q8-1 5-10l-6-4q-2-9-6-5l1 6q-8 3-10-2" />
    </svg>
  );
}

/** Patrons lean on the edge of a picture, or cover their eyes at sign-in. */
export function Patron({
  pose = 'cap',
  privateView = false,
}: {
  pose?: 'cap' | 'curls' | 'booth' | 'login';
  privateView?: boolean;
}) {
  const repair = pose === 'booth';
  return (
    <svg
      aria-hidden="true"
      className={'patron patron-' + pose}
      viewBox="0 0 112 76"
      width="90"
      height="61"
      stroke="currentColor"
      strokeWidth="3.5"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 64Q8 58 22 50q10-5 21-6m23 0q23 0 28 17" />
      <g className="patron-face" fill="var(--patron-bg,var(--bg))">
        <path d="M35 27C36 6 77 5 78 29S40 62 35 27Z" />
        {pose === 'curls' || pose === 'login' ? (
          <path d="M35 31c-9-1-9-13-2-15-1-9 9-14 15-9 6-9 16-6 18 0 10-4 17 3 14 10 9 3 5 16-2 16l-7-13q-7 8-14 2-7 7-17 1Z" />
        ) : (
          <path d="M34 28Q28 4 56 6q15 0 20 10l15-1c-5 7-46 15-57 13Z" />
        )}
        {privateView ? (
          <path d="M46 35l7-3m9-1 7 2" />
        ) : (
          <path d="M50 32v2m14-4v2" strokeWidth="4.3" />
        )}
        <path d={repair ? 'M55 42q4-5 10-1' : 'M54 40q5 5 11-2'} />
      </g>
      {privateView ? (
        <path
          fill="var(--bg)"
          d="M27 61L36 41q0-9 6-16 5-5 6 2 4-7 8-2l-2 14q-1 7-9 7l-5 17M85 60 74 44q-15-1-15-8l-2-11q2-7 7-1 5-7 8 2 8-4 7 11l16 19"
        />
      ) : (
        <>
          <path
            fill="var(--patron-bg,var(--bg))"
            d="M21 63c0-10 20-13 23 0q0 11-6 6-5 8-9 0-6 4-8-6Zm49 1c-1-11 20-12 21-2 1 9-5 10-8 6-2 7-8 5-8 0-3 5-6 0-5-4Z"
          />
          <path d="M29 68v-5m9 5-1-5m38 5 1-4m7 4v-5" />
        </>
      )}
      {repair && <path d="M8 46 4 33q4-6 8 0l3 7 12-5M28 32l1 7m56-29 6-7m-2 17 14-4m-9 12 9 2" />}
    </svg>
  );
}
