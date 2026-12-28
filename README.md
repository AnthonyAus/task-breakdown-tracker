# task-breakdown-tracker

Render any nominated OpenSpec change's task progress as a **live card in Freehand's preview plane** — headline counts, per-group progress bars, and the current task highlighted — so `tasks.md` checkbox state is glanceable while an agent works through it. Progress stays fresh two ways: every `display_openspec_task_progress` call mounts a fresh card (old ones stay as history), and a mounted card polls its own server ~every 5 s while visible, updating counts, bars and the `updated HH:MM:SS` stamp in place. Freshness rides the writer: this repo's apply/verify workflows re-invoke the render tool after every checkbox flip.

## Functionality

Three pieces, served over MCP stdio (`src → dist/cli.js`, Node + `@modelcontextprotocol/sdk`):

| Surface | What it does |
| --- | --- |
| Tool `display_openspec_task_progress(change)` | Prints a summary line plus an `mcp-ui:` marker, and names the view in its `_meta.ui.resourceUri` — the field a picker reads. Each invocation mounts a fresh card; idempotently re-runnable. |
| Resource `ui://task-breakdown-tracker/view.html` | The widget HTML document, served as `text/html;profile=mcp-app` (all styles/scripts inline, zero external domains). One parameterless document: the change arrives from the mounting call, not the URI. |
| Tool `progress_snapshot(change)` | Returns `{change, state, done, total, groups[], asOf}` JSON — polled by mounted views over the sandbox-proxy relay. |

**Mounting:** the server declares the `io.modelcontextprotocol/ui` app extension beside the Skills one, so a host is told it serves apps rather than inferring it. A card mounts from `display_openspec_task_progress` with the arguments the person gave it — the picker's dialog draws one `change` field from the tool's input schema — and the view takes the change from `ui/notifications/tool-input` before polling.

**Widget:** headline strip (`change · k/n done · updated HH:MM:SS`), per-group CSS progress bars, full grouped task list with ✓/○ glyphs and the first incomplete task highlighted as current. Three honest display states: healthy / no-tasks-yet / unparseable (plain statement plus anything derivable). Manual ↻ refresh button included; auto-poll pauses when the tab is hidden. Groups are collapsible: a finished group opens folded with its `k/n` bar still showing, an unfinished one stays open, and a group you open or shut yourself keeps that state through the polls.

**Nomination grammar:** two arguments, and any one of them can name the change on its own. An explicit path containing `/openspec/changes/<name>` names both the change and where it lives. A `folder` names where to look — a host that knows the conversation fills it from there, and it outranks the root the server was launched with. A bare change id resolves against whichever of those is in play. With no change named at all, the change written to most recently there is shown and the rest are offered beside it, so an empty argument is a working request rather than an error.

**What the picker offers:** nothing preselected, and deliberately so. A listing is answered before a host can say which repository a conversation is in, so enumerating the registered root's changes would hand one repository's names to a picker pointed somewhere else. Instead `folder` is marked `x-conversation: folder` for a host that fills it from the conversation, and the card draws the rest of the choice itself: the change shown is the one written most recently, with **Also in this folder:** buttons beside it to switch, each a click rather than a word to type.

**Widget:** headline strip (`change · k/n done · updated HH:MM:SS`), per-group CSS progress bars, full grouped task list with ✓/○ glyphs and the first incomplete task highlighted as current. Three honest display states: healthy / no-tasks-yet / unparseable (plain statement plus anything derivable). Manual ↻ refresh button included; auto-poll pauses when the tab is hidden. Groups are collapsible: a finished group opens folded with its `k/n` bar still showing, an unfinished one stays open, and a group you open or shut yourself keeps that state through the polls.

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

Register it persistently. The root argument is optional, and it is the only thing a bare change id has to go on:

```jsonc
// ~/.freehand/config.json
{
  "mcp_servers": {
    "task-breakdown-tracker": {
      "command": "node",
      // the third argument is optional: your default OpenSpec root, or nothing at all
      "args": ["/absolute/path/to/task-breakdown-tracker/dist/cli.js", "mcp", "/absolute/path/to/your/default/openspec/root"],
      "persistent": true
    }
  }
}
```

Restart Freehand (or start a new session) so it picks up the entry, then ask for progress on any change in that root:

```
freehand mcp call task-breakdown-tracker display_openspec_task_progress '{"change":"my-change"}'
```

Register it **without** that argument and the server has no root: it will not fall back to the directory the host launched it in. A bare id then answers that no default root is registered and asks for a path, and a path always works:

```
freehand mcp call task-breakdown-tracker display_openspec_task_progress '{"change":"/path/to/repo/openspec/changes/my-change"}'
```

For a change in another project — with a root registered or not — nominate it by path; no re-registration needed:

```
freehand mcp call task-breakdown-tracker display_openspec_task_progress '{"change":"/path/to/repo/openspec/changes/my-change"}'
```

Verb form standalone (any MCP host): `task-breakdown-tracker mcp [openspec-root]` — the optional root is where bare change ids resolve. Omit it and the server has no root: paths still nominate, bare ids ask for one.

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

  freehand mcp call task-breakdown-tracker display_openspec_task_progress '{"change":"<the change being worked>"}'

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
        freehand mcp call task-breakdown-tracker display_openspec_task_progress
        '{"change":"<change-id>"}'. Mounted views poll progress_snapshot themselves.
```

## Development

```bash
npm test        # compiles src+test and runs node --test over fixtures
npm run build   # tsc → dist/
```

Parser tests cover the canonical tasks grammar (`## N.` groups, `- [ ] N.M` items, lenient spacing); nomination tests cover id-vs-path resolution, the no-root-registered refusal, and the loud-failure edges; the app-surface suite drives a real MCP handshake to pin the `_meta.ui.resourceUri` declaration, the `ui://` resource and its `text/html;profile=mcp-app` mime type, the marker naming the same URI, and the change argument's enumerated choices; the widget suite runs the served document against the smallest DOM that lets it speak, to pin which groups fold and that a hand-made decision survives a poll. Behaviour contract lives in the change that birthed the app — `openspec/changes/add-task-breakdown-tracker/specs/task-progress-tracking/spec.md` until it is archived and synced into `openspec/specs/` — and its own card tracked every checkbox flipped while building.
