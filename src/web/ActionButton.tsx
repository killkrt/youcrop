import { useState } from 'react';
import { messageOf } from './api.ts';

export interface ActionButtonProps {
  label: string;
  disabled?: boolean;
  onAction(): Promise<void>;
}

/** Asks the server for something, once at a time, and shows its refusal. */
export function ActionButton({ label, disabled = false, onAction }: ActionButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAction();
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={act} disabled={disabled || busy}>
        {label}
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </>
  );
}
