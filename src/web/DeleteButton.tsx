import { useState } from 'react';
import { messageOf } from './api.ts';
import { Icon } from './Icon.tsx';

export interface DeleteButtonProps {
  /** Asked before anything is deleted. */
  question: string;
  onDelete(): Promise<void>;
}

/** Deletes something, after a confirmation. */
export function DeleteButton({ question, onDelete }: DeleteButtonProps) {
  const [step, setStep] = useState<'idle' | 'asking' | 'deleting'>('idle');
  const [error, setError] = useState<string | null>(null);

  if (step === 'idle') {
    return (
      <div className="confirm">
        <button type="button" className="danger" onClick={() => setStep('asking')}>
          <Icon name="trash" />
          Delete
        </button>
        {error !== null && <p role="alert">{error}</p>}
      </div>
    );
  }

  const confirm = async () => {
    setStep('deleting');
    setError(null);
    try {
      await onDelete();
    } catch (reason) {
      setError(messageOf(reason));
      setStep('idle');
    }
  };
  const deleting = step === 'deleting';
  return (
    <div className="confirm">
      <p>{question}</p>
      <button type="button" className="danger" onClick={confirm} disabled={deleting}>
        {deleting ? 'Deleting…' : 'Yes, delete'}
      </button>
      <button type="button" onClick={() => setStep('idle')} disabled={deleting} autoFocus>
        Cancel
      </button>
    </div>
  );
}
