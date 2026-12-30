export interface UndoControlsProps {
  /** Null while there is nothing to undo. */
  onUndo: (() => void) | null;
  /** Null while there is nothing to redo. */
  onRedo: (() => void) | null;
}

export function UndoControls({ onUndo, onRedo }: UndoControlsProps) {
  return (
    <div className="controls">
      <button type="button" onClick={onUndo ?? undefined} disabled={onUndo === null}>
        Undo
      </button>
      <button type="button" onClick={onRedo ?? undefined} disabled={onRedo === null}>
        Redo
      </button>
    </div>
  );
}
