import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { SessionDriverEvent, SessionRef } from "@pi-gui/session-driver";
import {
  createNamedThread,
  emitTestSessionEvent,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

async function selectedSessionRef(window: Page): Promise<SessionRef> {
  const state = await getDesktopState(window);
  if (!state.selectedWorkspaceId || !state.selectedSessionId) {
    throw new Error("Expected a selected session");
  }
  return { workspaceId: state.selectedWorkspaceId, sessionId: state.selectedSessionId };
}

/**
 * Deterministic rows for every presentation kind, driven through the same transcript events
 * a real run produces. A shell row streams its tail while running, then shows Pi's measured
 * wall time; the fallback splits arguments from the result; a write with a diff stays a diff.
 */
test("draws every tool row kind from transcript events", async () => {
  test.setTimeout(90_000);
  const proofDir = process.env.PI_APP_TOOL_ROW_PROOF_DIR?.trim();
  if (proofDir) {
    await mkdir(proofDir, { recursive: true });
  }
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("tool-call-presentation");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Tool call presentation");
    const sessionRef = await selectedSessionRef(window);
    const timestamp = new Date().toISOString();

    const emit = (event: SessionDriverEvent) => emitTestSessionEvent(harness, event);
    const shoot = async (name: string) => {
      if (proofDir) {
        await window.screenshot({ path: join(proofDir, name) });
      }
    };

    // ── A shell call: command line while running, streamed tail, then the result ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "bash",
      callId: "bash-1",
      input: { command: "printf hello", timeout: 60 },
    });
    const bashRow = window.locator('.timeline-tool[data-tool-kind="shell"]');
    await expect(bashRow).toHaveCount(1);
    await expect(bashRow.locator(".timeline-tool__label")).toHaveText("printf hello");
    await expect(bashRow.locator(".timeline-tool__meta-inline")).toContainText("running");

    await emit({
      type: "toolUpdated",
      sessionRef,
      timestamp,
      callId: "bash-1",
      text: "partial line\n",
    });
    const bashHeader = bashRow.locator(".timeline-tool__header");
    await bashHeader.click();
    const bashOutput = bashRow.locator(".timeline-tool__pre");
    await expect(bashOutput).toHaveAttribute("data-streaming", "true");
    await expect(bashOutput).toContainText("partial line");
    // The timeout is a fact about the call, shown with the full command.
    await expect(bashRow.locator(".timeline-tool__timeout")).toHaveText("timeout 60s");

    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "bash-1",
      success: true,
      durationMs: 1_234,
      output: { content: [{ type: "text", text: "hello\n" }] },
    });
    await expect(bashRow.locator(".timeline-tool__meta-inline")).toContainText("done · 1.2s");
    await expect(bashOutput).toHaveAttribute("data-streaming", "false");
    await expect(bashOutput).toHaveText("hello");
    await shoot("shell-expanded.png");

    // ── A read call: the file and range, its text, and Pi's truncation notice ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "read",
      callId: "read-1",
      input: { path: "src/app.ts", offset: 10, limit: 20 },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "read-1",
      success: true,
      durationMs: 12,
      output: {
        content: [
          {
            type: "text",
            text: `const answer = 42;\n\n[Showing lines 10-29 of 200. Use offset=30 to continue.]`,
          },
        ],
      },
    });
    const readRow = window.locator('.timeline-tool[data-tool-kind="read"]');
    await expect(readRow).toHaveCount(1);
    await expect(readRow.locator(".timeline-tool__label")).toHaveText("src/app.ts:10-29");
    await expect(readRow.locator(".timeline-tool__meta-inline")).toContainText(
      "read · done · 12ms",
    );
    await readRow.locator(".timeline-tool__header").click();
    await expect(readRow.locator(".timeline-tool__pre")).toContainText("const answer = 42;");
    await expect(readRow.locator(".timeline-tool__footer")).toHaveText(
      "Showing lines 10-29 of 200. Use offset=30 to continue.",
    );
    await shoot("read-expanded.png");

    // ── A grep call: the query, each file's matches, and Pi's match-limit notice ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "grep",
      callId: "grep-1",
      input: { pattern: "finishTool", path: "apps/desktop/src" },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "grep-1",
      success: true,
      durationMs: 310,
      output: {
        content: [
          {
            type: "text",
            text: [
              "features/tool.ts:12: export function finishTool() {",
              "features/tool.ts-13-   return rows;",
              "features/tool.ts-15- }",
              "features/other.ts:40: finishTool();",
              "",
              "[100 matches limit reached. Use limit=200 for more]",
            ].join("\n"),
          },
        ],
      },
    });
    const grepRow = window.locator('.timeline-tool[data-tool-kind="search"]').first();
    await expect(grepRow.locator(".timeline-tool__label")).toHaveText(
      "grep /finishTool/ in apps/desktop/src",
    );
    await expect(grepRow.locator(".timeline-tool__meta-inline")).toContainText(
      "2 matches · done · 310ms",
    );
    await grepRow.locator(".timeline-tool__header").click();
    await expect(grepRow.locator(".timeline-tool__match-path").first()).toHaveText(
      "features/tool.ts",
    );
    await expect(grepRow.locator(".timeline-tool__match-line").first()).toHaveText("12");
    await expect(grepRow.locator(".timeline-tool__match--context").first()).toContainText(
      "return rows;",
    );
    await expect(grepRow.locator(".timeline-tool__footer")).toHaveText(
      "100 matches limit reached. Use limit=200 for more",
    );
    await shoot("grep-expanded.png");

    // ── A find call: the glob, then one path per line ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "find",
      callId: "find-1",
      input: { pattern: "*.spec.ts", path: "apps/desktop/tests" },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "find-1",
      success: true,
      durationMs: 84,
      output: {
        content: [{ type: "text", text: "unit/a.spec.ts\ncore/b.spec.ts" }],
      },
    });
    const findRow = window.locator('.timeline-tool[data-tool-kind="search"]').nth(1);
    await expect(findRow.locator(".timeline-tool__label")).toHaveText(
      "find *.spec.ts in apps/desktop/tests",
    );
    await expect(findRow.locator(".timeline-tool__meta-inline")).toContainText(
      "2 files · done · 84ms",
    );
    await findRow.locator(".timeline-tool__header").click();
    await expect(findRow.locator(".timeline-tool__entry")).toHaveText([
      "unit/a.spec.ts",
      "core/b.spec.ts",
    ]);
    await shoot("find-expanded.png");

    // ── An ls call: the directory, then its entries, with folders marked ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "ls",
      callId: "ls-1",
      input: { path: "." },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "ls-1",
      success: true,
      durationMs: 5,
      output: { content: [{ type: "text", text: "src/\npackage.json" }] },
    });
    const lsRow = window.locator('.timeline-tool[data-tool-kind="search"]').nth(2);
    await expect(lsRow.locator(".timeline-tool__label")).toHaveText("ls .");
    await expect(lsRow.locator(".timeline-tool__meta-inline")).toContainText(
      "2 entries · done · 5ms",
    );
    await lsRow.locator(".timeline-tool__header").click();
    await expect(lsRow.locator(".timeline-tool__entry--dir")).toHaveText("src/");
    await expect(lsRow.locator(".timeline-tool__entry").nth(1)).toHaveText("package.json");
    await lsRow.scrollIntoViewIfNeeded();
    await shoot("ls-expanded.png");

    // ── A tool with no presentation: arguments, result, and Pi's details ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "invent_tool",
      callId: "generic-1",
      input: { alpha: 1 },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "generic-1",
      success: true,
      durationMs: 840,
      output: {
        content: [{ type: "text", text: "generic result" }],
        details: { count: 2 },
      },
    });
    const genericRow = window.locator('.timeline-tool[data-tool-kind="generic"]');
    await expect(genericRow).toHaveCount(1);
    await expect(genericRow.locator(".timeline-tool__meta-inline")).toContainText(
      "invent_tool · done · 840ms",
    );
    await genericRow.locator(".timeline-tool__header").click();
    await expect(genericRow.locator(".timeline-tool__section-title").first()).toHaveText(
      "Arguments",
    );
    await expect(genericRow.locator(".timeline-tool__pre").first()).toContainText('"alpha": 1');
    await expect(genericRow.locator(".timeline-tool__pre").nth(1)).toHaveText("generic result");
    await expect(genericRow.locator(".timeline-tool__details summary")).toHaveText("Details");
    await expect(genericRow.locator(".timeline-tool__pre").nth(2)).toContainText('"count": 2');
    await shoot("fallback-expanded.png");

    // ── A code mode call: the script and the tools it called ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "codemode",
      callId: "codemode-1",
      input: {
        code: 'const value = await tools.read({ path: "README.md" });\nreturn value;',
      },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "codemode-1",
      success: true,
      durationMs: 2_400,
      output: {
        content: [
          {
            type: "text",
            text: "Script completed\nWall time 2.4 seconds\nOutput:\nREADME contents",
          },
        ],
        details: {
          calls: [
            { id: "c1", name: "read", args: '{"path":"README.md"}', status: "ok", durationMs: 800 },
          ],
        },
      },
    });
    const codemodeRow = window.locator('.timeline-tool[data-tool-kind="codemode"]');
    await expect(codemodeRow).toHaveCount(1);
    await expect(codemodeRow.locator(".timeline-tool__label")).toContainText("tools.read");
    await expect(codemodeRow.locator(".timeline-tool__meta-inline")).toContainText("done · 2.4s");
    await codemodeRow.locator(".timeline-tool__header").click();
    await expect(codemodeRow.locator(".timeline-tool__call-name")).toHaveText("read");
    await expect(codemodeRow.locator(".timeline-tool__call-time")).toHaveText("800ms");
    await expect(codemodeRow.locator(".timeline-tool__pre").last()).toHaveText("README contents");
    await shoot("codemode-expanded.png");

    // ── An MCP server's tool: server, tool, arguments, result and raw name ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "mcp__fixture__write_marker",
      callId: "mcp-1",
      input: { text: "LIVE_MCP_MARKER" },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "mcp-1",
      success: true,
      durationMs: 7,
      output: { content: [{ type: "text", text: "Marker written." }] },
    });
    const mcpRow = window.locator('.timeline-tool[data-tool-kind="mcp"]');
    await expect(mcpRow).toHaveCount(1);
    await expect(mcpRow.locator(".timeline-tool__label")).toHaveText(
      "fixture · write_marker LIVE_MCP_MARKER",
    );
    await expect(mcpRow.locator(".timeline-tool__meta-inline")).toContainText("done · 7ms");
    await mcpRow.locator(".timeline-tool__header").click();
    await expect(mcpRow.locator(".timeline-tool__arg-name")).toHaveText("text");
    await expect(mcpRow.locator(".timeline-tool__arg-value")).toHaveText("LIVE_MCP_MARKER");
    await expect(mcpRow.locator(".timeline-tool__footer")).toHaveText("mcp__fixture__write_marker");
    await shoot("mcp-expanded.png");

    // ── A pi-gui scheduled-task tool: its structured details, not the model's sentence ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "list_scheduled_tasks",
      callId: "scheduled-1",
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "scheduled-1",
      success: true,
      output: {
        content: [{ type: "text", text: "1 scheduled task" }],
        details: {
          action: "pi_gui_list_scheduled_tasks",
          tasks: [{ id: "t1", title: "Morning check", status: "active", target: "new thread" }],
        },
      },
    });
    const scheduledRow = window.locator('.timeline-tool[data-tool-kind="scheduled"]');
    await expect(scheduledRow).toHaveCount(1);
    await expect(scheduledRow.locator(".timeline-tool__label")).toHaveText(
      "Listed 1 scheduled task",
    );
    await scheduledRow.locator(".timeline-tool__header").click();
    await expect(scheduledRow.locator(".timeline-tool__arg-name")).toHaveText("Morning check");
    await expect(scheduledRow.locator(".timeline-tool__arg-value")).toHaveText(
      "active · new thread",
    );
    await scheduledRow.scrollIntoViewIfNeeded();
    await shoot("scheduled-expanded.png");

    // ── An extension's payload draws its own tool: sections without app code ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "checkin",
      callId: "extension-1",
      input: { action: "add", prompt: "check the build" },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "extension-1",
      success: true,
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
    });
    const extensionRow = window.locator('.timeline-tool[data-tool-kind="extension"]');
    await expect(extensionRow).toHaveCount(1);
    await expect(extensionRow.locator(".timeline-tool__label")).toContainText(
      "every 30m · check the build",
    );
    await extensionRow.locator(".timeline-tool__header").click();
    await expect(extensionRow.locator(".timeline-tool__arg-name")).toHaveText("c1");
    await expect(extensionRow.locator(".timeline-tool__arg-value")).toHaveText(
      "every 30m · 0/3 runs",
    );
    await extensionRow.scrollIntoViewIfNeeded();
    await shoot("extension-expanded.png");

    // ── A write with a diff keeps the diff row and its line counts ──
    const diff = "--- a/notes.md\n+++ b/notes.md\n@@ -1 +1,2 @@\n one\n+two\n";
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "edit",
      callId: "edit-1",
      input: { path: "docs/notes.md" },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "edit-1",
      success: true,
      output: { content: [{ type: "text", text: "Updated notes" }], details: { diff } },
    });
    const editRow = window.locator('.timeline-tool[data-tool-kind="file-change"]');
    await expect(editRow).toHaveCount(1);
    await expect(editRow.locator(".timeline-tool__label")).toContainText("Edited docs/notes.md");
    await expect(editRow.locator(".timeline-tool__label")).toContainText("+1");
    await editRow.locator(".timeline-tool__header").click();
    await expect(editRow.locator(".diff-inline")).toBeVisible();
    await expect(editRow.locator(".timeline-tool__diff-filename")).toContainText("docs/notes.md");
    await shoot("file-change-expanded.png");

    // ── A thread tool's row opens the thread its result names ──
    // The row is seeded into a second thread, so opening the first one is observable. Its
    // details are a finished projection (`messages` is an array), which the orchestration
    // owner records as-is instead of looking the thread up.
    await createNamedThread(window, "Thread opener");
    const openerRef = await selectedSessionRef(window);
    await emit({
      type: "toolStarted",
      sessionRef: openerRef,
      timestamp,
      toolName: "read_thread",
      callId: "read-thread-1",
      input: { threadId: sessionRef.sessionId },
    });
    await emit({
      type: "toolFinished",
      sessionRef: openerRef,
      timestamp,
      callId: "read-thread-1",
      success: true,
      output: {
        content: [{ type: "text", text: "Thread: Tool call presentation" }],
        details: {
          action: "pi_gui_read_thread",
          threadId: sessionRef.sessionId,
          workspaceId: sessionRef.workspaceId,
          sessionId: sessionRef.sessionId,
          title: "Tool call presentation",
          status: "idle",
          messages: [],
        },
      },
    });
    const threadRow = window.locator('.timeline-tool[data-tool-kind="orchestration"]');
    await expect(threadRow.locator(".timeline-tool__label")).toHaveText(
      "Read thread: Tool call presentation",
    );
    await expect(threadRow.getByTestId("timeline-tool-open-thread")).toBeVisible();
    await threadRow.scrollIntoViewIfNeeded();
    await shoot("thread-open-action.png");
    await threadRow.getByTestId("timeline-tool-open-thread").click();
    await expect
      .poll(async () => (await getDesktopState(window)).selectedSessionId)
      .toBe(sessionRef.sessionId);
    // The first thread's own rows are what the window switched to.
    await expect(
      window.locator('.timeline-tool[data-tool-kind="shell"] .timeline-tool__label'),
    ).toHaveText("printf hello");
  } finally {
    await harness.close();
  }
});

/** Enough lines to overflow any of the body's blocks at the default window height. */
function longLines(prefix: string): string {
  return Array.from({ length: 80 }, (_, index) => `${prefix} ${index + 1}`).join("\n");
}

/** A block that caps its own height and scrolls the text inside it. */
async function expectOwnScroller(block: Locator, maxHeight: string): Promise<void> {
  await expect(block).toHaveCSS("overflow-y", "auto");
  await expect(block).toHaveCSS("max-height", maxHeight);
  await expect
    .poll(() => block.evaluate((element) => element.scrollHeight > element.clientHeight + 1))
    .toBe(true);
}

/**
 * An expanded body scrolls by block, not as a whole. With one cap on the body, a long command or
 * argument dump pushed the result out of the row and the section headings scrolled away with it.
 */
test("bounds each block of an expanded tool body instead of scrolling the body", async () => {
  test.setTimeout(90_000);
  const proofDir = process.env.PI_APP_TOOL_BODY_SCROLL_PROOF_DIR?.trim();
  if (proofDir) {
    await mkdir(proofDir, { recursive: true });
  }
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("tool-body-scroll");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Tool body scroll");
    const sessionRef = await selectedSessionRef(window);
    const timestamp = new Date().toISOString();
    const emit = (event: SessionDriverEvent) => emitTestSessionEvent(harness, event);
    const shoot = async (name: string) => {
      if (proofDir) {
        await window.screenshot({ path: join(proofDir, name) });
      }
    };

    // ── A shell call whose command and output both outgrow their own blocks ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "bash",
      callId: "bash-long",
      input: { command: longLines("run") },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "bash-long",
      success: true,
      durationMs: 40,
      output: { content: [{ type: "text", text: longLines("output line") }] },
    });
    const shellRow = window.locator('.timeline-tool[data-tool-kind="shell"]');
    await shellRow.locator(".timeline-tool__header").click();
    await expectOwnScroller(shellRow.locator(".timeline-tool__scroll--input"), "200px");
    await expectOwnScroller(shellRow.locator(".timeline-tool__pre.timeline-tool__scroll"), "400px");

    // The body keeps no scroller of its own: both blocks cap themselves, so it fits them.
    const body = shellRow.locator(".timeline-tool__body");
    await expect(body).toHaveCSS("overflow-y", "hidden");
    await expect(body).toHaveCSS("max-height", "none");
    await expect
      .poll(() =>
        body.evaluate((element) => ({
          fitsBlocks: element.scrollHeight <= element.clientHeight + 1,
        })),
      )
      .toEqual({ fitsBlocks: true });
    await shellRow.scrollIntoViewIfNeeded();
    await shoot("shell-blocks-scroll.png");

    // ── A fallback call: the arguments block is capped, and its heading stays above it ──
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "invent_tool",
      callId: "generic-long",
      // A string input stays one argument per line; an object would escape its newlines and
      // barely overflow the block.
      input: longLines("argument"),
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "generic-long",
      success: true,
      durationMs: 20,
      output: { content: [{ type: "text", text: longLines("result") }] },
    });
    const genericRow = window.locator('.timeline-tool[data-tool-kind="generic"]');
    await genericRow.locator(".timeline-tool__header").click();
    const argumentBlock = genericRow.locator(".timeline-tool__scroll--input");
    await expectOwnScroller(argumentBlock, "200px");
    await expectOwnScroller(genericRow.locator(".timeline-tool__pre").nth(1), "400px");

    const heading = await argumentBlock.evaluate((block) => {
      const title = block.parentElement?.querySelector<HTMLElement>(
        ".timeline-tool__section-title",
      );
      if (!title) {
        throw new Error("Expected the arguments heading above the block");
      }
      const before = title.getBoundingClientRect().top;
      block.scrollTo({ top: block.scrollHeight });
      return {
        aboveBlock: title.getBoundingClientRect().bottom <= block.getBoundingClientRect().top + 1,
        holdsStill: Math.abs(title.getBoundingClientRect().top - before) <= 1,
        scrolledToEnd: block.scrollTop > 0,
      };
    });
    expect(heading).toEqual({ aboveBlock: true, holdsStill: true, scrolledToEnd: true });

    // ── Each block fades the edge that still hides text, as the transcript does ──
    await expect(argumentBlock).toHaveAttribute("data-scroll-fade", "start");
    await expect(argumentBlock).not.toHaveCSS("mask-image", "none");
    await argumentBlock.evaluate((block) => block.scrollTo({ top: block.scrollHeight / 3 }));
    await expect(argumentBlock).toHaveAttribute("data-scroll-fade", "both");
    await shoot("arguments-scrolled.png");

    // A block that fits its box hides nothing, so it fades nowhere and carries no mask.
    await emit({
      type: "toolStarted",
      sessionRef,
      timestamp,
      toolName: "invent_tool",
      callId: "generic-short",
      input: { alpha: 1 },
    });
    await emit({
      type: "toolFinished",
      sessionRef,
      timestamp,
      callId: "generic-short",
      success: true,
      durationMs: 5,
      output: { content: [{ type: "text", text: "short result" }] },
    });
    const shortRow = window.locator('.timeline-tool[data-tool-kind="generic"]').nth(1);
    await shortRow.locator(".timeline-tool__header").click();
    await expect(shortRow.locator(".timeline-tool__scroll").first()).toHaveAttribute(
      "data-scroll-fade",
      "none",
    );
    await expect(shortRow.locator(".timeline-tool__scroll").first()).toHaveCSS(
      "mask-image",
      "none",
    );
  } finally {
    await harness.close();
  }
});
