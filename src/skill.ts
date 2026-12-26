// The embedded skill, as the Skills extension writes it: SEP-2640 `io.modelcontextprotocol/skills`.
//
// The guidance travels with the server rather than in someone's home directory. The canonical
// bytes are this repo's `skill/SKILL.md`; the manifest below is computed from those exact bytes,
// because a host verifies each file's size and SHA-256 against the manifest before use and a
// mismatch means it refuses to load the skill at all. One source, one digest path — they cannot
// disagree.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";

// The specification requires the final segment of the skill URI's parent directory to match the
// frontmatter `name`, so the name and the URI live together here and nowhere else.
export const SKILL_NAME = "task-breakdown-tracker-init";
export const SKILL_ROOT = `skill://${SKILL_NAME}`;
export const SKILL_MD_URI = `${SKILL_ROOT}/SKILL.md`;

/** How long a listing stays fresh, and who it may be shared between. */
export const TTL_MS = 300_000;
export const CACHE_SCOPE = "public";

export interface SkillFile {
  readonly uri: string;
  readonly text: string;
  readonly mimeType: string;
}

export interface ManifestEntry {
  readonly uri: string;
  readonly digest: string;   // "sha256:<hex>"
  readonly size: number;     // bytes
}

export interface SkillEntry {
  readonly uri: string;
  readonly frontmatter: Record<string, string>;
  readonly resources: ManifestEntry[];
}

/** Locate the canonical SKILL.md: beside dist/ (installed layout) or under the working dir. */
function candidatePaths(): string[] {
  const here = dirname(fileURLToPath(import.meta.url)); // <repo>/dist when built, <repo>/src in dev
  return [
    join(here, "..", "skill", "SKILL.md"),
    join(process.cwd(), "skill", "SKILL.md"),
  ];
}

export function loadSkillFile(): SkillFile | null {
  for (const path of candidatePaths()) {
    if (existsSync(path)) {
      return { uri: SKILL_MD_URI, text: readFileSync(path, "utf8"), mimeType: "text/markdown" };
    }
  }
  return null;
}

/** The frontmatter fields as authored, kept unchanged — the specification asks for them as they are. */
export function frontmatterOf(text: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const frontmatter: Record<string, string> = {};
  if (!match) return frontmatter;
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line.trim());
    if (kv) frontmatter[kv[1]] = kv[2].trim();
  }
  return frontmatter;
}

/** The manifest for the skill, computed from the bytes that will actually be served. */
export function skillEntry(file: SkillFile): SkillEntry {
  return {
    uri: file.uri,
    frontmatter: frontmatterOf(file.text),
    resources: [{
      uri: file.uri,
      digest: `sha256:${createHash("sha256").update(file.text, "utf8").digest("hex")}`,
      size: Buffer.byteLength(file.text, "utf8"),
    }],
  };
}
