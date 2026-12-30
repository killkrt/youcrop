# 10 — Job queues and recovery

Status: ready-for-agent
Blocked by: 02, 08

Spec: `../spec.md` (stories 25, 27)

## What to build

Limits and recovery for the long-running jobs: one download and one Export may run at the same time, the rest wait in their queue, and a restart never leaves a job stuck.

## Acceptance criteria

- [ ] At most one download and one Export run at once; a download and an Export can run together.
- [ ] Extra jobs wait in their queue in arrival order, and the page shows them as waiting.
- [ ] A waiting or running job can be cancelled.
- [ ] After a server restart, a job that was running or waiting is shown as failed and can be retried; no job stays "running" forever.
- [ ] A cancelled or failed job leaves no partial file in the Project folder.
- [ ] Tests cover the limits, the ordering, cancel, and restart recovery.
