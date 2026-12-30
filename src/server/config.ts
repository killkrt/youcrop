import { resolve } from 'node:path';
import type { UpdateChannel } from './yt-dlp-update.ts';

export interface Config {
  host: string;
  port: number;
  dataDir: string;
  ytDlpPath: string;
  ffmpegPath: string;
  ffprobePath: string;
  cookiesFile: string | null;
  /** Where to update yt-dlp from at start, or null to leave it alone. */
  ytDlpUpdate: UpdateChannel | null;
}

/** The only place that reads environment variables. Documented in docs/development.md. */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  return {
    host: env.HOST || '127.0.0.1',
    port: readPort(env.PORT || '3000'),
    dataDir: resolve(env.DATA_DIR || 'data'),
    ytDlpPath: env.YTDLP_PATH || 'yt-dlp',
    ffmpegPath: env.FFMPEG_PATH || 'ffmpeg',
    ffprobePath: env.FFPROBE_PATH || 'ffprobe',
    cookiesFile: env.COOKIES_FILE || null,
    ytDlpUpdate: readUpdateChannel(env.YTDLP_UPDATE || 'off'),
  };
}

function readPort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a number from 1 to 65535, got "${value}"`);
  }
  return port;
}

function readUpdateChannel(value: string): UpdateChannel | null {
  if (value === 'off') return null;
  if (value === 'stable' || value === 'nightly') return value;
  throw new Error(`YTDLP_UPDATE must be nightly, stable or off, got "${value}"`);
}
