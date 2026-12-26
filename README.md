# task-breakdown-tracker

Render any nominated OpenSpec change's task progress as a **live card in Freehand's preview plane** — headline counts, per-group progress bars, and the current task highlighted — so `tasks.md` checkbox state is glanceable while an agent works through it. Progress stays fresh two ways: every `render_progress` call mounts a fresh card (old ones stay as history), and a mounted card polls its own server ~every 5 s while visible, updating counts, bars and the `updated HH:MM:SS` stamp in place. Freshness rides the writer: this repo's apply/verify workflows re-invoke the render tool after every checkbox flip.

## Functionality

Three pieces, served over MCP stdio (`src → dist/cli.js`, Node + `@modelcontextprotocol/sdk`):

| Surface | What it does |
| --- | --- |
| Tool `render_progress(change)` | Prints a summary line plus an `mcp-ui:` marker naming the view resource; each invocation mounts a fresh card. Idempotently re-runnable. |
| Resource `task-progress://view?change=<id>` | Serves the widget HTML document (all styles/scripts inline, zero external domains). |
| Tool `progress_snapshot(change)` | Returns `{change, state, done, total, groups[], asOf}` JSON — polled by mounted views over the sandbox-proxy relay. |

**Widget:** headline strip (`change · k/n done · updated HH:MM:SS`), per-group CSS progress bars, full grouped task list with ✓/○ glyphs and the first incomplete task highlighted as current. Three honest display states: healthy / no-tasks-yet / unparseable (plain statement plus anything derivable). Manual ↻ refresh button included; auto-poll pauses when the tab is hidden.

**Nomination grammar:** an explicit path containing `/openspec/changes/<name>` wins; otherwise a bare change id is resolved against the registered default root by filesystem scan (never shelling out to the openspec CLI). Unknown or archived nominations answer one loud line naming what was searched, and mount nothing. One persistent process serves cards for any project via per-call ids and paths.

## Install

Requires Node 18+ (the MCP SDK floor) and Freehand, which registers MCP servers in `~/.freehand/config.json`.

Straight from GitHub (a `prepare` script builds `dist/cli.js` during install):

```bash
npm install -g github:AnthonyAus/task-breakdown-tracker
task-breakdown-tracker mcp   # prints nothing and waits: the server is up, Ctrl-C to stop
```

Or work from a clone:

```bash
git clone https://github.com/AnthonyAus/task-breakdown-tracker.git && cd task-breakdown-tracker
npm install
npm run build          # emits dist/cli.js
```

Register it persistently with your default OpenSpec root as the argument:

```jsonc
// ~/.freehand/config.json
{
  "mcp_servers": {
    "task-breakdown-tracker": {
      "command": "node",
      "args": ["/absolute/path/to/task-breakdown-tracker/dist/cli.js", "mcp", "/absolute/path/to/your/default/openspec/root"],
      "persistent": true
    }
  }
}
```

Restart Freehand (or start a new session) so it picks up the entry, then ask for progress on any change in that root:

```
freehand mcp call task-breakdown-tracker render_progress '{"change":"my-change"}'
```

For a change in another project, nominate it by path instead — no re-registration needed:

```
freehand mcp call task-breakdown-tracker render_progress '{"change":"/path/to/repo/openspec/changes/my-change"}'
```

Verb form standalone (any MCP host): `task-breakdown-tracker mcp [openspec-root]` — the optional root is where bare change ids resolve.

### Enable progress tracking while an agent works your OpenSpec project

The quick way: tell your agent **`task-breakdown-tracker init`**. The skill is **embedded in the
server** per the MCP Skills extension (SEP-2640, `io.modelcontextprotocol/skills`): hosts that
implement it discover the skill through `skills/list` / `skills/get` and fetch its bytes from
`skill://task-breakdown-tracker-init/SKILL.md`, with a SHA-256 manifest computed from the served
bytes so guidance can never go stale in someone's home directory. (Hosts without the extension
can still install `skill/SKILL.md` by hand, e.g. into `~/.agents/skills/`.) The skill does the
whole wiring for the operator in one pass: confirms the project has an OpenSpec root, builds the server if needed, registers the
persistent entry in `~/.freehand/config.json` with this project as default root, adds the
durable guidance block to the project's `openspec/config.yaml`, validates it is really parsed,
and smoke-mounts a card.

Freshness otherwise rides the writer: the convention lives as advisory guidance that the
OpenSpec workflow skills (`openspec-apply-change`, `openspec-archive-change`) are instructed to
read and follow. To switch it on by hand, paste this prompt to your agent:

```text
Read your openspec-apply-change and openspec-archive-change skills and follow their
operation guidance. This project registers the task-breakdown-tracker MCP server: after any
write that flips a task checkbox in tasks.md, re-invoke

  freehand mcp call task-breakdown-tracker render_progress '{"change":"<the change being worked>"}'

so the visible progress card tracks the work. Mounted cards poll progress_snapshot themselves;
the re-render mounts a fresh card and leaves earlier ones as history. If this project has no
openspec/config.yaml operations guidance yet, offer to add the block below to it.
```

For durability across sessions, encode the same convention in the project's
`openspec/config.yaml` (this repo ships exactly such a block — see its `operations:` section);
the CLI then surfaces it to every apply/archive run as `operationGuidance` automatically,
with no prompt needed:

```yaml
operations:
  apply:
    guidance:
      - >-
        Dogfood convention: after any write that flips a task checkbox in tasks.md,
        re-invoke the tracker so the visible card tracks progress — run
        freehand mcp call task-breakdown-tracker render_progress
        '{"change":"<change-id>"}'. Mounted views poll progress_snapshot themselves.
```

## Development

```bash
npm test        # compiles src+test and runs node --test over fixtures
npm run build   # tsc → dist/
```

Parser tests cover the canonical tasks grammar (`## N.` groups, `- [ ] N.M` items, lenient spacing); nomination tests cover id-vs-path resolution and the loud-failure edges. Behaviour contract lives in `openspec/specs/task-progress-tracking/spec.md`; the change that birthed the app dogfoods it — its own card tracked every checkbox flipped while building.
