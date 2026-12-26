// The tasks.md parser: `## N.` groups with `- [ ] N.M` / `- [x] N.M` checkbox items beneath,
// lenient about spacing per openspec conventions. Conservative by design: counts what it can
// parse, says plainly what it cannot.
const GROUP_RE = /^##\s+(\d+)\.\s*(.*)$/;
const HEADING_COMMENT_TITLE_RE = /<!--\s*(.+?)\s*-->/;
const ITEM_RE = /^\s*[-*]\s*\[\s?([ xX])\s?\]\s*(?:\*\*)?(\d+\.\d+)(?:\*\*)?[.)]?\s*(.*)$/;
const COMMENT_RE = /<!--[\s\S]*?-->/g;
function stripComments(line) {
    return line.replace(COMMENT_RE, "").trim();
}
export function parseTasksMarkdown(content) {
    if (content.trim() === "") {
        return { state: "no-tasks-yet", done: 0, total: 0, groups: [] };
    }
    const groups = [];
    let current = null;
    let sawHeading = false;
    for (const rawLine of content.split(/\r?\n/)) {
        const groupMatch = GROUP_RE.exec(rawLine);
        if (groupMatch) {
            sawHeading = true;
            const plainTitle = stripComments(groupMatch[2]);
            // openspec authors group names inside the placeholder comment; use it when the visible title is empty.
            const commentMatch = HEADING_COMMENT_TITLE_RE.exec(groupMatch[2]);
            const commentTitle = commentMatch ? commentMatch[1].trim() : "";
            current = {
                id: groupMatch[1],
                title: plainTitle || commentTitle || `Group ${groupMatch[1]}`,
                done: 0,
                total: 0,
                tasks: [],
            };
            groups.push(current);
            continue;
        }
        const itemMatch = ITEM_RE.exec(rawLine);
        if (!itemMatch)
            continue;
        // Items outside any group land in an implicit group rather than vanishing from the count.
        if (!current) {
            current = { id: "", title: "Tasks", done: 0, total: 0, tasks: [] };
            groups.push(current);
        }
        current.tasks.push({
            id: itemMatch[2],
            text: stripComments(itemMatch[3]),
            done: itemMatch[1].toLowerCase() === "x",
        });
    }
    if (groups.length === 0) {
        return {
            state: "unparseable",
            done: 0,
            total: 0,
            groups: [],
            note: "tasks.md exists but contains nothing that parses as a task: expected `## N.` group headings with `- [ ] N.M` items.",
        };
    }
    for (const g of groups) {
        g.done = g.tasks.filter((t) => t.done).length;
        g.total = g.tasks.length;
    }
    return {
        state: "healthy",
        done: g_sum(groups, "done"),
        total: g_sum(groups, "total"),
        groups,
        ...(sawHeading ? {} : { note: "Parsed checkbox items found under no `## N.` group heading." }),
    };
}
function g_sum(groups, key) {
    return groups.reduce((sum, g) => sum + g[key], 0);
}
