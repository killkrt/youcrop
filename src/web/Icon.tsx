import type { ReactNode } from 'react';

const FILLED = { fill: 'currentColor', stroke: 'none' };

/** Drawn on a square of 24, with lines unless told otherwise. */
const ICONS = {
  'arrow-left': <path d="M19 12H5M12 19l-7-7 7-7" />,
  'arrow-right': <path d="M5 12h14M12 5l7 7-7 7" />,
  flag: <path d="M5 22V4M5 4h13l-2.5 4.5L18 13H5" />,
  plus: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
    </>
  ),
  undo: <path d="M3 7v6h6M21 17a9 9 0 0 0-15-6.7L3 13" />,
  redo: <path d="M21 7v6h-6M3 17a9 9 0 0 1 15-6.7L21 13" />,
  play: <path d="M7 4.5v15l12.5-7.5z" {...FILLED} />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" {...FILLED} />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
    </>
  ),
  trash: <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />,
  download: <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />,
  keyboard: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 15.5h8" />
    </>
  ),
  list: <path d="M4 6h16M4 12h16M4 18h16" />,
  film: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4M3 12h18" />
    </>
  ),
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

/** A small picture beside some words, which say all there is to say. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}
