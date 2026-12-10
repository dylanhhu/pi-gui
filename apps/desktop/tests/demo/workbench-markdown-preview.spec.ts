import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
  seedNamedTextSessionFixture,
  selectSession,
  selectSidePanel,
} from "../helpers/electron-app";

/*
 * On-demand capture of how the heading ramp lands in the workbench file preview,
 * which shares `.message__content` with the transcript. Runs in background test
 * mode, so no window is shown and no focus is stolen; the screenshots and the
 * measured sizes are the output.
 *
 *   PI_APP_TEST_MODE=background node_modules/.bin/playwright test \
 *     -c apps/desktop/tests/demo/playwright.demo.config.ts \
 *     apps/desktop/tests/demo/workbench-markdown-preview.spec.ts
 */

const SESSION_TITLE = "Preview capture";

const LADDER = [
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
  "const heading = { above: 24, below: 8 };",
  "```",
].join("\n");

test("captures the heading ramp in the workbench file preview", async () => {
  test.setTimeout(120_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace("preview-ramp-workspace");
  await seedAgentDir(agentDir);
  await seedNamedTextSessionFixture(agentDir, workspacePath, {
    title: SESSION_TITLE,
    userText: "Open the notes.",
    assistantText: "Opened notes.md.",
  });
  await writeFile(join(workspacePath, "notes.md"), LADDER, "utf8");

  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await selectSession(window, SESSION_TITLE);
    await selectSidePanel(window, "Files");

    const tree = window.getByTestId("file-workbench-tree");
    await tree.locator('.file-workbench__tree-row--file[data-file-path="notes.md"]').click();

    const preview = window.locator(".file-editor__markdown");
    await expect(preview).toBeVisible();
    await expect(preview.locator("h6")).toBeVisible();

    // What the ramp actually resolves to in this pane, measured rather than
    // assumed: the preview shares the transcript's markdown sheet.
    const measured = await preview.evaluate((element) => {
      const levels = Array.from(element.querySelectorAll("h1,h2,h3,h4,h5,h6")).map((node) => {
        const style = getComputedStyle(node);
        return {
          level: node.tagName.toLowerCase(),
          fontSize: Number.parseFloat(style.fontSize),
          color: style.color,
        };
      });
      const pane = element.getBoundingClientRect();
      return { levels, paneWidth: Math.round(pane.width) };
    });
    console.log(JSON.stringify(measured));

    await preview.screenshot({
      path: test.info().outputPath("workbench-preview-narrow.png"),
    });
    await window.screenshot({
      path: test.info().outputPath("workbench-pane-narrow.png"),
    });

    // Same document at the pane's widest: the side panel is resizable, so judge the
    // ramp at both ends rather than at the default width alone.
    const handle = window.getByRole("separator", { name: "Side panel width" });
    const box = await handle.boundingBox();
    if (!box) throw new Error("Expected the side panel resize handle");
    await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await window.mouse.down();
    await window.mouse.move(box.x - 700, box.y + box.height / 2, { steps: 12 });
    await window.mouse.up();
    await window.waitForTimeout(300);

    const wide = await preview.evaluate((element) => {
      const style = getComputedStyle(element.querySelector("h1") ?? element);
      return {
        paneWidth: Math.round(element.getBoundingClientRect().width),
        h1Size: Number.parseFloat(style.fontSize),
      };
    });
    console.log(JSON.stringify({ wide }));
    await preview.screenshot({
      path: test.info().outputPath("workbench-preview-wide.png"),
    });
  } finally {
    await harness.close();
  }
});
