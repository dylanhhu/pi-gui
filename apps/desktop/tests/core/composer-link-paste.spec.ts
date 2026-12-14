import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  openNewThread,
  pasteTextIntoComposer,
} from "../helpers/electron-app";

const DOCS_URL = "https://example.com/docs/getting-started";

test("a link pasted over selected text becomes a Markdown link", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("composer-link-paste-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Composer link paste session");

    const composer = window.getByTestId("composer");
    await composer.fill("read the docs");
    await composer.selectText();
    await expect(composer).toBeFocused();

    expect(await pasteTextIntoComposer(window, DOCS_URL)).toBe(true);
    await expect(composer).toHaveValue(`[read the docs](${DOCS_URL})`);
    await expect
      .poll(() => composer.evaluate((element: HTMLTextAreaElement) => element.selectionStart))
      .toBe(`[read the docs](${DOCS_URL})`.length);
  } finally {
    await harness.close();
  }
});

test("a link pasted over an existing link retargets it", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("composer-link-retarget-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Composer link retarget session");

    const composer = window.getByTestId("composer");
    await composer.fill(`[the docs](https://old.example/page)`);
    await composer.selectText();
    await expect(composer).toBeFocused();

    expect(await pasteTextIntoComposer(window, DOCS_URL)).toBe(true);
    await expect(composer).toHaveValue(`[the docs](${DOCS_URL})`);
  } finally {
    await harness.close();
  }
});

test("a link pasted without a selection stays a plain paste", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("composer-link-no-selection-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Composer plain paste session");

    const composer = window.getByTestId("composer");
    await composer.fill("read the docs");
    await composer.press("End");
    await expect
      .poll(() =>
        composer.evaluate((element: HTMLTextAreaElement) => [
          element.selectionStart,
          element.selectionEnd,
        ]),
      )
      .toEqual([13, 13]);

    expect(await pasteTextIntoComposer(window, DOCS_URL)).toBe(false);
    await expect(composer).toHaveValue("read the docs");
  } finally {
    await harness.close();
  }
});

test("the new thread composer rewrites a link paste the same way", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("composer-link-new-thread-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await openNewThread(window);

    const composer = window.getByTestId("new-thread-composer");
    await composer.fill("read the docs");
    await composer.selectText();
    await expect(composer).toBeFocused();

    expect(await pasteTextIntoComposer(window, DOCS_URL, "new-thread-composer")).toBe(true);
    await expect(composer).toHaveValue(`[read the docs](${DOCS_URL})`);
  } finally {
    await harness.close();
  }
});
