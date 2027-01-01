# 01 — Upload a video file

Status: resolved

## What to build

Create a Project from a video file on the user's computer, as an alternative to a link. Files that browsers cannot play are converted (chosen by the user over refusing them).

## Acceptance criteria

- [x] The home page lets the user choose a file, shows the progress of the upload, and can cancel it.
- [x] The Project is named after the file and opens when the upload ends.
- [x] What browsers can play is copied without loss; anything else is converted.
- [x] A file that is not a video is refused with a clear message, and leaves nothing behind.
- [x] The preparation shows its progress, goes on when the page closes, and can be cancelled and retried without another upload.
- [x] An interrupted upload leaves nothing behind.

## Answer

`POST /api/projects/upload`, then a job in the queue of the downloads. See "Uploaded files" in `docs/development.md`.
