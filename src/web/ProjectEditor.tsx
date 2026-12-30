import { useState } from 'react';
import { frameCount } from '../shared/frames.ts';
import type { Media, Project } from '../shared/project.ts';
import { addSegment, deleteSegment } from '../shared/segments.ts';
import { MarkControls } from './MarkControls.tsx';
import { Playback } from './playback.ts';
import { Player } from './Player.tsx';
import { PreviewControls } from './PreviewControls.tsx';
import { SegmentsList } from './SegmentsList.tsx';
import { Timeline } from './Timeline.tsx';
import { useMarks } from './use-marks.ts';
import { useSegments } from './use-segments.ts';

/** Where the user cuts: the player, the timeline and the Segments. */
export function ProjectEditor({ project, media }: { project: Project; media: Media }) {
  const [playback] = useState(() => new Playback(media));
  const { segments, change, saveError, saveAgain } = useSegments(project);
  const { marks, range, markStart, markEnd, clear } = useMarks();
  /** Why the last thing the user tried is not allowed. */
  const [refusal, setRefusal] = useState<string | null>(null);

  const createSegment = () => {
    if (range === null) return;
    const refused = change((segments) => addSegment(segments, range, frameCount(media)));
    setRefusal(refused);
    if (refused === null) clear();
  };

  return (
    <>
      <Player projectId={project.id} playback={playback} />
      <PreviewControls playback={playback} segments={segments} />
      <Timeline media={media} playback={playback} segments={segments} marks={marks} />
      <MarkControls
        media={media}
        marks={marks}
        onMarkStart={() => {
          setRefusal(null);
          markStart(playback.frame);
        }}
        onMarkEnd={() => {
          setRefusal(null);
          markEnd(playback.frame);
        }}
        onCreateSegment={range === null ? null : createSegment}
      />
      {refusal !== null && <p role="alert">{refusal}</p>}
      {saveError !== null && (
        <p role="alert">
          Your last changes are not saved: {saveError}{' '}
          <button type="button" onClick={saveAgain}>
            Save again
          </button>
        </p>
      )}
      <SegmentsList
        media={media}
        segments={segments}
        onDelete={(index) => {
          setRefusal(change((segments) => deleteSegment(segments, index)));
        }}
      />
    </>
  );
}
