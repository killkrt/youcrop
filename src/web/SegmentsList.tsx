import type { FrameGrid } from '../shared/frames.ts';
import type { EdgeMove, Segment } from '../shared/segments.ts';
import { TimeField } from './TimeField.tsx';

export interface SegmentsListProps {
  media: FrameGrid;
  segments: readonly Segment[];
  /** Gets the Segment's position in the time order. */
  onDelete(index: number): void;
  /** Returns why the edge cannot go there, or null when it is done. */
  onMoveEdge(move: EdgeMove): string | null;
}

export function SegmentsList({ media, segments, onDelete, onMoveEdge }: SegmentsListProps) {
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
            <div className="segment-row">
              <TimeField
                media={media}
                label={`Start of Segment ${index + 1}`}
                frame={segment.start}
                onChange={(frame) => onMoveEdge({ index, edge: 'start', frame })}
              />
              –
              <TimeField
                media={media}
                label={`End of Segment ${index + 1}`}
                frame={segment.end}
                onChange={(frame) => onMoveEdge({ index, edge: 'end', frame })}
              />
              <button
                type="button"
                aria-label={`Delete Segment ${index + 1}`}
                onClick={() => onDelete(index)}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
