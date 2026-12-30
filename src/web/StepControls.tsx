import { Icon } from './Icon.tsx';
import type { Playback } from './playback.ts';
import { ToolGroup } from './ToolGroup.tsx';

/** Moves the playhead one frame at a time. */
export function StepControls({ playback }: { playback: Playback }) {
  return (
    <ToolGroup title="Navigation">
      <button type="button" onClick={() => playback.step(-1)}>
        <Icon name="arrow-left" />
        Previous frame
      </button>
      <button type="button" onClick={() => playback.step(1)}>
        Next frame
        <Icon name="arrow-right" />
      </button>
    </ToolGroup>
  );
}
