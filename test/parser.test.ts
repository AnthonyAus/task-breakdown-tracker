import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { parseTasksMarkdown } from "../src/tasks.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixtureRoot = join(here, "..", "..", "test", "fixtures", "root2");
const fixtures = (change: string): string => join(fixtureRoot, "openspec", "changes", change);

describe("tasks.md parser", () => {
  it("derives groups and counts from authored structure", () => {
    const parsed = parseTasksMarkdown(readFileSync(join(fixtures("healthy"), "tasks.md"), "utf8"));
    assert.equal(parsed.state, "healthy");
    assert.equal(parsed.done, 3);
    assert.equal(parsed.total, 5);
    assert.equal(parsed.groups.length, 2);
    assert.deepEqual(
      parsed.groups.map((g) => ({ id: g.id, title: g.title, done: g.done, total: g.total })),
      [
        { id: "1", title: "Setup", done: 2, total: 3 },
        { id: "2", title: "Ship it", done: 1, total: 2 },
      ],
    );
    assert.equal(parsed.groups[0].tasks[2].text, "third");
    assert.equal(parsed.groups[0].tasks[2].done, false);
  });

  it("treats an empty tasks.md as no-tasks-yet", () => {
    const parsed = parseTasksMarkdown(readFileSync(join(fixtures("empty"), "tasks.md"), "utf8"));
    assert.equal(parsed.state, "no-tasks-yet");
    assert.equal(parsed.done, 0);
    assert.equal(parsed.total, 0);
  });

  it("reports non-empty files with zero parseable items as unparseable", () => {
    const parsed = parseTasksMarkdown(readFileSync(join(fixtures("garbage"), "tasks.md"), "utf8"));
    assert.equal(parsed.state, "unparseable");
    assert.ok(parsed.note && parsed.note.length > 0, "note states plainly what could not be parsed");
    assert.equal(parsed.total, 0);
  });

  it("is lenient about spacing", () => {
    const parsed = parseTasksMarkdown("##   7.  Spaced\n- [X]   7.1\t tabbed item  \n-[] 7.2 malformed stays out\n");
    assert.equal(parsed.state, "healthy");
    assert.equal(parsed.total, 1);
    assert.equal(parsed.done, 1);
  });
});
