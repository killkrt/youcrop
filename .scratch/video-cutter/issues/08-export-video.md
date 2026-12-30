# 08 — Export as MP4 video

Status: resolved
Blocked by: 04

Spec: `../spec.md` (stories 19, 23–26)

## What to build

The user makes an Export of type video. The server joins the Segments in time order into one MP4, re-encoding so cuts are frame-accurate, as a job with progress. Finished Exports are listed in the Project.

## Acceptance criteria

- [x] Export is disabled while the Project has no Segments.
- [x] Starting a video Export shows progress and continues if the page is closed.
- [x] The result is one MP4 (H.264 + AAC) at the Source resolution, containing only the Segments, in time order.
- [x] The Export's duration equals the total Segment time to within one frame.
- [x] The Export uses the Segments as they were when it started; later edits do not change it.
- [x] Finished Exports are listed in the Project with type, duration, size, and date, and can be downloaded any number of times.
- [x] Deleting an Export asks for confirmation and removes its file.
- [x] A failed Export shows a clear message and can be retried.
- [x] Tests run the real ffmpeg on a small generated video and check the output's type and duration.

## Answer

MP4 Exports, cut to the exact frame. Sources with a variable frame rate give a steady-rate file. Merged in 61dcc74.
