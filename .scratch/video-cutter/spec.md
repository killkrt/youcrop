# Video cutter (youcrop v1)

Vocabulary follows `GLOSSARY.md`: Project, Source, Segment, Carve, Preview, Export. Read it and `docs/adr/` first.

## Problem

I want to take a video from a link (YouTube first), keep only the parts I care about, and get the result as a video, an audio file, or a GIF. Today that takes a downloader, a desktop editor, and a converter.

## Solution

A personal web app. I paste a link, the server downloads the video, I watch it in a player and mark the Segments to keep, check the result with a Preview, and make an Export. My Projects stay on the server so I can come back to them. The whole app ships as one Docker image.

## User stories

1. As the user, I want to paste a video link and create a Project, so that I can start cutting.
2. As the user, I want to pick the Source quality when I create the Project, with 1080p preselected, so that I control download time and disk use.
3. As the user, I want to see download progress, so that I know when I can start.
4. As the user, I want a clear message and a retry button when a download fails, so that I am not stuck.
5. As the user, I want to be warned when the link already belongs to a Project, and choose to open it or create a new one, so that I avoid accidental duplicates.
6. As the user, I want a list of my Projects with title, thumbnail, duration, and disk space used, so that I can find and manage them.
7. As the user, I want to delete a Project after a confirmation, so that I free its disk space.
8. As the user, I want to play, pause, and seek the Source in a player, so that I can find the moments I care about.
9. As the user, I want to mark a start and an end at the playhead and turn that range into a Segment, so that I choose what to keep by looking at the exact frame.
10. As the user, I want to see the Segments on a simple timeline bar with the playhead and their times, so that I understand at a glance what is kept.
11. As the user, I want to adjust a Segment by dragging its edges, typing a time, or stepping frame by frame, so that the cut lands exactly where I want.
12. As the user, I want Segments never to overlap, so that the timeline is never ambiguous.
13. As the user, I want to Carve a range out of a Segment, so that I can drop an inner part without redrawing two Segments.
14. As the user, I want to delete a Segment, so that I can change my mind.
15. As the user, I want undo and redo for every Segment change, so that mistakes cost nothing.
16. As the user, I want my Segment changes saved automatically, so that I never lose work.
17. As the user, I want keyboard shortcuts for play/pause, marking start and end, and frame stepping, so that marking is fast.
18. As the user, I want a Preview that plays only the Segments in time order, so that I can check the joins without waiting for an Export.
19. As the user, I want to make an Export as MP4 video, so that I get the kept parts as one video file.
20. As the user, I want to make an Export as MP3 audio, so that I get only the sound.
21. As the user, I want to make an Export as a GIF in a small, medium, or large size, so that I can share a short moment.
22. As the user, I want a warning with an estimated size before a long GIF, so that I am not surprised by a huge file.
23. As the user, I want cuts in an Export to be frame-accurate, so that the file matches what I marked.
24. As the user, I want to see Export progress, so that I know how long to wait.
25. As the user, I want a running download or Export to continue when I close the page, so that long jobs do not depend on my browser.
26. As the user, I want a Project's Exports listed in the Project, downloadable again and deletable, so that I do not redo the same work.
27. As the user, I want a download and an Export to be able to run at the same time, so that I am not blocked while the server works.
28. As the user, I want to give the container an optional cookies file, so that downloads keep working when YouTube asks for a sign-in.
29. As the user, I want the downloader to update itself when the container starts, so that the app keeps working when YouTube changes.
30. As the user, I want to run the app with one Docker image and one data volume, so that deploying to my server is trivial.

## Implementation decisions

- **Users**: single user, no login. Access control is left to whatever sits in front of the app.
- **Stack**: TypeScript everywhere. Node server, React interface, one Docker image that also contains yt-dlp and ffmpeg, called as external programs.
- **UI**: English only, designed for desktop (mouse and keyboard). Simple and clean; no thumbnails or waveform on the timeline.
- **Links**: any link the downloader accepts is tried; only YouTube is tested and guaranteed.
- **Source quality**: chosen at Project creation from the available qualities, default the best up to 1080p, fixed for the Project's life.
- **Player**: plays the server copy of the Source (ADR-0001).
- **Storage**: one folder per Project inside the data volume, holding a data file, the Source copy, and the Exports (ADR-0002). Listing Projects reads the folders. Project name is the video title.
- **Segment model**: a Project starts with no Segments. Only Segments exist on the timeline; everything outside them is left out. Segments never overlap and have a minimum length of one frame. An edit that would create an overlap is not allowed: a dragged edge stops at the neighbouring Segment, and a new Segment cannot be completed across an existing one.
- **Marking**: the user marks a range with start and end at the playhead. A marked range becomes a Segment, or is used to Carve.
- **Carve**: removes the marked range from every Segment it reaches: a Segment that contains it is split in two, one reached in part is shortened, and one covered whole is removed. It leaves no object behind.
- **Undo/redo**: covers every Segment change, lives in the page, and is lost on reload.
- **Saving**: every Segment change is saved to the server automatically; there is no Save button.
- **Preview**: done in the browser by skipping between Segments; small hesitations at joins are accepted.
- **Export**: one file per Export, Segments joined in time order, always re-encoded for frame-accurate cuts. Presets only, no fine controls:
  - Video: MP4 (H.264 + AAC) at the Source resolution.
  - Audio: MP3.
  - GIF: no sound, three widths (small, medium, large). Above 30 seconds of kept time, warn with an estimated size and let the user continue.
- **Export is disabled** while the Project has no Segments.
- **Jobs**: downloads and Exports are server-side jobs with progress. At most one download and one Export run at a time; others wait in their queue. Jobs continue when the page closes. A job interrupted by a server restart is shown as failed and can be retried.
- **Deleting** a Project or an Export asks for confirmation.
- **YouTube resilience**: an optional cookies file is passed to the container by configuration, and is never shown or edited in the UI. The downloader updates itself at container start; a failed update must not stop the app from starting.
- **Deployment**: one image, one data volume, configuration by environment variables.

## Testing decisions

- Test external behaviour, not implementation details.
- The Segment rules (no overlap, Carve, undo/redo, the kept time ranges an Export uses) live in one pure module and get the densest tests.
- The server is tested through its HTTP interface, with a fake downloader that serves a small generated video. Export tests run the real ffmpeg on that small video and check the output's duration and type.
- No automated test reaches YouTube or any other site.
- The interface is tested at the level of user actions (mark, Carve, undo, Preview), not component internals.

## Out of scope

- Login, multiple users, sharing.
- Uploading local files. (Added later: see `.scratch/upload-file/issues/01-upload-a-video-file.md`.)
- Phone and tablet layouts.
- Timeline thumbnails and audio waveform.
- Fast, non-re-encoded Exports and fine Export controls (bitrate, frame rate, other formats).
- One Export file per Segment, reordering Segments, transitions.
- Changing Source quality after creation.
- Renaming Projects.
- Automatic cleanup of old Projects or Exports.
