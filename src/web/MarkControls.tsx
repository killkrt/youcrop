import { type FrameGrid, timeOf } from '../shared/frames.ts';
import { formatTime } from './time-format.ts';
import type { Marks } from './use-marks.ts';

export interface MarkControlsProps {
  media: FrameGrid;
  marks: Marks;
  onMarkStart(): void;
  onMarkEnd(): void;
  /** Null until a range is marked. */
  onCreateSegment: (() => void) | null;
  /** Null until a range with some Segment in it is marked. */
  onCarve: (() => void) | null;
}

/** Marks a range at the playhead, and says what to do with it. */
export function MarkControls(props: MarkControlsProps) {
  const { media, marks, onMarkStart, onMarkEnd, onCreateSegment, onCarve } = props;
  const timeText = (frame: number | null) =>
    frame === null ? 'not marked' : formatTime(timeOf(media, frame));
  return (
    <div className="controls">
      <button type="button" onClick={onMarkStart}>
        Mark start
      </button>
      <span className="time">{`Start ${timeText(marks.start)}`}</span>
      <button type="button" onClick={onMarkEnd}>
        Mark end
      </button>
      <span className="time">{`End ${timeText(marks.end)}`}</span>
      <button
        type="button"
        onClick={onCreateSegment ?? undefined}
        disabled={onCreateSegment === null}
      >
        Create Segment
      </button>
      <button
        type="button"
        title="Remove the marked range from the Segments"
        onClick={onCarve ?? undefined}
        disabled={onCarve === null}
      >
        Carve
      </button>
    </div>
  );
}
