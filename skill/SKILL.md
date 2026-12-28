---
name: task-breakdown-tracker-init
description: Enable OpenSpec progress tracking for the current project via the task-breakdown-tracker MCP app. Use when the operator says "task-breakdown-tracker init", asks to set up progress cards/tracking for this project, or asks to make an agent re-render OpenSpec task progress as it works. Wires the persistent server registration and the apply/archive dogfood guidance in one pass.
license: MIT
compatibility: Requires Node 18+, Freehand (~/.freehand/config.json), and an initialized openspec root.
metadata:
  author: task-breakdown-tracker
  version: "1.0"
---

# task-breakdown-tracker init

This skill is **embedded in the server**: hosts implementing the MCP Skills extension
(`io.modelcontextprotocol/skills`) discover it via `skills/list` / `skills/get` and fetch these
bytes from `skill://task-breakdown-tracker-init/SKILL.md` — no home-directory copy needed. The
manifest is computed from the served bytes themselves, so they can never disagree.

Set up, for the project rooted at the current working directory, everything needed for OpenSpec
task progress to render as live Freehand cards and stay fresh while an agent works:

1. the persistent MCP server registration (default OpenSpec root = this project), and
2. the apply/archive operation guidance that makes workflow agents re-render after every
   checkbox flip ("freshness rides the writer").

Announce each write before making it; never touch anything outside the paths named below.

## Steps

### 1. Confirm the project has an OpenSpec root

Run `openspec list --json` from the working directory. If `root` is null, stop: the project has
no `openspec/` root yet and this skill will not run `openspec init` unasked — offer it and wait.
Record the root path; every later step uses it as `<project>`.

### 2. Ensure the server binary exists

Locate the app repo wherever `task-breakdown-tracker` is cloned on this machine: honour
`$TASK_BREAKDOWN_TRACKER_REPO` when set, otherwise look in common project directories for a
directory of that name holding `package.json`. Require `dist/cli.js`; if missing or stale
relative to `src/`, run `npm install && npm run build` there. If the repo is absent entirely,
stop and tell the operator to clone it first.

### 3. Register the persistent server

Back up `~/.freehand/config.json` next to itself (`*.bak-task-breakdown-tracker`), then add or
refresh the entry — the default root argument is `<project>`:

```jsonc
"mcp_servers": {
  "task-breakdown-tracker": {
    "command": "node",
    "args": ["<app repo>/dist/cli.js", "mcp", "<project>"],
    "persistent": true
  }
}
```

If an entry already exists with the same args, leave it alone. Tell the operator a Freehand
restart or new session picks it up.

The root argument is optional. Drop it and the server has no root: it will not fall back to the
directory Freehand launched it in, a bare change id answers that no default root is registered,
and every nomination must be a path containing `/openspec/changes/<name>`. Ask the operator
which they want rather than assuming.

### 4. Encode the dogfood convention in the project

In `<project>/openspec/config.yaml`, add (only if no `operations:` block covering this exists):

```yaml
operations:
  apply:
    guidance:
      - >-
        Dogfood convention: after any write that flips a task checkbox in tasks.md,
        re-invoke the tracker so the visible card tracks progress — run
        freehand mcp call task-breakdown-tracker render_progress
        '{"change":"<the change being worked>"}'. Mounted views poll progress_snapshot
        themselves; the re-render replaces the card in history.
  archive:
    guidance:
      - >-
        After archiving, a nominated archived id must fail loudly via render_progress;
        nothing mounts.
```

Keep YAML scalar quoting exactly as shown — a bare `": "` inside an unquoted line parses as a
map and openspec silently drops the guidance. Validate afterwards with
`openspec validate` (any change name) and confirm the entry is really parsed:
`openspec instructions apply --change <name> --json` must show it under `operationGuidance`.

### 5. Smoke-mount

Pick any active change from `openspec list --json` (or, if none, create nothing — demonstrate
against the loud-failure path instead) and run:

```
freehand mcp call task-breakdown-tracker render_progress '{"change":"<id>"}'
```

Confirm the output ends with an `mcp-ui:` marker naming `ui://task-breakdown-tracker/view.html` and a
card appears. A non-marker answer means the daemon has not picked up the registration yet —
say so rather than retrying blindly.

### 6. Report

Summarise: root used, config.json backup path, whether guidance was added or already existed,
and the smoke-mount result. Remind the operator that per-project activation is durable only
through step 4's config block; without it the convention is prompt-level only.
