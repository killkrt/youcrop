import type {
  ExportSettings,
  ExportType,
  GifSize,
  NewExport,
  VideoQuality,
} from '../shared/exports.ts';
import { timeOf } from '../shared/frames.ts';
import { gifWidth, guessGifBytes, LONG_GIF_SECONDS } from '../shared/gif.ts';
import type { Media } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { sum } from '../shared/sum.ts';
import {
  LONG_WHATSAPP_SECONDS,
  LONGEST_WHATSAPP_SECONDS,
  WHATSAPP_MAX_BYTES,
} from '../shared/video-quality.ts';
import { ActionButton } from './ActionButton.tsx';
import { formatSize } from './size-format.ts';
import { formatTime } from './time-format.ts';

export const TYPE_NAMES: Record<ExportType, string> = {
  video: 'Video (MP4)',
  audio: 'Audio (MP3)',
  gif: 'GIF',
};

const SIZE_NAMES: Record<GifSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

export const QUALITY_NAMES: Record<VideoQuality, string> = {
  original: 'Original',
  light: 'Light',
  whatsapp: 'WhatsApp',
};

const WHATSAPP_LIMIT = formatSize(WHATSAPP_MAX_BYTES);

/** What the user gets from each quality, in a few words. */
const QUALITY_NOTES: Record<VideoQuality, string> = {
  original: 'as the Source',
  light: 'up to 720p, 30 FPS',
  whatsapp: `up to ${WHATSAPP_LIMIT}`,
};

/** What is chosen in the form. The choices of a type stay while another type is chosen. */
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
  const { type, gifSize, videoQuality } = settings;

  const frames = sum(segments.map(({ start, end }) => end - start));
  const seconds = timeOf(media, frames);
  const noSound = type === 'audio' && !media.hasAudio;
  const forWhatsApp = type === 'video' && videoQuality === 'whatsapp';
  const tooLong = forWhatsApp && seconds > LONGEST_WHATSAPP_SECONDS;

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
        {type === 'video' && (
          <label className="inline-field">
            Quality{' '}
            <select
              value={videoQuality}
              onChange={(event) =>
                onSettings({ ...settings, videoQuality: event.target.value as VideoQuality })
              }
            >
              {Object.entries(QUALITY_NAMES).map(([value, name]) => (
                <option key={value} value={value}>
                  {name} ({QUALITY_NOTES[value as VideoQuality]})
                </option>
              ))}
            </select>
          </label>
        )}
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
          disabled={segments.length === 0 || noSound || tooLong}
          onAction={() =>
            onExport({
              type,
              ...(type === 'gif' && { gifSize }),
              ...(type === 'video' && { videoQuality }),
              segments,
            })
          }
        />
      </div>
      <div className="export-notes" aria-live="polite">
        {noSound && <p>This Source has no sound, so there is no audio to export.</p>}
        {tooLong && (
          <p>
            The Segments last {formatTime(seconds)}: a video for WhatsApp can last{' '}
            {LONGEST_WHATSAPP_SECONDS / 60} minutes at most. Keep less, or choose Light.
          </p>
        )}
        {forWhatsApp && !tooLong && seconds > LONG_WHATSAPP_SECONDS && (
          <p>
            <strong>Long video:</strong> it will last {formatTime(seconds)}. To stay within{' '}
            {WHATSAPP_LIMIT} it may look less sharp: the shorter it is, the better it looks.
          </p>
        )}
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
