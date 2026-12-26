// Snapshot assembly: read the nominated change's tasks.md and produce the JSON contract
// {change, state, done, total, groups[], asOf} shared by the render tool and the poll loop.

import { existsSync, readFileSync } from "node:fs";
import { nominate, type Nomination, type Resolution } from "./nominate.js";
import { parseTasksMarkdown, type ParsedTasks } from "./tasks.js";

export interface Snapshot extends ParsedTasks {
  change: string;
  tasksPath: string;
  via: "path" | "root";
  asOf: number;               // epoch milliseconds, formatted client-side as HH:MM:SS
}

function readParsed(nomination: Nomination): ParsedTasks {
  if (!existsSync(nomination.tasksPath)) {
    return { state: "no-tasks-yet", done: 0, total: 0, groups: [] };
  }
  let content: string;
  try {
    content = readFileSync(nomination.tasksPath, "utf8");
  } catch (err) {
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

export function takeSnapshot(nomination: Nomination): Snapshot {
  const parsed = readParsed(nomination);
  return {
    change: nomination.id,
    tasksPath: nomination.tasksPath,
    via: nomination.via,
    asOf: Date.now(),
    ...parsed,
  };
}

export function resolveAndSnapshot(changeArg: string, defaultRoot: string): { ok: true; snapshot: Snapshot } | { ok: false; message: string } {
  const resolved: Resolution = nominate(changeArg, defaultRoot);
  if (!resolved.ok) return { ok: false, message: resolved.message };
  return { ok: true, snapshot: takeSnapshot(resolved.nomination) };
}
