import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Media } from '../shared/project.ts';
import { runProgram } from './run-program.ts';

const run = promisify(execFile);

/**
 * The names, for yt-dlp and for ffprobe, of the codecs that Chrome, Safari and
 * Firefox all play inside an MP4: H.264 and VP9. Not AV1: Safari needs a recent
 * chip for it.
 */
export const PLAYABLE_CODEC = /^(avc|h264|vp0?9)/;

interface ProbeOutput {
  format?: { duration?: string };
  streams?: {
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    side_data_list?: { rotation?: number }[];
  }[];
}

/** Measures an MP4 file. Throws when it is not one, or has no video. */
export async function probeMp4(
  ffprobePath: string,
  path: string,
): Promise<{ media: Media; videoCodec: string }> {
  const { stdout } = await run(ffprobePath, [
    ...['-v', 'error', '-of', 'json', '-show_entries'],
    'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate:stream_side_data=rotation',
    // The file comes from another site: read it as MP4 only, never as a playlist.
    ...['-protocol_whitelist', 'file', '-f', 'mp4', path],
  ]);
  const { format, streams = [] }: ProbeOutput = JSON.parse(stdout);
  const video = streams.find((stream) => stream.codec_type === 'video');
  // Phones film upright by turning the picture: what counts is how it is shown.
  const rotation = video?.side_data_list?.find((data) => data.rotation !== undefined)?.rotation ?? 0;
  const [width = 0, height = 0] =
    rotation % 180 === 0 ? [video?.width, video?.height] : [video?.height, video?.width];
  const media = {
    duration: Number(format?.duration),
    frameRate: readRate(video?.avg_frame_rate),
    width,
    height,
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
  };
  if (!(media.duration > 0 && media.frameRate > 0)) throw new Error(`No video in ${path}`);
  return { media, videoCodec: video?.codec_name ?? 'unknown' };
}

/** The duration in seconds of a file made by this app, of any kind. */
export async function probeDuration(ffprobePath: string, path: string): Promise<number> {
  const args = ['-v', 'error', '-of', 'csv=p=0', '-show_entries', 'format=duration', path];
  const { stdout } = await run(ffprobePath, args);
  const duration = Number(stdout);
  if (!(duration > 0)) throw new Error(`Nothing to play in ${path}`);
  return duration;
}

const THUMBNAIL_TIMEOUT_MS = 30_000;

/**
 * Makes a small JPEG from a frame of an MP4 file and returns its path, or null
 * when it does not succeed: a video is worth keeping without a picture too.
 */
export async function makeThumbnail(
  ffmpegPath: string,
  video: { file: string; duration: number; workDir: string; signal: AbortSignal },
): Promise<string | null> {
  const path = join(video.workDir, 'thumbnail.jpg');
  const args = [
    ...['-v', 'error', '-nostdin'],
    // Past the opening, which is often black.
    ...['-ss', String(video.duration / 10)],
    ...['-protocol_whitelist', 'file', '-f', 'mp4', '-i', video.file],
    // `thumbnail` picks the most typical of the next 100 frames.
    ...['-map', '0:V:0', '-vf', 'thumbnail,scale=-2:180', '-frames:v', '1'],
    ...['-f', 'image2', '-update', '1', path],
  ];
  try {
    const { exitCode, stderr } = await runProgram(ffmpegPath, args, {
      signal: AbortSignal.any([video.signal, AbortSignal.timeout(THUMBNAIL_TIMEOUT_MS)]),
      onLine: () => {},
    });
    if (exitCode !== 0) throw new Error(stderr.trim() || `ffmpeg ended with ${exitCode}`);
    // With no frame to use, ffmpeg writes nothing and still ends well.
    await access(path);
    return path;
  } catch (error) {
    video.signal.throwIfAborted();
    console.error('A thumbnail could not be made:', error);
    return null;
  }
}

/** Reads a rate such as "30000/1001". */
function readRate(text = ''): number {
  const [frames, seconds] = text.split('/').map(Number);
  return (frames ?? 0) / (seconds ?? 1);
}
