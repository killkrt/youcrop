import { useState } from 'react';
import { sourceUrl } from './api.ts';
import type { Playback } from './playback.ts';

export interface PlayerProps {
  projectId: string;
  playback: Playback;
}

/** Plays the server's copy of the Source (ADR-0001). */
export function Player({ projectId, playback }: PlayerProps) {
  const [broken, setBroken] = useState(false);
  return (
    <section className="player-frame">
      <video
        ref={playback.attach}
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
