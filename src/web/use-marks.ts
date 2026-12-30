import { useState } from 'react';
import type { FrameRange } from '../shared/segments.ts';

/** The two ends the user has marked so far, as in a `FrameRange`. */
export interface Marks {
  start: number | null;
  end: number | null;
}

export interface MarksState {
  marks: Marks;
  /** The marked range, once both ends are there. Never empty. */
  range: FrameRange | null;
  /** The range starts with the frame on screen. */
  markStart(frame: number): void;
  /** The range ends with the frame on screen, which is part of it. */
  markEnd(frame: number): void;
  clear(): void;
}

const NONE: Marks = { start: null, end: null };

/** The range being marked. A mark on the wrong side of the other one replaces it. */
export function useMarks(): MarksState {
  const [marks, setMarks] = useState(NONE);
  const { start, end } = marks;
  return {
    marks,
    range: start !== null && end !== null ? { start, end } : null,
    markStart: (frame) =>
      setMarks(({ end }) => ({ start: frame, end: end !== null && end > frame ? end : null })),
    markEnd: (frame) =>
      setMarks(({ start }) => ({
        start: start !== null && start <= frame ? start : null,
        end: frame + 1,
      })),
    clear: () => setMarks(NONE),
  };
}
