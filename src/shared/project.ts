import type { ExportState } from './exports.ts';
import type { Segment } from './segments.ts';

/**
 * A picture size as sites name it: 1080 means "1080p". It is the height of the
 * smallest 16:9 picture that the video fits in, so a wide 1920x804 is 1080 like
 * a full 1920x1080; for a vertical video it is the width. Null means the
 * video's only quality, whose size is not known.
 */
export type Quality = number | null;

/** What a link leads to. */
export interface LinkedVideo {
  /** The site's own address for the video: the same for every link that leads to it. */
  link: string;
  title: string;
  /** Best first, never empty. */
  qualities: Quality[];
  /** The best up to 1080p. */
  defaultQuality: Quality;
}

/** Answer of `POST /api/links`. */
export interface LinkAnswer extends LinkedVideo {
  /** The newest Project that has this video as its Source, or null. */
  existingProjectId: string | null;
}

/** Answer of `GET /api/projects/:id`. */
export interface Project {
  id: string;
  /** The title of the video. */
  title: string;
  /** ISO 8601. */
  createdAt: string;
  source: Source;
  /** In time order. Empty for a new Project. */
  segments: readonly Segment[];
}

export interface Source {
  /** Null when the video is a file that the user uploaded. */
  link: string | null;
  /** Null also for an uploaded file, which keeps its own size. */
  quality: Quality;
  copy: SourceCopy;
}

/** The server's copy of the Source. Only a ready one can be played. */
export type SourceCopy =
  | {
      /** Another Source is on its way. */
      status: 'waiting';
    }
  | {
      /** On its way: being downloaded or, if the user uploaded it, made playable. */
      status: 'downloading';
      /** From 0 to 1, or null while it is not known. */
      progress: number | null;
    }
  | { status: 'ready'; media: Media }
  /** By the user. */
  | { status: 'cancelled' }
  | { status: 'failed'; message: string };

/** Whether a download or an Export still waits or runs: its state will change by itself. */
export function isInProgress({ status }: SourceCopy | ExportState): boolean {
  return status === 'waiting' || status === 'downloading' || status === 'running';
}

/** One of the answers of `GET /api/projects`, which has the newest first. */
export interface ListedProject extends Project {
  /** Bytes taken by everything in the Project's folder. */
  diskSpace: number;
  /** Whether `GET /api/projects/:id/thumbnail` has a picture: not before the Source copy is there. */
  hasThumbnail: boolean;
}

/** Facts measured on a media file. */
export interface Media {
  /** Seconds. */
  duration: number;
  /** Frames per second: a frame lasts `1 / frameRate`. */
  frameRate: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

/** Body of `POST /api/projects`. */
export interface NewProject {
  link: string;
  quality: Quality;
}
