import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Media } from '../shared/project.ts';

const run = promisify(execFile);

interface ProbeOutput {
  format?: { duration?: string };
  streams?: {
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
  }[];
}

/** Measures an MP4 file. Throws when it is not one, or has no video. */
export async function probeMp4(
  ffprobePath: string,
  path: string,
): Promise<{ media: Media; videoCodec: string }> {
  const { stdout } = await run(ffprobePath, [
    ...['-v', 'error', '-of', 'json'],
    ...['-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate'],
    // The file comes from another site: read it as MP4 only, never as a playlist.
    ...['-protocol_whitelist', 'file', '-f', 'mp4', path],
  ]);
  const { format, streams = [] }: ProbeOutput = JSON.parse(stdout);
  const video = streams.find((stream) => stream.codec_type === 'video');
  const media = {
    duration: Number(format?.duration),
    frameRate: readRate(video?.avg_frame_rate),
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
  };
  if (!(media.duration > 0 && media.frameRate > 0)) throw new Error(`No video in ${path}`);
  return { media, videoCodec: video?.codec_name ?? 'unknown' };
}

/** Reads a rate such as "30000/1001". */
function readRate(text = ''): number {
  const [frames, seconds] = text.split('/').map(Number);
  return (frames ?? 0) / (seconds ?? 1);
}
