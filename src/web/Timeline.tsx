import type { MouseEvent } from 'react';
import { type FrameGrid, frameCount, timeOf } from '../shared/frames.ts';
import type { Segment } from '../shared/segments.ts';
import { type Playback, usePlayhead } from './playback.ts';
import { formatRange, formatTime } from './time-format.ts';
import type { Marks } from './use-marks.ts';

export interface TimelineProps {
  media: FrameGrid;
  playback: Playback;
  segments: readonly Segment[];
  marks: Marks;
}

/** The whole Source as a bar, with the Segments, the marks and the playhead. */
export function Timeline({ media, playback, segments, marks }: TimelineProps) {
  const frames = frameCount(media);
  /** Where the start of a frame is on the bar. */
  const at = (frame: number) => `${(frame / frames) * 100}%`;
  const across = ({ start, end }: Segment) => ({ left: at(start), width: at(end - start) });

  const seek = (event: MouseEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const frame = Math.floor(((event.clientX - left) / width) * frames);
    playback.seek(Math.min(Math.max(frame, 0), frames - 1));
  };

  const { start, end } = marks;
  return (
    <section>
      <div className="timeline" role="group" aria-label="Timeline" onClick={seek}>
        {segments.map((segment, index) => (
          <div
            key={index}
            className="timeline-segment"
            style={across(segment)}
            title={`Segment ${index + 1}: ${formatRange(media, segment)}`}
          />
        ))}
        {start !== null && end !== null && (
          <div className="timeline-marked" style={across({ start, end })} />
        )}
        {start !== null && <div className="timeline-mark" style={{ left: at(start) }} />}
        {end !== null && <div className="timeline-mark" style={{ left: at(end) }} />}
        <PlayheadLine playback={playback} at={at} />
      </div>
      <PlayheadTime playback={playback} media={media} />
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
  return <p className="time">{`${now} / ${whole}`}</p>;
}
