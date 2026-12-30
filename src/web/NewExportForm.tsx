import type { ExportSettings, ExportType, GifSize, NewExport } from '../shared/exports.ts';
import { timeOf } from '../shared/frames.ts';
import { gifWidth, guessGifBytes, LONG_GIF_SECONDS } from '../shared/gif.ts';
import type { Media } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { sum } from '../shared/sum.ts';
import { ActionButton } from './ActionButton.tsx';
import { formatSize } from './size-format.ts';
import { formatTime } from './time-format.ts';

export const TYPE_NAMES: Record<ExportType, string> = {
  video: 'Video (MP4)',
  audio: 'Audio (MP3)',
  gif: 'GIF',
};

const SIZE_NAMES: Record<GifSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

/** What is chosen in the form. The size stays chosen while the type is not GIF. */
export type FormSettings = Required<ExportSettings>;

export interface NewExportFormProps {
  media: Media;
  settings: FormSettings;
  onSettings(settings: FormSettings): void;
  segments: readonly Segment[];
  onExport(newExport: NewExport): Promise<void>;
}

/** Where the user chooses what to make from the Segments. */
export function NewExportForm(props: NewExportFormProps) {
  const { media, settings, onSettings, segments, onExport } = props;
  const { type, gifSize } = settings;

  const frames = sum(segments.map(({ start, end }) => end - start));
  const seconds = timeOf(media, frames);
  const noSound = type === 'audio' && !media.hasAudio;

  return (
    <>
      <div className="export-form">
        <label className="inline-field">
          Export as{' '}
          <select
            value={type}
            onChange={(event) => onSettings({ ...settings, type: event.target.value as ExportType })}
          >
            {Object.entries(TYPE_NAMES).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {type === 'gif' && (
          <label className="inline-field">
            Size{' '}
            <select
              value={gifSize}
              onChange={(event) => onSettings({ ...settings, gifSize: event.target.value as GifSize })}
            >
              {Object.entries(SIZE_NAMES).map(([value, name]) => (
                <option key={value} value={value}>
                  {name} ({gifWidth(value as GifSize, media)} pixels wide)
                </option>
              ))}
            </select>
          </label>
        )}
        <ActionButton
          label="Export"
          icon="download"
          primary
          disabled={segments.length === 0 || noSound}
          onAction={() => onExport({ type, ...(type === 'gif' && { gifSize }), segments })}
        />
      </div>
      <div className="export-notes" aria-live="polite">
        {noSound && <p>This Source has no sound, so there is no audio to export.</p>}
        {type === 'gif' && seconds > LONG_GIF_SECONDS && (
          <p>
            <strong>Long GIF:</strong> it will last {formatTime(seconds)} and take about{' '}
            {formatSize(guessGifBytes(gifSize, media, frames))}. This is only a rough guess: it can
            be twice as much with a lot of movement, and much less with still pictures.
          </p>
        )}
      </div>
    </>
  );
}
