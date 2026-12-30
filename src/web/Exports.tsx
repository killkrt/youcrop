import type { Export } from '../shared/exports.ts';
import type { Media } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { ActionButton } from './ActionButton.tsx';
import { cancelExport, createExport, deleteExport, exportFileUrl, retryExport } from './api.ts';
import { DeleteButton } from './DeleteButton.tsx';
import { NewExportForm, TYPE_NAMES } from './NewExportForm.tsx';
import { Icon } from './Icon.tsx';
import { formatSize } from './size-format.ts';
import { formatTime } from './time-format.ts';
import { useExports } from './use-exports.ts';

export interface ExportsProps {
  projectId: string;
  media: Media;
  /** The ones on the page, which the server may not have yet. */
  segments: readonly Segment[];
}

/** Makes Exports from the Segments, and lists the ones made so far. */
export function Exports({ projectId, media, segments }: ExportsProps) {
  const { exports, error, reload } = useExports(projectId);

  return (
    <section className="panel">
      <h2 className="panel-title">
        <Icon name="download" />
        Exports
      </h2>
      <NewExportForm
        media={media}
        segments={segments}
        onExport={async (newExport) => {
          await createExport(projectId, newExport);
          reload();
        }}
      />
      {error !== null && <p role="alert">The Exports cannot be shown: {error}</p>}
      <ul className="exports" aria-label="Exports">
        {exports.map((item) => (
          <li key={item.id}>
            <ExportView projectId={projectId} item={item} onChanged={reload} />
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
  /** The Export was cancelled or retried. */
  onChanged(): void;
}

function ExportView({ projectId, item, onChanged }: ExportViewProps) {
  const { id, type, gifSize, createdAt, state } = item;
  const name = gifSize ? `${TYPE_NAMES[type]} (${gifSize})` : TYPE_NAMES[type];
  const date = new Date(createdAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });

  const cancelButton = (
    <ActionButton
      key="cancel"
      label="Cancel the Export"
      onAction={async () => {
        await cancelExport(projectId, id);
        onChanged();
      }}
    />
  );

  if (state.status === 'waiting') {
    return (
      <div>
        {name} · {date}
        <p>Waiting for another Export to end…</p>
        {cancelButton}
      </div>
    );
  }
  if (state.status === 'running') {
    const { progress } = state;
    return (
      <div>
        {name} · {date}
        <p>{progress === null ? 'Exporting…' : `Exporting: ${Math.floor(progress * 100)}%`}</p>
        <progress aria-label="Export progress" value={progress ?? undefined} />
        <p>You can close this page: the Export goes on.</p>
        {cancelButton}
      </div>
    );
  }
  if (state.status === 'failed' || state.status === 'cancelled') {
    return (
      <div>
        {name} · {date}
        <p>
          {state.status === 'failed'
            ? `The Export failed: ${state.message}`
            : 'The Export was cancelled.'}
        </p>
        <ActionButton
          key="retry"
          label="Retry the Export"
          onAction={async () => {
            await retryExport(projectId, id);
            onChanged();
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
