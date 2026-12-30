import { useState } from 'react';
import type { Export, ExportType } from '../shared/exports.ts';
import type { Segment } from '../shared/segments.ts';
import { createExport, deleteExport, exportFileUrl, messageOf, retryExport } from './api.ts';
import { DeleteButton } from './DeleteButton.tsx';
import { formatSize } from './size-format.ts';
import { formatTime } from './time-format.ts';
import { useExports } from './use-exports.ts';

const TYPE_NAMES: Record<ExportType, string> = { video: 'Video (MP4)' };

export interface ExportsProps {
  projectId: string;
  /** The ones on the page, which the server may not have yet. */
  segments: readonly Segment[];
}

/** Makes Exports from the Segments, and lists the ones made so far. */
export function Exports({ projectId, segments }: ExportsProps) {
  const { exports, error, reload } = useExports(projectId);

  return (
    <section>
      <h2>Exports</h2>
      <ActionButton
        label="Export as video"
        disabled={segments.length === 0}
        onAction={async () => {
          await createExport(projectId, { type: 'video', segments });
          reload();
        }}
      />
      {error !== null && <p role="alert">The Exports cannot be shown: {error}</p>}
      <ul className="exports" aria-label="Exports">
        {exports.map((item) => (
          <li key={item.id}>
            <ExportView projectId={projectId} item={item} onRetried={reload} />
            <DeleteButton
              question="Delete this Export and its file?"
              onDelete={async () => {
                await deleteExport(projectId, item.id);
                reload();
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ExportViewProps {
  projectId: string;
  item: Export;
  onRetried(): void;
}

function ExportView({ projectId, item, onRetried }: ExportViewProps) {
  const { id, type, createdAt, state } = item;
  const name = TYPE_NAMES[type];
  const date = new Date(createdAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });

  if (state.status === 'running') {
    const { progress } = state;
    return (
      <div>
        {name} · {date}
        <p>{progress === null ? 'Exporting…' : `Exporting: ${Math.floor(progress * 100)}%`}</p>
        <progress aria-label="Export progress" value={progress ?? undefined} />
        <p>You can close this page: the Export goes on.</p>
      </div>
    );
  }
  if (state.status === 'failed') {
    return (
      <div>
        {name} · {date}
        <p>The Export failed: {state.message}</p>
        <ActionButton
          label="Retry the Export"
          onAction={async () => {
            await retryExport(projectId, id);
            onRetried();
          }}
        />
      </div>
    );
  }
  return (
    <div>
      {name} · {formatTime(state.duration)} · {formatSize(state.size)} · {date}{' '}
      <a href={exportFileUrl(projectId, id)} download>
        Download
      </a>
    </div>
  );
}

interface ActionButtonProps {
  label: string;
  disabled?: boolean;
  onAction(): Promise<void>;
}

/** Asks the server for something, once at a time, and shows its refusal. */
function ActionButton({ label, disabled = false, onAction }: ActionButtonProps) {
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
