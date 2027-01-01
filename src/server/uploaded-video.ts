import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { EVEN_SIZE, TO_STEREO } from './cut.ts';
import { isDiskFull } from './disk-full.ts';
import { DownloadError } from './downloader.ts';
import { HttpError } from './http-error.ts';
import { PLAYABLE_CODEC } from './media.ts';
import { runFfmpeg } from './run-ffmpeg.ts';

/** The kinds of file that are read, as ffmpeg names them. */
const CONTAINERS = ['mov', 'matroska', 'avi', 'mpegts', 'mpeg', 'asf', 'flv', 'ogg'];
/** The ones that give every frame its time: the others need new pictures to be right in an MP4. */
const TIMED_CONTAINERS = /^(mov|matroska|mpegts|flv)\b/;
/** The H.264 and VP9 that browsers play has 8 bits and halved colours. */
const PLAYABLE_PIXELS = /^yuvj?420p$/;

/** Opens the file for what it contains, and never a playlist, which could lead to other files. */
const openArgs = (path: string) => [
  ...['-protocol_whitelist', 'file', '-format_whitelist', CONTAINERS.join(',')],
  ...['-i', path],
];

interface ProbeOutput {
  format?: { format_name?: string; duration?: string };
  streams?: {
    codec_type?: string;
    codec_name?: string;
    pix_fmt?: string;
    disposition?: { attached_pic?: number };
  }[];
}

/** What decides how an uploaded file becomes a Source copy. */
export interface UploadedVideo {
  /** Seconds, or null when the file does not say. */
  duration: number | null;
  /** Whether browsers play its pictures, and its sound, as they are. */
  keepsPictures: boolean;
  keepsSound: boolean;
}

/** Looks into an uploaded file. Throws a 422 when it is not a video. */
export async function probeUpload(ffprobePath: string, path: string): Promise<UploadedVideo> {
  const entries =
    'format=format_name,duration:stream=codec_type,codec_name,pix_fmt:stream_disposition=attached_pic';
  const args = ['-v', 'error', '-of', 'json', '-show_entries', entries, ...openArgs(path)];
  const { stdout } = await promisify(execFile)(ffprobePath, args).catch((error: unknown) => {
    // A number is how ffprobe ended; anything else means that it did not run.
    if (typeof (error as { code?: unknown }).code !== 'number') throw error;
    throw new HttpError(422, 'This file is not a video that youcrop can read');
  });
  const { format, streams = [] }: ProbeOutput = JSON.parse(stdout);
  const pictures = streams.find(
    // The cover of a song is not a video.
    ({ codec_type, disposition }) => codec_type === 'video' && !disposition?.attached_pic,
  );
  if (pictures === undefined) throw new HttpError(422, 'This file has no video in it');
  const sound = streams.find(({ codec_type }) => codec_type === 'audio');
  return {
    duration: Number(format?.duration) || null,
    keepsPictures:
      TIMED_CONTAINERS.test(format?.format_name ?? '') &&
      PLAYABLE_CODEC.test(pictures.codec_name ?? '') &&
      PLAYABLE_PIXELS.test(pictures.pix_fmt ?? ''),
    keepsSound: sound?.codec_name === 'aac',
  };
}

export interface PrepareRequest {
  ffmpegPath: string;
  ffprobePath: string;
  /** The uploaded file. */
  file: string;
  workDir: string;
  signal: AbortSignal;
  /** From 0 to 1, or null while it is not known. */
  onProgress(progress: number | null): void;
}

/**
 * Makes an MP4 that browsers can play from an uploaded file, in `workDir`, and
 * returns its path. What they play already is copied, without any loss.
 */
export async function prepareUpload(request: PrepareRequest): Promise<string> {
  const { file, workDir, signal, onProgress } = request;
  const { duration, keepsPictures, keepsSound } = await probeUpload(request.ffprobePath, file);
  const path = join(workDir, 'source.mp4');
  const args = [
    ...openArgs(file),
    // The first sound: left to itself, ffmpeg may choose one that only some phones can play.
    ...['-map', '0:V:0', '-map', '0:a:0?'],
    ...(keepsPictures ? ['-c:v', 'copy'] : PICTURES),
    ...(keepsSound ? ['-c:a', 'copy'] : SOUND),
    ...['-map_metadata', '-1', '-map_chapters', '-1'],
    // The index goes first, so that a browser can play the file while it loads.
    ...['-movflags', '+faststart', '-f', 'mp4', path],
  ];
  try {
    await runFfmpeg(request, args, (seconds) =>
      onProgress(duration === null ? null : Math.min(seconds / duration, 1)),
    );
  } catch (error) {
    signal.throwIfAborted();
    if (isDiskFull(error)) throw error;
    console.error('An uploaded file could not be converted:', error);
    throw new DownloadError('The file could not be converted: it may be damaged');
  }
  return path;
}

/** Better than in an Export, which is made from this. Frequent key frames make seeking quick. */
const PICTURES = [
  ...['-vf', EVEN_SIZE],
  ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '60', '-pix_fmt', 'yuv420p'],
];

const SOUND = [
  // Fills holes with silence, so that the sound stays with the pictures.
  ...['-af', `aresample=48000:async=1,${TO_STEREO},aformat=channel_layouts=stereo`],
  ...['-c:a', 'aac', '-b:a', '192k'],
];
