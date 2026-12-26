#!/usr/bin/env node
// Verb form: task-breakdown-tracker mcp [openspec-root]
// One persistent process serves nominations across projects; the optional argument is the
// default OpenSpec root that bare change ids resolve against.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

const [verb, rootArg] = process.argv.slice(2);

if (verb !== "mcp") {
  process.stderr.write("usage: task-breakdown-tracker mcp [openspec-root]\n");
  process.exit(2);
}

const defaultRoot = rootArg ? rootArg : process.cwd();

async function main(): Promise<void> {
  const server = createServer(defaultRoot);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(`task-breakdown-tracker: fatal: ${String(err)}\n`);
  process.exit(1);
});
