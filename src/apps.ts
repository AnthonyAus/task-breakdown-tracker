/**
 * Declaring that this server is an app server, and naming the one document it renders through.
 *
 * The picker reads exactly one thing off a tool listing — `_meta.ui.resourceUri` — and that is
 * what makes a tool visible as a view rather than as text. The extension declaration is how a host
 * is *told* we serve apps; the `ui://` scheme and the profile mime type are how the document says
 * it is an app rather than an ordinary page.
 *
 * The URI carries no parameters. The listing names one fixed document, the arguments dialog is
 * what supplies `change`, and the view takes it from the mounting call — `ui/notifications/tool-input`
 * — before polling `progress_snapshot` with it. One document, any number of changes.
 */

export const APPS_EXTENSION = "io.modelcontextprotocol/ui";

/** The fixed view resource. MCP-app URIs name a document, not a query. */
export const VIEW_URI = "ui://task-breakdown-tracker/view.html";

/** The profile mime type: what marks a served document as an app rather than a page. */
export const VIEW_MIME = "text/html;profile=mcp-app";

/**
 * Empty settings are the whole declaration. The specification gives `mimeTypes` to the **client**,
 * which says which types it can render; a server saying it supports apps has nothing further to
 * add, and inventing a field here would be claiming knowledge we do not have.
 *
 * A host may compute a flag from this and not act on it yet. Declaring it anyway is the difference
 * between working by luck and working by design: a host that begins gating rendering on the
 * declaration would otherwise refuse an app that was serving perfectly well.
 */
export function appsExtensionDeclaration(): Record<string, never> {
  return {};
}

/** The listing metadata that mounts this server's view. */
export function viewMeta(): { ui: { resourceUri: string } } {
  return { ui: { resourceUri: VIEW_URI } };
}
