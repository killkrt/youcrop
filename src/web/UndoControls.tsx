import { useEffect, useEffectEvent } from 'react';

export interface UndoControlsProps {
  /** Null while there is nothing to undo. */
  onUndo: (() => void) | null;
  /** Null while there is nothing to redo. */
  onRedo: (() => void) | null;
}

/** Undo and redo, by buttons and by the usual keys. */
export function UndoControls({ onUndo, onRedo }: UndoControlsProps) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const action = actionOf(event);
    if (action === null || isInField(event)) return;
    // Even with nothing to undo: the browser has its own use for these keys.
    event.preventDefault();
    (action === 'undo' ? onUndo : onRedo)?.();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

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

/** Ctrl or Cmd with Z to undo; with Shift+Z, or Ctrl+Y, to redo. */
function actionOf(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (event.altKey || event.ctrlKey === event.metaKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  return key === 'y' && event.ctrlKey && !event.shiftKey ? 'redo' : null;
}

/** While the user types, these keys belong to the field. */
function isInField({ target }: KeyboardEvent): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable]') !== null
  );
}
