# 04 — Mark Segments on the timeline

Status: ready-for-agent
Blocked by: 02

Spec: `../spec.md` (stories 9, 10, 12, 14, 16)

## What to build

A timeline bar under the player showing the playhead and the Project's Segments. The user marks a start and an end at the playhead and turns the marked range into a Segment. Segments are saved automatically. The Segment rules live in one pure module, shared by interface and server.

## Acceptance criteria

- [ ] A new Project has no Segments.
- [ ] The user can mark a start and an end at the playhead and create a Segment from that range.
- [ ] The timeline shows each Segment, its start and end times, and the playhead; clicking the bar seeks.
- [ ] A Segment cannot be created if it would overlap an existing one; the user is told why.
- [ ] A Segment is at least one frame long and stays inside the Source's duration.
- [ ] The user can delete a Segment.
- [ ] Every change is saved to the server without a Save button and is there after a reload.
- [ ] The Segment rules module has unit tests for creation, overlap refusal, bounds, and deletion.
