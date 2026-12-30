import type { SourceCopy } from '../shared/project.ts';
import { ActionButton } from './ActionButton.tsx';

export interface SourceDownloadProps {
  copy: Exclude<SourceCopy, { status: 'ready' }>;
  onCancel(): Promise<void>;
  onRetry(): Promise<void>;
}

/** What the Project page shows until there is a Source copy to play. */
export function SourceDownload({ copy, onCancel, onRetry }: SourceDownloadProps) {
  if (copy.status === 'failed' || copy.status === 'cancelled') {
    return (
      <section className="panel">
        {copy.status === 'failed' ? (
          <p role="alert">The download failed: {copy.message}</p>
        ) : (
          <p>The download was cancelled.</p>
        )}
        <ActionButton key="retry" label="Retry the download" primary onAction={onRetry} />
      </section>
    );
  }
  return (
    <section className="panel">
      {copy.status === 'waiting' ? (
        <p>Waiting for another download to end…</p>
      ) : (
        <DownloadProgress progress={copy.progress} />
      )}
      <p>You can close this page: the download goes on.</p>
      <ActionButton key="cancel" label="Cancel the download" onAction={onCancel} />
    </section>
  );
}

function DownloadProgress({ progress }: { progress: number | null }) {
  return (
    <>
      <p>
        {progress === null
          ? 'Downloading the Source…'
          : `Downloading the Source: ${Math.floor(progress * 100)}%`}
      </p>
      <progress aria-label="Download progress" value={progress ?? undefined} />
    </>
  );
}
