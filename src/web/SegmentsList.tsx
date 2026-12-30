import type { FrameGrid } from '../shared/frames.ts';
import type { Segment } from '../shared/segments.ts';
import { formatRange } from './time-format.ts';

export interface SegmentsListProps {
  media: FrameGrid;
  segments: readonly Segment[];
  /** Gets the Segment's position in the time order. */
  onDelete(index: number): void;
}

export function SegmentsList({ media, segments, onDelete }: SegmentsListProps) {
  return (
    <section>
      <h2>Segments</h2>
      {segments.length === 0 && (
        <p>No Segments yet. Mark a start and an end, then create one from that range.</p>
      )}
      <ol className="segments" aria-label="Segments">
        {segments.map((segment, index) => (
          // A Segment has no identity but its place: none can pass another.
          <li key={index}>
            <span className="time">{formatRange(media, segment)}</span>
            <button
              type="button"
              aria-label={`Delete Segment ${index + 1}`}
              onClick={() => onDelete(index)}
            >
              Delete
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
