import { strict as assert } from "node:assert";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { nominate } from "../src/nominate.js";

const here = dirname(fileURLToPath(import.meta.url));
const rootFixture = join(here, "..", "..", "test", "fixtures", "root");
const otherRoot = join(here, "..", "..", "test", "fixtures"); // has no openspec/ dir

describe("change listing", () => {
  it("offers the root's active changes, newest first, and never the archive folder", async () => {
    const { listChanges, defaultChange } = await import("../src/changes.js");
    const choices = listChanges(rootFixture);
    const ids = choices.map((c) => c.id);
    assert.ok(ids.length > 0, "the fixture root has changes");
    assert.ok(!ids.includes("archive"), "the archive directory is not a change");
    const withTasks = choices.filter((c) => c.asOf > 0);
    assert.ok(withTasks.length > 0, "at least one has a tasks.md");
    assert.equal(defaultChange(choices), withTasks[0].id, "the most recently written is preselected");
  });

  it("offers nothing when no root is registered", async () => {
    const { listChanges, defaultChange } = await import("../src/changes.js");
    assert.deepEqual(listChanges(""), []);
    assert.equal(defaultChange([]), undefined);
  });
});

describe("nomination resolution", () => {
  it("resolves a bare id against the default root without consulting others", () => {
    const res = nominate("live-change", rootFixture);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.nomination.id, "live-change");
    assert.equal(res.nomination.via, "root");
    assert.match(res.nomination.tasksPath, /live-change\/tasks\.md$/);
  });

  it("lets an explicit path win over the default root", () => {
    const deep = join(rootFixture, "openspec", "changes", "live-change");
    const res = nominate(deep, "/nonexistent/root");
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.nomination.via, "path");
    assert.equal(res.nomination.id, "live-change");
  });

  it("refuses a bare id when no default root is registered, and asks for a path", () => {
    // The server is often registered with no root at all. Inventing one from the working
    // directory would resolve ids against whatever folder the host launched it in.
    for (const none of ["", "   "]) {
      const res = nominate("live-change", none);
      assert.equal(res.ok, false);
      if (res.ok) continue;
      assert.match(res.message, /no default root is registered/);
      assert.match(res.message, /\/openspec\/changes\/<name>/, "it says what to pass instead");
      assert.doesNotMatch(res.message, /searched/, "it names no directory it never looked in");
    }
  });

  it("still resolves an explicit path when no default root is registered", () => {
    const deep = join(rootFixture, "openspec", "changes", "live-change");
    const res = nominate(deep, "");
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.nomination.via, "path");
  });

  it("fails loudly for an archived id, naming where it looked", () => {
    const res = nominate("old-change", rootFixture);
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.match(res.message, /unknown change "old-change"/);
    assert.match(res.message, /archive \(2026-12-01-old-change\)/);
    assert.match(res.message, /searched .*openspec\/changes/);
  });

  it("fails loudly for an unknown id and enumerates searched locations", () => {
    const res = nominate("never-was", rootFixture);
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.match(res.message, /unknown change "never-was"/);
    assert.match(res.message, /found live-change/);
  });

  it("fails loudly when the default root has no changes directory", () => {
    const res = nominate("anything", otherRoot);
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.match(res.message, /no changes directory/);
  });
});
