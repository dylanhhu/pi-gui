import { expect, test } from "@playwright/test";
import type { ReactNode } from "react";
import type { TimelineToolCall } from "../../contracts/timeline-types";
import {
  formatToolDuration,
  formatToolContent,
  isFileChangeToolName,
  isShellToolName,
  shellCommand,
  toolNameStatusMeta,
  toolOutputText,
  toolStatusMeta,
} from "../../src/features/conversation/tool-call/describe";
import {
  codemodeCalls,
  codemodeOutputText,
  codemodeScript,
  codemodeSummary,
} from "../../src/features/conversation/tool-call/codemode-presentation";
import {
  firstScalarArgument,
  parseMcpToolName,
} from "../../src/features/conversation/tool-call/mcp-presentation";
import {
  readRange,
  splitReadNotice,
} from "../../src/features/conversation/tool-call/read-presentation";
import { resolveToolRow } from "../../src/features/conversation/tool-call/registry";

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

test("formats a tool duration the way terminal pi does", () => {
  expect(formatToolDuration(0)).toBe("0ms");
  expect(formatToolDuration(840)).toBe("840ms");
  expect(formatToolDuration(1_400)).toBe("1.4s");
  expect(formatToolDuration(59_400)).toBe("59.4s");
  expect(formatToolDuration(63_000)).toBe("1m 3s");
  expect(formatToolDuration(3_600_000)).toBe("1h");
  expect(formatToolDuration(Number.NaN)).toBe("");
  expect(formatToolDuration(-1)).toBe("");
});

test("reads a shell command and its timeout from the tool input", () => {
  expect(shellCommand({ command: "ls -la", timeout: 30 })).toEqual({
    command: "ls -la",
    timeoutSeconds: 30,
  });
  expect(shellCommand({ command: "pwd" })).toEqual({ command: "pwd" });
  expect(shellCommand("pwd")).toEqual({ command: "pwd" });
  expect(shellCommand({ command: "pwd", timeout: 0 })).toEqual({ command: "pwd" });
  expect(shellCommand(undefined)).toEqual({ command: "" });
  expect(shellCommand({ command: 42 })).toEqual({ command: "" });
});

test("extracts a tool result's text and leaves images to the image strip", () => {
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
  expect(toolOutputText({ details: { count: 2 } })).toBeUndefined();
  expect(toolOutputText(undefined)).toBeUndefined();
});

test("matches only pi's own shell and file-change tools by name", () => {
  expect(isShellToolName("bash")).toBe(true);
  expect(isShellToolName("powershell")).toBe(true);
  expect(isShellToolName("run_tests")).toBe(false);
  expect(isFileChangeToolName("edit")).toBe(true);
  expect(isFileChangeToolName("write_file")).toBe(true);
  expect(isFileChangeToolName("read")).toBe(false);
});

test("describes status with the call's wall time", () => {
  expect(toolStatusMeta("running")).toBe("running");
  expect(toolStatusMeta("success", 840)).toBe("done · 840ms");
  expect(toolNameStatusMeta("ticket_read", "success", 1_400)).toBe("ticket_read · done · 1.4s");
  expect(toolNameStatusMeta("ticket_read", "error")).toBe("ticket_read · failed");
});

test("draws a bash call as its command", () => {
  const row = resolveToolRow({
    item: toolCall({ input: { command: "printf 'a\nb'", timeout: 12 } }),
  });
  expect(row.kind).toBe("shell");
  expect(row.title).toBe("printf 'a\nb'");
  expect(textOf(row.summary)).toBe("printf 'a b'");
  expect(row.meta).toBe("running");
  expect(textOf(row.body?.() ?? null)).toContain("printf 'a\nb'");
});

test("shows a running shell call's streamed tail and its duration once finished", () => {
  const streaming = resolveToolRow({
    item: toolCall({ input: { command: "make test" }, streamingText: "compiling\nlinking" }),
  });
  expect(textOf(streaming.body?.() ?? null)).toContain("compiling\nlinking");

  const finished = resolveToolRow({
    item: toolCall({
      status: "success",
      durationMs: 1_400,
      input: { command: "make test" },
      output: { content: [{ type: "text", text: "ok" }] },
    }),
  });
  expect(finished.meta).toBe("done · 1.4s");
  expect(textOf(finished.body?.() ?? null)).toContain("ok");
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
  expect(textOf(row.body?.() ?? null)).toContain("Arguments");
  expect(textOf(row.body?.() ?? null)).toContain("12 passed");
});

test("draws a file change only when its result holds a diff", () => {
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
      status: "success",
      input: { path: "docs/notes.md" },
      output: { content: [{ type: "text", text: "Written" }] },
    }),
  });
  expect(noDiff.kind).toBe("generic");
  // A failed write still offers the file in Changes.
  expect(noDiff.filePath).toBe("docs/notes.md");
});

test("draws a read call as its file and range", () => {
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
  const body = textOf(row.body?.() ?? null);
  // The file text is rendered by the highlighter, which receives it as a prop; the notice
  // and its position in the footer are what this row adds on top of the plain text.
  expect(body).toContain("Showing lines 10-29 of 200. Use offset=30 to continue.");
  expect(body).not.toContain("line ten");
});

test("reads a range and splits Pi's truncation notice from the file text", () => {
  expect(readRange({ path: "a.ts" })).toBeUndefined();
  expect(readRange({ path: "a.ts", offset: 5 })).toEqual({ from: 5 });
  expect(readRange({ path: "a.ts", limit: 10 })).toEqual({ from: 1, to: 10 });
  expect(readRange({ path: "a.ts", offset: 5, limit: 10 })).toEqual({ from: 5, to: 14 });
  expect(readRange("a.ts")).toBeUndefined();

  expect(splitReadNotice("body only")).toEqual({ text: "body only" });
  expect(splitReadNotice("body\n\n[Unrelated bracket]")).toEqual({
    text: "body\n\n[Unrelated bracket]",
  });
  expect(
    splitReadNotice("body\n\n[Showing lines 1-50 of 200 (50KB limit). Use offset=51 to continue.]"),
  ).toEqual({
    text: "body",
    notice: "Showing lines 1-50 of 200 (50KB limit). Use offset=51 to continue.",
  });
});

test("draws a read call that returned an image as its file note", () => {
  const row = resolveToolRow({
    item: toolCall({
      toolName: "read",
      status: "success",
      input: { path: "screenshot.png" },
      output: { content: [{ type: "text", text: "Read image file [image/png]" }] },
    }),
  });
  expect(row.kind).toBe("read");
  expect(textOf(row.summary)).toBe("screenshot.png");
  expect(row.body).toBeDefined();
});

test("parses an MCP tool name into its server and tool halves", () => {
  expect(parseMcpToolName("mcp__linear__get_issue")).toEqual({
    server: "linear",
    tool: "get_issue",
  });
  // A server or tool name may itself contain `__`; the split is a best guess.
  expect(parseMcpToolName("mcp__my_server__a__b")).toEqual({
    server: "my_server",
    tool: "a__b",
  });
  expect(parseMcpToolName("mcp__linear")).toEqual({ tool: "linear" });
  expect(parseMcpToolName("list_mcp_resources")).toBeUndefined();
  expect(parseMcpToolName("read")).toBeUndefined();
  expect(firstScalarArgument({ id: "ENG-123", all: true })).toBe("ENG-123");
  expect(firstScalarArgument({ all: true })).toBe("true");
  expect(firstScalarArgument(undefined)).toBeUndefined();
});

test("draws an MCP tool with its server, tool, arguments and result", () => {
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
  expect(body).toContain("Arguments");
  expect(body).toContain("id");
  expect(body).toContain("ENG-123");
  expect(body).toContain("includeComments");
  expect(body).toContain("true");
  expect(body).toContain("Issue body");
  // The raw name stays visible: the server/tool split is a guess.
  expect(body).toContain("mcp__my_server__get_issue");
});

test("uses the configured MCP server name instead of its sanitized namespace", () => {
  const row = resolveToolRow({
    item: toolCall({
      toolName: "mcp__my_server__get_issue",
      mcpServerName: "my-server",
      status: "success",
      input: { id: "ENG-123" },
      output: { content: [{ type: "text", text: "Issue body" }] },
    }),
  });
  expect(textOf(row.summary)).toBe("my-server · get_issue ENG-123");
});

test("draws an MCP resource tool without a server", () => {
  const row = resolveToolRow({
    item: toolCall({
      toolName: "list_mcp_resources",
      status: "success",
      output: { content: [{ type: "text", text: "docs" }] },
    }),
  });
  expect(row.kind).toBe("mcp");
  expect(textOf(row.summary)).toBe("List resources");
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
  expect(body).toContain("mcp__linear__get_issue");
  expect(body).toContain('{"id":"ENG-1"}');
  expect(body).toContain("800ms");
  expect(body).toContain("rate limited");
  expect(body).toContain("Found ENG-1");
  // Pi's repeated header is not part of the script's output.
  expect(body).not.toContain("Script completed");
  expect(codemodeCalls({ details: { calls: [{ name: "x", status: "weird" }] } })).toEqual([]);
  expect(codemodeCalls(undefined)).toEqual([]);
  expect(codemodeOutputText({ content: [{ type: "text", text: "plain" }] })).toBe("plain");
  expect(codemodeScript({ code: "x" })).toBe("x");
  expect(codemodeScript(undefined)).toBe("");
});

test("copies everything the fallback row shows", () => {
  expect(formatToolContent({ alpha: 1 }, { content: [{ type: "text", text: "ok" }] })).toContain(
    '"alpha": 1',
  );
  expect(formatToolContent(undefined, "plain")).toBe("plain");
});
