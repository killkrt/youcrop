# 01 — Walking skeleton in Docker

Status: resolved
Blocked by: None (can start immediately)

Spec: `../spec.md`

## What to build

The thinnest end-to-end app: a Node server that serves a React page, packaged as one Docker image with yt-dlp and ffmpeg inside and one data volume. The page shows the app name and confirms it can reach the server.

## Acceptance criteria

- [x] One command builds the image and one command runs it; the page opens in a browser.
- [x] The page shows a status fetched from the server, including the versions of yt-dlp and ffmpeg found in the image.
- [x] The data folder location and the port are set by environment variables, with defaults.
- [x] A test command runs server and interface tests, and one test of each kind passes.
- [x] `docs/` has a short page on how to build, run, and test.

## Answer

Node server (Fastify), React page and one Docker image with yt-dlp and ffmpeg. See `docs/development.md`. Merged in f0a2d10.
