# 09 — Export as MP3 audio and as GIF

Status: ready-for-agent
Blocked by: 08

Spec: `../spec.md` (stories 20–22)

## What to build

Two more Export types in the same Export flow: audio only as MP3, and GIF in three sizes with a warning for long ones.

## Acceptance criteria

- [ ] The user chooses the Export type: video, audio, or GIF.
- [ ] An audio Export is one MP3 containing only the Segments' sound, in time order.
- [ ] A GIF Export has no sound and offers three widths: small, medium, large.
- [ ] When the total Segment time is above 30 seconds, choosing GIF shows a warning with an estimated file size; the user can still continue.
- [ ] Audio and GIF Exports appear in the Project's Export list like video ones.
- [ ] A Source with no audio track gives a clear message for an audio Export instead of a broken file.
- [ ] Tests check type and duration of each output on a small generated video.
