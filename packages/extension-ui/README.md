# Desktop extension author helper

The existing Pi extension owns the backend. An optional browser module owns the
view. This package connects them through Chord without scanning or loading a
second extension instance.

```ts
import { registerDesktopView } from "@pi-gui/extension-ui";
import { defineFacet } from "@earendil-works/chord";

export default function extension(pi) {
  registerDesktopView(pi, {
    id: "review",
    title: "Review",
    source: import.meta.url,
    frontend: new URL("./dist/desktop.js", import.meta.url),
    backend: () =>
      defineFacet({
        id: "review-backend",
        setup(env) {
          // Use env.replicatedState and provide your shared service token here.
          // Close over the same Pi extension's commands, tools, and saved state.
        },
      }),
  });
}
```

`registerDesktopView` returns an object with `available` and `dispose()`. Terminal
Pi reports `available === false`. Availability acknowledges discovery; the desktop
validates the loaded extension source and browser assets before activating the
backend. Discovery replays the same declaration, and session shutdown unregisters
it. The helper does not invoke the backend factory.

The browser entry exports `mount(root, host)`, returning a cleanup function or a
promise of one. `DesktopViewContext` is exported from
`@pi-gui/extension-ui/browser`. Its `services` is a Chord `RemoteServiceSource`, so
the frontend can create its own facet host with `serviceSources: [host.services]`.
Use `env.use(Service)` during setup, then subscribe to state in `env.onActivate`.
Bundle the browser's framework and Chord dependencies. Backend facets must create
state with `env.replicatedState`, which uses the host's Chord instance.

`host.actions.openFile({ path, line?, column? })` opens a scoped file target.
`host.actions.prepareTaskDraft({ title, prompt, files? })` prepares a task draft.
`host.actions.openUrl(url)` opens an https link in the browser.
`host.actions.openThread(sessionId)` opens another thread of the same folder or its
pi-gui worktrees, by pi session id; any other thread is refused. It resolves once the
thread is found, and the app's switch to it then closes the view.
None accepts a workspace or window identity. The desktop binds actions
to the initiating connection. The host supplies theme colors and an `AbortSignal`
that reports connection loss; the frontend should stop using old service handles
when that signal aborts.

## Tool rows

The desktop draws a tool call from the model's arguments and pi's saved result. To
replace that generic row, write a description under `TOOL_ROW_DETAILS_KEY` in the
result's `details`. The app validates it and renders it with its own components, so a
payload chooses the wording, never the markup, styles or actions.

```ts
import { TOOL_ROW_DETAILS_KEY, type ToolRowPayload } from "@pi-gui/extension-ui";

// Inside pi.registerTool({ ... }). Its `details` is terminal pi's data; the key is
// one entry in it, so the tool keeps whatever else it stores there.
const row: ToolRowPayload = {
  summary: "every 30m · check the build",
  sections: [{ title: "Scheduled", rows: [{ label: "c1", value: "every 30m · 0/3 runs" }] }],
};

return {
  content: [{ type: "text", text: "Check-in c1 scheduled." }],
  details: { action: "add", [TOOL_ROW_DETAILS_KEY]: row },
};
```

`summary` is the collapsed line (300 characters); each section is a title and rows of
plain-text label/value pairs (8 sections, 32 rows each, 60-character titles,
120-character labels, 300-character values); `code` is one code block with an optional
language (20,000 characters). Pass `sections: []` for a summary-only payload; the type requires the
array, the parser does not. Values are text, not Markdown, and a payload with nothing
to show is ignored.

The app's own presentations win: a payload never replaces the row for `bash`,
`powershell`, `read`, `grep`, `find`, `ls`, a code mode call, an MCP server's tool, a
write or edit whose result carries a diff, or pi-gui's thread and scheduled-task
tools. Anything else without a payload keeps the
generic Arguments/Result row, and terminal pi ignores the key entirely.

`@pi-gui/extension-ui/transport` provides server and client connections over an
ordered JSON message channel. Each connection owns a Chord endpoint; Chord owns
service dispatch and replicated state. The adapter validates complete messages,
uses a separate state codec per subscription, and buffers updates until hydration
is installed. Closing a connection releases subscriptions and rejects waiting
client requests. Accepted backend work continues, and late responses are discarded.
An explicit request cancellation propagates its abort signal to the backend method.
Connection teardown never disposes the shared backend host.

The package build emits `dist/frame-bridge.js`, a self-contained browser module for
the app-owned frame bootstrap. It exports `createChordClientConnection` and
`parseDesktopHostAction`. The desktop supplies and scopes the channel; this package
does not expose Electron, Node, filesystem access, or general IPC to the browser.

Run `pnpm --filter @pi-gui/extension-ui test` for registration, action validation,
transport lifecycle, malformed-message, and separate-browser-bundle checks. The
bundle test executes two distinct browser-target modules in Node to prove the
Chord module boundary; desktop tests separately prove the real iframe/IPC flow.

Desktop development starts `pnpm --filter @pi-gui/extension-ui watch` alongside
the other shared-package watchers. Each TypeScript emit is followed by a browser
bridge rebuild, so edits update both the normal modules and the self-contained
frame entry. The watcher closes both compiler and bundler resources on shutdown.
