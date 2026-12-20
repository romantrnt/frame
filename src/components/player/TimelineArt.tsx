import type { ReactNode } from 'react';

type TimelineTheme = {
  ink: string;
  rail: string;
  pin?: string;
  art?: ReactNode;
};

const straight = 'M0 4H100';
const themes: Record<string, TimelineTheme> = {
  spring: {
    ink: '#dcdbac',
    rail: 'M0 4Q13 2.8 26 4T52 4T78 4T100 4',
    pin: 'M5 8Q4 3 8 2Q11 5 5 8Z',
    art: (
      <>
        <path d="M27 34C30 25 28 19 34 12" fill="none" stroke="#c5cd9f" strokeWidth="2" />
        <path
          d="M29 29C21 28 17 24 17 19C23 18 29 22 29 29ZM30 24C36 18 41 18 44 19C41 24 36 27 30 24Z"
          fill="#9da978"
        />
        <path
          d="M32 16C29 13 24 17 22 12C20 8 26 6 30 8C28 3 34 1 37 4C39 5 39 7 38 9C43 6 47 8 46 12C45 16 40 16 37 17C35 21 32 21 31 18Z"
          fill="#f2e4ad"
        />
        <path d="M33 13L37 11" stroke="#ab7e50" strokeWidth="2.5" strokeLinecap="round" />
        <path
          d="M6 18C11 15 16 16 20 17M10 23C14 22 17 22 20 23"
          fill="none"
          stroke="#e7debd"
          strokeLinecap="round"
          opacity=".62"
        />
      </>
    ),
  },
  sintel: {
    ink: '#efba93',
    rail: 'M0 4Q10 4 18 3.3T36 4Q52 5.4 67 4Q84 2.2 100 4',
    pin: 'M3 7L6 3L9 4L9 8L6 9Z',
    art: (
      <>
        <path
          d="M31 30C22 36 8 34 6 27C5 23 10 21 15 22C11 23 10 26 13 28C17 30 22 28 24 25L30 24Z"
          fill="#a95849"
        />
        <path
          d="M28 22C24 19 20 15 14 9C20 8 28 10 33 14L34 9L39 13L44 9L44 15L49 18L46 23L39 23L36 29L30 30L26 27Z"
          fill="#d88b60"
        />
        <path d="M29 21C25 17 22 15 16 11C23 11 30 13 34 16C32 18 30 19 29 21Z" fill="#7e4b49" />
        <path
          d="M37 15L40 18L44 18M36 25L34 29L31 31M43 23L47 22"
          fill="none"
          stroke="#4c2a2b"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="41" cy="17.3" r="1" fill="#fcdfb6" />
      </>
    ),
  },
  charge: {
    ink: '#a9ddf4',
    rail: 'M0 4H42L43 2.5L44 5.4L45 4H100',
    pin: 'M5 2H8L7 5H10L4 10L5 6H3Z',
    art: (
      <>
        <path d="M31 3L16 21H26L23 34L42 15H31L36 3Z" fill="#bde8f1" />
        <path
          d="M29 8L21 18H30L28 26L36 18"
          fill="none"
          stroke="#4e839f"
          strokeLinejoin="round"
          strokeWidth="1.4"
        />
        <path
          d="M11 10L15 15M47 12L45 17M41 27L46 29M11 24H16"
          stroke="#bde8f1"
          strokeLinecap="round"
          strokeWidth="1.6"
        />
      </>
    ),
  },
  'big-buck-bunny': {
    ink: '#e7ba86',
    rail: 'M0 4Q17 4 22 3.2T43 4Q56 5.2 63 4T84 4T100 4',
    pin: 'M4 3L8 3L9 5L6 10L4 6Z',
    art: (
      <>
        <path
          d="M34 12C31 8 32 4 35 2C36 6 36 9 34 12ZM36 12C37 8 42 5 46 6C44 10 40 12 36 12ZM34 14C38 12 43 13 45 15C42 18 37 17 34 14Z"
          fill="#a9ba84"
        />
        <path d="M35 18C28 26 19 30 11 34C15 25 19 15 25 12C29 10 35 13 35 18Z" fill="#ea9c5b" />
        <path
          d="M24 14L29 18M20 19L24 23M17 24L19 27"
          stroke="#8f532e"
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeWidth="1.5"
        />
        <path
          d="M39 23L46 20M41 29L45 28"
          fill="none"
          stroke="#e6cfad"
          strokeLinecap="round"
          opacity=".55"
        />
      </>
    ),
  },
  caminandes: {
    ink: '#f0c39b',
    rail: 'M0 4L15 3.6L31 4L50 3.4L68 4.6L84 3.7L100 4',
    pin: 'M4 8V4L6 2L8 4V8L6 10Z',
    art: (
      <>
        <path
          d="M13 25C13 20 19 19 24 23L29 24L31 15L31 9L33 10L33 4L36 5L38 12L39 5L42 6L42 13L49 16L48 21L40 22L36 34H31L33 28L26 27L25 34H22L22 28L18 27L17 34H14L14 29L9 28L10 23Z"
          fill="#eacb9b"
        />
        <path
          d="M15 22L19 23L22 22L25 25M34 14L37 15M45 18L48 18"
          fill="none"
          stroke="#946d59"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.5"
        />
        <circle cx="40" cy="16.5" r="1" fill="#412e2c" />
        <path d="M5 33H11M40 34H48" stroke="#e6b385" strokeLinecap="round" opacity=".66" />
      </>
    ),
  },
  'tears-of-steel': {
    ink: '#c3d7e4',
    rail: 'M0 4H36L37 3H64L65 4H100',
    pin: 'M3 3H9V9H3Z',
    art: (
      <>
        <path d="M13 10L39 7L46 13V25L41 30L15 31L10 26V15Z" fill="#b1bec9" />
        <path d="M17 13L39 11L42 15V23L38 26L17 28L14 25V16Z" fill="#4e616c" />
        <path d="M24 19L27 15L33 15L36 18L36 22L32 25L26 24L24 21Z" fill="#b7e5ec" />
        <circle cx="30" cy="20" r="2.1" fill="#486d80" />
        <path
          d="M5 14H10M5 25H10M46 17H51M46 23H51"
          stroke="#b1bec9"
          strokeLinecap="round"
          strokeWidth="1.8"
        />
      </>
    ),
  },
  'cosmos-laundromat': {
    ink: '#eda790',
    rail: 'M0 4Q18 5.8 36 4T72 4T100 4',
    pin: 'M3 5L5 3H8L10 6L8 9H5Z',
    art: (
      <>
        <path d="M16 9L37 7L43 11L45 28L41 31L18 33L14 30L12 13Z" fill="#cb9281" />
        <path d="M14 13L42 11" stroke="#593d46" strokeLinecap="round" strokeWidth="1.3" />
        <circle cx="28.5" cy="22" r="8" fill="#674955" />
        <path
          d="M24 25C20 20 27 16 32 19C35 23 30 26 27 23C24 21 29 19 30 22"
          fill="none"
          stroke="#eac2aa"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path d="M18 11L21 10M37 9L39 9" stroke="#f2c8ad" strokeLinecap="round" />
      </>
    ),
  },
  'elephants-dream': {
    ink: '#dac2a2',
    rail: 'M0 4H21L31 3.2H40L51 4H100',
    pin: 'M3 4L5 3H9V7L7 9H3Z',
    art: (
      <>
        <path
          d="M26 4L32 5L32 9L37 11L41 9L45 13L42 17L43 21L48 23L46 28L41 27L37 31L37 34L31 35L29 31L24 30L20 33L16 29L18 25L16 21L11 20L12 15L17 15L21 12L20 7L25 6Z"
          fill="#bfa383"
        />
        <path d="M24 14L33 13L39 18L38 25L32 28L24 27L21 22Z" fill="#584940" />
        <path d="M26 19L31 17L34 20L32 24L27 24L25 22Z" fill="#e0c8a2" />
        <path d="M15 6L18 9M45 6L41 9M9 30L13 28" stroke="#b8a08b" strokeLinecap="round" />
      </>
    ),
  },
  rick: {
    ink: '#c7e89c',
    rail: 'M0 4Q14 5 24 4T48 4T72 4T100 4',
    pin: 'M6 2A4 4 0 1 1 6 10A4 4 0 1 1 6 2ZM6 4A2 2 0 1 0 6 8A2 2 0 1 0 6 4Z',
    art: (
      <>
        <path
          d="M15 29C9 24 15 13 25 7C34 1 45 5 45 12C45 20 38 29 29 32C24 34 18 33 15 29Z"
          fill="#8ca65d"
        />
        <path
          d="M18 26C14 22 21 12 28 9C36 5 42 8 41 14C39 22 33 28 25 30C22 31 19 29 18 26Z"
          fill="#cadf94"
        />
        <path
          d="M26 26C20 24 23 17 29 14C34 10 39 13 36 18C34 22 29 23 27 22C25 20 28 18 30 18"
          fill="none"
          stroke="#4f7049"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path d="M10 11L14 9M45 27L49 23M42 4L46 6" stroke="#c5e493" strokeLinecap="round" />
      </>
    ),
  },
  ladybug: {
    ink: '#f497a5',
    rail: 'M0 4H33Q34 3 35 4H65Q66 3 67 4H100',
    art: (
      <>
        <path
          d="M13 23C13 13 19 8 28 8C36 8 43 13 43 23C41 28 35 30 28 30C21 30 15 28 13 23Z"
          fill="#db657b"
        />
        <path d="M25 9C24 5 31 3 34 6L34 9M28 9V29" fill="none" stroke="#432a37" strokeWidth="2" />
        <path
          d="M21 16h.1M35 16h.1M22 24h.1M34 24h.1"
          stroke="#432a37"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
      </>
    ),
  },
  star: {
    ink: '#f4c1da',
    rail: 'M0 4H43L45 2.9L47 4H100',
    pin: 'M6 1L8 5L11 6L8 8L7 11L5 9L1 9L3 6L2 3L5 4Z',
    art: (
      <>
        <path d="M25 17L29 5L34 15L45 14L38 24L42 32L31 28L22 33L23 23L14 16Z" fill="#f3cb9a" />
        <path d="M28 20L31 17L34 20L32 24L29 23Z" fill="#cd7ca8" />
        <path
          d="M9 10L13 7M11 25L16 23M46 7L43 11"
          stroke="#ecc4dc"
          strokeLinecap="round"
          strokeWidth="1.4"
        />
      </>
    ),
  },
  breaking: {
    ink: '#dbd5a2',
    rail: 'M0 4H19L21 3.2H78L80 4H100',
    pin: 'M3 3H9V9H3Z',
    art: (
      <>
        <path d="M21 5H35V9L33 10V18L45 31L41 34L15 34L11 30L23 17V10L21 9Z" fill="#bac6a6" />
        <path d="M24 20L32 19L40 29L38 31H18L16 29Z" fill="#67866b" />
        <path d="M22 25L24 24M29 27L31 25M32 22L33 22" stroke="#e1dcac" strokeLinecap="round" />
      </>
    ),
  },
};

const neutral: TimelineTheme = {
  ink: 'var(--world-color, #f1e8d4)',
  rail: straight,
  art: (
    <>
      <path d="M19 10L39 12L37 27L17 25Z" fill="var(--timeline-ink)" />
      <path
        d="M24 13L34 14L33 24L23 23ZM21 14L21 14.1M20 21L20 21.1M36 16L36 16.1M35 23L35 23.1"
        fill="none"
        stroke="#43372f"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </>
  ),
};

function themeFor(world: string) {
  return Object.hasOwn(themes, world) ? themes[world] : neutral;
}

export function timelineInk(world: string) {
  return themeFor(world).ink;
}

export function TimelineArt({
  world,
  progress,
  buffers,
  enabled,
}: {
  world: string;
  progress: number;
  buffers: { left: number; right: number }[];
  enabled: boolean;
}) {
  const theme = themeFor(world);
  const rail = (layer: string, clipPath?: string, key = layer) => (
    <svg
      key={key}
      className={`fp-theme-line fp-theme-${layer}${layer === 'buffer' ? ' fp-seek-buffer' : ''}`}
      viewBox="0 0 100 8"
      preserveAspectRatio="none"
      style={clipPath ? { clipPath } : undefined}
    >
      <path d={theme.rail} vectorEffect="non-scaling-stroke" />
    </svg>
  );
  return (
    <div aria-hidden="true" className="fp-theme-art">
      <div className="fp-theme-rail">
        {rail('bed')}
        {rail('empty')}
        {buffers.map(({ left, right }, index) =>
          rail('buffer', `inset(0 ${100 - right}% 0 ${left}%)`, `buffer:${index}`),
        )}
        {rail('elapsed', `inset(0 ${100 - progress}% 0 0)`)}
      </div>
      {enabled && (
        <>
          <svg className="fp-theme-pin" viewBox="0 0 12 12">
            {theme.pin ? (
              <path d={theme.pin} fillRule="evenodd" />
            ) : (
              <circle cx="6" cy="6" r="3.4" />
            )}
          </svg>
          {theme.art && (
            <span className="fp-theme-thumb">
              <svg className="fp-timeline-mark" viewBox="0 0 56 36">
                {theme.art}
              </svg>
            </span>
          )}
        </>
      )}
    </div>
  );
}
