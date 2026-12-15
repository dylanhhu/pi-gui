import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  getRealAuthConfig,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

/** Set both to pick a live model the way the other live specs do; otherwise the agent decides. */
function liveModel(): readonly string[] | undefined {
  const provider = process.env.PI_GUI_PROVIDER?.trim();
  const model = process.env.PI_GUI_MODEL?.trim();
  return provider && model ? [`${provider}/${model}`] : undefined;
}

test("renders a real tool call item that expands and collapses from the transcript", async () => {
  test.setTimeout(180_000);
  const realAuth = getRealAuthConfig();
  test.skip(!realAuth.enabled, realAuth.skipReason);

  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("tool-call-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
    realAuthSourceDir: realAuth.sourceDir,
    enabledModels: liveModel(),
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Tool test");

    const composer = window.getByTestId("composer");
    await composer.fill(
      "Use your bash or shell tool to run `pwd` before answering. After the tool finishes, reply with exactly TOOL_OK.",
    );
    await composer.press("Enter");

    await expect(
      window.locator(".timeline-item--assistant .message__content").last(),
    ).toContainText("TOOL_OK", { timeout: 150_000 });
    await expect
      .poll(async () => window.locator(".timeline-tool").count(), { timeout: 120_000 })
      .toBeGreaterThan(0);

    const toolItem = window.locator(".timeline-tool").first();
    const toolHeader = toolItem.locator(".timeline-tool__header");
    // A shell call is drawn as its command, and the wall time Pi measured once it finishes.
    await expect(toolItem).toHaveAttribute("data-tool-kind", "shell");
    await expect(toolItem.locator(".timeline-tool__label")).toContainText("pwd");
    await expect(toolItem.locator(".timeline-tool__meta-inline")).toContainText("done · ", {
      timeout: 120_000,
    });
    await expect(toolHeader).toHaveAttribute("aria-expanded", "false");

    await toolHeader.click();
    await expect(toolHeader).toHaveAttribute("aria-expanded", "true");
    await expect(toolItem.locator(".timeline-tool__body")).toBeVisible();
    await expect(toolItem.locator(".timeline-tool__pre")).not.toHaveText("");

    await toolHeader.click();
    await expect(toolHeader).toHaveAttribute("aria-expanded", "false");
    await expect(toolItem.locator(".timeline-tool__body")).toHaveCount(0);
  } finally {
    await harness.close();
  }
});

test("keeps a running shell call's tail arriving before its result lands", async () => {
  test.setTimeout(240_000);
  const realAuth = getRealAuthConfig();
  test.skip(!realAuth.enabled, realAuth.skipReason);

  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("tool-stream-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
    realAuthSourceDir: realAuth.sourceDir,
    enabledModels: liveModel(),
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Tool stream test");

    const composer = window.getByTestId("composer");
    await composer.fill(
      [
        "Use your bash or shell tool to run exactly this command before answering:",
        "`for i in $(seq 1 24); do echo tick $i; sleep 0.5; done`",
        "Do not shorten it. After it finishes, reply with exactly STREAM_OK.",
      ].join("\n"),
    );
    await composer.press("Enter");

    // The row is a shell call before it has a result; expanding it while it still runs shows the
    // tail as it arrives, which is only rendered in the expanded body.
    const toolItem = window.locator('.timeline-tool[data-tool-kind="shell"]').first();
    await expect(toolItem.locator(".timeline-tool__meta-inline")).toContainText("running", {
      timeout: 120_000,
    });
    await toolItem.locator(".timeline-tool__header").click();
    const stream = toolItem.locator('[data-testid="timeline-tool-stream"]');
    await expect(stream).toHaveAttribute("data-streaming", "true", { timeout: 60_000 });
    await expect(stream).toContainText("tick", { timeout: 60_000 });

    // A later tick proves the tail is republished while the command runs, not just once.
    const firstTail = await stream.innerText();
    await expect
      .poll(async () => (await stream.innerText()) !== firstTail, { timeout: 30_000 })
      .toBe(true);

    // The result clears the streaming mark and keeps every line the tail had already shown.
    await expect(stream).toHaveAttribute("data-streaming", "false", { timeout: 120_000 });
    await expect(stream).toContainText("tick 24", { timeout: 30_000 });
    await expect(
      window.locator(".timeline-item--assistant .message__content").last(),
    ).toContainText("STREAM_OK", { timeout: 150_000 });
  } finally {
    await harness.close();
  }
});
