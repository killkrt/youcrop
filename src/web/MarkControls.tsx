import { type FrameGrid, timeOf } from '../shared/frames.ts';
import { Icon } from './Icon.tsx';
import { formatTime } from './time-format.ts';
import { ToolGroup } from './ToolGroup.tsx';
import type { Marks } from './use-marks.ts';

export interface MarkControlsProps {
  media: FrameGrid;
  marks: Marks;
  onMarkStart(): void;
  onMarkEnd(): void;
}

/** Marks a range at the playhead. */
export function MarkControls({ media, marks, onMarkStart, onMarkEnd }: MarkControlsProps) {
  const markTime = (name: string, frame: number | null) => (
    <span className={frame === null ? 'mark-time time' : 'mark-time time marked'}>
      {`${name} ${frame === null ? 'not marked' : formatTime(timeOf(media, frame))}`}
    </span>
  );
  return (
    <ToolGroup title="Marking">
      <div className="mark">
        <button type="button" onClick={onMarkStart}>
          <Icon name="flag" />
          Mark start
        </button>
        {markTime('Start', marks.start)}
      </div>
      <div className="mark">
        <button type="button" onClick={onMarkEnd}>
          <Icon name="flag" />
          Mark end
        </button>
        {markTime('End', marks.end)}
      </div>
    </ToolGroup>
  );
}
