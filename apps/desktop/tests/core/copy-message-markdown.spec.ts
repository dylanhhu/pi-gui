import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  waitForTimelineLayout,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";
import { appendMessagesToSessionFile, sessionFilePathFromCatalog } from "../helpers/session-file";

const REPLY = [
  "### Retention limits",
  "",
  "Keep **90 days** of records, then:",
  "",
  "- purge the `staging` bucket",
  "- keep aggregates",
  "",
  "```sql",
  "select count(*) from records;",
  "```",
].join("\n");

test("copies an assistant reply as its Markdown source", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("copy-message-markdown");
  const firstRun = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  let workspaceId = "";
  let sessionId = "";
  try {
    const window = await firstRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Copy as Markdown");
    const state = await getDesktopState(window);
    workspaceId = state.selectedWorkspaceId;
    sessionId = state.selectedSessionId;
  } finally {
    await firstRun.close();
  }
  const sessionFilePath = await sessionFilePathFromCatalog(userDataDir, { workspaceId, sessionId });
  await appendMessagesToSessionFile(sessionFilePath, [
    { role: "user", text: "What is the retention policy?" },
    { role: "assistant", text: REPLY },
  ]);

  const harness = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await harness.firstWindow();
    const transcript = window.getByTestId("transcript");
    const reply = transcript.locator(".timeline-item--assistant", { hasText: "Retention limits" });
    await expect(reply.locator("h3")).toHaveText("Retention limits");
    await waitForTimelineLayout(window);

    // Start from a clean clipboard so an earlier copy in the same worker cannot satisfy it.
    await window.evaluate(() => navigator.clipboard.writeText(""));
    await reply.hover();
    await expect(reply.getByTestId("copy-message-markdown")).toContainText("Copy");
    await reply.getByTestId("copy-message-markdown").click();
    await expect(reply.getByTestId("copy-message-markdown")).toContainText("Copied");

    // The clipboard holds the source, not the rendered text: the fence markers and the
    // emphasis survive, which a copied selection of the rendered reply would flatten.
    await expect.poll(() => window.evaluate(() => navigator.clipboard.readText())).toBe(REPLY);

    // A hover surface that hung into the gutter read as misaligned with the reply above it,
    // so the row and its first button start where the reply's text does.
    const edges = await reply.evaluate((row) => {
      const left = (element: Element | null) => {
        if (!element) throw new Error("Missing reply text or actions");
        return element.getBoundingClientRect().left;
      };
      return {
        text: left(row.querySelector("[data-annotation-root]")),
        actions: left(row.querySelector(".timeline-item__actions")),
        copy: left(row.querySelector('[data-testid="copy-message-markdown"]')),
      };
    });
    expect(Math.abs(edges.actions - edges.text)).toBeLessThan(0.5);
    expect(Math.abs(edges.copy - edges.text)).toBeLessThan(0.5);

    // Only replies carry the action.
    await expect(window.getByTestId("copy-message-markdown")).toHaveCount(1);
  } finally {
    await harness.close();
  }
});
