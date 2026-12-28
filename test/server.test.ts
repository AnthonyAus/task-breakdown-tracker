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

  it("enumerates the registered root's changes and preselects the one in flight", async () => {
    // A picker re-reads the listing when its menu opens, so the choices are read from disk then:
    // `enum` becomes a dropdown and `default` is what it opens with selected.
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), createServer(rootFixture).connect(b)]);
    const { tools } = await client.listTools();
    const spec = (tools.find((t) => t.name === RENDER_TOOL)!.inputSchema ?? {}) as {
      properties?: { change?: { enum?: string[]; default?: string; description?: string } };
    };
    const choices = spec.properties?.change?.enum ?? [];
    assert.ok(choices.length > 0, "the fixture root's changes are offered");
    assert.ok(choices.includes("healthy"));
    assert.equal(spec.properties?.change?.default, "healthy", "the change with a tasks.md is preselected");
    assert.doesNotMatch(
      JSON.stringify(spec.properties?.change),
      /path|file|dir|folder/i,
      "a dropdown offered path chips it cannot fill would set a value no option matches",
    );
  });

  it("falls back to free text when no root is registered", async () => {
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), createServer("").connect(b)]);
    const { tools } = await client.listTools();
    const spec = (tools.find((t) => t.name === RENDER_TOOL)!.inputSchema ?? {}) as {
      properties?: { change?: { enum?: string[]; default?: string; description?: string } };
    };
    assert.equal(spec.properties?.change?.enum, undefined, "nothing to enumerate");
    assert.match(spec.properties?.change?.description ?? "", /default OpenSpec root is registered/);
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
