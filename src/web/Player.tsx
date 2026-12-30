import { useState } from 'react';
import { sourceUrl } from './api.ts';

/** Plays the server's copy of the Source (ADR-0001). */
export function Player({ projectId }: { projectId: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <section>
      <video
        className="player"
        aria-label="Source player"
        src={sourceUrl(projectId)}
        controls
        playsInline
        preload="metadata"
        onError={() => setBroken(true)}
      />
      {broken && <p role="alert">The player could not load the Source</p>}
    </section>
  );
}
