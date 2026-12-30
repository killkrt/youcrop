import { useRef, useState, useSyncExternalStore } from 'react';
import type { Project } from '../shared/project.ts';
import type { Segment, SegmentEdit } from '../shared/segments.ts';
import { segmentSaver } from './segment-saver.ts';

export interface SegmentsState {
  segments: readonly Segment[];
  /**
   * The one way to change the Segments: applies a rule of `segments.ts` to the
   * latest ones and saves the result. Returns why the change is not allowed,
   * or null when it is done. One call is one change of the user's: a gesture
   * calls it when it ends, not at every move.
   */
  change(edit: (segments: readonly Segment[]) => SegmentEdit): string | null;
  /** Why the last change is not saved, or null. */
  saveError: string | null;
  saveAgain(): void;
}

/** The Project's Segments while its page is open. */
export function useSegments(project: Project): SegmentsState {
  const saver = segmentSaver(project.id);
  const [segments, setSegments] = useState(project.segments);
  /** Ahead of `segments` until the page is drawn again. */
  const latest = useRef(segments);
  const saveError = useSyncExternalStore(saver.subscribe, () => saver.error);

  const change: SegmentsState['change'] = (edit) => {
    const result = edit(latest.current);
    if ('refused' in result) return result.refused;
    latest.current = result.segments;
    setSegments(result.segments);
    saver.save(result.segments);
    return null;
  };

  return { segments, change, saveError, saveAgain: saver.saveNow };
}
