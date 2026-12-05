import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";

const LONG_TITLE = "Audit pi-gui dependency vulnerabilities and refresh the lockfile";

/** Text width comes from a Range so a clipped line still reports what it wanted. */
async function titleMetrics(window: Page) {
  return window.locator(".chat-header__title").evaluate((element) => {
    const title = element as HTMLElement;
    const topbar = title.closest(".topbar") as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(title);
    return {
      clientWidth: title.clientWidth,
      textWidth: Math.ceil(range.getBoundingClientRect().width),
      topbarWidth: topbar.clientWidth,
    };
  });
}

test("the topbar shows a full thread title while there is room for it", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir("pi-app-user-data-");
  const workspace = await makeWorkspace("topbar-title-workspace");
  const harness = await launchDesktop(userDataDir, { initialWorkspaces: [workspace] });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspace);
    await createNamedThread(window, LONG_TITLE);

    await expect(window.locator(".chat-header__title")).toHaveText(LONG_TITLE);

    const metrics = await titleMetrics(window);
    expect(metrics.textWidth).toBeGreaterThan(300);
    expect(metrics.textWidth).toBeLessThanOrEqual(metrics.clientWidth);
    await expect(window.getByTestId("topbar").locator(".topbar__actions")).toBeVisible();
  } finally {
    await harness.close();
  }
});

test("the topbar ellipsizes the title only when the window runs out of room", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir("pi-app-user-data-");
  const workspace = await makeWorkspace("topbar-title-narrow-workspace");
  const harness = await launchDesktop(userDataDir, { initialWorkspaces: [workspace] });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspace);
    await createNamedThread(window, LONG_TITLE);
    await expect(window.locator(".chat-header__title")).toHaveText(LONG_TITLE);
    const wide = await titleMetrics(window);

    await harness.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(560, 720);
    });
    await expect
      .poll(async () => (await titleMetrics(window)).topbarWidth, { timeout: 15_000 })
      .toBeLessThanOrEqual(560);

    const narrow = await titleMetrics(window);
    expect(narrow.clientWidth).toBeLessThan(wide.clientWidth);
    expect(narrow.textWidth).toBeGreaterThan(narrow.clientWidth);
    await expect(window.locator(".chat-header__title")).toHaveCSS("text-overflow", "ellipsis");
    await expect(window.getByTestId("topbar").locator(".topbar__actions")).toBeVisible();
  } finally {
    await harness.close();
  }
});
