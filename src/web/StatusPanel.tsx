import { useEffect, useState } from 'react';
import type { CookiesStatus, ServerStatus } from '../shared/status.ts';
import { fetchStatus } from './api.ts';

const COOKIES_TEXT: Record<CookiesStatus, string> = {
  none: 'No cookies file',
  loaded: 'Cookies file loaded',
  unusable: 'Cookies file cannot be used',
};

export function StatusPanel() {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    fetchStatus().then(setStatus, () => setUnreachable(true));
  }, []);

  if (unreachable) return <p role="alert">Cannot reach the server</p>;
  if (status === null) return <p>Connecting to the server…</p>;
  return (
    <section className="status">
      <p>Server connected</p>
      <ul>
        <li>yt-dlp {status.ytDlpVersion ?? 'not found'}</li>
        <li>ffmpeg {status.ffmpegVersion ?? 'not found'}</li>
        <li>{COOKIES_TEXT[status.cookies]}</li>
      </ul>
    </section>
  );
}
