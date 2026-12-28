import { strict as assert } from "node:assert";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { APPS_EXTENSION, VIEW_MIME, VIEW_URI } from "../src/apps.js";
import { SKILLS_EXTENSION } from "../src/skill.js";
import { RENDER_TOOL, createServer } from "../src/server.js";

const here = dirname(fileURLToPath(import.meta.url));
const rootFixture = join(here, "..", "..", "test", "fixtures", "root2");

async function connected() {
  const client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), createServer(rootFixture).connect(b)]);
  return client;
}

describe("app surface", () => {
  it("declares the apps extension beside the skills one", async () => {
    const client = await connected();
    const caps = await client.getServerCapabilities();
    const extensions = (caps as { extensions?: Record<string, unknown> }).extensions ?? {};
    assert.ok(APPS_EXTENSION in extensions, "io.modelcontextprotocol/ui declared");
    assert.deepEqual(extensions[APPS_EXTENSION], {}, "empty settings are the whole declaration");
    assert.ok(SKILLS_EXTENSION in extensions, "the skills declaration survives");
  });

  it("enumerates no root the host has not sent, and marks the folder as the conversation's", async () => {
    // A listing is read once, before a host can say which repository a conversation is in. Choices drawn from the
    // root this server was launched with are another repository's changes handed to a picker that cannot know
    // better, so the listing offers none and marks the argument that says where to look instead.
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), createServer(rootFixture).connect(b)]);
    const { tools } = await client.listTools();
    const spec = (tools.find((t) => t.name === RENDER_TOOL)!.inputSchema ?? {}) as {
      properties?: { change?: { enum?: string[]; default?: string }; folder?: Record<string, unknown> };
      required?: string[];
    };
    assert.equal(spec.properties?.change?.enum, undefined, "no changes are offered as choices");
    assert.equal(spec.properties?.change?.default, undefined, "and none is preselected");
    assert.equal(spec.properties?.folder?.["x-conversation"], "folder", "the folder is marked as the conversation's");
    assert.deepEqual(spec.required ?? [], [], "and nothing is required: the folder answers for the change");
    assert.doesNotMatch(
      JSON.stringify(spec.properties?.change),
      /path|file|dir|folder/i,
      "the change field holds an id, not a place, so no place is offered under it",
    );
  });

  it("shows the change written to most recently when none is nominated", async () => {
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), createServer("").connect(b)]);
    const mounted = await client.callTool({ name: RENDER_TOOL, arguments: { folder: rootFixture } });
    const text = (mounted.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
    assert.match(text, /^\w[\w-]*: \d+\/\d+ tasks done/, "a card mounted without being asked for a word");
    const carried = mounted.structuredContent as { change?: string; others?: string[] };
    assert.ok(carried.change, "the change shown is named");
    assert.ok(Array.isArray(carried.others), "the rest travel with it, so a chooser needs no second call");

    const listed = await client.callTool({ name: "progress_snapshot", arguments: { folder: rootFixture } });
    const snapshot = JSON.parse((listed.content as { type: string; text: string }[]).map((c) => c.text).join(""));
    assert.equal(snapshot.change, carried.change, "a poll of the same folder resolves to the same change");
    assert.deepEqual(snapshot.others, carried.others);
  });

  it("says where it looked when nowhere holds a change", async () => {
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), createServer("").connect(b)]);
    const result = await client.callTool({ name: RENDER_TOOL, arguments: {} });
    const text = (result.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
    assert.match(text, /no change is written under \(no root registered\) yet/, "loud, and naming where it looked");
  });

  it("resolves a change against the folder the call carries, not the root it was launched with", async () => {
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), createServer("").connect(b)]);
    const carried = await client.callTool({
      name: RENDER_TOOL, arguments: { change: "healthy", folder: rootFixture },
    });
    const text = (carried.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
    assert.match(text, /^healthy: \d+\/\d+ tasks done/, "the folder the call carried resolved it");

    const alone = await client.callTool({ name: RENDER_TOOL, arguments: { change: "healthy" } });
    const refused = (alone.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
    assert.match(refused, /no default root is registered/, "with none carried and none registered it says so");
  });

  it("asks the same whatever root it was launched with", async () => {
    // The listing must not depend on the argument the process was launched with: a picker reads it before it can
    // know anything about a repository, so a root that changed the shape would change the shape of someone else's.
    const listed = async (root: string) => {
      const client = new Client({ name: "test", version: "0.0.0" });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await Promise.all([client.connect(a), createServer(root).connect(b)]);
      const { tools } = await client.listTools();
      return JSON.stringify(tools.find((t) => t.name === RENDER_TOOL)!.inputSchema);
    };
    assert.equal(await listed(rootFixture), await listed(""));
  });
  it("names the view on the tool listing, which is what a picker reads", async () => {
    const client = await connected();
    const { tools } = await client.listTools();
    const render = tools.find((t) => t.name === "display_openspec_task_progress");
    assert.ok(render, "display_openspec_task_progress listed");
    const meta = (render!._meta ?? {}) as { ui?: { resourceUri?: string } };
    assert.equal(meta.ui?.resourceUri, VIEW_URI);
    assert.ok(VIEW_URI.startsWith("ui://"), "the named resource is an app URI");
    // The poll tool has no view of its own: it is called by the view that already mounted.
    assert.equal((tools.find((t) => t.name === "progress_snapshot")!._meta as Record<string, unknown> | undefined)?.ui, undefined);
  });

  it("serves the named URI from resources/read as an app document", async () => {
    const client = await connected();
    const listed = await client.listResources();
    const entry = listed.resources.find((r) => r.uri === VIEW_URI);
    assert.ok(entry, "the view is listed");
    assert.equal(entry!.mimeType, "text/html;profile=mcp-app");
    assert.equal(entry!.mimeType, VIEW_MIME);

    const read = await client.readResource({ uri: VIEW_URI });
    const doc = read.contents[0] as { mimeType?: string; text?: string };
    assert.equal(doc.mimeType, VIEW_MIME);
    assert.match(doc.text ?? "", /^<!doctype html>/i);
    // One parameterless document: the change rides the mounting call, never the URI.
    assert.doesNotMatch(doc.text ?? "", /task-progress:\/\//);
    assert.doesNotMatch(doc.text ?? "", /const change = "/);
  });

  it("retires the query-string scheme", async () => {
    const client = await connected();
    await assert.rejects(
      () => client.readResource({ uri: "task-progress://view?change=healthy" }),
      /Unknown resource/,
    );
  });

  it("names the same URI in the marker and carries the snapshot as structure", async () => {
    const client = await connected();
    const result = await client.callTool({ name: "display_openspec_task_progress", arguments: { change: "healthy" } });
    const text = (result.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
    const marker = /^mcp-ui: (.*)$/m.exec(text);
    assert.ok(marker, "the summary still ends with an mcp-ui marker");
    assert.equal(JSON.parse(marker![1]).uri, VIEW_URI);
    const structured = result.structuredContent as { change?: string; done?: number } | undefined;
    assert.equal(structured?.change, "healthy");
    assert.equal(typeof structured?.done, "number");
  });
});
