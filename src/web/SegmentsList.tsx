import { useState } from 'react';
import type { FrameGrid } from '../shared/frames.ts';
import type { EdgeMove, Segment, SegmentEdge } from '../shared/segments.ts';
import type { Playback } from './playback.ts';
import { TimeField } from './TimeField.tsx';

export interface SegmentsListProps {
  media: FrameGrid;
  playback: Playback;
  segments: readonly Segment[];
  /** Gets the Segment's position in the time order. */
  onDelete(index: number): void;
  /** Returns why the edge cannot go there, or null when it is done. */
  onMoveEdge(move: EdgeMove): string | null;
}

export function SegmentsList(props: SegmentsListProps) {
  const { media, playback, segments, onDelete, onMoveEdge } = props;
  /** Why an edge could not be brought to the frame on screen. The next change takes it away. */
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const bringToPlayhead = ({ index, edge }: SegmentEdge) => {
    // The frame on screen is kept: the end is the first one after it.
    const frame = edge === 'end' ? playback.frame + 1 : playback.frame;
    const reason = onMoveEdge({ index, edge, frame });
    setRefusal(reason === null ? null : { segments, index, reason });
  };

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
              <button
                type="button"
                aria-label={`Set start of Segment ${index + 1} to the frame on screen`}
                title="Start with the frame on screen"
                onClick={() => bringToPlayhead({ index, edge: 'start' })}
              >
                Set start
              </button>
              –
              <TimeField
                media={media}
                label={`End of Segment ${index + 1}`}
                frame={segment.end}
                onChange={(frame) => onMoveEdge({ index, edge: 'end', frame })}
              />
              <button
                type="button"
                aria-label={`Set end of Segment ${index + 1} to the frame on screen`}
                title="End with the frame on screen"
                onClick={() => bringToPlayhead({ index, edge: 'end' })}
              >
                Set end
              </button>
              <button
                type="button"
                aria-label={`Delete Segment ${index + 1}`}
                onClick={() => onDelete(index)}
              >
                Delete
              </button>
              {refusal?.segments === segments && refusal.index === index && (
                <span role="alert">{refusal.reason}</span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface Refusal {
  /** The ones it is about: once they change, it no longer counts. */
  segments: readonly Segment[];
  index: number;
  reason: string;
}
