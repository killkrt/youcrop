import { useState } from 'react';
import type { SourceCopy } from '../shared/project.ts';
import { messageOf } from './api.ts';

export interface SourceDownloadProps {
  copy: Exclude<SourceCopy, { status: 'ready' }>;
  onRetry(): Promise<void>;
}

/** What the Project page shows until there is a Source copy to play. */
export function SourceDownload({ copy, onRetry }: SourceDownloadProps) {
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  if (copy.status === 'downloading') {
    const { progress } = copy;
    return (
      <section>
        <p>
          {progress === null
            ? 'Downloading the Source…'
            : `Downloading the Source: ${Math.floor(progress * 100)}%`}
        </p>
        <progress aria-label="Download progress" value={progress ?? undefined} />
        <p>You can close this page: the download goes on.</p>
      </section>
    );
  }

  const retry = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      await onRetry();
    } catch (reason) {
      setRetryError(messageOf(reason));
    } finally {
      setRetrying(false);
    }
  };
  return (
    <section>
      <p role="alert">The download failed: {copy.message}</p>
      <button type="button" onClick={retry} disabled={retrying}>
        Retry the download
      </button>
      {retryError !== null && <p role="alert">{retryError}</p>}
    </section>
  );
}
