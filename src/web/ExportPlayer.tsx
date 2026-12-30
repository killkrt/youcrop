import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import type { Export } from '../shared/exports.ts';
import { exportFileUrl } from './api.ts';
import type { Playback } from './playback.ts';

export interface ExportPlayerProps {
  projectId: string;
  /** A ready one. */
  item: Export;
  /** The player of the Source: when one of the two starts, the other pauses. */
  playback: Playback;
}

/** Only now its height is known: it may have opened below the edge of the window. */
const bringIntoView = ({ currentTarget }: SyntheticEvent) =>
  currentTarget.scrollIntoView({ block: 'nearest' });

/** Plays the file of an Export, as it will be once downloaded. */
export function ExportPlayer({ projectId, item, playback }: ExportPlayerProps) {
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    // Not for a GIF, which has no player and no sound.
    if (player.current === null) return;
    // From here Space pauses the Export, not the Source.
    player.current.focus();
    const source = playback.video;
    const pause = () => player.current?.pause();
    source?.addEventListener('play', pause);
    return () => source?.removeEventListener('play', pause);
  }, [playback]);

  const file = {
    src: exportFileUrl(projectId, item.id),
    onError: () => setBroken(true),
  };
  const controls = {
    ...file,
    ref: player,
    'aria-label': 'Export player',
    'data-own-keys': true,
    controls: true,
    // Not every browser gives the focus to a player by itself.
    tabIndex: 0,
    autoPlay: true,
    onLoadedMetadata: bringIntoView,
    onPlay: () => playback.video?.pause(),
  };
  return (
    <div className="export-player">
      {item.type === 'video' && <video {...controls} playsInline />}
      {item.type === 'audio' && <audio {...controls} />}
      {item.type === 'gif' && <img {...file} onLoad={bringIntoView} alt="The exported GIF" />}
      {broken && <p role="alert">The file of this Export could not be loaded</p>}
    </div>
  );
}
