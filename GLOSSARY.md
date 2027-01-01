# youcrop

A personal web app for cutting a video, taken from a link or uploaded as a file, and exporting the result as video, audio, or GIF.

## Language

**Project**:
One saved piece of work: a single Source, the Segments marked on it, and the Exports produced from it. Projects persist until deleted.
_Avoid_: Session, job, edit

**Source**:
The original video a Project is built from: either found at a link and downloaded at a chosen quality, or uploaded by the user as a file. The server keeps a copy of it that browsers can play.
_Avoid_: Input, original, clip

**Segment**:
A time range of the Source, with a start and an end, that must appear in the Export. Segments never overlap, and everything outside them is left out.
_Avoid_: Cut, clip, selection, range, keep segment

**Carve**:
The act of removing a time range from inside a Segment, which splits it into two Segments. A Carve leaves no object of its own behind.
_Avoid_: Hole, remove segment, delete, cut

**Preview**:
Playback of only the Segments, in time order, or of a single one, to check the result before making an Export.
_Avoid_: Dry run, test render

**Export**:
A single output file (video, audio, or GIF) produced from a Project, with its Segments joined in time order. Exports stay in the Project until deleted.
_Avoid_: Render, download, output
