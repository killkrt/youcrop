import { useId, useState } from 'react';
import { type FrameGrid, nearestFrameStart, timeOf } from '../shared/frames.ts';
import { formatTime, parseTime } from './time-format.ts';

export interface TimeFieldProps {
  media: FrameGrid;
  label: string;
  /** The frame that starts at the time shown. */
  frame: number;
  /** Gets the frame nearest to the time typed. Returns why it is refused, or null. */
  onChange(frame: number): string | null;
}

/** A time to read or to type. It changes on Enter or on leaving the field; Escape gives up. */
export function TimeField({ media, label, frame, onChange }: TimeFieldProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const reasonId = useId();
  // The frame changed by other means: what was being typed is about something gone.
  const typed = draft?.frame === frame ? draft : null;

  const confirm = () => {
    if (typed === null) return;
    const seconds = parseTime(typed.text);
    const refused =
      seconds === null
        ? 'Type a time such as 1:02.345'
        : onChange(nearestFrameStart(media, seconds));
    setDraft(refused === null ? null : { ...typed, refused });
  };

  const refused = typed?.refused ?? null;
  return (
    <>
      <input
        className="time"
        aria-label={label}
        aria-invalid={refused !== null}
        aria-describedby={refused === null ? undefined : reasonId}
        value={typed?.text ?? formatTime(timeOf(media, frame))}
        onChange={({ target }) => setDraft({ text: target.value, frame, refused: null })}
        onBlur={confirm}
        onKeyDown={({ key }) => {
          if (key === 'Enter') confirm();
          if (key === 'Escape') setDraft(null);
        }}
      />
      {refused !== null && (
        <span id={reasonId} role="alert">
          {refused}
        </span>
      )}
    </>
  );
}

interface Draft {
  text: string;
  /** The one in the field when the user began to type. */
  frame: number;
  refused: string | null;
}
