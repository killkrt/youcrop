# 04 — Mark Segments on the timeline

Status: resolved
Blocked by: 02

Spec: `../spec.md` (stories 9, 10, 12, 14, 16)

## What to build

A timeline bar under the player showing the playhead and the Project's Segments. The user marks a start and an end at the playhead and turns the marked range into a Segment. Segments are saved automatically. The Segment rules live in one pure module, shared by interface and server.

## Acceptance criteria

- [x] A new Project has no Segments.
- [x] The user can mark a start and an end at the playhead and create a Segment from that range.
- [x] The timeline shows each Segment, its start and end times, and the playhead; clicking the bar seeks.
- [x] A Segment cannot be created if it would overlap an existing one; the user is told why.
- [x] A Segment is at least one frame long and stays inside the Source's duration.
- [x] The user can delete a Segment.
- [x] Every change is saved to the server without a Save button and is there after a reload.
- [x] The Segment rules module has unit tests for creation, overlap refusal, bounds, and deletion.

## Answer

Timeline, marks and automatic saving. Segments are stored in whole frames, with an exclusive end (`src/shared/segments.ts`). Merged in 21568ca.
