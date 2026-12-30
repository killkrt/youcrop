import { useRef, useState, useSyncExternalStore } from 'react';
import type { Project } from '../shared/project.ts';
import {
  type History,
  record,
  redo,
  type Segment,
  type SegmentEdit,
  startHistory,
  undo,
} from '../shared/segments.ts';
import { segmentSaver } from './segment-saver.ts';

export interface SegmentsState {
  segments: readonly Segment[];
  /**
   * The one way to change the Segments: applies a rule of `segments.ts` to the
   * latest ones and saves the result. Returns why the change is not allowed,
   * or null when it is done. One call is one change of the user's: a gesture
   * calls it when it ends, not at every move. Each one can be undone.
   */
  change(edit: (segments: readonly Segment[]) => SegmentEdit): string | null;
  /** Takes back the last change, and saves. Null while there is none. */
  undo: (() => void) | null;
  /** Makes again the change undone last, and saves. Null while there is none. */
  redo: (() => void) | null;
  /** Why the last change is not saved, or null. */
  saveError: string | null;
  saveAgain(): void;
}

/** The Project's Segments while its page is open. */
export function useSegments(project: Project): SegmentsState {
  const saver = segmentSaver(project.id);
  /** Lives as long as the page is open. */
  const [history, setHistory] = useState(() => startHistory(project.segments));
  /** Ahead of `history` until the page is drawn again. */
  const latest = useRef(history);
  const saveError = useSyncExternalStore(saver.subscribe, () => saver.error);

  const goTo = (next: History) => {
    if (next === latest.current) return;
    latest.current = next;
    setHistory(next);
    saver.save(next.segments);
  };

  const change: SegmentsState['change'] = (edit) => {
    const result = edit(latest.current.segments);
    if ('refused' in result) return result.refused;
    goTo(record(latest.current, result.segments));
    return null;
  };

  return {
    segments: history.segments,
    change,
    undo: history.canUndo ? () => goTo(undo(latest.current)) : null,
    redo: history.canRedo ? () => goTo(redo(latest.current)) : null,
    saveError,
    saveAgain: saver.saveNow,
  };
}
