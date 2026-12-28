# Tasks

## 1. Project scaffold

- [x] 1.1 Initialise package.json, TypeScript config and build script producing dist/cli.js; add @modelcontextprotocol/sdk
- [x] 1.2 Create src/cli.ts exposing the verb form `task-breakdown-tracker mcp [openspec-root]` wired to the SDK stdio server

## 2. Parser and nomination resolver

- [x] 2.1 Implement the tasks.md parser (## N. groups, - [ ]/[x] N.M items, lenient spacing per openspec conventions) returning {groups[], done, total}
- [x] 2.2 Implement nomination resolution: path-if-given → id scan of the default root's openspec/changes/ → typed loud failure enumerating searched locations
- [x] 2.3 Add unit tests against fixtures covering healthy, empty/absent tasks.md, unparseable content, archived-id failure
- [x] 2.4 No root argument means no root: a bare id is refused with a request for a path, never resolved against the working directory

## 3. Server surface

- [x] 3.1 Implement tool display_openspec_task_progress(change): parse, print summary text plus the mcp-ui marker naming the view; ensure idempotent re-invocation
- [x] 3.2 Implement the view resource serving the inline widget HTML document
- [x] 3.3 Implement tool progress_snapshot(change) returning {done, total, groups[], asOf} JSON

## 4. Widget view

- [x] 4.1 Build the headline strip (change name, k/n done, updated HH:MM:SS) and per-group CSS progress bars
- [x] 4.2 Render the grouped task list with ✓/○ glyphs and first-incomplete highlighting; implement the three display states
- [x] 4.3 Add the poll loop (relay tools/call to progress_snapshot, ~5s while visible, paused when hidden) with manual refresh control and as-of updates

## 5. Registration and dogfood smoke test

- [x] 5.1 Build dist and register the persistent entry in ~/.freehand/config.json with this repo as default root
- [x] 5.2 Smoke-mount display_openspec_task_progress against this very change; confirm card, heading counts and Show-in-preview drawer all work

## 6. Convention and end-to-end proof

- [x] 6.1 Encode the writer-driven re-render convention in this repo's apply/verify guidance
- [x] 6.2 End-to-end: flip a task checkbox in this change's tasks.md, verify the workflow re-renders and a visible card's poll reflects the new state within about one interval
- [x] 6.3 Confirm openspec validate passes for this change and the archived-history edge renders loudly when nominated post-archive

## 7. App surface (MCP Apps declarations)

- [x] 7.1 Declare the `io.modelcontextprotocol/ui` extension beside the Skills extension in server capabilities
- [x] 7.2 Name the view in display_openspec_task_progress's `_meta.ui.resourceUri` — the one field a picker reads — and retire the query-string `task-progress://` scheme
- [x] 7.3 Serve `ui://task-breakdown-tracker/view.html` from resources/read as `text/html;profile=mcp-app`, listed as a plain resource rather than a template
- [x] 7.4 Take the change from the mounting call (`ui/notifications/tool-input`) instead of baking it into the document, keeping the poll loop unchanged
- [x] 7.5 Pin all of the above with tests over a real MCP handshake (app-surface suite)

## 8. Nominating without a default root

- [x] 8.1 Skill: describe listing available changes (`openspec list --json`, the changes and archive directories), recommending one when the person names none, and why the picker's dialog cannot resolve a word like `latest`
- [x] 8.2 Enumerate the registered root's changes in the tool listing as an enum, preselecting the most recently written and excluding the archive folder
- [x] 8.3 Rename the render tool to `display_openspec_task_progress` across the server, tests, README, embedded skill and this project's operations guidance
- [x] 8.4 Collapsible groups in the view: finished groups fold by default with their rollup showing, a person's open/shut choice survives each poll, and the header is one delegated listener so a redraw cannot kill it

## 9. Where to look, decided by the call

- [x] 9.1 Drop the enumerated change list from the listing — a listing predates any knowledge of which repository the conversation is in — and take a `folder` argument marked `x-conversation: folder` that outranks the registered root
- [x] 9.2 With no change nominated, show the change written to most recently under the folder in play and offer the rest beside it; with nothing to show, answer one loud line naming the folder
- [x] 9.3 Card-side: adopt the change the server picked, poll on a folder alone, and offer the others as buttons rather than words

