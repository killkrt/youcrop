import { useState } from 'react';
import { messageOf } from './api.ts';
import { Icon, type IconName } from './Icon.tsx';

export interface ActionButtonProps {
  label: string;
  icon?: IconName;
  /** Whether it is the main thing to do where it is. */
  primary?: boolean;
  disabled?: boolean;
  onAction(): Promise<void>;
}

/** Asks the server for something, once at a time, and shows its refusal. */
export function ActionButton(props: ActionButtonProps) {
  const { label, icon, primary = false, disabled = false, onAction } = props;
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
      <button
        type="button"
        className={primary ? 'primary' : undefined}
        onClick={act}
        disabled={disabled || busy}
      >
        {icon && <Icon name={icon} />}
        {label}
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </>
  );
}
