/**
 * The changes a registered root offers, and which one to offer first.
 *
 * A tool listing is answered per request, so this is read from the filesystem each time a picker
 * opens rather than fixed when the process started: the choices it shows are the changes that
 * exist when the menu is drawn, not the ones that existed when the server was launched.
 *
 * Most recently written first. "The change in flight" is overwhelmingly the one whose tasks.md was
 * last touched, which makes it the honest default for a form field — and it is a default the person
 * can see and change, not a guess smuggled in from prose.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export interface ChangeChoice {
  readonly id: string;
  /** When tasks.md was last written; 0 when the change has no tasks.md yet. */
  readonly asOf: number;
}

/** OpenSpec's home for archived changes, which is not itself a change. */
export const ARCHIVE_DIR = "archive";

function mtimeOf(path: string): number {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

/** Active change ids under a root's `openspec/changes/`, most recently written first. Empty when no root is registered. */
export function listChanges(defaultRoot: string): ChangeChoice[] {
  const root = String(defaultRoot ?? "").trim();
  if (root === "") return [];
  const changesDir = join(resolve(root), "openspec", "changes");
  if (!existsSync(changesDir)) return [];
  let entries: string[];
  try {
    entries = readdirSync(changesDir, { withFileTypes: true })
      // `archive/` is where archived changes live, not a change: nominating it fails loudly by
      // design, so offering it in a dropdown would offer a guaranteed refusal.
      .filter((e) => e.isDirectory() && e.name !== ARCHIVE_DIR)
      .map((e) => e.name);
  } catch {
    return [];
  }
  return entries
    .map((id) => ({ id, asOf: mtimeOf(join(changesDir, id, "tasks.md")) }))
    // A change with no tasks.md is still a change — it renders "no tasks authored yet" — but it
    // cannot claim to be the one in flight, so it sorts behind the ones that have been written.
    .sort((a, b) => b.asOf - a.asOf || a.id.localeCompare(b.id));
}

/** The id to preselect, or none when nothing has been written yet. */
export function defaultChange(choices: readonly ChangeChoice[]): string | undefined {
  const [newest] = choices;
  return newest && newest.asOf > 0 ? newest.id : undefined;
}
