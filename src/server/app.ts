import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ServerStatus } from '../shared/status.ts';
import { CookiesFile } from './cookies-file.ts';
import type { Downloader } from './downloader.ts';
import { ExportJobs } from './export-jobs.ts';
import { exportRoutes } from './exports.ts';
import { Jobs } from './jobs.ts';
import { LinkLookup, linkRoutes } from './links.ts';
import { readFfmpegVersion } from './programs.ts';
import { ProjectStore } from './project-store.ts';
import { projectRoutes } from './projects.ts';
import { segmentRoutes } from './segments.ts';
import { SourceDownloads } from './source-downloads.ts';
import { Uploads } from './uploads.ts';
import { WorkDirs } from './work-dirs.ts';
import { readYtDlpVersion } from './yt-dlp-program.ts';

export interface AppOptions {
  /** Folder of the built interface. */
  webDir: string;
  /** Folder that holds everything the app writes. */
  dataDir: string;
  ytDlpPath: string;
  ffmpegPath: string;
  ffprobePath: string;
  cookiesFile: string | null;
  downloader: Downloader;
}

export function buildApp(options: AppOptions): FastifyInstance {
  // A page that is playing keeps its connection open: do not wait for it when closing.
  const app = Fastify({ forceCloseConnections: true });
  const { downloader, ffmpegPath, ffprobePath } = options;
  const cookies = new CookiesFile(options.cookiesFile);
  const workDirs = new WorkDirs(options.dataDir);
  const projects = new ProjectStore(options.dataDir, workDirs);
  // Two queues: a download and an Export may run together.
  const downloadQueue = new Jobs();
  const exportQueue = new Jobs();
  const links = new LinkLookup(downloader, workDirs);
  const uploads = new Uploads({ ffprobePath, projects, workDirs });
  const downloads = new SourceDownloads({
    downloader,
    ffmpegPath,
    ffprobePath,
    jobs: downloadQueue,
    projects,
    workDirs,
  });
  const exportJobs = new ExportJobs({
    ffmpegPath,
    ffprobePath,
    jobs: exportQueue,
    projects,
    workDirs,
  });

  app.addHook('onReady', async () => {
    await workDirs.clear();
    // Only tidying up: the app can do without.
    await projects.removeUnrecordedFiles().catch((error: unknown) => console.error(error));
  });
  app.addHook('onClose', () => Promise.all([downloadQueue.stopAll(), exportQueue.stopAll()]));

  app.get('/api/status', async (): Promise<ServerStatus> => {
    const [ytDlpVersion, ffmpegVersion, cookiesStatus] = await Promise.all([
      workDirs.use((workDir) => readYtDlpVersion(options.ytDlpPath, { workDir })),
      readFfmpegVersion(options.ffmpegPath),
      cookies.status(),
    ]);
    return { ytDlpVersion, ffmpegVersion, cookies: cookiesStatus };
  });

  linkRoutes(app, { links, projects });
  projectRoutes(app, { downloads, exportJobs, links, projects, uploads });
  segmentRoutes(app, projects);
  exportRoutes(app, exportJobs);

  app.register(fastifyStatic, { root: options.webDir });
  // The interface has its own pages: opening one by its address starts at the same file.
  app.get('/projects/:id', (_request, reply) => reply.sendFile('index.html'));

  return app;
}
