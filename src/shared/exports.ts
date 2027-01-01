import type { SegmentList } from './segments.ts';

/** What an Export can be. */
export type ExportType = 'video' | 'audio' | 'gif';

/** How large a GIF is: see `GIF_WIDTHS`. */
export type GifSize = 'small' | 'medium' | 'large';

/**
 * How good, and so how heavy, a video is. The original one has the size and
 * the frame rate of the Source; a light one has at most 720p and about 30
 * frames per second; one for WhatsApp is light and always below the limit in
 * `WHATSAPP_MAX_BYTES`, whatever it costs.
 */
export type VideoQuality = 'original' | 'light' | 'whatsapp';

/** What the user chooses for an Export, besides the Segments. */
export interface ExportSettings {
  type: ExportType;
  /** Only a GIF has it. */
  gifSize?: GifSize;
  /** Only a video has it. When it is not asked for, it is the original one. */
  videoQuality?: VideoQuality;
}

/**
 * One of the answers of `GET /api/projects/:id/exports`, which has the
 * newest first. The Segments are the ones it was asked with.
 */
export interface Export extends ExportSettings, SegmentList {
  id: string;
  /** When the user asked for it, in ISO 8601. */
  createdAt: string;
  state: ExportState;
}

/** Only a ready Export has a file to download. */
export type ExportState =
  | {
      /** Another Export is running. */
      status: 'waiting';
    }
  | {
      status: 'running';
      /** From 0 to 1, or null while it is not known. */
      progress: number | null;
    }
  | {
      status: 'ready';
      /** Seconds. */
      duration: number;
      /** Bytes. */
      size: number;
    }
  /** By the user. */
  | { status: 'cancelled' }
  | { status: 'failed'; message: string };

/**
 * Body of `POST /api/projects/:id/exports`. It carries the Segments that the
 * user sees: the ones saved in the Project may be a moment behind.
 */
export interface NewExport extends ExportSettings, SegmentList {}
