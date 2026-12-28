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
/** What both tools say when nowhere holds a change to show: loud, once, and naming where it looked. */
function noChange(folder) {
    return `task-breakdown-tracker: no change is written under ${folder || "(no root registered)"} yet.`;
}
/** The human-facing name of the tool that mounts a card. */
export const RENDER_TOOL = "display_openspec_task_progress";
/**
 * The change to show when none was nominated, and the rest offered beside it.
 *
 * This happens where the folder is already known — in a call, not in a listing — so the choice can be made from the
 * changes that exist there rather than from the root this process was launched with. Most recently written first is
 * what `defaultChange` was always for: asking for a word the host was going to be told anyway is not a courtesy.
 */
function pick(choices) {
    if (choices.length === 0)
        return null;
    const chosen = defaultChange(choices) ?? choices[0].id;
    return { change: chosen, others: choices.map((c) => c.id).filter((id) => id !== chosen) };
}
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
     * The arguments both tools take, and deliberately not an enumerated list of changes.
     *
     * A listing is read once, before a host can say which repository a conversation is in, so choices drawn from the
     * root this server was launched with are another repository's changes handed to a picker that has no way to know
     * better. The view draws its own list from the folder it is given, which is where the list belongs.
     *
     * `folder` is marked `x-conversation` because the conversation is the one thing that knows which folder is meant:
     * a host that reads the mark fills it, and the server composes the change from it rather than the host composing
     * a path the server's own layout would have to agree with.
     *
     * The `change` wording still avoids the words a host reads as "this wants a path": that field holds a change id,
     * not a place, and chips offered under it would set a value no change id matches.
     */
    const changeArgSchema = () => ({
        type: "object",
        properties: {
            change: {
                type: "string",
                description: "A change id such as add-foo, resolved against the root this server was registered with unless another argument names where to look. A location of the form …/openspec/changes/<name> names the change on its own and needs neither. With none given, the change written to most recently there is shown and the rest are offered beside it.",
            },
            folder: {
                type: "string",
                description: "The folder to resolve a change id against. With none given, the registered default root is used.",
                "x-conversation": "folder",
            },
        },
    });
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
        // The caller's folder wins over the root this server was launched with: a host that knows the conversation
        // knows better than an argument fixed when the process started.
        const folder = typeof args.folder === "string" && args.folder.trim() !== "" ? args.folder : defaultRoot;
        if (name === RENDER_TOOL) {
            const choices = listChanges(folder);
            let nomination = change;
            if (!nomination) {
                const chosen = pick(choices);
                if (!chosen) {
                    return { content: [{ type: "text", text: noChange(folder) }] };
                }
                nomination = chosen.change;
            }
            const others = choices.map((c) => c.id).filter((id) => id !== nomination);
            const resolved = resolveAndSnapshot(nomination, folder);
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
                // result gives the card something to paint before its first poll lands. The others travel with it: a card
                // that has to ask again to offer a choice has already drawn the wrong thing once.
                structuredContent: { ...s, others },
            };
        }
        if (name === "progress_snapshot") {
            const choices = listChanges(folder);
            let nomination = change;
            if (!nomination) {
                const chosen = pick(choices);
                if (!chosen) {
                    return { content: [{ type: "text", text: JSON.stringify({ error: noChange(folder) }) }], isError: true };
                }
                nomination = chosen.change;
            }
            const resolved = resolveAndSnapshot(nomination, folder);
            if (!resolved.ok) {
                return { content: [{ type: "text", text: JSON.stringify({ error: resolved.message }) }], isError: true };
            }
            const carried = {
                ...resolved.snapshot,
                others: choices.map((c) => c.id).filter((id) => id !== nomination),
            };
            return {
                content: [{ type: "text", text: JSON.stringify(carried) }],
                structuredContent: carried,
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
