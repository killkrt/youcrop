import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { timeOf } from '../shared/frames.ts';
import type { Media } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { sum } from '../shared/sum.ts';
import { runFfmpeg } from './run-ffmpeg.ts';

/**
 * How to write one kind of file. The Segments are first cut into pieces,
 * pictures and sound apart; then the pieces are joined into the file.
 */
export interface ExportFormat {
  extension: string;
  /** How to encode the pictures of a piece, or null for a file with only sound. */
  pictures: PictureFormat | null;
  /** Whether the file has the sound of the Source. */
  hasSound: boolean;
  /** How long joining takes, compared to cutting the pictures. */
  joinEffort: number;
  join(joining: Joining): Promise<void>;
}

export interface PictureFormat {
  /** Takes one frame every this many of the Segments. */
  frameStep: number;
  /** The last filter on the frames taken. */
  filter: string;
  args: string[];
}

/** The pieces, ready to become one file. */
export interface Joining {
  /** Arguments that open the pieces: pictures as encoded above, sound not compressed. */
  inputs: string[];
  /** Arguments that put the sound of the pieces end to end. */
  soundArgs: string[];
  /** Where to write the file. */
  file: string;
  /** For files on the way to that one. */
  workDir: string;
  media: Media;
  /** How many frames the Segments have in all. */
  frames: number;
  /**
   * Runs ffmpeg. When joining takes several long runs, `part` tells which part
   * of the work this one is, from 0 to 1: without it, all.
   */
  run(args: string[], part?: readonly [from: number, to: number]): Promise<void>;
}

export interface CutRequest {
  ffmpegPath: string;
  /** The Source copy: its path and its measures. */
  source: string;
  media: Media;
  segments: readonly Segment[];
  format: ExportFormat;
  workDir: string;
  signal: AbortSignal;
  /** From 0 to 1. */
  onProgress(progress: number): void;
}

/**
 * Joins the Segments into one new file in `workDir` and returns its path.
 *
 * Its pictures are taken from the frames of the Segments, all or one every
 * `frameStep`: for each, the one the player shows in the middle of it. So it
 * holds what the user saw, also when the Source has a variable frame rate or
 * its sound outlasts its pictures.
 */
export async function cutTogether(request: CutRequest): Promise<string> {
  const { media, format, workDir, onProgress } = request;
  const pieces = piecesOf(request.segments, media);
  const tracks: Track[] = [];
  if (format.hasSound && media.hasAudio) tracks.push(SOUND);
  if (format.pictures) tracks.push(picturesFor(format.pictures));
  const totalFrames = sum(pieces.map(({ frames }) => frames));
  const totalWork = (sum(tracks.map(({ effort }) => effort)) + format.joinEffort) * totalFrames;
  let workDone = 0;
  /** Tells the progress of a step from the seconds it has written so far. */
  const progressOf =
    (frames: number, effort: number, [from, to]: readonly [number, number] = [0, 1]) =>
    (seconds: number) => {
      const done = from * frames + (to - from) * Math.min(seconds * media.frameRate, frames);
      onProgress((workDone + done * effort) / totalWork);
    };

  const inputs: string[] = [];
  for (const track of tracks) {
    let list = 'ffconcat version 1.0\n';
    for (const [index, piece] of pieces.entries()) {
      const { frameStep } = track;
      const taken = Math.ceil((piece.frames - firstTaken(piece, frameStep)) / frameStep);
      // So short that no frame is taken from it.
      if (taken <= 0) continue;
      const name = `${track.name}-${index}.mov`;
      await cutPiece(request, piece, track, name, progressOf(piece.frames, track.effort));
      workDone += piece.frames * track.effort;
      // Each frame taken lasts a whole step, also when the piece ends before: the rhythm stays even.
      list += `file ${name}\nduration ${timeOf(media, taken * frameStep).toFixed(6)}\n`;
    }
    const listFile = join(workDir, `${track.name}.txt`);
    await writeFile(listFile, list);
    inputs.push('-f', 'concat', '-i', listFile);
  }

  const file = join(workDir, `joined.${format.extension}`);
  await format.join({
    inputs,
    // The pieces' sound is exact to the sample: put it end to end, whatever their clocks say.
    soundArgs: tracks.includes(SOUND) ? ['-af', 'asetpts=N/SR/TB'] : [],
    file,
    workDir,
    media,
    frames: totalFrames,
    run: (args, part) =>
      runFfmpeg(request, args, progressOf(totalFrames, format.joinEffort, part)),
  });
  return file;
}

/** What to take from the Source, and how. */
interface Track {
  name: string;
  /** How long it takes, compared to the others. */
  effort: number;
  /** Takes one frame every this many of the Segments. */
  frameStep: number;
  /** The filters that keep only the Segments of a piece, and call the result `out`. */
  graph(piece: Piece, media: Media): string[];
  /** How to encode the result. */
  args: string[];
}

/*
 * Each track has its own runs of ffmpeg. In one run, a long sound over a few
 * pictures would pile up in memory while it waits for them.
 */
function picturesFor(format: PictureFormat): Track {
  const { frameStep, args } = format;
  const graph = (piece: Piece, media: Media) => pictureGraph(piece, media, format);
  return { name: 'pictures', effort: 1, frameStep, graph, args };
}
const SOUND: Track = {
  name: 'sound',
  effort: 0.05,
  frameStep: 1,
  graph: soundGraph,
  args: ['-c:a', 'pcm_s16le'],
};

/** Segments close to each other, cut in one go. */
interface Piece {
  /** In time order, with a gap between each and the next. */
  segments: Segment[];
  frames: number;
  /** How many frames of the file come before this piece. */
  framesBefore: number;
}

/** From this gap on, in seconds, jumping to the next Segment beats decoding all the way to it. */
const JUMP_FROM = 10;
/** The work on the sound grows with the square of this. */
const MAX_IN_PIECE = 100;

function piecesOf(segments: readonly Segment[], media: Media): Piece[] {
  const pieces: Piece[] = [];
  let framesBefore = 0;
  for (const { start, end } of segments) {
    const piece = pieces.at(-1);
    const last = piece?.segments.at(-1);
    if (piece && last?.end === start) {
      // No join where the Source itself goes on.
      last.end = end;
      piece.frames += end - start;
    } else if (
      piece &&
      last &&
      piece.segments.length < MAX_IN_PIECE &&
      timeOf(media, start - last.end) < JUMP_FROM
    ) {
      piece.segments.push({ start, end });
      piece.frames += end - start;
    } else {
      pieces.push({ segments: [{ start, end }], frames: end - start, framesBefore });
    }
    framesBefore += end - start;
  }
  return pieces;
}

/**
 * The first frame to take from a piece, counted from its own start. The count
 * of every `frameStep` goes on from piece to piece: the file's rhythm is even.
 */
function firstTaken({ framesBefore }: Piece, frameStep: number): number {
  return (frameStep - (framesBefore % frameStep)) % frameStep;
}

/** Room before a piece, in seconds: gives the first frame its picture, and the sound its start. */
const LEAD_IN = 1;

async function cutPiece(
  request: CutRequest,
  piece: Piece,
  track: Track,
  name: string,
  onTime: (seconds: number) => void,
): Promise<void> {
  const { source, media, workDir } = request;
  // In a file: many Segments do not fit in the arguments of a program.
  const graphFile = join(workDir, 'graph.txt');
  await writeFile(graphFile, track.graph(piece, media).join(';\n'));
  const start = timeOf(media, piece.segments[0]!.start);
  // Never jump near the beginning: when the pictures start late, a jump skips the sound before them.
  const jump = start < JUMP_FROM ? [] : ['-noaccurate_seek', '-ss', (start - LEAD_IN).toFixed(6)];
  const args = [
    // Keep the Source's own clock, also after the jump: the one the player shows.
    ...['-copyts', ...jump],
    ...['-protocol_whitelist', 'file', '-f', 'mp4', '-i', source],
    ...['-/filter_complex', graphFile, '-map', '[out]', ...track.args],
    // The Source's chapters and tags are not about this file.
    ...['-map_metadata', '-1', '-map_chapters', '-1'],
    ...['-f', 'mov', join(workDir, name)],
  ];
  await runFfmpeg(request, args, onTime);
}

/** Puts one picture on each frame of the grid, then keeps the frames of the Segments. */
function pictureGraph(piece: Piece, media: Media, format: PictureFormat): string[] {
  const { segments } = piece;
  const { frameStep, filter } = format;
  const [frames, seconds] = asFraction(media.frameRate);
  const rate = `${frames}/${seconds}`;
  const { start } = segments[0]!;
  const { end } = segments.at(-1)!;
  return [
    [
      // The last picture stays on, for as long as the sound goes on.
      '[0:V:0]tpad=stop=-1:stop_mode=clone',
      // From here on, `pts` is the frame number.
      `fps=${rate}:start_time=${timeOf(media, start).toFixed(6)}:round=near`,
      `trim=end_pts=${end}`,
      `select='${isKept(segments)}'`,
      ...(frameStep > 1
        ? [`select='eq(mod(n,${frameStep}),${firstTaken(piece, frameStep)})'`]
        : []),
      // The clock ticks once per frame taken: no division, which could round down.
      `settb=${seconds * frameStep}/${frames}`,
      'setpts=N',
      `fps=${frames}/${seconds * frameStep}`,
      `${filter}[out]`,
    ].join(','),
  ];
}

/** An expression that is true for the frames of the Segments. Halves the search at each step. */
function isKept(segments: readonly Segment[]): string {
  const [first, second] = segments;
  if (second === undefined) return `between(pts,${first!.start},${first!.end - 1})`;
  const middle = segments.length >> 1;
  const before = isKept(segments.slice(0, middle));
  const after = isKept(segments.slice(middle));
  return `if(lt(pts,${segments[middle]!.start}),${before},${after})`;
}

const SAMPLE_RATE = 48_000;

/** Mono goes to both sides as it is: ffmpeg's own way to stereo makes it quieter. */
export const TO_STEREO = 'aformat=channel_layouts=stereo|mono,aeval=val(0)|val(1):c=stereo';

/** Videos that play everywhere have even sizes. */
export const EVEN_SIZE = 'crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0';

/**
 * Cuts the sound of each Segment to the sample and joins them. Always in
 * stereo: at this bit rate the AAC encoder of ffmpeg 9.1 never ends on some
 * mono sounds.
 */
function soundGraph({ segments, framesBefore }: Piece, media: Media): string[] {
  const sampleAt = (frame: number) => Math.round(timeOf(media, frame) * SAMPLE_RATE);
  const origin = sampleAt(segments[0]!.start);
  const inputs = segments.map((_segment, index) => `[in${index}]`).join('');
  const kept = segments.map((_segment, index) => `[kept${index}]`).join('');
  let framesDone = framesBefore;
  const trims = segments.map(({ start, end }, index) => {
    const from = sampleAt(start) - origin;
    // Measured on the finished file, so that rounding never adds up.
    const length = sampleAt(framesDone + end - start) - sampleAt(framesDone);
    framesDone += end - start;
    return `[in${index}]atrim=start_sample=${from}:end_sample=${from + length}[kept${index}]`;
  });
  return [
    [
      // Fills holes with silence, and starts exactly where the pictures do.
      `[0:a:0]aresample=${SAMPLE_RATE}:async=1:first_pts=${origin}`,
      TO_STEREO,
      'aformat=sample_fmts=s16:channel_layouts=stereo',
      // Silence for as long as the pictures outlast the sound.
      'apad',
      // `asegment` would do this in one step, but it makes ffmpeg 9.1 crash at times.
      `asplit=${segments.length}${inputs}`,
    ].join(','),
    ...trims,
    `${kept}concat=n=${segments.length}:v=0:a=1,asetpts=N/SR/TB[out]`,
  ];
}

/** The fraction behind a measured frame rate, such as 30000/1001 for 29.97002997. */
function asFraction(rate: number): [number, number] {
  let [n0, d0, n1, d1] = [0, 1, 1, 0];
  let rest = rate;
  // Continued fractions: each step is the best fraction of its size.
  for (;;) {
    const whole = Math.floor(rest);
    const [n2, d2] = [whole * n1 + n0, whole * d1 + d0];
    // Larger numbers would not fit in the clock of an MP4 file.
    if (n2 > 1_000_000) break;
    [n0, d0, n1, d1] = [n1, d1, n2, d2];
    if (Math.abs(n1 / d1 - rate) <= rate * 1e-9) break;
    rest = 1 / (rest - whole);
  }
  return [n1, d1];
}
