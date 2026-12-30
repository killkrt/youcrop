import { useState } from 'react';
import type { FrameGrid } from '../shared/frames.ts';
import type { EdgeMove, Segment, SegmentEdge } from '../shared/segments.ts';
import { Icon } from './Icon.tsx';
import type { Playback } from './playback.ts';
import { TimeField } from './TimeField.tsx';

export interface SegmentsListProps {
  media: FrameGrid;
  playback: Playback;
  segments: readonly Segment[];
  /** Gets the Segment's position in the time order. */
  onDelete(index: number): void;
  /** Plays only this Segment. */
  onPlay(segment: Segment): void;
  /** Returns why the edge cannot go there, or null when it is done. */
  onMoveEdge(move: EdgeMove): string | null;
}

export function SegmentsList(props: SegmentsListProps) {
  const { media, playback, segments, onDelete, onPlay, onMoveEdge } = props;
  /** Why an edge could not be brought to the frame on screen. The next change takes it away. */
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const bringToPlayhead = ({ index, edge }: SegmentEdge) => {
    // The frame on screen is kept: the end is the first one after it.
    const frame = edge === 'end' ? playback.frame + 1 : playback.frame;
    const reason = onMoveEdge({ index, edge, frame });
    setRefusal(reason === null ? null : { segments, index, reason });
  };

  return (
    <section className="panel">
      <h2 className="panel-title">
        <Icon name="list" />
        Segments
        <span className="count">{segments.length}</span>
      </h2>
      {segments.length === 0 && (
        <p className="empty">No Segments yet. Mark a start and an end, then create one from that range.</p>
      )}
      <ol className="segments" aria-label="Segments">
        {segments.map((segment, index) => (
          // A Segment has no identity but its place: none can pass another.
          <li key={index}>
            <div className="segment-row">
              <span className="segment-number" aria-hidden="true">
                {index + 1}
              </span>
              <TimeField
                media={media}
                label={`Start of Segment ${index + 1}`}
                frame={segment.start}
                onChange={(frame) => onMoveEdge({ index, edge: 'start', frame })}
              />
              <button
                type="button"
                className="icon-only"
                aria-label={`Set start of Segment ${index + 1} to the frame on screen`}
                title="Start with the frame on screen"
                onClick={() => bringToPlayhead({ index, edge: 'start' })}
              >
                <Icon name="target" />
              </button>
              <span className="segment-dash">–</span>
              <TimeField
                media={media}
                label={`End of Segment ${index + 1}`}
                frame={segment.end}
                onChange={(frame) => onMoveEdge({ index, edge: 'end', frame })}
              />
              <button
                type="button"
                className="icon-only"
                aria-label={`Set end of Segment ${index + 1} to the frame on screen`}
                title="End with the frame on screen"
                onClick={() => bringToPlayhead({ index, edge: 'end' })}
              >
                <Icon name="target" />
              </button>
              <button
                type="button"
                className="icon-only"
                aria-label={`Play Segment ${index + 1}`}
                title="Play only this Segment"
                onClick={() => onPlay(segment)}
              >
                <Icon name="play" />
              </button>
              <button
                type="button"
                className="danger"
                aria-label={`Delete Segment ${index + 1}`}
                onClick={() => onDelete(index)}
              >
                <Icon name="trash" />
                <span className="segment-delete-text">Delete</span>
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
