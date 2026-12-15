import { expect, test } from "@playwright/test";
import type { ReactNode } from "react";
import type { TimelineToolCall } from "../../contracts/timeline-types";
import {
  codemodeOutputText,
  codemodeScript,
  codemodeSummary,
} from "../../src/features/conversation/tool-call/codemode-presentation";
import {
  formatToolContent,
  formatToolDuration,
  shellCommand,
  splitTrailingNotice,
  toolNameStatusMeta,
  toolOutputText,
  toolStatusMeta,
} from "../../src/features/conversation/tool-call/describe";
import {
  firstScalarArgument,
  parseMcpToolName,
} from "../../src/features/conversation/tool-call/mcp-presentation";
import {
  nativeToolView,
  openableThread,
  type NativeToolView,
} from "../../src/features/conversation/tool-call/native-tools-presentation";
import {
  readRange,
  splitReadNotice,
} from "../../src/features/conversation/tool-call/read-presentation";
import { resolveToolRow } from "../../src/features/conversation/tool-call/registry";
import {
  grepLines,
  searchCall,
  searchEntries,
} from "../../src/features/conversation/tool-call/search-presentation";

function toolCall(overrides: Partial<TimelineToolCall> = {}): TimelineToolCall {
  return {
    kind: "tool",
    id: "call-1",
    callId: "call-1",
    toolName: "bash",
    status: "running",
    label: "Ran bash",
    createdAt: "2026-12-11T00:00:00.000Z",
    ...overrides,
  };
}

/** The text a row actually shows, without rendering it through a DOM. */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join("");
  }
  const element = node as { props?: { children?: ReactNode } };
  return textOf(element.props?.children);
}

test("formats durations and status the way a row shows them", () => {
  expect(formatToolDuration(0)).toBe("0ms");
  expect(formatToolDuration(1_400)).toBe("1.4s");
  expect(formatToolDuration(63_000)).toBe("1m 3s");
  expect(formatToolDuration(Number.NaN)).toBe("");
  expect(toolStatusMeta("running")).toBe("running");
  expect(toolStatusMeta("success", 840)).toBe("done · 840ms");
  expect(toolNameStatusMeta("ticket_read", "error")).toBe("ticket_read · failed");
});

test("reads a tool result's text and the text Copy falls back to", () => {
  expect(toolOutputText("plain")).toBe("plain");
  expect(toolOutputText("")).toBeUndefined();
  expect(
    toolOutputText({
      content: [
        { type: "text", text: "first" },
        { type: "image", src: "pi-gui-image://image/x" },
        { type: "text", text: "second" },
      ],
    }),
  ).toBe("first\nsecond");
  expect(toolOutputText({ content: [] })).toBeUndefined();
  expect(formatToolContent({ alpha: 1 }, { content: [{ type: "text", text: "ok" }] })).toContain(
    '"alpha": 1',
  );
  expect(formatToolContent(undefined, "plain")).toBe("plain");
});

test("draws a shell call as its command, with its streamed tail and wall time", () => {
  expect(shellCommand({ command: "ls -la", timeout: 30 })).toEqual({
    command: "ls -la",
    timeoutSeconds: 30,
  });
  expect(shellCommand("pwd")).toEqual({ command: "pwd" });
  expect(shellCommand(undefined)).toEqual({ command: "" });

  const streaming = resolveToolRow({
    item: toolCall({
      input: { command: "printf 'a\nb'", timeout: 60 },
      streamingText: "partial\n",
    }),
  });
  expect(streaming.kind).toBe("shell");
  expect(textOf(streaming.summary)).toBe("printf 'a b'");
  expect(streaming.title).toBe("printf 'a\nb'");
  expect(streaming.meta).toBe("running");
  const streamingBody = textOf(streaming.body?.() ?? null);
  expect(streamingBody).toContain("timeout 60s");
  expect(streamingBody).toContain("partial");

  const finished = resolveToolRow({
    item: toolCall({
      status: "success",
      durationMs: 1_400,
      input: { command: "pwd" },
      output: { content: [{ type: "text", text: "/tmp" }] },
    }),
  });
  expect(finished.meta).toBe("done · 1.4s");
  expect(textOf(finished.body?.() ?? null)).toContain("/tmp");
});

test("draws a read call as its file, range and text", () => {
  expect(readRange({ offset: 5, limit: 10 })).toEqual({ from: 5, to: 14 });
  expect(readRange({ limit: 10 })).toEqual({ from: 1, to: 10 });
  expect(readRange({ offset: 5 })).toEqual({ from: 5 });
  expect(readRange({})).toBeUndefined();
  expect(splitReadNotice("body\n\n[Unrelated bracket]")).toEqual({
    text: "body\n\n[Unrelated bracket]",
  });
  expect(
    splitReadNotice("body\n\n[Showing lines 1-50 of 200 (50KB limit). Use offset=51 to continue.]"),
  ).toEqual({
    text: "body",
    notice: "Showing lines 1-50 of 200 (50KB limit). Use offset=51 to continue.",
  });

  const row = resolveToolRow({
    item: toolCall({
      toolName: "read",
      status: "success",
      durationMs: 12,
      input: { path: "src/features/app.ts", offset: 10, limit: 20 },
      output: {
        content: [
          {
            type: "text",
            text: "line ten\nline eleven\n\n[Showing lines 10-29 of 200. Use offset=30 to continue.]",
          },
        ],
      },
    }),
  });
  expect(row.kind).toBe("read");
  expect(textOf(row.summary)).toBe("src/features/app.ts:10-29");
  expect(row.title).toBe("src/features/app.ts:10-29");
  expect(row.meta).toBe("read · done · 12ms");
  // The file text is a prop of the highlighter; the notice is the row's own footer.
  expect(textOf(row.body?.() ?? null)).toContain(
    "Showing lines 10-29 of 200. Use offset=30 to continue.",
  );

  const image = resolveToolRow({
    item: toolCall({
      toolName: "read",
      status: "success",
      input: { path: "screenshot.png" },
      output: { content: [{ type: "text", text: "Read image file [image/png]" }] },
    }),
  });
  expect(image.kind).toBe("read");
  expect(textOf(image.summary)).toBe("screenshot.png");
  expect(image.body).toBeDefined();
});

test("draws a write call as a diff only when the output holds one", () => {
  const diff = "--- a/notes.md\n+++ b/notes.md\n@@ -1 +1,2 @@\n one\n+two\n";
  const written = resolveToolRow({
    item: toolCall({
      toolName: "edit",
      status: "success",
      input: { path: "docs/notes.md" },
      output: { content: [{ type: "text", text: "Updated notes" }], details: { diff } },
    }),
  });
  expect(written.kind).toBe("file-change");
  expect(written.filePath).toBe("docs/notes.md");
  expect(textOf(written.summary)).toContain("Edited docs/notes.md");
  expect(textOf(written.summary)).toContain("+1");
  expect(textOf(written.body?.() ?? null)).toContain("docs/notes.md");

  const noDiff = resolveToolRow({
    item: toolCall({
      toolName: "write",
      status: "error",
      input: { path: "docs/notes.md" },
      output: { content: [{ type: "text", text: "Permission denied" }] },
    }),
  });
  expect(noDiff.kind).toBe("generic");
  // A failed write still offers the file in Changes.
  expect(noDiff.filePath).toBe("docs/notes.md");
});

test("draws an extension tool with the label it registered", () => {
  const row = resolveToolRow({
    extensionLabel: "Run tests",
    item: toolCall({
      toolName: "run_tests",
      status: "success",
      label: "Ran run_tests",
      input: { suite: "unit" },
      output: { content: [{ type: "text", text: "12 passed" }] },
    }),
  });
  expect(row.kind).toBe("generic");
  expect(textOf(row.summary)).toBe("Run tests: unit");
  expect(row.meta).toBe("run_tests · done");
  expect(textOf(row.body?.() ?? null)).toContain("12 passed");

  // A shell-shaped name is not a shell tool, and an escaped shell name is still generic.
  const notShell = resolveToolRow({
    item: toolCall({ toolName: "run_scripts", status: "success", output: "done" }),
  });
  expect(notShell.kind).toBe("generic");
});

test("draws an MCP call with its server, arguments and result", () => {
  expect(parseMcpToolName("mcp__linear__get_issue")).toEqual({
    server: "linear",
    tool: "get_issue",
  });
  // A server or tool name may itself contain `__`; the split is a best guess.
  expect(parseMcpToolName("mcp__my_server__a__b")).toEqual({ server: "my_server", tool: "a__b" });
  expect(parseMcpToolName("list_mcp_resources")).toBeUndefined();
  expect(firstScalarArgument({ id: "ENG-123", all: true })).toBe("ENG-123");

  const row = resolveToolRow({
    item: toolCall({
      toolName: "mcp__my_server__get_issue",
      status: "success",
      durationMs: 1_400,
      input: { id: "ENG-123", includeComments: true },
      output: { content: [{ type: "text", text: "Issue body" }] },
    }),
  });
  expect(row.kind).toBe("mcp");
  expect(textOf(row.summary)).toBe("my_server · get_issue ENG-123");
  expect(row.meta).toBe("done · 1.4s");
  const body = textOf(row.body?.() ?? null);
  expect(body).toContain("id");
  expect(body).toContain("ENG-123");
  expect(body).toContain("includeComments");
  expect(body).toContain("Issue body");
  // The raw name stays visible: the server/tool split is a guess.
  expect(body).toContain("mcp__my_server__get_issue");

  const named = resolveToolRow({
    item: toolCall({
      toolName: "mcp__my_server__get_issue",
      mcpServerName: "my-server",
      status: "success",
      input: { id: "ENG-123" },
      output: { content: [{ type: "text", text: "Issue body" }] },
    }),
  });
  expect(textOf(named.summary)).toBe("my-server · get_issue ENG-123");

  const resource = resolveToolRow({
    item: toolCall({
      toolName: "list_mcp_resources",
      status: "success",
      output: { content: [{ type: "text", text: "docs" }] },
    }),
  });
  expect(resource.kind).toBe("mcp");
  expect(textOf(resource.summary)).toBe("List resources");
});

test("draws a code mode call with its script, nested calls and output", () => {
  const script = [
    "// @options: { models: true }",
    'const issue = await tools.mcp__linear__get_issue({ id: "ENG-1" });',
    "return issue;",
  ].join("\n");
  expect(codemodeSummary(script)).toBe(
    'const issue = await tools.mcp__linear__get_issue({ id: "ENG-1" }); return issue;',
  );
  expect(codemodeScript({ code: "x" })).toBe("x");
  expect(codemodeOutputText({ content: [{ type: "text", text: "plain" }] })).toBe("plain");

  const row = resolveToolRow({
    item: toolCall({
      toolName: "codemode",
      status: "success",
      durationMs: 2_400,
      input: { code: script },
      output: {
        content: [
          { type: "text", text: "Script completed\nWall time 2.4 seconds\nOutput:\nFound ENG-1" },
        ],
        details: {
          calls: [
            {
              id: "c1",
              name: "mcp__linear__get_issue",
              args: '{"id":"ENG-1"}',
              status: "ok",
              durationMs: 800,
            },
            {
              id: "c2",
              name: "models.classify",
              args: "…",
              status: "error",
              error: "rate limited",
            },
            // A malformed entry from an older session file is skipped, not drawn.
            { id: "c3" },
          ],
        },
      },
    }),
  });
  expect(row.kind).toBe("codemode");
  expect(textOf(row.summary)).toContain("tools.mcp__linear__get_issue");
  expect(textOf(row.summary)).not.toContain("@options");
  expect(row.meta).toBe("done · 2.4s");
  const body = textOf(row.body?.() ?? null);
  expect(body).toContain("Tool calls");
  expect(body).toContain("800ms");
  expect(body).toContain("rate limited");
  expect(body).toContain("Found ENG-1");
  // Pi's repeated header is not part of the script's output.
  expect(body).not.toContain("Script completed");
});

test("draws an extension's own row from its details payload", () => {
  const row = resolveToolRow({
    extensionLabel: "Check-in",
    item: toolCall({
      toolName: "checkin",
      status: "success",
      input: { action: "add", prompt: "check the build" },
      output: {
        content: [{ type: "text", text: "Check-in c1 scheduled." }],
        details: {
          action: "add",
          "pi-gui.row": {
            summary: "every 30m · check the build",
            sections: [
              { title: "Scheduled", rows: [{ label: "c1", value: "every 30m · 0/3 runs" }] },
            ],
          },
        },
      },
    }),
  });
  expect(row.kind).toBe("extension");
  expect(textOf(row.summary)).toBe("every 30m · check the build");
  expect(textOf(row.body?.() ?? null)).toContain("every 30m · 0/3 runs");

  // An app presentation owns its tool even when the result carries a payload.
  const read = resolveToolRow({
    item: toolCall({
      toolName: "read",
      status: "success",
      input: { path: "a.ts" },
      output: {
        content: [{ type: "text", text: "contents" }],
        details: { "pi-gui.row": { summary: "ignored" } },
      },
    }),
  });
  expect(read.kind).toBe("read");

  // A payload with nothing to show is ignored, leaving the generic row's result text.
  const invalid = resolveToolRow({
    item: toolCall({
      toolName: "custom",
      status: "success",
      output: {
        content: [{ type: "text", text: "kept" }],
        details: { "pi-gui.row": { sections: [] } },
      },
    }),
  });
  expect(invalid.kind).toBe("generic");
  expect(textOf(invalid.body?.() ?? null)).toContain("kept");

  // A section with no rows is not drawn, the same rule the app's own rows follow.
  const emptySection = resolveToolRow({
    item: toolCall({
      toolName: "custom",
      status: "success",
      output: {
        details: {
          "pi-gui.row": {
            summary: "Ran something",
            sections: [{ title: "Empty", rows: [] }],
            code: { text: "let x = 1;" },
          },
        },
      },
    }),
  });
  expect(emptySection.kind).toBe("extension");
  const emptySectionBody = textOf(emptySection.body?.() ?? null);
  expect(emptySectionBody).not.toContain("Empty");
  expect(emptySectionBody).toContain("Code");
});

test("draws a search call as its query and what it found", () => {
  expect(searchCall("grep", { pattern: "finishTool", path: "apps/desktop" }, "grep")).toEqual({
    tool: "grep",
    summary: "grep /finishTool/ in apps/desktop",
    title: "grep /finishTool/ in apps/desktop",
  });
  // A glob narrows the search and stays on the invocation line.
  expect(searchCall("grep", { pattern: "x", glob: "*.ts" }, "grep")?.summary).toBe(
    "grep /x/ in . (*.ts)",
  );
  expect(searchCall("find", { pattern: "*.spec.ts", path: "apps/desktop" }, "find")?.summary).toBe(
    "find *.spec.ts in apps/desktop",
  );
  expect(searchCall("ls", { path: "." }, "ls")?.summary).toBe("ls .");
  expect(searchCall("ls", { path: "apps/desktop/src/features" }, "ls")?.summary).toBe(
    "ls desktop/src/features",
  );
  // Without the argument that names the call, the label Pi recorded is the row's line.
  expect(searchCall("grep", {}, "grep")?.summary).toBe("grep");
  expect(searchCall("bash", {}, "bash")).toBeUndefined();

  // Pi writes matches as `path:line: text` and context as `path-line- text`.
  const lines = grepLines(
    "src/a.ts:12: export function finishTool() {\nsrc/a.ts-13-   return;\nsrc/b.ts:4: finishTool();",
  );
  expect(lines).toEqual([
    { path: "src/a.ts", line: 12, text: "export function finishTool() {", context: false },
    { path: "src/a.ts", line: 13, text: "  return;", context: true },
    { path: "src/b.ts", line: 4, text: "finishTool();", context: false },
  ]);
  expect(searchEntries("(empty directory)")).toEqual([]);
  expect(searchEntries("src/\npackage.json\n")).toEqual(["src/", "package.json"]);
  // Only Pi's notice is split off; a result that ends in brackets keeps its text.
  expect(splitTrailingNotice("body\n\n[Unrelated]", /limit reached/i)).toEqual({
    text: "body\n\n[Unrelated]",
  });

  const grep = resolveToolRow({
    item: toolCall({
      toolName: "grep",
      status: "success",
      durationMs: 42,
      input: { pattern: "finishTool", path: "apps/desktop" },
      output: {
        content: [
          {
            type: "text",
            text: [
              "src/a.ts:12: export function finishTool() {",
              "src/a.ts-13-   return;",
              "src/b.ts:4: finishTool();",
              "",
              "[100 matches limit reached. Use limit=200 for more]",
            ].join("\n"),
          },
        ],
      },
    }),
  });
  expect(grep.kind).toBe("search");
  expect(textOf(grep.summary)).toBe("grep /finishTool/ in apps/desktop");
  expect(grep.meta).toBe("2 matches · done · 42ms");
  const grepBody = textOf(grep.body?.() ?? null);
  expect(grepBody).toContain("src/a.ts");
  expect(grepBody).toContain("export function finishTool() {");
  expect(grepBody).toContain("  return;");
  expect(grepBody).toContain("src/b.ts");
  expect(grepBody).toContain("100 matches limit reached. Use limit=200 for more");

  const find = resolveToolRow({
    item: toolCall({
      toolName: "find",
      status: "success",
      input: { pattern: "*.spec.ts", path: "apps/desktop" },
      output: {
        content: [
          { type: "text", text: "unit/a.spec.ts\ncore/b.spec.ts\n\n[100 results limit reached]" },
        ],
      },
    }),
  });
  expect(find.kind).toBe("search");
  expect(textOf(find.summary)).toBe("find *.spec.ts in apps/desktop");
  expect(find.meta).toBe("2 files · done");
  expect(textOf(find.body?.() ?? null)).toContain("unit/a.spec.ts");
  expect(textOf(find.body?.() ?? null)).toContain("100 results limit reached");

  const ls = resolveToolRow({
    item: toolCall({
      toolName: "ls",
      status: "success",
      input: { path: "." },
      output: { content: [{ type: "text", text: "src/\npackage.json" }] },
    }),
  });
  expect(ls.kind).toBe("search");
  expect(ls.meta).toBe("2 entries · done");
  expect(textOf(ls.body?.() ?? null)).toContain("package.json");

  // Pi's empty-result sentences are the whole body, and the row counts nothing found.
  const empty = resolveToolRow({
    item: toolCall({
      toolName: "grep",
      status: "success",
      input: { pattern: "zzz" },
      output: { content: [{ type: "text", text: "No matches found" }] },
    }),
  });
  expect(empty.meta).toBe("no matches · done");
  expect(textOf(empty.body?.() ?? null)).toContain("No matches found");

  // Nothing has arrived yet, so there is nothing to expand.
  const running = resolveToolRow({
    item: toolCall({ toolName: "grep", status: "running", input: { pattern: "x" } }),
  });
  expect(running.meta).toBe("running");
  expect(running.body).toBeUndefined();

  // An extension's tool of the same name keeps its own label and generic row.
  const extensionLs = resolveToolRow({
    extensionLabel: "My listing",
    item: toolCall({ toolName: "ls", status: "success" }),
  });
  expect(extensionLs.kind).toBe("generic");
});

test("draws pi-gui's native tools from their structured details", () => {
  // Each tool is one row of the same table; the summaries are what a reader sees first.
  const summaries: Record<string, NativeToolView | undefined> = {
    create_child_thread: nativeToolView("create_child_thread", {
      details: {
        prompt: "Fix the parser",
        title: "Parser fix",
        childSessionId: "session-1",
        deliveryStatus: "running",
      },
    }),
    list_threads: nativeToolView("list_threads", {
      details: {
        threads: [{ title: "Parser fix", status: "running", project: "proj" }],
        omittedThreadCount: 2,
      },
    }),
    read_thread: nativeToolView("read_thread", {
      details: {
        threadId: "t1",
        title: "Parser fix",
        status: "running",
        goal: "Make the parser pass",
        messages: [{ role: "child", text: "Fixed." }],
      },
    }),
    send_message_to_thread: nativeToolView("send_message_to_thread", {
      details: {
        threadId: "t1",
        title: "Parser fix",
        message: "Please rebase.",
        status: "queued",
      },
    }),
    archive_child_threads: nativeToolView("archive_child_threads", {
      details: { archived: ["a", "b"], skipped: [{ threadId: "c", reason: "still running" }] },
    }),
    create_scheduled_task: nativeToolView("create_scheduled_task", {
      details: { title: "Morning check", taskId: "t1" },
    }),
    list_scheduled_tasks: nativeToolView("list_scheduled_tasks", {
      details: {
        tasks: [{ id: "t1", title: "Morning check", status: "active", target: "new thread" }],
      },
    }),
    update_scheduled_task: nativeToolView("update_scheduled_task", {
      details: { taskId: "t1", status: "paused" },
    }),
  };
  expect(
    Object.fromEntries(Object.entries(summaries).map(([name, view]) => [name, view?.summary])),
  ).toEqual({
    create_child_thread: "Started child thread: Parser fix",
    list_threads: "Listed 1 thread",
    read_thread: "Read thread: Parser fix",
    send_message_to_thread: "Sent message to thread: Parser fix",
    archive_child_threads: "Archived 2 child threads · 1 skipped",
    create_scheduled_task: "Scheduled Morning check",
    list_scheduled_tasks: "Listed 1 scheduled task",
    update_scheduled_task: "Updated scheduled task t1",
  });

  // One tool's rows are checked in full; the others share the same rendering path.
  expect(summaries.list_threads?.sections[0]?.rows).toEqual([
    { label: "Parser fix", value: "proj · running" },
  ]);
  expect(summaries.archive_child_threads?.sections[1]?.rows).toEqual([
    { label: "c", value: "still running", tone: "error" },
  ]);

  // Details this row does not recognize fall back to the generic row, which keeps the text.
  expect(
    nativeToolView("read_thread", { content: [{ type: "text", text: "plain" }] }),
  ).toBeUndefined();
  const fallback = resolveToolRow({
    item: toolCall({
      toolName: "read_thread",
      status: "success",
      output: { content: [{ type: "text", text: "plain" }] },
    }),
  });
  expect(fallback.kind).toBe("generic");

  const rendered = resolveToolRow({
    item: toolCall({
      toolName: "create_child_thread",
      status: "success",
      durationMs: 900,
      input: { prompt: "Fix the parser" },
      output: { content: [], details: { prompt: "Fix the parser", title: "Parser fix" } },
    }),
  });
  expect(rendered.kind).toBe("orchestration");
  expect(rendered.meta).toBe("done · 900ms");
  expect(textOf(rendered.body?.() ?? null)).toContain("Fix the parser");

  // A result that names one thread offers to open it. A listing names a thread per row, and a
  // failure has no target, so neither offers the action.
  expect(
    openableThread("create_child_thread", {
      details: { childWorkspaceId: "workspace", childSessionId: "child" },
    }),
  ).toEqual({ workspaceId: "workspace", sessionId: "child" });
  expect(openableThread("read_thread", { details: { workspaceId: "w", sessionId: "s" } })).toEqual({
    workspaceId: "w",
    sessionId: "s",
  });
  expect(
    openableThread("send_message_to_thread", { details: { workspaceId: "w", sessionId: "s" } }),
  ).toEqual({ workspaceId: "w", sessionId: "s" });
  expect(
    openableThread("list_threads", { details: { workspaceId: "w", sessionId: "s" } }),
  ).toBeUndefined();
  expect(openableThread("read_thread", { details: { threadId: "t" } })).toBeUndefined();

  const threadRow = resolveToolRow({
    item: toolCall({
      toolName: "read_thread",
      status: "success",
      input: { threadId: "t" },
      output: {
        content: [{ type: "text", text: "Thread transcript" }],
        details: { threadId: "t", workspaceId: "w", sessionId: "s", messages: [] },
      },
    }),
  });
  expect(threadRow.thread).toEqual({ workspaceId: "w", sessionId: "s" });
});
