import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  SKILL_MD_URI,
  SKILL_NAME,
  SKILL_ROOT,
  frontmatterOf,
  loadSkillFile,
  skillEntry,
} from "../src/skill.js";

const here = dirname(fileURLToPath(import.meta.url));
const canonical = join(here, "..", "..", "skill", "SKILL.md");

describe("embedded skill", () => {
  it("loads the repo's SKILL.md under the specification's URI", () => {
    const file = loadSkillFile();
    assert.ok(file, "SKILL.md located from dist or cwd");
    assert.equal(file!.uri, SKILL_MD_URI);
    assert.equal(SKILL_ROOT, `skill://${SKILL_NAME}`);
    assert.equal(SKILL_MD_URI, `${SKILL_ROOT}/SKILL.md`);
  });

  it("parses name and description from the frontmatter", () => {
    const frontmatter = frontmatterOf(readFileSync(canonical, "utf8"));
    assert.equal(frontmatter.name, SKILL_NAME, "final URI segment must match the name");
    assert.ok((frontmatter.description ?? "").length > 20, "description present for discovery");
  });

  it("computes the manifest from the bytes that will actually be served", () => {
    const file = loadSkillFile()!;
    const entry = skillEntry(file);
    assert.equal(entry.resources.length, 1);
    const [manifest] = entry.resources;
    const bytes = readFileSync(canonical); // same bytes a host fetches via resources/read
    assert.equal(manifest.size, bytes.byteLength);
    assert.equal(
      manifest.digest,
      `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
      "a mismatched digest makes the host refuse to load the skill at all",
    );
  });
});
