// The view is a document, not a module, so these tests run its script against the smallest DOM
// that lets it speak: a message listener, one element, and a postMessage sink standing in for the
// host. What is under test is the collapsing — which groups fold, and that a person's decision
// survives the redraw every poll makes.

import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { renderWidgetHtml } from "../src/widget.js";

interface Fake {
  innerHTML: string;
  handlers: Record<string, (event: { target: unknown }) => void>;
  addEventListener(type: string, fn: (event: { target: unknown }) => void): void;
}

function mounted() {
  const html = renderWidgetHtml();
  const source = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
  const posted: { method?: string; id?: number; params?: Record<string, unknown> }[] = [];
  const listeners: ((event: { data: unknown }) => void)[] = [];
  const app: Fake = {
    innerHTML: "",
    handlers: {},
    addEventListener(type: string, fn: (event: { target: unknown }) => void) { this.handlers[type] = fn; },
  };
  const win = {
    parent: { postMessage: (m: unknown) => posted.push(m as never) },
    addEventListener: (_type: string, fn: (event: { data: unknown }) => void) => listeners.push(fn),
  };
  const doc = {
    getElementById: (id: string) => (id === "app" ? app : null),
    documentElement: { scrollHeight: 120 },
    visibilityState: "visible",
    addEventListener: () => {},
  };
  new Function("window", "document", "requestAnimationFrame", "setInterval", "setTimeout", source)(
    win, doc, (fn: () => void) => fn(), () => 0, (fn: () => void) => fn(),
  );

  const say = (data: unknown) => listeners.forEach((fn) => fn({ data }));
  // The reply is answered through a promise, so the draw lands a microtask later: a test that
  // looked at the card immediately would see the waiting line and call it a bug.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const snapshot = async (snap: unknown) => {
    say({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { change: "demo" } } });
    const call = posted.find((m) => m.method === "tools/call");
    assert.ok(call, "the view polls with the change the host named");
    say({ jsonrpc: "2.0", id: call!.id, result: { content: [{ type: "text", text: JSON.stringify(snap) }] } });
    await settle();
  };
  const headers = () => [...app.innerHTML.matchAll(/data-group="([^"]+)"[^>]*aria-expanded="(true|false)"/g)]
    .map((m) => ({ key: m[1]!, open: m[2] === "true" }));
  const click = (key: string, open: boolean) =>
    app.handlers.click?.({ target: { closest: (sel: string) => (sel === "#manual" ? null : { getAttribute: (a: string) => (a === "aria-expanded" ? String(open) : key) }) } });

  return { app, posted, say, snapshot, headers, click, lists: () => (app.innerHTML.match(/<ul>/g) ?? []).length };
}

const healthy = (overrides: Record<string, unknown> = {}) => ({
  change: "demo", state: "healthy", done: 3, total: 5, asOf: Date.now(),
  groups: [
    { id: "1", title: "Finished group", done: 2, total: 2, tasks: [{ id: "1.1", text: "one", done: true }, { id: "1.2", text: "two", done: true }] },
    { id: "2", title: "Still going", done: 1, total: 3, tasks: [{ id: "2.1", text: "one", done: true }, { id: "2.2", text: "two", done: false }] },
  ],
  ...overrides,
});

describe("collapsible groups", () => {
  it("folds a finished group and leaves the unfinished one open", async () => {
    const view = mounted();
    await view.snapshot(healthy());
    assert.deepEqual(view.headers(), [
      { key: "1:Finished group", open: false },
      { key: "2:Still going", open: true },
    ]);
    assert.equal(view.lists(), 1, "the finished group's task list is not in the document");
    assert.match(view.app.innerHTML, /class="group collapsed"/);
    assert.match(view.app.innerHTML, /class="ghead"[^>]*aria-expanded="false"/);
  });

  it("keeps the rollup visible when folded, and marks a finished group done", async () => {
    const view = mounted();
    await view.snapshot(healthy());
    const folded = /<div class="group collapsed">([\s\S]*?)<div class="bar">/.exec(view.app.innerHTML);
    assert.ok(folded, "the header still renders above its bar");
    assert.match(folded[1], /2\/2 ✓/);
  });

  it("keeps a group the person opened open across the next poll", async () => {
    const view = mounted();
    await view.snapshot(healthy());
    view.click("1:Finished group", false);
    assert.equal(view.headers()[0].open, true, "clicking opens it");
    assert.equal(view.lists(), 2);
    // The five-second poll redraws the whole card; a decision made by hand must not be undone.
    await view.snapshot(healthy());
    assert.equal(view.headers()[0].open, true, "and survives the redraw");
    assert.equal(view.lists(), 2);
  });

  it("lets a person fold a group that is still unfinished", async () => {
    const view = mounted();
    await view.snapshot(healthy());
    view.click("2:Still going", true);
    assert.equal(view.headers()[1].open, false);
    assert.equal(view.lists(), 0);
  });

  it("opens an empty group rather than folding a zero-count header", async () => {
    const view = mounted();
    await view.snapshot(healthy({ groups: [{ id: "9", title: "Nothing authored", done: 0, total: 0, tasks: [] }] }));
    assert.deepEqual(view.headers(), [{ key: "9:Nothing authored", open: true }]);
  });

  it("keys groups by id when they have one, so folding one does not fold its neighbour", async () => {
    const view = mounted();
    await view.snapshot(healthy({ groups: [{ title: "No id here", done: 1, total: 1, tasks: [{ id: "1.1", text: "a", done: true }] }] }));
    assert.deepEqual(view.headers(), [{ key: "No id here", open: false }]);
  });
});

describe("the folder the host named", () => {
  const polled = (posted: { method?: string; params?: Record<string, unknown> }[]) => {
    const call = posted.find((m) => m.method === "tools/call");
    assert.ok(call, "the view polls once it is named");
    return (call!.params as { arguments?: unknown }).arguments;
  };

  it("carries the folder into the poll, so a change resolves where it was nominated", () => {
    const { posted, say } = mounted();
    say({ jsonrpc: "2.0", method: "ui/notifications/tool-input",
          params: { arguments: { change: "demo", folder: "/somewhere/repo" } } });
    assert.deepEqual(polled(posted), { change: "demo", folder: "/somewhere/repo" });
  });

  it("polls without one when the host named none, so a registered root still answers", () => {
    const { posted, say } = mounted();
    say({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { change: "demo" } } });
    assert.deepEqual(polled(posted), { change: "demo" });
  });
});

describe("a card told only where to look", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  it("polls with the folder alone when the host named no change", async () => {
    const { app, posted, say } = mounted();
    say({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { folder: "/repo" } } });
    const call = posted.find((m) => m.method === "tools/call");
    assert.ok(call, "it polls rather than sitting on the waiting line");
    assert.deepEqual((call!.params as { arguments?: unknown }).arguments, { folder: "/repo" });
    say({ jsonrpc: "2.0", id: call!.id, result: { content: [{ type: "text", text: JSON.stringify(healthy()) }] } });
    await settle();
    // A later ask names the change the server chose, so the folder stops being asked to guess again.
    app.handlers.click?.({ target: { closest: (sel: string) => (sel === "#manual" ? {} : null) } });
    const next = posted.filter((m) => m.method === "tools/call").at(-1);
    assert.deepEqual((next!.params as { arguments?: unknown }).arguments, { change: "demo", folder: "/repo" });
  });

  it("offers the changes beside it, and a pick re-polls with the one chosen", async () => {
    const { app, posted, say } = mounted();
    say({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { change: "demo" } } });
    const first = posted.find((m) => m.method === "tools/call")!;
    say({ jsonrpc: "2.0", id: first.id,
          result: { content: [{ type: "text", text: JSON.stringify(healthy({ others: ["add-other"] })) }] } });
    await settle();
    assert.match(app.innerHTML, /data-pick="0"/, "the other change is offered");
    assert.match(app.innerHTML, /add-other/, "by the name the person knows it by");

    // Both halves of what a real click carries: the handler looks up for #manual before reading the attribute.
    app.handlers.click?.({ target: { closest: () => null,
                                     getAttribute: (attr: string) => (attr === "data-pick" ? "0" : null) } });
    const last = posted.filter((m) => m.method === "tools/call").at(-1);
    assert.deepEqual((last!.params as { arguments?: unknown }).arguments,
                     { change: "add-other" }, "picking it asks for that change");
  });
});
