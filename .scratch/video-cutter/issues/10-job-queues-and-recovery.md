# 10 — Job queues and recovery

Status: resolved
Blocked by: 02, 08

Spec: `../spec.md` (stories 25, 27)

## What to build

Limits and recovery for the long-running jobs: one download and one Export may run at the same time, the rest wait in their queue, and a restart never leaves a job stuck.

## Acceptance criteria

- [x] At most one download and one Export run at once; a download and an Export can run together.
- [x] Extra jobs wait in their queue in arrival order, and the page shows them as waiting.
- [x] A waiting or running job can be cancelled.
- [x] After a server restart, a job that was running or waiting is shown as failed and can be retried; no job stays "running" forever.
- [x] A cancelled or failed job leaves no partial file in the Project folder.
- [x] Tests cover the limits, the ordering, cancel, and restart recovery.

## Answer

One queue for downloads and one for Exports, with cancel and restart recovery. A cancelled job has its own state and can be retried. Merged in c11171d.
