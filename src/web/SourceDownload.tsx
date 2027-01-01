import type { Source, SourceCopy } from '../shared/project.ts';
import { ActionButton } from './ActionButton.tsx';

export interface SourceDownloadProps {
  copy: Exclude<SourceCopy, { status: 'ready' }>;
  /** The link of the Source, or null when the user uploaded it: there is nothing to download then. */
  link: Source['link'];
  onCancel(): Promise<void>;
  onRetry(): Promise<void>;
}

/** What the Project page shows until there is a Source copy to play. */
export function SourceDownload({ copy, link, onCancel, onRetry }: SourceDownloadProps) {
  const work = link === null ? 'preparation' : 'download';
  if (copy.status === 'failed' || copy.status === 'cancelled') {
    return (
      <section className="panel">
        {copy.status === 'failed' ? (
          <p role="alert">
            The {work} failed: {copy.message}
          </p>
        ) : (
          <p>The {work} was cancelled.</p>
        )}
        <ActionButton key="retry" label={`Retry the ${work}`} primary onAction={onRetry} />
      </section>
    );
  }
  return (
    <section className="panel">
      {copy.status === 'waiting' ? (
        <p>Waiting for another video to be ready…</p>
      ) : (
        <SourceProgress
          label={link === null ? 'Preparing the video' : 'Downloading the Source'}
          progress={copy.progress}
        />
      )}
      <p>You can close this page: the {work} goes on.</p>
      <ActionButton key="cancel" label={`Cancel the ${work}`} onAction={onCancel} />
    </section>
  );
}

function SourceProgress({ label, progress }: { label: string; progress: number | null }) {
  return (
    <>
      <p>{progress === null ? `${label}…` : `${label}: ${Math.floor(progress * 100)}%`}</p>
      <progress aria-label={label} value={progress ?? undefined} />
    </>
  );
}
