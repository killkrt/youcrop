import type { Segment } from '../shared/segments.ts';
import type { Playback } from './playback.ts';
import { usePreview } from './preview.ts';

export interface PreviewControlsProps {
  playback: Playback;
  segments: readonly Segment[];
}

/** Turns the Preview on and off, and tells when it is on. */
export function PreviewControls({ playback, segments }: PreviewControlsProps) {
  const { on, start, stop } = usePreview(playback, segments);
  return (
    <div className={on ? 'controls preview preview-on' : 'controls preview'}>
      <button type="button" onClick={on ? stop : start} disabled={segments.length === 0}>
        {on ? 'Stop Preview' : 'Preview'}
      </button>
      <span role="status">{on && 'Preview is on: only the Segments play'}</span>
    </div>
  );
}
