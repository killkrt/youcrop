import type { SegmentList } from './segments.ts';

/** What an Export can be. */
export type ExportType = 'video';

/** One of the answers of `GET /api/projects/:id/exports`, which has the newest first. */
export interface Export {
  id: string;
  type: ExportType;
  /** When the user asked for it, in ISO 8601. */
  createdAt: string;
  state: ExportState;
}

/** Only a ready Export has a file to download. */
export type ExportState =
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
  | { status: 'failed'; message: string };

/**
 * Body of `POST /api/projects/:id/exports`. It carries the Segments that the
 * user sees: the ones saved in the Project may be a moment behind.
 */
export interface NewExport extends SegmentList {
  type: ExportType;
}
