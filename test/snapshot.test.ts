import { strict as assert } from "node:assert";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { resolveAndSnapshot } from "../src/snapshot.js";

const here = dirname(fileURLToPath(import.meta.url));
const rootFixture = join(here, "..", "..", "test", "fixtures", "root2");

describe("snapshot contract", () => {
  it("returns {done,total,groups[],asOf} shape for a healthy change", () => {
    const res = resolveAndSnapshot("healthy", rootFixture);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const s = res.snapshot;
    assert.equal(s.done, 3);
    assert.equal(s.total, 5);
    assert.ok(Array.isArray(s.groups) && s.groups.length === 2);
    assert.ok(Number.isFinite(s.asOf), "asOf is stamped");
    assert.equal(s.change, "healthy");
  });

  it("an absent tasks.md reports no-tasks-yet rather than failing", () => {
    const res = resolveAndSnapshot("notasks", rootFixture);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.snapshot.state, "no-tasks-yet");
    assert.equal(res.snapshot.total, 0);
  });

  it("survives unparseable content with a plain note", () => {
    const res = resolveAndSnapshot("garbage", rootFixture);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.snapshot.state, "unparseable");
    assert.ok(res.snapshot.note);
  });
});
