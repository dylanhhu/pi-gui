import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  pasteTextViaClipboard,
} from "../helpers/electron-app";

const DOCS_URL = "https://example.com/docs/getting-started";

test("a real clipboard link paste over a selection undoes as one edit", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("native-link-paste-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "foreground",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Native link paste session");
    await harness.focusWindow();

    const composer = window.getByTestId("composer");
    await pasteTextViaClipboard(harness, window, "read the docs");
    await expect(composer).toHaveValue("read the docs");

    await composer.selectText();
    await expect(composer).toBeFocused();
    await pasteTextViaClipboard(harness, window, DOCS_URL);
    await expect(composer).toHaveValue(`[read the docs](${DOCS_URL})`);

    await composer.press(desktopShortcut("Z"));
    await expect(composer).toHaveValue("read the docs");
    await expect
      .poll(() =>
        composer.evaluate((element: HTMLTextAreaElement) => [
          element.selectionStart,
          element.selectionEnd,
        ]),
      )
      .toEqual([0, "read the docs".length]);
  } finally {
    await harness.close();
  }
});
