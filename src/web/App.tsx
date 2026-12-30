import { useEffect, useState } from 'react';
import type { ServerStatus } from '../shared/status.ts';
import { fetchStatus } from './api.ts';

export function App() {
  return (
    <main>
      <h1>youcrop</h1>
      <StatusPanel />
    </main>
  );
}

function StatusPanel() {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    fetchStatus().then(setStatus, () => setUnreachable(true));
  }, []);

  if (unreachable) return <p role="alert">Cannot reach the server</p>;
  if (status === null) return <p>Connecting to the server…</p>;
  return (
    <section>
      <p>Server connected</p>
      <ul>
        <li>yt-dlp {status.ytDlpVersion ?? 'not found'}</li>
        <li>ffmpeg {status.ffmpegVersion ?? 'not found'}</li>
      </ul>
    </section>
  );
}
