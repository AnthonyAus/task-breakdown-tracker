# Design: task-breakdown-tracker

## Context

Freehand hosts MCP-app widgets on a sandboxed loopback origin (SEP-1865-style): a card mounts only from a `^mcp-ui: {…}$` line in tool output; the marker's `uri` is read back later as an MCP resource from the originating server to mint the view's bytes (`freehand/server.py` ~1005-1024, `html_preview.py`). Widgets may call only their own server, via a relayed `tools/call`; there is no host-initiated refresh of mounted cards, FIFO eviction at 64 grants, drop-on-close. Call arguments reach the view because they are recovered from the invoking command text at mount. OpenSpec's `status` is presence-driven and never parses checkboxes; the canonical tasks grammar is `## N.` groups with `- [ ] N.M` items. Full fact-sets: planning map notes `02-freehand-integration.md` and `04-openspec-change-anatomy.md` in `myKnowledgePlane/.scratch/task-breakdown-tracker/notes/`.

Environment: macOS arm64; Node available (existing mcp-app precedent repos build TS → `dist/cli.js`); openspec CLI 2.4.2; Freehand registers servers in `~/.freehand/config.json` under `mcp_servers`.

## Goals / Non-goals

Goals: glanceable progress for a nominated change; visible freshness; dogfood this change first. Non-goals (fogged until usage earns them): richer visuals, multi-change views, write-back/comments, non-Freehand hosts, CSP-declared external domains.

## Decisions

- **D1 Hybrid freshness.** Replace-on-rerun backbone (render idempotent, single mount never assumed) plus in-view polling. File-watchers ruled out structurally: nothing delivers a push into a mounted view or injects a card out-of-band.
- **D2 Three-piece surface.** Tool `display_openspec_task_progress(change)` (summary + marker, and `_meta.ui.resourceUri` naming the view), resource `ui://task-breakdown-tracker/view.html` (the widget HTML, served as `text/html;profile=mcp-app`), tool `progress_snapshot(change)` (`{done, total, groups[], asOf}`). No list helper, no store, no comments in v1.
- **D2a The view URI carries no parameters.** An MCP-app listing names one fixed `ui://` document, so the change cannot ride the query string as originally designed; it arrives from the mounting call (`ui/notifications/tool-input`) and the view polls `progress_snapshot` with it. The `io.modelcontextprotocol/ui` extension is declared beside the Skills one so a host is told the server serves apps.
- **D3 Stack.** Node/TypeScript, `@modelcontextprotocol/sdk`, `src → dist/cli.js`, mirroring the owner's existing mcp-app repos; verb form `task-breakdown-tracker mcp [openspec-root]`.
- **D4 Polling transport.** Snapshot JSON travels over the sandbox-proxy postMessage relay (`tools/call`), never fetch — so the widget needs zero declared CSP domains; view code and styles stay inline.
- **D5 Nomination resolution.** Path-if-given → id-in-default-root via filesystem scan → loud failure. No CLI invocation at render time (anatomy showed the CLI's own counter is private anyway).
- **D6 Persistent registration.** One `config.json` entry with the repo's own path as default root; spawn latency would show mid-conversation otherwise; per-call paths let one process serve other projects.
- **D7 Writer-driven freshness convention.** This repo's apply/verify workflows re-render after every checkbox flip — freshness rides the agent making progress.

## Risks / Trade-offs

- Stale cards persist in chat history by design (replace-only semantics); mitigated by the as-of headline.
- Grant eviction (FIFO 64) can retire old mounted views' URLs; current visible views keep working but a reload of a dead grant fails — accepted, replacement mount is cheap.
- Unparseable tasks.md shapes vary; parser stays conservative (counts what it can, says plainly what it cannot).
- Widget same-origin constraint satisfied trivially (polls its own server), but any future cross-server call needs explicit `widget_allows` grants — noted for later.

## Open Questions

None that change what gets built; poll interval tuning and visual polish are implementation details settled during apply.
