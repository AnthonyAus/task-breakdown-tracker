// The three-piece surface: tool display_openspec_task_progress(change), the view resource ui://task-breakdown-tracker/view.html,
// and tool progress_snapshot(change). Registered on an stdio transport by cli.ts.
import { z } from "zod";
import { McpError, ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CACHE_SCOPE, SKILLS_EXTENSION, SKILL_ROOT, TTL_MS, loadSkillFile, skillEntry, } from "./skill.js";
import { CallToolRequestSchema, ListResourceTemplatesRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema, } from "@modelcontextprotocol/sdk/types.js";
import { defaultChange, listChanges } from "./changes.js";
import { resolveAndSnapshot } from "./snapshot.js";
import { renderWidgetHtml } from "./widget.js";
import { APPS_EXTENSION, VIEW_MIME, VIEW_URI, appsExtensionDeclaration, viewMeta, } from "./apps.js";
const SERVER_NAME = "task-breakdown-tracker";
/** The human-facing name of the tool that mounts a card. */
export const RENDER_TOOL = "display_openspec_task_progress";
export function createServer(defaultRoot) {
    const server = new Server({ name: SERVER_NAME, version: "0.1.0" }, {
        // The Skills extension is declared alongside the resources capability, which the
        // specification requires both of. A client issues skills/list and skills/get only after
        // observing it. Every directory in the served namespace is supported, which the
        // specification requires when directoryRead is true. The apps extension sits beside it for
        // the same reason: we serve a view, so a host is told rather than left to infer it.
        capabilities: {
            tools: {},
            resources: {},
            extensions: {
                [SKILLS_EXTENSION]: { directoryRead: true },
                [APPS_EXTENSION]: appsExtensionDeclaration(),
            },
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
    /**
     * The change argument, built per listing rather than once: a picker re-reads this when its menu
     * opens, so the choices it offers are the changes that exist then.
     *
     * With a root registered the argument becomes a list of real change ids with the most recently
     * written one preselected — a host draws `enum` as a dropdown and preselects `default`, so the
     * person picks from what exists instead of typing a word the server cannot resolve. Without one
     * there is nothing to enumerate, and the field falls back to free text.
     *
     * The enumerating wording deliberately avoids the words a host reads as "this wants a path": a
     * dropdown offered path chips it cannot fill would set a value no option matches.
     */
    const changeArgSchema = () => {
        const choices = listChanges(defaultRoot);
        if (choices.length === 0) {
            return {
                type: "object",
                properties: {
                    change: {
                        type: "string",
                        description: "Any path containing /openspec/changes/<name>, or a change id when a default OpenSpec root is registered — with none registered, a bare id is refused and a path is needed.",
                    },
                },
                required: ["change"],
            };
        }
        const change = {
            type: "string",
            description: "The OpenSpec change to show, from those this server has registered.",
            enum: choices.map((c) => c.id),
        };
        const preselected = defaultChange(choices);
        if (preselected !== undefined)
            change.default = preselected;
        return { type: "object", properties: { change }, required: ["change"] };
    };
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            {
                name: RENDER_TOOL,
                description: "Show a nominated OpenSpec change's task progress as a live card: summary text plus the view marker. Idempotently re-runnable — every invocation mounts a fresh card.",
                inputSchema: changeArgSchema(),
                // The one field a picker reads to decide this tool has a view. Without it the tool is
                // invisible as a card however good the document behind the URI is.
                _meta: viewMeta(),
            },
            {
                name: "progress_snapshot",
                description: "Return the nominated change's progress as JSON: {change, state, done, total, groups[], asOf}. Polled by mounted views over the sandbox relay.",
                inputSchema: changeArgSchema(),
            },
        ],
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const name = request.params.name;
        const args = (request.params.arguments ?? {});
        const change = typeof args.change === "string" ? args.change : "";
        if (name === RENDER_TOOL) {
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
                uri: VIEW_URI,
                tool: "Task progress",
            })}`);
            return {
                content: [{ type: "text", text: lines.join("\n") }],
                // The same snapshot the view would poll for, so a host that relays the mounting call's
                // result gives the card something to paint before its first poll lands.
                structuredContent: s,
            };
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
    // One fixed document, so it is a resource rather than a template: the change is not in the URI.
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({
        resources: [
            {
                uri: VIEW_URI,
                name: "Task progress view",
                description: "Inline widget document showing a nominated change's live task progress.",
                mimeType: VIEW_MIME,
            },
        ],
    }));
    server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({ resourceTemplates: [] }));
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
        // The view is one parameterless document. The change it shows arrives from the mounting call,
        // not from the URI, so nothing is resolved here.
        if (uri !== VIEW_URI) {
            throw new McpError(ErrorCode.InvalidParams, `Unknown resource ${JSON.stringify(uri)}.`);
        }
        return {
            contents: [{ uri, mimeType: VIEW_MIME, text: renderWidgetHtml() }],
        };
    });
    return server;
}
