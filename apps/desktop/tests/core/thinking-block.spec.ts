import { expect, test, type Locator, type Page } from "@playwright/test";
import type { SessionDriverEvent, SessionRef } from "@pi-gui/session-driver";
import {
  createNamedThread,
  emitTestSessionEvent,
  emitTestSessionEvents,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  seedThinkingSessionFixture,
  selectSession,
  waitForSelectedSessionReady,
} from "../helpers/electron-app";

async function selectedSession(window: Page): Promise<{
  readonly sessionRef: SessionRef;
  readonly workspace: {
    readonly workspaceId: string;
    readonly path: string;
    readonly displayName: string;
  };
  readonly title: string;
}> {
  const state = await getDesktopState(window);
  const workspace = state.workspaces.find((entry) => entry.id === state.selectedWorkspaceId);
  const session = workspace?.sessions.find((entry) => entry.id === state.selectedSessionId);
  if (!workspace || !session) {
    throw new Error("Expected a selected session for the thinking-block proof");
  }
  return {
    sessionRef: { workspaceId: workspace.id, sessionId: session.id },
    workspace: {
      workspaceId: workspace.id,
      path: workspace.path,
      displayName: workspace.name,
    },
    title: session.title,
  };
}

function running(
  context: Awaited<ReturnType<typeof selectedSession>>,
  runId: string,
): SessionDriverEvent {
  const timestamp = new Date().toISOString();
  return {
    type: "sessionUpdated",
    sessionRef: context.sessionRef,
    timestamp,
    runId,
    snapshot: {
      ref: context.sessionRef,
      workspace: context.workspace,
      title: context.title,
      status: "running",
      updatedAt: timestamp,
      preview: "Considering the question",
      runningRunId: runId,
    },
  };
}

function thinkingEvents(
  context: Awaited<ReturnType<typeof selectedSession>>,
  runId: string,
  text: string,
  durationMs: number,
): readonly SessionDriverEvent[] {
  const timestamp = new Date().toISOString();
  return [
    { type: "thinkingStarted", sessionRef: context.sessionRef, timestamp, runId },
    { type: "thinkingDelta", sessionRef: context.sessionRef, timestamp, runId, text },
    { type: "thinkingEnded", sessionRef: context.sessionRef, timestamp, runId, durationMs },
  ];
}

/**
 * Every distinct header text the renderer paints over a sampling window, in paint order. The
 * row is live for the whole window, so each entry is one redraw the reader would have seen.
 */
async function sampleThinkingLabel(label: Locator, durationMs: number): Promise<readonly string[]> {
  return label.evaluate(async (element, ms) => {
    const samples: string[] = [];
    const record = (): void => {
      const text = element.textContent?.trim() ?? "";
      if (samples[samples.length - 1] !== text) {
        samples.push(text);
      }
    };
    record();
    const observer = new MutationObserver(record);
    observer.observe(element, { characterData: true, childList: true, subtree: true });
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
    observer.disconnect();
    record();
    return samples;
  }, durationMs);
}

/** More rendered lines than the default three-line preview, so the body must be cut. */
const LONG_REASONING = [
  "The question asks for the number of content files in the workspace.",
  "",
  "First, list the top level of the repository and skip hidden directories, which hold tooling rather than content.",
  "",
  "Then count what remains, grouping by extension so the sum can be checked twice.",
  "",
  "Finally, report the count without listing every path.",
].join("\n");

/** A line that only arrives once the earlier reasoning has scrolled out of the preview. */
const LONG_REASONING_TAIL =
  "\n\nAnd one last line, which arrives while the model is still working.";

interface BodyGeometry {
  readonly scrollTop: number;
  readonly maximum: number;
  readonly maskImage: string;
  readonly bodyTop: number;
  readonly bodyBottom: number;
  readonly firstTop: number | null;
  readonly firstBottom: number | null;
  readonly lastTop: number | null;
  readonly lastBottom: number | null;
}

/** Where a thinking body sits, and where its first and last paragraph sit inside it. */
function bodyGeometry(body: Locator): Promise<BodyGeometry> {
  return body.evaluate((element) => {
    const boxes = Array.from(element.querySelectorAll(".message__content > p")).map((paragraph) =>
      paragraph.getBoundingClientRect(),
    );
    const first = boxes[0];
    const last = boxes[boxes.length - 1];
    const box = element.getBoundingClientRect();
    return {
      scrollTop: element.scrollTop,
      maximum: element.scrollHeight - element.clientHeight,
      maskImage: getComputedStyle(element).maskImage,
      bodyTop: box.top,
      bodyBottom: box.bottom,
      firstTop: first?.top ?? null,
      firstBottom: first?.bottom ?? null,
      lastTop: last?.top ?? null,
      lastBottom: last?.bottom ?? null,
    };
  });
}

async function emitThinkingStarted(
  harness: Awaited<ReturnType<typeof launchDesktop>>,
  context: Awaited<ReturnType<typeof selectedSession>>,
  runId: string,
): Promise<void> {
  await emitTestSessionEvent(harness, {
    type: "thinkingStarted",
    sessionRef: context.sessionRef,
    timestamp: new Date().toISOString(),
    runId,
  });
}

async function emitThinkingDelta(
  harness: Awaited<ReturnType<typeof launchDesktop>>,
  context: Awaited<ReturnType<typeof selectedSession>>,
  runId: string,
  text: string,
): Promise<void> {
  await emitTestSessionEvent(harness, {
    type: "thinkingDelta",
    sessionRef: context.sessionRef,
    timestamp: new Date().toISOString(),
    runId,
    text,
  });
}

test("reasoning streams into a preview row that opens in place", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = `${userDataDir}/agent`;
  const workspacePath = await makeWorkspace("thinking-workspace");
  await seedAgentDir(agentDir);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Thinking session");
    const context = await selectedSession(window);
    const runId = "thinking-run-1";

    await emitTestSessionEvent(harness, running(context, runId));
    await emitTestSessionEvents(
      harness,
      thinkingEvents(context, runId, LONG_REASONING, 1_400).filter(
        (event) => event.type !== "thinkingEnded",
      ),
    );

    const block = window.getByTestId("thinking-block").first();
    await expect(block).toBeVisible();
    // While the model is still thinking the header ticks instead of reporting a total.
    await expect(block).toHaveAttribute("data-streaming", "true");
    await expect(block.locator(".timeline-thinking__label")).toHaveText(
      /^Thinking for \d+(\.\d+)?(ms|s)$/,
    );

    await emitTestSessionEvent(harness, {
      type: "thinkingEnded",
      sessionRef: context.sessionRef,
      timestamp: new Date().toISOString(),
      runId,
      durationMs: 1_400,
    });
    await expect(block).toHaveAttribute("data-streaming", "false");
    // The duration measured while the row streamed is reported once it closes.
    await expect(block.locator(".timeline-thinking__label")).toHaveText("Thought for 1.4s");

    const body = block.getByTestId("thinking-body");
    await expect(body).toHaveAttribute("data-folded", "true");
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    await block.click();
    await expect(block).toHaveAttribute("data-expanded", "true");
    await expect(block).toContainText("Finally, report the count without listing every path.");
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      false,
    );

    await block.locator(".timeline-thinking__header").click();
    await expect(block).toHaveAttribute("data-expanded", "false");
  } finally {
    await harness.close();
  }
});

test("a reopened thread keeps the reasoning row but never invents its duration", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = `${userDataDir}/agent`;
  const workspacePath = await makeWorkspace("thinking-reopen-workspace");
  await seedAgentDir(agentDir);
  const fixture = await seedThinkingSessionFixture(agentDir, workspacePath);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await selectSession(window, fixture.title);
    await waitForSelectedSessionReady(window, fixture);

    const block = window.getByTestId("thinking-block").first();
    await expect(block).toBeVisible();
    // Nothing measured this reasoning, so the header reports no time rather than a guess.
    await expect(block.locator(".timeline-thinking__label")).toHaveText("Thought");

    // A redacted stretch keeps its own placeholder instead of merging its neighbours.
    const body = block.getByTestId("thinking-body");
    await expect(body.locator(".timeline-thinking__redacted")).toHaveCount(1);
    await expect(body.locator(".message__content")).toHaveCount(2);
    await expect(body).toContainText("The fixture is read before it is written.");
    await expect(body).toContainText("Reasoning hidden by the provider");
    await expect(body).not.toContainText("[Reasoning redacted]");

    // The reply itself keeps no trace of the reasoning.
    await expect(window.getByTestId("transcript")).toContainText(
      "The fixture is written after it is read.",
    );
  } finally {
    await harness.close();
  }
});

test("the reasoning row honours the collapsed-by-default setting", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = `${userDataDir}/agent`;
  const workspacePath = await makeWorkspace("thinking-settings-workspace");
  await seedAgentDir(agentDir);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Collapsed reasoning");
    await window.evaluate(async () => {
      const app = globalThis.window.piApp;
      if (!app) throw new Error("piApp IPC bridge is unavailable");
      await app.setThinkingPreferences({ collapsedByDefault: true, previewLines: 5 });
    });

    const context = await selectedSession(window);
    const runId = "thinking-run-3";
    await emitTestSessionEvent(harness, running(context, runId));
    await emitTestSessionEvents(
      harness,
      thinkingEvents(context, runId, "Only the header shows until the reader opens it.", 300),
    );

    const block = window.getByTestId("thinking-block").first();
    await expect(block).toBeVisible();
    await expect(block.getByTestId("thinking-body")).toHaveCount(0);

    await block.click();
    await expect(block.getByTestId("thinking-body")).toBeVisible();
    await expect(block).toContainText("Only the header shows until the reader opens it.");
  } finally {
    await harness.close();
  }
});

test("a trace shorter than the preview is shown in full, with no fold marker", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = `${userDataDir}/agent`;
  const workspacePath = await makeWorkspace("thinking-short-workspace");
  await seedAgentDir(agentDir);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Short reasoning");
    const context = await selectedSession(window);
    const runId = "thinking-run-4";
    await emitTestSessionEvent(harness, running(context, runId));
    await emitTestSessionEvents(
      harness,
      thinkingEvents(context, runId, "One short line of reasoning.", 260),
    );

    const body = window.getByTestId("thinking-block").first().getByTestId("thinking-body");
    await expect(body).toHaveAttribute("data-folded", "false");
    // Nothing is hidden, so the fade must not dim the line the reader can see.
    expect(await body.evaluate((element) => getComputedStyle(element).maskImage)).toBe("none");
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      false,
    );
  } finally {
    await harness.close();
  }
});

test("a live header redraws at the cadence its precision needs", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = `${userDataDir}/agent`;
  const workspacePath = await makeWorkspace("thinking-cadence-workspace");
  await seedAgentDir(agentDir);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Cadence reasoning");
    const context = await selectedSession(window);
    const runId = "thinking-run-5";
    await emitTestSessionEvent(harness, running(context, runId));
    await emitTestSessionEvents(
      harness,
      thinkingEvents(context, runId, "Counting the content files.", 1_400).filter(
        (event) => event.type !== "thinkingEnded",
      ),
    );

    const label = window.getByTestId("thinking-block").first().locator(".timeline-thinking__label");
    await expect(label).toContainText("Thinking for");
    // Milliseconds and tenths are only worth rendering if they are repainted as they change.
    const fresh = await sampleThinkingLabel(label, 1_500);
    expect(fresh.length).toBeGreaterThanOrEqual(6);
    for (const text of fresh) {
      expect(text).toMatch(/^Thinking for \d+(\.\d+)?(ms|s)$/);
    }

    // A row already reading in minutes has nothing to show between two whole seconds.
    await createNamedThread(window, "Aged reasoning");
    const aged = await selectedSession(window);
    const agedRunId = "thinking-run-6";
    await emitTestSessionEvent(harness, running(aged, agedRunId));
    const startedLongAgo = new Date(Date.now() - 95_000).toISOString();
    await emitTestSessionEvents(harness, [
      {
        type: "thinkingStarted",
        sessionRef: aged.sessionRef,
        timestamp: startedLongAgo,
        runId: agedRunId,
      },
      {
        type: "thinkingDelta",
        sessionRef: aged.sessionRef,
        timestamp: startedLongAgo,
        runId: agedRunId,
        text: "Still weighing it.",
      },
    ]);

    const agedLabel = window
      .getByTestId("thinking-block")
      .first()
      .locator(".timeline-thinking__label");
    await expect(agedLabel).toHaveText(/^Thinking for \d+m/);
    const settled = await sampleThinkingLabel(agedLabel, 2_500);
    expect(settled.length).toBeLessThanOrEqual(3);
  } finally {
    await harness.close();
  }
});

test("a live preview tails the reasoning, then snaps back to its first line", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = `${userDataDir}/agent`;
  const workspacePath = await makeWorkspace("thinking-tail-workspace");
  await seedAgentDir(agentDir);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Tailing reasoning");
    const context = await selectedSession(window);
    const runId = "thinking-run-tail";

    await emitTestSessionEvent(harness, running(context, runId));
    await emitThinkingStarted(harness, context, runId);
    await emitThinkingDelta(harness, context, runId, LONG_REASONING);

    const block = window.getByTestId("thinking-block").first();
    const body = block.getByTestId("thinking-body");
    await expect(block).toHaveAttribute("data-streaming", "true");
    await expect(body).toHaveAttribute("data-folded", "true");
    // One paragraph per block of the reasoning, so the measurement below has something to read.
    await expect(body.locator(".message__content > p")).toHaveCount(4);

    // The preview is cut, and the newest line holds the cut rather than the first one.
    await expect
      .poll(async () => {
        const geometry = await bodyGeometry(body);
        return geometry.maximum > 0 && Math.abs(geometry.scrollTop - geometry.maximum) <= 1;
      })
      .toBe(true);
    const tail = await bodyGeometry(body);
    expect(tail.maximum).toBeGreaterThan(0);
    expect(tail.lastBottom).toBeLessThanOrEqual(tail.bodyBottom + 1);
    expect(tail.firstBottom).toBeLessThanOrEqual(tail.bodyTop + 1);

    // A line arriving mid-thought carries the preview with it rather than growing off-screen.
    await emitThinkingDelta(harness, context, runId, LONG_REASONING_TAIL);
    await expect
      .poll(async () => (await bodyGeometry(body)).scrollTop)
      .toBeGreaterThan(tail.scrollTop);

    await emitTestSessionEvent(harness, {
      type: "thinkingEnded",
      sessionRef: context.sessionRef,
      timestamp: new Date().toISOString(),
      runId,
      durationMs: 1_400,
    });
    await expect(block).toHaveAttribute("data-streaming", "false");

    // A settled thought reads from its beginning, and the fade has moved to the far edge.
    await expect.poll(async () => (await bodyGeometry(body)).scrollTop).toBe(0);
    const settled = await bodyGeometry(body);
    expect(settled.firstTop).toBeGreaterThanOrEqual(settled.bodyTop - 1);
    expect(settled.lastBottom).toBeGreaterThan(settled.bodyBottom);
    expect(settled.maskImage).not.toBe(tail.maskImage);
  } finally {
    await harness.close();
  }
});

test("a trace opened while it streams is never pinned", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = `${userDataDir}/agent`;
  const workspacePath = await makeWorkspace("thinking-open-tail-workspace");
  await seedAgentDir(agentDir);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Opened reasoning");
    const context = await selectedSession(window);
    const runId = "thinking-run-open";

    await emitTestSessionEvent(harness, running(context, runId));
    await emitThinkingStarted(harness, context, runId);
    await emitThinkingDelta(harness, context, runId, LONG_REASONING);

    const block = window.getByTestId("thinking-block").first();
    await expect(block).toHaveAttribute("data-streaming", "true");
    await block.click();
    await expect(block).toHaveAttribute("data-expanded", "true");

    // The whole trace is on screen, so there is no cut to follow and nothing to fade.
    const body = block.getByTestId("thinking-body");
    await expect(body).toHaveAttribute("data-folded", "false");
    await expect(body).not.toHaveClass(/timeline-thinking__body--clamped/);
    // One paragraph per block of the reasoning, so the measurement below has something to read.
    await expect(body.locator(".message__content > p")).toHaveCount(4);
    const opened = await bodyGeometry(body);
    expect(opened.scrollTop).toBe(0);
    expect(opened.lastBottom).toBeLessThanOrEqual(opened.bodyBottom + 1);
  } finally {
    await harness.close();
  }
});
