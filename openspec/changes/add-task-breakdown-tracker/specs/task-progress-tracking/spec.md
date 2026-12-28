# Delta Spec: task-progress-tracking

## ADDED Requirements

### Requirement: Render a nominated change's progress as a card
The system SHALL expose a `display_openspec_task_progress(change)` tool that reads the nominated change's `tasks.md`, prints a human-readable summary followed by a `mcp-ui:` marker naming its view resource, and SHALL name the same view in the tool listing's `_meta.ui.resourceUri`, which is what a picker reads to see the tool as a card. Each invocation mounts a fresh card. The tool SHALL be idempotently re-runnable and SHALL NOT assume a single mount per change.

#### Scenario: Healthy change renders a card
- **WHEN** `display_openspec_task_progress` is invoked with a nomination resolving to a change whose tasks.md parses
- **THEN** output ends with a `mcp-ui:` marker whose JSON names the server and the `ui://task-breakdown-tracker/view.html` URI that the listing's `_meta.ui.resourceUri` also names, and a card mounts showing the change's progress

#### Scenario: Re-render replaces, never corrupts
- **WHEN** `display_openspec_task_progress` is invoked again for the same change after tasks changed
- **THEN** a new card mounts with current state while earlier cards remain untouched in history

### Requirement: Declare and serve the app surface
The server SHALL declare the `io.modelcontextprotocol/ui` app extension alongside the Skills extension, and SHALL serve the view it names as `text/html;profile=mcp-app` from a fixed `ui://` resource URI that carries no parameters. The view SHALL be listed as a resource rather than a resource template.

#### Scenario: A host is told, not left to infer
- **WHEN** a client inspects the server's capabilities and the tool listing
- **THEN** the apps extension is present and `display_openspec_task_progress` names the `ui://` view in `_meta.ui.resourceUri`

#### Scenario: The document is an app, not a page
- **WHEN** the named resource is read
- **THEN** it is served with the `text/html;profile=mcp-app` mime type and its bytes name no change

### Requirement: Take the nomination from the mounting call
The mounted view SHALL learn which change to show from the mounting call's arguments rather than from its resource URI, and SHALL say plainly that it is waiting when no change has been named.

#### Scenario: A card told nothing says so
- **WHEN** the view mounts and the host never names a change
- **THEN** it shows a plain waiting line rather than spinning, and issues no snapshot call

### Requirement: Resolve nominations without CLI dependencies
The system SHALL resolve a nomination by explicit path first (any path containing `/openspec/changes/<name>`), else a change id scanned from the registered default root's `openspec/changes/` directory — filesystem only, never shelling out to the openspec CLI at render time. Unknown, archived or missing nominations SHALL produce a loud one-line answer naming what was looked for, with no view mounted.

#### Scenario: Id resolves against the default root
- **WHEN** the argument is a bare change id present in the default root's changes directory
- **THEN** that change's directory is used and no other root is consulted

#### Scenario: Archived nomination fails loudly
- **WHEN** the nominated change is absent from the active changes directory (including archived)
- **THEN** the tool answers one line stating the nomination and the searched location, and mounts nothing

### Requirement: Show the change in flight when none is nominated
With no change nominated, the system SHALL show the change written to most recently under the folder in play, and SHALL name the rest beside it. With nothing written anywhere to show, it SHALL answer one loud line naming the folder it looked in.

#### Scenario: Nothing nominated, something in flight
- **WHEN** a call names a folder and no change
- **THEN** the most recently written change under that folder is shown with the others offered beside it

#### Scenario: Nothing anywhere to show
- **WHEN** neither a change nor any change under the folder exists
- **THEN** one line answers, naming the folder it looked in, and nothing mounts

### Requirement: Refuse a bare id when no root is registered
With no OpenSpec root argument registered the system SHALL NOT invent a root from the working directory: a bare change id SHALL be refused with an answer stating that no default root is registered and asking for a path, while an explicit path SHALL still resolve.

#### Scenario: No root registered, bare id given
- **WHEN** the server was registered with no OpenSpec root argument and a bare change id is nominated
- **THEN** the answer states that no default root is registered and asks for a path, naming no directory it never searched

#### Scenario: No root registered, path given
- **WHEN** the same registration receives an explicit path containing `/openspec/changes/<name>`
- **THEN** that change's tasks.md is read and the card renders normally

### Requirement: Take the folder from the conversation, not the listing
The tool listing SHALL NOT enumerate changes: a listing is answered before a host can say which repository a conversation is in. The tools SHALL accept a `folder` argument marked for the conversation to fill, which SHALL outrank the registered default root, and the card SHALL offer the remaining changes of that folder as selectable choices.

#### Scenario: A folder outranks the registered root
- **WHEN** a call names a folder and the server was launched with a different root
- **THEN** the change is resolved under that folder

#### Scenario: The rest of the folder is offered
- **WHEN** a card shows one change of a folder holding others
- **THEN** the others are listed on the card and selecting one switches the card to it

### Requirement: Parse the canonical tasks grammar
The system SHALL parse tasks.md as `## N.` group headings with `- [ ] N.M` (or `- [x] N.M`) checkbox items beneath, counting done and total from parsed items only. A tasks.md with zero parseable items in a non-empty file SHALL be reported as unparseable rather than silently empty.

#### Scenario: Groups and counts derive from authored structure
- **WHEN** tasks.md contains two groups with 2/3 and 1/2 done items
- **THEN** the card reports `done=3, total=5` with per-group rollups of 2/3 and 1/2

### Requirement: Fold finished groups
The card SHALL render each group as a section that opens and shuts, SHALL open a group whose tasks are all done in the folded state, and SHALL leave a group with outstanding tasks open. A group's `k/n` rollup and progress bar SHALL stay visible while it is folded. A group the person opens or shuts SHALL keep that state through later polls, and a group with no tasks SHALL NOT be folded for having a zero count.

#### Scenario: Finished work folds away
- **WHEN** a group has every task done
- **THEN** it renders folded with its rollup and bar still shown, while an unfinished group stays open

#### Scenario: A decision survives the poll
- **WHEN** the person opens a folded group and the next poll redraws the card
- **THEN** that group is still open, and one the person shut stays shut

### Requirement: Keep a mounted view live by self-polling
The system SHALL expose a `progress_snapshot(change)` tool returning `{done, total, groups[], asOf}` JSON, and the mounted view SHALL poll it from its own server over the sandbox-proxy message relay while visible (about every 5 seconds, paused when hidden), with a manual refresh control. The card chrome SHALL always show `k/n done · updated <HH:MM:SS>` so staleness is never silent.

#### Scenario: Poll reflects an edit without remounting
- **WHEN** a task checkbox flips in tasks.md while a card is visible
- **THEN** within about one poll interval the visible card's counts, bars and as-of timestamp update in place

### Requirement: Present three honest display states
The card SHALL render (1) healthy state — headline strip (change name, `k/n done`, as-of), per-group `k/n` progress bars, and the full task list grouped under their headings with ✓/○ glyphs and the first incomplete task highlighted as current; (2) no-tasks-yet — headline plus "no tasks authored yet" for a change whose tasks.md is absent or empty; (3) unparseable — a plain statement plus any derivable counts. All styles and scripts SHALL be inline in the served resource with no external domains.

#### Scenario: Current task is findable at a glance
- **WHEN** a healthy change has completed leading tasks and pending ones behind
- **THEN** the first pending task is visually highlighted among its group

### Requirement: Freshness rides the writer
This repo's apply and verify workflows SHALL re-invoke `display_openspec_task_progress` after any write that flips a task checkbox, so the visible card tracks the agent making progress without any watcher process.

#### Scenario: Progress write refreshes the feed
- **WHEN** an apply-workflow step marks a task done in tasks.md
- **THEN** the workflow re-invokes `display_openspec_task_progress`, mounting a card that includes the new state

### Requirement: Register once, serve many projects
The system SHALL register as one persistent Freehand MCP server, launched either with a default OpenSpec root argument or without one; per-call nominations (ids and paths) SHALL let that single process serve cards for any project accordingly.

#### Scenario: Cross-project nomination
- **WHEN** `display_openspec_task_progress` receives an explicit path outside the default root
- **THEN** the card renders that path's change without re-registration
