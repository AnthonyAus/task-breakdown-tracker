// Snapshot assembly: read the nominated change's tasks.md and produce the JSON contract
// {change, state, done, total, groups[], asOf} shared by the render tool and the poll loop.
import { existsSync, readFileSync } from "node:fs";
import { nominate } from "./nominate.js";
import { parseTasksMarkdown } from "./tasks.js";
function readParsed(nomination) {
    if (!existsSync(nomination.tasksPath)) {
        return { state: "no-tasks-yet", done: 0, total: 0, groups: [] };
    }
    let content;
    try {
        content = readFileSync(nomination.tasksPath, "utf8");
    }
    catch (err) {
        return {
            state: "unparseable",
            done: 0,
            total: 0,
            groups: [],
            note: `tasks.md could not be read: ${String(err)}`,
        };
    }
    return parseTasksMarkdown(content);
}
export function takeSnapshot(nomination) {
    const parsed = readParsed(nomination);
    return {
        change: nomination.id,
        tasksPath: nomination.tasksPath,
        via: nomination.via,
        asOf: Date.now(),
        ...parsed,
    };
}
export function resolveAndSnapshot(changeArg, defaultRoot) {
    const resolved = nominate(changeArg, defaultRoot);
    if (!resolved.ok)
        return { ok: false, message: resolved.message };
    return { ok: true, snapshot: takeSnapshot(resolved.nomination) };
}
