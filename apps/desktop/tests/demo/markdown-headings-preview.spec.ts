import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  seedNamedTextSessionFixture,
  selectSession,
} from "../helpers/electron-app";

/*
 * On-demand look at how chat markdown headings render. Not part of any lane: the
 * demo config keeps it out of core discovery. Run it to eyeball (and iterate on)
 * the heading rules in src/styles/timeline.css:
 *
 *   PI_APP_TEST_MODE=foreground node_modules/.bin/playwright test \
 *     -c apps/desktop/tests/demo/playwright.demo.config.ts \
 *     apps/desktop/tests/demo/markdown-headings-preview.spec.ts
 *
 * The window stays open until you close it. It writes after.png (current rules)
 * and before.png (Chromium's default heading margins re-injected) next to the
 * test output, both framed from the top of the transcript so the two compare.
 */

const SESSION_TITLE = "Heading preview";

const ASSISTANT_TEXT = [
  "# Design notes",
  "",
  "A short paragraph under the first-level heading.",
  "",
  "## Where it lives",
  "",
  "Two files plus a diagram sheet.",
  "",
  "### Component overrides",
  "",
  "Paragraph under the third-level heading.",
  "",
  "#### Run-in label",
  "",
  "Paragraph under a fourth-level heading.",
  "",
  "##### Deeper label",
  "",
  "Paragraph under a fifth-level heading.",
  "",
  "###### Deepest label",
  "",
  "Paragraph under a sixth-level heading.",
  "",
  "## Block rhythm",
  "",
  "- first list item",
  "- second list item",
  "",
  "```ts",
  "const heading = { above: 24, below: 12 };",
  "```",
  "",
  "| Column | Value |",
  "| --- | --- |",
  "| gap above | 24px |",
  "| gap below | 12px |",
].join("\n");

const USER_TEXT = [
  "# Heading in a user bubble",
  "",
  "A paragraph under the heading, so the asymmetric gap shows inside the bubble too.",
  "",
  "## Second heading",
  "",
  "Body text.",
].join("\n");

/** Chromium's own heading rules, re-injected so the old spacing can be compared. */
const BROWSER_DEFAULT_HEADINGS = `
  .message__content h1 { font-size: 2em; margin: 0.67em 0; letter-spacing: normal; }
  .message__content h2 { font-size: 1.5em; margin: 0.83em 0; letter-spacing: normal; }
  .message__content h3 { font-size: 1.17em; margin: 1em 0; letter-spacing: normal; }
  .message__content h4 { font-size: 1em; margin: 1.33em 0; color: inherit; }
  .message__content h5 { font-size: 0.83em; margin: 1.67em 0; color: inherit; }
  .message__content h6 { font-size: 0.67em; margin: 2.33em 0; color: inherit; }
  .message__content h1,
  .message__content h2,
  .message__content h3,
  .message__content h4,
  .message__content h5,
  .message__content h6 { font-weight: bold; line-height: 1.65; }
`;

test("shows chat markdown headings on the real surface", async () => {
  test.setTimeout(900_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace("markdown-headings-preview");
  await seedAgentDir(agentDir);
  await seedNamedTextSessionFixture(agentDir, workspacePath, {
    title: SESSION_TITLE,
    userText: USER_TEXT,
    assistantText: ASSISTANT_TEXT,
  });

  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "foreground",
  });

  try {
    const window = await harness.firstWindow();
    await selectSession(window, SESSION_TITLE);
    const assistant = window.locator(".timeline-item--assistant");
    const transcript = window.getByTestId("transcript");
    await expect(assistant).toContainText("Deepest label");
    await expect(window.locator(".timeline-item--user")).toContainText("Heading in a user bubble");

    // A viewport shot, not an element shot: the timeline is virtualized, and a
    // stitched element capture drags the composer through the middle. The legacy
    // sheet makes the transcript tall enough to scroll, so scroll with a real wheel
    // gesture; setting scrollTop is undone by the stick-to-bottom pass.
    const captureFromTop = async (name: string) => {
      await window.waitForTimeout(200);
      const box = await transcript.boundingBox();
      if (box) await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await window.mouse.wheel(0, -8_000);
      await window.waitForTimeout(400);
      await window.screenshot({ path: test.info().outputPath(name) });
    };

    await captureFromTop("after.png");
    await window.addStyleTag({ content: BROWSER_DEFAULT_HEADINGS });
    await captureFromTop("before.png");
    // Drop the injected sheet by content match: an ElementHandle brought back
    // across the boundary does not survive a virtualized timeline re-render.
    await window.evaluate(() => {
      for (const style of Array.from(document.querySelectorAll("style"))) {
        if (style.textContent?.includes("2.33em")) style.remove();
      }
    });
    await captureFromTop("after-restored.png");

    console.log(
      `Heading preview is open at ${test.info().outputPath()}. Close the window to end the run.`,
    );
    await window.waitForEvent("close", { timeout: 840_000 }).catch(() => undefined);
  } finally {
    await harness.close().catch(() => undefined);
  }
});
