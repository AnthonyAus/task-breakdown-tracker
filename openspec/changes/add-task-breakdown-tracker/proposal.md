# Proposal: add-task-breakdown-tracker

## Why

When an agent works an OpenSpec change, progress lives in `tasks.md` checkbox lines nobody watches: the human sees chatter, not state. `task-breakdown-tracker` renders any nominated change's task progress as a live card in Freehand's preview plane — headline counts, per-group bars, the current task highlighted — so progress is glanceable while it happens, and the app eats its own cooking by tracking this very change.

## What Changes

- New MCP app server (`task-breakdown-tracker`, Node/TypeScript, `src → dist/cli.js`) exposing exactly three pieces: tool `display_openspec_task_progress(change)`, resource `ui://task-breakdown-tracker/view.html` serving the inline widget HTML as `text/html;profile=mcp-app`, and tool `progress_snapshot(change)` returning `{done, total, groups[], asOf}` JSON.
- Hybrid freshness: `display_openspec_task_progress` is idempotently re-runnable (every run mints a fresh card; stale history cards stay as history) and the mounted view self-refreshes by polling its own server over the sandbox proxy relay while visible (~5s cadence, paused when hidden, manual refresh escape hatch).
- Staleness contract: the card chrome always shows `k/n done · updated HH:MM:SS`; no silent staleness.
- Three display states — healthy / no-tasks-yet / unparseable-tasks.md — plus loud one-line failure (no card mounted) for unknown, archived or missing nominations.
- Nomination grammar: change id resolved against the registered default root by filesystem scan (no CLI dependency at render time), or explicit path override; resolution order path-if-given → id-in-root → fail loudly.
- Dogfood convention: this repo's apply/verify workflows re-invoke `display_openspec_task_progress` after any write that flips a task checkbox.
- Persistent Freehand registration with a default-openspec-root argument; one process serves nominations across projects.

## Capabilities

### New Capabilities

- `task-progress-tracking`: visualising the task progress of a nominated OpenSpec change as a live-updating Freehand card — rendering, freshness, display states, nomination resolution, and the workflow convention that keeps it fresh.

### Modified Capabilities

- None (greenfield repo; `openspec/specs/` is empty).
