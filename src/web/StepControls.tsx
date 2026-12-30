import type { Playback } from './playback.ts';

/** Moves the playhead one frame at a time. */
export function StepControls({ playback }: { playback: Playback }) {
  return (
    <div className="controls">
      <button type="button" onClick={() => playback.step(-1)}>
        Previous frame
      </button>
      <button type="button" onClick={() => playback.step(1)}>
        Next frame
      </button>
    </div>
  );
}
