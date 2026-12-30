import { Icon } from './Icon.tsx';
import type { PreviewState } from './preview.ts';

export interface PreviewControlsProps {
  preview: PreviewState;
  /** Whether there is some Segment to play. */
  available: boolean;
}

/** Turns the Preview on and off, and tells when it is on. */
export function PreviewControls({ preview, available }: PreviewControlsProps) {
  const { on, start, stop } = preview;
  return (
    <div className="preview">
      <span role="status">
        {on === 'all' && 'Preview is on: only the Segments play'}
        {on === 'one' && 'Preview is on: only one Segment plays'}
      </span>
      <button type="button" onClick={on ? stop : start} disabled={!available}>
        <Icon name={on ? 'stop' : 'play'} />
        {on ? 'Stop Preview' : 'Preview'}
      </button>
    </div>
  );
}
