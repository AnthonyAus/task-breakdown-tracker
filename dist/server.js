// The three-piece surface: tool render_progress(change), resource task-progress://view?change=<id>,
// and tool progress_snapshot(change). Registered on an stdio transport by cli.ts.
import { z } from "zod";
import { McpError, ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CACHE_SCOPE, SKILLS_EXTENSION, SKILL_ROOT, TTL_MS, loadSkillFile, skillEntry, } from "./skill.js";
import { CallToolRequestSchema, ListResourceTemplatesRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema, } from "@modelcontextprotocol/sdk/types.js";
import { resolveAndSnapshot } from "./snapshot.js";
import { renderWidgetHtml } from "./widget.js";
const SERVER_NAME = "task-breakdown-tracker";
const VIEW_SCHEME = "task-progress://";
export function createServer(defaultRoot) {
    const server = new Server({ name: SERVER_NAME, version: "0.1.0" }, {
        // The Skills extension is declared alongside the resources capability, which the
        // specification requires both of. A client issues skills/list and skills/get only after
        // observing it. Every directory in the served namespace is supported, which the
        // specification requires when directoryRead is true.
        capabilities: {
            tools: {},
            resources: {},
            extensions: { [SKILLS_EXTENSION]: { directoryRead: true } },
        },
    });
    // --- The embedded skill, per SEP-2640 ---------------------------------------------------
    // The request shapes are ours rather than the SDK's, so they are written here; lenient on
    // purpose, because a client may send metadata we never look at.
    const SkillsListRequest = z.looseObject({
        method: z.literal("skills/list"),
        params: z.looseObject({ cursor: z.string().optional() }).optional(),
    });
    const SkillsGetRequest = z.looseObject({
        method: z.literal("skills/get"),
        params: z.looseObject({ uri: z.string().optional() }).nullish(),
    });
    server.setRequestHandler(SkillsListRequest, () => {
        const file = loadSkillFile();
        return {
            resultType: "complete",
            skills: file ? [skillEntry(file)] : [],
            ttlMs: TTL_MS,
            cacheScope: CACHE_SCOPE,
        };
    });
    server.setRequestHandler(SkillsGetRequest, (request) => {
        const params = (request.params ?? {});
        const file = loadSkillFile();
        const entry = file ? skillEntry(file) : null;
        // An unknown URI is Invalid params and stops loading: a host that guessed its way to a skill
        // would be loading something nobody served.
        if (!entry || params.uri !== entry.uri) {
            throw new McpError(ErrorCode.InvalidParams, `No skill is served at ${params.uri ?? "(no uri given)"}`);
        }
        return { resultType: "complete", skill: entry, ttlMs: TTL_MS, cacheScope: CACHE_SCOPE };
    });
    const changeArgSchema = {
        type: "object",
        properties: {
            change: {
                type: "string",
                description: "A change id resolved against the default OpenSpec root, or any path containing /openspec/changes/<name>.",
            },
        },
        required: ["change"],
    };
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            {
                name: "render_progress",
                description: "Render a nominated OpenSpec change's task progress as a live card: summary text plus the view marker. Idempotently re-runnable — every invocation mounts a fresh card.",
                inputSchema: changeArgSchema,
            },
            {
                name: "progress_snapshot",
                description: "Return the nominated change's progress as JSON: {change, state, done, total, groups[], asOf}. Polled by mounted views over the sandbox relay.",
                inputSchema: changeArgSchema,
            },
        ],
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const name = request.params.name;
        const args = (request.params.arguments ?? {});
        const change = typeof args.change === "string" ? args.change : "";
        if (name === "render_progress") {
            const resolved = resolveAndSnapshot(change, defaultRoot);
            if (!resolved.ok) {
                // Loud one-line failure; nothing mounted.
                return { content: [{ type: "text", text: resolved.message }] };
            }
            const s = resolved.snapshot;
            const time = new Date(s.asOf).toLocaleTimeString(undefined, { hour12: false });
            const lines = [`${s.change}: ${s.done}/${s.total} tasks done · updated ${time}`];
            if (s.state === "no-tasks-yet")
                lines.push(`${s.change} has no tasks authored yet.`);
            else if (s.state === "unparseable")
                lines.push(s.note || `${s.change}'s tasks.md could not be parsed.`);
            else
                lines.push(`groups: ${s.groups.length}`);
            lines.push(`tasks.md: ${s.tasksPath}`);
            lines.push(`mcp-ui: ${JSON.stringify({
                server: SERVER_NAME,
                uri: `${VIEW_SCHEME}view?change=${encodeURIComponent(s.change)}`,
                tool: "Task progress",
            })}`);
            return { content: [{ type: "text", text: lines.join("\n") }] };
        }
        if (name === "progress_snapshot") {
            const resolved = resolveAndSnapshot(change, defaultRoot);
            if (!resolved.ok) {
                return { content: [{ type: "text", text: JSON.stringify({ error: resolved.message }) }], isError: true };
            }
            const s = resolved.snapshot;
            return {
                content: [{ type: "text", text: JSON.stringify(s) }],
                structuredContent: s,
            };
        }
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool ${JSON.stringify(name)}.`);
    });
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [] }));
    server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
        resourceTemplates: [
            {
                uriTemplate: `${VIEW_SCHEME}view?change={change}`,
                name: "Task progress view",
                description: "Inline widget document showing a nominated change's live task progress.",
                mimeType: "text/html",
            },
        ],
    }));
    server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
        const uri = String(request.params.uri ?? "");
        // The skill's own bytes ride the same primitive the extension reuses.
        if (uri.startsWith(SKILL_ROOT + "/")) {
            const file = loadSkillFile();
            if (!file || file.uri !== uri) {
                throw new McpError(ErrorCode.InvalidParams, `No skill file is served at ${JSON.stringify(uri)}.`);
            }
            return { contents: [{ uri: file.uri, mimeType: file.mimeType, text: file.text }] };
        }
        if (!uri.startsWith(VIEW_SCHEME)) {
            throw new McpError(ErrorCode.InvalidParams, `Unknown resource ${JSON.stringify(uri)}.`);
        }
        let query;
        try {
            query = new URL(uri.replace(VIEW_SCHEME, "http://x/")).searchParams;
        }
        catch {
            throw new McpError(ErrorCode.InvalidParams, `Malformed view URI ${JSON.stringify(uri)}.`);
        }
        const change = query.get("change") ?? "";
        const resolved = resolveAndSnapshot(change, defaultRoot);
        if (!resolved.ok) {
            throw new McpError(ErrorCode.InvalidParams, resolved.message);
        }
        return {
            contents: [{
                    uri,
                    mimeType: "text/html",
                    text: renderWidgetHtml(resolved.snapshot.change),
                }],
        };
    });
    return server;
}
