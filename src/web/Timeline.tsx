import type { MouseEvent, ReactNode } from 'react';
import { type FrameGrid, frameCount, timeOf } from '../shared/frames.ts';
import type { EdgeMove, FrameRange, Segment } from '../shared/segments.ts';
import { type Playback, usePlayhead } from './playback.ts';
import { formatRange, formatTime } from './time-format.ts';
import { EDGE_REACH, useEdgeDrag } from './use-edge-drag.ts';
import type { Marks } from './use-marks.ts';

export interface TimelineProps {
  media: FrameGrid;
  playback: Playback;
  segments: readonly Segment[];
  marks: Marks;
  onMoveEdge(move: EdgeMove): void;
  /** Shown below the bar, beside the time. */
  children?: ReactNode;
}

/** The whole Source as a bar, with the Segments, the marks and the playhead. */
export function Timeline(props: TimelineProps) {
  const { media, playback, segments, marks, onMoveEdge, children } = props;
  const frames = frameCount(media);
  /** Where the start of a frame is on the bar. */
  const at = (frame: number) => `${(frame / frames) * 100}%`;
  const across = ({ start, end }: FrameRange) => ({ left: at(start), width: at(end - start) });

  const drag = useEdgeDrag({ media, playback, segments, onMoveEdge });

  const seek = (event: MouseEvent<HTMLElement>) => {
    if (drag.endedDrag()) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const frame = Math.floor(((event.clientX - left) / width) * frames);
    playback.seek(Math.min(Math.max(frame, 0), frames - 1));
  };

  const { start, end } = marks;
  return (
    <section>
      <div
        className={drag.dragging ? 'timeline timeline-dragging' : 'timeline'}
        role="group"
        aria-label="Timeline"
        onClick={seek}
        {...drag.handlers}
      >
        {drag.shown.map((segment, index) => (
          <div
            key={index}
            className="timeline-segment"
            style={across(segment)}
            title={`Segment ${index + 1}: ${formatRange(media, segment)}`}
          >
            {/* Only show where an edge can be taken: which one it is, the drag decides. */}
            <div className="timeline-edge" style={{ left: -EDGE_REACH, width: 2 * EDGE_REACH }} />
            <div className="timeline-edge" style={{ right: -EDGE_REACH, width: 2 * EDGE_REACH }} />
          </div>
        ))}
        {start !== null && end !== null && (
          <div className="timeline-marked" style={across({ start, end })} />
        )}
        {start !== null && <div className="timeline-mark" style={{ left: at(start) }} />}
        {end !== null && <div className="timeline-mark" style={{ left: at(end) }} />}
        <PlayheadLine playback={playback} at={at} />
      </div>
      <div className="timeline-foot">
        <PlayheadTime playback={playback} media={media} />
        {children}
      </div>
    </section>
  );
}

/** Apart from the rest because it is drawn again at every frame. */
function PlayheadLine({ playback, at }: { playback: Playback; at(frame: number): string }) {
  return <div className="timeline-playhead" style={{ left: at(usePlayhead(playback)) }} />;
}

function PlayheadTime({ playback, media }: { playback: Playback; media: FrameGrid }) {
  const now = formatTime(timeOf(media, usePlayhead(playback)));
  const whole = formatTime(timeOf(media, frameCount(media)));
  return <p className="playhead-time time">{`${now} / ${whole}`}</p>;
}
