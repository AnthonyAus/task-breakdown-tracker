// Nomination resolution: path-if-given -> change id scanned from the default root's
// openspec/changes/ directory. Filesystem only; never shells out to the openspec CLI. An empty
// default root means none is registered: bare ids are refused with a request for a path.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export interface Nomination {
  id: string;               // the change name used as the display identity and resource query value
  changeDir: string;        // absolute path to the change directory
  tasksPath: string;        // absolute path to its tasks.md (may not exist yet)
  via: "path" | "root";
}

export type Resolution =
  | { ok: true; nomination: Nomination }
  | { ok: false; message: string };

const PATH_RE = /\/openspec\/changes\/([^/\s"'`]+)\s*[/]?/;

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function listDirs(p: string): string[] {
  try {
    return readdirSync(p, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/** Resolve a nomination (`change` argument) against the registered default root. */
export function nominate(changeArg: string, defaultRoot: string): Resolution {
  const nomination = String(changeArg ?? "").trim();
  if (nomination === "") {
    return { ok: false, message: "task-breakdown-tracker: no change nominated — pass a change id or a path containing /openspec/changes/<name>." };
  }

  // 1. Path wins if given: any path containing /openspec/changes/<name>.
  const pathMatch = PATH_RE.exec(nomination);
  if (pathMatch) {
    const id = pathMatch[1];
    const changeDir = nomination.slice(0, nomination.indexOf(`/openspec/changes/${id}`)).replace(/[/]+$/, "");
    const resolved = resolve(changeDir, "openspec/changes", id);
    if (!isDir(resolved)) {
      return { ok: false, message: `task-breakdown-tracker: nominated path does not name a change directory: looked at ${resolved}.` };
    }
    return { ok: true, nomination: makeNomination(id, resolved, "path") };
  }

  // 2. Bare id with no root registered: say so and ask for a path. Guessing a root from the
  // working directory would resolve ids against whatever folder the host launched us in.
  if (defaultRoot.trim() === "") {
    return {
      ok: false,
      message: `task-breakdown-tracker: no default root is registered, so the bare change id ${JSON.stringify(nomination)} cannot be resolved — pass a path containing /openspec/changes/<name>, or register the server with an OpenSpec root argument.`,
    };
  }

  // 3. Bare id: scan the default root's active changes directory.
  const root = resolve(defaultRoot);
  const changesDir = join(root, "openspec", "changes");
  if (!isDir(changesDir)) {
    return {
      ok: false,
      message: `task-breakdown-tracker: change ${JSON.stringify(nomination)} not found — no changes directory at ${changesDir} to search (default root ${root}).`,
    };
  }

  const active = listDirs(changesDir).filter((name) => name !== "archive");
  if (active.includes(nomination)) {
    return { ok: true, nomination: makeNomination(nomination, join(changesDir, nomination), "root") };
  }

  // 3. Fail loudly: name what was looked for and where it was looked.
  const hints: string[] = [`searched ${changesDir}:`];
  hints.push(active.length > 0 ? `found ${active.join(", ")}` : "no active changes there");
  const archivedDir = join(changesDir, "archive");
  const archived = listDirs(archivedDir);
  const archivedHit = archived.find((name) => name.endsWith(`-${nomination}`));
  if (archivedHit) hints.push(`${nomination} lives in archive (${archivedHit}) — archived changes are history, not live`);
  else hints.push("nothing matching in archive either");
  return { ok: false, message: `task-breakdown-tracker: unknown change ${JSON.stringify(nomination)} — ${hints.join("; ")}.` };
}

function makeNomination(id: string, changeDir: string, via: "path" | "root"): Nomination {
  return { id, changeDir, tasksPath: join(changeDir, "tasks.md"), via };
}
