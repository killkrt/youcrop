import { access, constants, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildApp } from './app.ts';
import { readConfig } from './config.ts';

const config = readConfig(process.env);

// Fail at startup, not at the first download, when the data folder is unusable.
try {
  await mkdir(config.dataDir, { recursive: true });
  await access(config.dataDir, constants.W_OK);
} catch (error) {
  console.error(`Cannot write to the data folder ${config.dataDir}:`, error);
  process.exit(1);
}

const app = buildApp({
  webDir: join(import.meta.dirname, '../../dist/web'),
  ytDlpPath: config.ytDlpPath,
  ffmpegPath: config.ffmpegPath,
});

const url = await app.listen({ host: config.host, port: config.port });
console.log(`youcrop is listening on ${url}, data folder ${config.dataDir}`);
