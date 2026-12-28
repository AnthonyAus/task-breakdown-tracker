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
        freehand mcp call task-breakdown-tracker display_openspec_task_progress
        '{"change":"<the change being worked>"}'. Mounted views poll progress_snapshot
        themselves; the re-render replaces the card in history.
  archive:
    guidance:
      - >-
        After archiving, a nominated archived id must fail loudly via display_openspec_task_progress;
        nothing mounts.
```

Keep YAML scalar quoting exactly as shown — a bare `": "` inside an unquoted line parses as a
map and openspec silently drops the guidance. Validate afterwards with
`openspec validate` (any change name) and confirm the entry is really parsed:
`openspec instructions apply --change <name> --json` must show it under `operationGuidance`.

### 5. Smoke-mount

Pick any active change from `openspec list --json` (or, if none, create nothing — demonstrate
against the loud-failure path instead) and run, passing the change's **path** when no default root
is registered (see *Nominating a change* below):

```
freehand mcp call task-breakdown-tracker display_openspec_task_progress '{"change":"<project>/openspec/changes/<id>"}'
```

Confirm the output ends with an `mcp-ui:` marker naming `ui://task-breakdown-tracker/view.html` and a
card appears. A non-marker answer means the daemon has not picked up the registration yet —
say so rather than retrying blindly.

## Nominating a change

The `change` argument takes two forms: an explicit path containing `/openspec/changes/<name>`, or
a bare change id that resolves against the registered default OpenSpec root. **With no root
registered there is nothing to scan** — the server will not fall back to a working directory — so
every nomination is a path, and resolving a person's vague "the current one" is the agent's job,
not the server's.

### List what is available

```
openspec list --json                      # the root, and its active and archived changes
ls <project>/openspec/changes             # active change directories, by name
ls <project>/openspec/changes/archive     # archived: nominated, these fail loudly by design
```

The filesystem is the ground truth and never shells out to the openspec CLI: a change directory
exists when `<project>/openspec/changes/<name>/` does, and `tasks.md` inside it may not exist yet —
that renders as *no tasks authored yet*, not as a failure.

### Recommend one when the person did not name one

When asked for progress without a change — or with "latest", "current", "this one", "the thing I
was working on" — do not guess silently and do not present a menu. Resolve it, then say what you
resolved and why:

1. Read each active change's `tasks.md` modification time; the most recently written one is almost
   always the change in flight. Recommend it, with its counts: `add-thing (12/18 done, edited 4
   minutes ago)`.
2. Prefer one the current session is visibly working on — a change named in the conversation, or
   the one whose tasks the work has been flipping — over recency alone.
3. If two are equally plausible, or nothing has been touched recently, name the candidates with
   their counts and ask. One question is cheaper than a card for the wrong change.
4. Never invent a name, and never nominate an archived id: it fails loudly on purpose.

Then pass the resolved change as a path:

```
freehand mcp call task-breakdown-tracker display_openspec_task_progress '{"change":"/abs/<project>/openspec/changes/<name>"}'
```

### What the picker preselects

Nothing, on purpose. A tool listing is answered before a host can say which repository the
conversation is in, so the server does not enumerate the registered root's changes — those would be
another repository's names in someone else's picker. What it does instead:

- `folder` is marked `x-conversation: folder`. A host that reads the mark fills it from the
  conversation, and it outranks the root the server was launched with.
- With no `change` given, the change written to most recently under that folder is shown, and the
  rest are listed on the card as **Also in this folder:** buttons — clicks, not words to type.
- `latest` is therefore never needed, and is not a value the server understands.

When you call the tool yourself, the same three forms work: a path naming the change, a `folder`
plus an id, or neither, for whatever is in flight there.

### The picker's dialog is not an agent

The mcp-app picker calls `display_openspec_task_progress` with whatever was typed into its `change` field. No
skill runs in that path, so a word like `latest` reaches the server verbatim and is refused —
correctly, since with no root registered it has no directory to look in. Two ways out, and say
which applies: register the server with a default OpenSpec root so bare ids resolve, or paste the
change's full path into the dialog. Mounting the card yourself with the resolved path always works.

### 6. Report

Summarise: root used, config.json backup path, whether guidance was added or already existed,
and the smoke-mount result. Remind the operator that per-project activation is durable only
through step 4's config block; without it the convention is prompt-level only.
