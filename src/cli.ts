#!/usr/bin/env node
// Verb form: task-breakdown-tracker mcp [openspec-root]
// One persistent process serves nominations across projects. The optional argument is the default
// OpenSpec root that bare change ids resolve against; with no argument there is no default root at
// all, and a bare change id answers that a path is needed rather than resolving against wherever
// the host happened to start the process. A directory nobody nominated is not a root.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

const [verb, rootArg] = process.argv.slice(2);

if (verb !== "mcp") {
  process.stderr.write("usage: task-breakdown-tracker mcp [openspec-root]\n");
  process.exit(2);
}

const defaultRoot = rootArg ?? "";

async function main(): Promise<void> {
  const server = createServer(defaultRoot);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(`task-breakdown-tracker: fatal: ${String(err)}\n`);
  process.exit(1);
});
