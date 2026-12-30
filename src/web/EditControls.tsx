import { Icon } from './Icon.tsx';
import { ToolGroup } from './ToolGroup.tsx';

export interface EditControlsProps {
  /** Null until a range is marked. */
  onCreateSegment: (() => void) | null;
  /** Null until a range with some Segment in it is marked. */
  onCarve: (() => void) | null;
  /** Null while there is nothing to undo. */
  onUndo: (() => void) | null;
  /** Null while there is nothing to redo. */
  onRedo: (() => void) | null;
}

/** Changes the Segments with the marked range, and goes back and forth in the changes. */
export function EditControls({ onCreateSegment, onCarve, onUndo, onRedo }: EditControlsProps) {
  return (
    <ToolGroup title="Editing">
      <button
        type="button"
        className="primary"
        onClick={onCreateSegment ?? undefined}
        disabled={onCreateSegment === null}
      >
        <Icon name="plus" />
        Create Segment
      </button>
      <button
        type="button"
        title="Remove the marked range from the Segments"
        onClick={onCarve ?? undefined}
        disabled={onCarve === null}
      >
        <Icon name="scissors" />
        Carve
      </button>
      <button
        type="button"
        className="icon-only"
        aria-label="Undo"
        title="Undo"
        onClick={onUndo ?? undefined}
        disabled={onUndo === null}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        className="icon-only"
        aria-label="Redo"
        title="Redo"
        onClick={onRedo ?? undefined}
        disabled={onRedo === null}
      >
        <Icon name="redo" />
      </button>
    </ToolGroup>
  );
}
