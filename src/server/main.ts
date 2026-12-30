import { access, constants, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildApp } from './app.ts';
import { readConfig } from './config.ts';
import { updateYtDlp } from './yt-dlp-update.ts';
import { ytDlpDownloader } from './yt-dlp.ts';

const config = readConfig(process.env);

// Fail at startup, not at the first download, when the data folder is unusable.
try {
  await mkdir(config.dataDir, { recursive: true });
  await access(config.dataDir, constants.W_OK);
} catch (error) {
  console.error(`Cannot write to the data folder ${config.dataDir}:`, error);
  process.exit(1);
}

// Before anything can use it: yt-dlp must not change under a running download.
const ytDlpPath =
  config.ytDlpUpdate === null
    ? config.ytDlpPath
    : await updateYtDlp({ ...config, channel: config.ytDlpUpdate });

const app = buildApp({
  webDir: join(import.meta.dirname, '../../dist/web'),
  dataDir: config.dataDir,
  ytDlpPath,
  ffmpegPath: config.ffmpegPath,
  ffprobePath: config.ffprobePath,
  cookiesFile: config.cookiesFile,
  downloader: ytDlpDownloader({ ...config, ytDlpPath }),
});

// Stop the running jobs too, or their programs would go on without the server.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void app.close().finally(() => process.exit()));
}

const url = await app.listen({ host: config.host, port: config.port });
console.log(`youcrop is listening on ${url}, data folder ${config.dataDir}`);
