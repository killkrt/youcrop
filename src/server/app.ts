import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ServerStatus } from '../shared/status.ts';
import { readFfmpegVersion, readYtDlpVersion } from './programs.ts';

export interface AppOptions {
  /** Folder of the built interface. */
  webDir: string;
  ytDlpPath: string;
  ffmpegPath: string;
}

export function buildApp(options: AppOptions): FastifyInstance {
  const app = Fastify();

  app.get('/api/status', async (): Promise<ServerStatus> => {
    const [ytDlpVersion, ffmpegVersion] = await Promise.all([
      readYtDlpVersion(options.ytDlpPath),
      readFfmpegVersion(options.ffmpegPath),
    ]);
    return { ytDlpVersion, ffmpegVersion };
  });

  app.register(fastifyStatic, { root: options.webDir });

  return app;
}
