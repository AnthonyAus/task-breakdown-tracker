// The widget document served at ui://task-breakdown-tracker/view.html. All styles and scripts are
// inline; no external domains. The document is parameterless — one document, any change — so the
// nominated change arrives from the host as the mounting call's arguments and the view stays live
// by polling its own server over the sandbox-proxy message relay (~5s while visible, paused when
// hidden) plus a manual refresh.

export const WAITING_TEXT = "waiting for the host to name a change…";
export const HINT_AFTER_MS = 20000;

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function renderWidgetHtml(): string {
  const waiting = esc(WAITING_TEXT);
  const hintAfter = HINT_AFTER_MS;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>task progress</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 14px 16px; font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
         background: transparent; color: #e8e8ea; }
  @media (prefers-color-scheme: light) { body { color: #1c1c22; } }
  .head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; border-bottom: 1px solid rgba(128,128,140,.35); padding-bottom: 8px; }
  .name { font-weight: 700; font-size: 14px; }
  .counts { font-variant-numeric: tabular-nums; }
  .stale { opacity: .75; }
  .refresh { margin-left: auto; font: inherit; font-size: 12px; cursor: pointer; border: 1px solid rgba(128,128,140,.5);
             background: transparent; color: inherit; border-radius: 6px; padding: 2px 10px; }
  .group { margin-top: 12px; }
  .ghead { display: flex; align-items: baseline; gap: 8px; width: 100%; font: inherit; font-weight: 600; text-align: left;
           background: transparent; color: inherit; border: 0; padding: 0 2px; cursor: pointer; border-radius: 4px; }
  .ghead:hover { background: rgba(128,128,140,.12); }
  .ghead:focus-visible { outline: 1px solid rgba(76,159,112,.7); }
  .ghead .caret { width: 1em; flex: none; opacity: .7; }
  .ghead .title { flex: 1 1 auto; }
  .group.collapsed .bar { opacity: .55; }
  .bar { height: 6px; border-radius: 3px; background: rgba(128,128,140,.25); overflow: hidden; margin: 4px 0 6px; }
  .fill { height: 100%; border-radius: 3px; background: #4c9f70; transition: width .4s ease; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; gap: 8px; padding: 2px 6px; border-radius: 4px; }
  li .glyph { width: 1em; flex: none; }
  li.done { opacity: .55; }
  li.current { background: rgba(76,159,112,.18); outline: 1px solid rgba(76,159,112,.55); }
  .note { margin-top: 10px; opacity: .8; }
  .error { margin-top: 10px; color: #d06a6a; white-space: pre-wrap; }
</style>
</head>
<body>
<div id="app">${waiting}</div>
<script>
(() => {
  const app = document.getElementById("app");
  let snapshot = null;   // latest good snapshot
  let lastError = null; // last failure text
  let seq = 0;          // tools/call ids
  let change = null;    // the nominated change, spoken by the host when this card mounted
  let folder = null;    // the folder that change was nominated in, so every poll resolves it there
  let others = [];      // the changes beside the one shown, offered so a choice is not only a word to type
  let namedLate = false; // true once we have waited long enough to suspect none is coming
  // A group the person has opened or shut for themselves. A completed group folds away on its own,
  // but the poll redraws every five seconds and must not undo a decision the person made.
  const folded = new Map();
  const HINT = ${JSON.stringify(WAITING_TEXT)};
  const HINT_LATE = ${JSON.stringify("A card opened by hand rather than by a call is told nothing: re-run the display tool and the change arrives with it.")};

  const fmtTime = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour12: false });
  const pct = (d, t) => (t === 0 ? 0 : Math.round((d / t) * 100));

  // --- host handshake (SEP-1865 style, relayed through the sandbox proxy) ---
  const send = (msg) => window.parent.postMessage(msg, "*");
  send({ jsonrpc: "2.0", method: "ui/notifications/initialized" });

  let pending = null;    // {id, resolve} awaiting a reply
  const replies = new Map();
  function callTool(name, args) {
    return new Promise((resolvePromise) => {
      const id = ++seq;
      replies.set(id, resolvePromise);
      send({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    });
  }
  // The change is told once, whether or not anyone is ready to hear it, so the listener goes up
  // before the page has finished building rather than after: a card that started listening late
  // would sit on the waiting line forever.
  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.method === "ui/notifications/tool-input") {
      const said = (msg.params || {}).arguments;
      if (said && typeof said === "object") {
        adoptFolder(said.folder);            // first: a poll that outran the folder would read another repository
        adoptChange(said.change);
        // Told where to look but not what to look for: adoptChange had nothing to adopt, so nothing polled. The
        // folder on its own is enough — the server resolves it to the change written to most recently.
        if (!change) poll(false);
      }
      return;
    }
    // A host that relays the mounting call's result may carry the snapshot itself; it is the same
    // contract as a poll, so it is accepted as one rather than drawn on its own terms.
    if (msg.method === "ui/notifications/tool-result") {
      const carried = ((msg.params || {}).result || {}).structuredContent;
      if (carried && typeof carried === "object") {
        adoptChange(carried.change);
        if (Array.isArray(carried.groups) && typeof carried.done === "number") {
          snapshot = carried; lastError = null; draw();
        }
      }
      return;
    }
    if (msg.id === undefined) return;
    const done = replies.get(msg.id);
    if (!done) return;
    replies.delete(msg.id);
    done(msg);
  });

  function adoptFolder(candidate) {
    if (typeof candidate !== "string" || candidate.trim() === "") return;
    folder = candidate;
  }

  function adoptChange(candidate) {
    if (typeof candidate !== "string" || candidate.trim() === "") return;
    if (change === candidate) return;
    change = candidate;
    poll(false);
  }

  async function fetchSnapshot() {
    const asked = {};
    if (change) asked.change = change;
    if (folder) asked.folder = folder;
    const reply = await callTool("progress_snapshot", asked);
    if (reply.error) throw new Error(reply.error.message || "the call failed");
    const result = reply.result || {};
    let text = "";
    if (Array.isArray(result.content)) text = result.content.map((c) => c.text || "").join("");
    else if (typeof result.text === "string") text = result.text;
    const snap = JSON.parse(text);
    if (snap.error) throw new Error(snap.error);
    // A card told only where to look is told which change is there too: the server picked the one written to most
    // recently, and adopting it keeps every later poll naming the change on screen rather than asking again.
    if (!change && typeof snap.change === "string" && snap.change !== "") change = snap.change;
    if (Array.isArray(snap.others)) others = snap.others.filter((id) => typeof id === "string" && id !== "");
    return snap;
  }

  async function poll(manual) {
    // Nothing nominated and nowhere to look: the waiting line stays up. A folder alone is enough — the server
    // resolves it to the change written to most recently, which is the one worth showing.
    if (!change && !folder) return;
    try {
      const fresh = await fetchSnapshot();
      snapshot = fresh; lastError = null;
      draw();
    } catch (err) {
      lastError = String(err && err.message || err);
      draw();
      if (manual) console.warn("refresh failed", err);
    }
  }

  // Groups are keyed by id when they have one and by title when they do not, so folding one
  // survives a redraw without folding its neighbour.
  function groupKey(g) {
    return (g.id ? g.id + ":" : "") + String(g.title || "");
  }

  function currentTaskId(groups) {
    for (const g of groups) for (const t of g.tasks) if (!t.done) return t.id;
    return null;
  }

  function draw() {
    if (!snapshot) {
      const held = lastError ? escText(lastError) : escText(HINT) + (namedLate ? ' <span class="stale">' + escText(HINT_LATE) + "</span>" : "");
      app.innerHTML = '<div class="error">' + held + "</div>";
      reportSize();
      return;
    }
    const s = snapshot;
    const parts = [];
    parts.push('<div class="head"><span class="name">' + escText(s.change) + "</span>" +
      '<span class="counts' + (s.state === "unparseable" ? " stale" : "") + '">' + s.done + "/" + s.total + " done · updated " + fmtTime(s.asOf) + "</span>" +
      '<button class="refresh" id="manual" title="Fetch a fresh snapshot now">↻ refresh</button></div>');
    if (others.length) {
      parts.push('<div class="note">Also in this folder: ' +
        others.map((id, index) => '<button class="refresh" data-pick="' + index + '">' + escText(id) + "</button>")
          .join(" ") + "</div>");
    }

    if (s.state === "no-tasks-yet") {
      parts.push('<div class="note">No tasks authored yet — this change has no tasks.md content to show.</div>');
    } else if (s.state === "unparseable") {
      parts.push('<div class="note">' + escText(s.note || "tasks.md could not be parsed.") +
        (s.total > 0 ? " Derivable counts so far: " + s.done + "/" + s.total + "." : "") + "</div>");
    } else {
      const cur = currentTaskId(s.groups || []);
      for (const g of s.groups) {
        const key = groupKey(g);
        const done = g.total > 0 && g.done >= g.total;
        const open = folded.has(key) ? folded.get(key) : !done;
        parts.push('<div class="group' + (open ? "" : " collapsed") + '">');
        // The bar stays out when folded: the rollup is the reason to keep a finished group on
        // screen at all, and what the eye wants from work that is behind it.
        parts.push('<button class="ghead" type="button" data-group="' + escAttr(key) + '" aria-expanded="' + (open ? "true" : "false") +
          '" title="' + (open ? "Fold this group away" : "Open this group") + '">' +
          '<span class="caret">' + (open ? "▾" : "▸") + "</span>" +
          '<span class="title">' + (g.id ? escText(g.id) + ". " : "") + escText(g.title) + "</span>" +
          '<span class="counts">' + g.done + "/" + g.total + (done ? " ✓" : "") + "</span></button>");
        parts.push('<div class="bar"><div class="fill" style="width:' + pct(g.done, g.total) + '%"></div></div>');
        if (open) {
          parts.push("<ul>");
          for (const t of g.tasks) {
            const cls = t.done ? "done" : (t.id === cur ? "current" : "");
            parts.push('<li class="' + cls + '"><span class="glyph">' + (t.done ? "✓" : "○") + "</span><span>" +
              "<b>" + escText(t.id) + "</b> " + escText(t.text) + "</span></li>");
          }
          parts.push("</ul>");
        }
        parts.push("</div>");
      }
    }
    if (lastError) parts.push('<div class="error">last refresh failed: ' + escText(lastError) + "</div>");
    app.innerHTML = parts.join("");
    reportSize();
  }

  // One listener for the whole card, attached once: the redraw every five seconds replaces the
  // nodes, and a listener bound to a node dies with it — which is how a control silently stops
  // answering on the next poll.
  app.addEventListener("click", (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;
    if (target.closest("#manual")) { poll(true); return; }
    // Read off the node the click landed on rather than by searching up from it: a group header and a choice are
    // both leaves here, and searching up would let one answer for the other.
    if (typeof target.getAttribute === "function") {
      const index = target.getAttribute("data-pick");
      if (index !== null) { adoptChange(others[Number(index)]); return; }
    }
    const head = target.closest("[data-group]");
    if (!head) return;
    const key = head.getAttribute("data-group");
    const nowOpen = head.getAttribute("aria-expanded") === "true";
    folded.set(key, !nowOpen);
    draw();
  });

  function escAttr(s) {
    return escText(s).replace(/'/g, "&#39;");
  }

  function escText(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function reportSize() {
    requestAnimationFrame(() => {
      const h = Math.min(document.documentElement.scrollHeight + 2, 600);
      if (h > 0) send({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: h } });
    });
  }

  // --- liveness: ~5s while visible, paused when hidden ---
  const INTERVAL_MS = 5000;
  setInterval(() => { if (document.visibilityState === "visible") poll(false); }, INTERVAL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") poll(false);
  });

  // A card that was never told a change says so in plain words rather than spinning quietly.
  setTimeout(() => { namedLate = change === null; if (!snapshot) draw(); }, ${hintAfter});

  poll(false);
})();
</script>
</body>
</html>`;
}
