import { useState } from 'react';
import type { Export } from '../shared/exports.ts';
import type { Media } from '../shared/project.ts';
import { type Segment, sameSegments } from '../shared/segments.ts';
import { ActionButton } from './ActionButton.tsx';
import { cancelExport, createExport, deleteExport, exportFileUrl, retryExport } from './api.ts';
import { DeleteButton } from './DeleteButton.tsx';
import { ExportPlayer } from './ExportPlayer.tsx';
import { Icon } from './Icon.tsx';
import {
  type FormSettings,
  NewExportForm,
  QUALITY_NAMES,
  TYPE_NAMES,
} from './NewExportForm.tsx';
import type { Playback } from './playback.ts';
import { formatSize } from './size-format.ts';
import { formatTime } from './time-format.ts';
import { useExports } from './use-exports.ts';

export interface ExportsProps {
  projectId: string;
  media: Media;
  /** The player of the Source: it and an Export never play together. */
  playback: Playback;
  /** The ones on the page, which the server may not have yet. */
  segments: readonly Segment[];
  /** Puts the Segments of an Export in place of the ones on the page. */
  onRestoreSegments(segments: readonly Segment[]): void;
}

/** Makes Exports from the Segments, and lists the ones made so far. */
export function Exports(props: ExportsProps) {
  const { projectId, media, playback, segments, onRestoreSegments } = props;
  const { exports, error, reload } = useExports(projectId);
  const [settings, setSettings] = useState<FormSettings>({
    type: 'video',
    gifSize: 'medium',
    videoQuality: 'original',
  });
  /** The id of the Export being watched, one at a time. */
  const [watched, setWatched] = useState<string | null>(null);

  const isInUse = (item: Export) =>
    item.type === settings.type &&
    (item.type !== 'gif' || item.gifSize === settings.gifSize) &&
    (item.type !== 'video' || item.videoQuality === settings.videoQuality) &&
    sameSegments(item.segments, segments);
  const restore = (item: Export) => {
    const { type, gifSize = settings.gifSize, videoQuality = settings.videoQuality } = item;
    setSettings({ type, gifSize, videoQuality });
    onRestoreSegments(item.segments);
  };

  return (
    <section className="panel">
      <h2 className="panel-title">
        <Icon name="download" />
        Exports
      </h2>
      <NewExportForm
        media={media}
        settings={settings}
        onSettings={setSettings}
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
            {item.state.status === 'ready' && (
              <button
                type="button"
                aria-expanded={watched === item.id}
                onClick={() => setWatched(watched === item.id ? null : item.id)}
              >
                <Icon name={watched === item.id ? 'stop' : 'play'} />
                {watched === item.id ? 'Close' : 'Play'}
              </button>
            )}
            <button
              type="button"
              title={
                isInUse(item)
                  ? 'The page has the Segments and settings of this Export'
                  : 'Go back to the Segments and settings of this Export'
              }
              disabled={isInUse(item)}
              onClick={() => restore(item)}
            >
              <Icon name="undo" />
              {isInUse(item) ? 'In use' : 'Restore'}
            </button>
            <DeleteButton
              question="Delete this Export and its file?"
              onDelete={async () => {
                await deleteExport(projectId, item.id);
                reload();
              }}
            />
            {watched === item.id && item.state.status === 'ready' && (
              <ExportPlayer projectId={projectId} item={item} playback={playback} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** An original video is just a video: only the other qualities are named. */
function nameOf({ type, gifSize, videoQuality }: Export): string {
  if (gifSize) return `${TYPE_NAMES[type]} (${gifSize})`;
  if (videoQuality && videoQuality !== 'original') {
    return `${TYPE_NAMES[type]}, ${QUALITY_NAMES[videoQuality]}`;
  }
  return TYPE_NAMES[type];
}

interface ExportViewProps {
  projectId: string;
  item: Export;
  /** The Export was cancelled or retried. */
  onChanged(): void;
}

function ExportView({ projectId, item, onChanged }: ExportViewProps) {
  const { id, createdAt, state } = item;
  const name = nameOf(item);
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
