import { mkdir, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";

const INSTRUCTIONS_FILE = "AGENTS.md";

async function openInstructionsPage(userDataDir: string, workspacePath: string, agentDir: string) {
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    agentDir,
    testMode: "background",
  });
  const window = await harness.firstWindow();
  await waitForWorkspaceByPath(window, workspacePath);
  await window.keyboard.press(desktopShortcut(","));
  await expect(window.getByTestId("settings-surface")).toBeVisible();
  await window.getByRole("button", { name: "Instructions", exact: true }).click();
  return { harness, window };
}

test("edits the global agent instructions and keeps them after a restart", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-settings");
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, INSTRUCTIONS_FILE), "Seeded instructions.\n", "utf8");

  const first = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    const editor = first.window.getByLabel("Agent instructions");
    await expect(editor).toHaveValue("Seeded instructions.\n");

    await editor.fill("Updated instructions for every workspace.\n");
    await first.window.getByRole("button", { name: "Save", exact: true }).click();

    await expect(first.window.getByTestId("instructions-status")).toHaveText("Saved");
    await expect
      .poll(async () => readFile(join(agentDir, INSTRUCTIONS_FILE), "utf8"))
      .toBe("Updated instructions for every workspace.\n");
    // The editor is not a versioning tool: it never leaves a backup beside the user's file.
    await expect(stat(join(agentDir, `${INSTRUCTIONS_FILE}.bak`))).rejects.toMatchObject({
      code: "ENOENT",
    });
  } finally {
    await first.harness.close();
  }

  const second = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    await expect(second.window.getByLabel("Agent instructions")).toHaveValue(
      "Updated instructions for every workspace.\n",
    );
  } finally {
    await second.harness.close();
  }
});

test("edits the file pi loads instead of creating AGENTS.md beside an override", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-override");
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, "AGENTS.override.md"), "Override text.\n", "utf8");

  const { harness, window } = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    await expect(
      window.getByText(
        "Pi loads AGENTS.override.md from your agent directory, so this page edits that file instead of AGENTS.md.",
      ),
    ).toBeVisible();
    const editor = window.getByLabel("Agent instructions");
    await expect(editor).toHaveValue("Override text.\n");

    await editor.fill("Edited override.\n");
    await window.getByRole("button", { name: "Save", exact: true }).click();
    await expect(window.getByTestId("instructions-status")).toHaveText("Saved");
    await expect
      .poll(async () => readFile(join(agentDir, "AGENTS.override.md"), "utf8"))
      .toBe("Edited override.\n");
    await expect(stat(join(agentDir, INSTRUCTIONS_FILE))).rejects.toMatchObject({
      code: "ENOENT",
    });
  } finally {
    await harness.close();
  }
});

test("keeps a draft across Settings pages and asks before leaving with it", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-discard");
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, INSTRUCTIONS_FILE), "Original.\n", "utf8");

  const { harness, window } = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    const editor = window.getByLabel("Agent instructions");
    await editor.fill("Unsaved draft.\n");
    await expect(window.getByTestId("instructions-status")).toHaveText("Unsaved changes");

    await window.getByRole("button", { name: "General", exact: true }).click();
    await window.getByRole("button", { name: "Instructions", exact: true }).click();
    await expect(editor).toHaveValue("Unsaved draft.\n");

    await window.getByRole("button", { name: "Revert", exact: true }).click();
    await expect(editor).toHaveValue("Original.\n");

    await editor.fill("Unsaved draft.\n");
    let dialogText: string | undefined;
    const dismissed = new Promise<void>((resolve) => {
      window.once("dialog", async (dialog) => {
        dialogText = dialog.message();
        await dialog.dismiss();
        resolve();
      });
    });
    await window.getByRole("button", { name: "Back to app", exact: true }).click();
    await dismissed;

    expect(dialogText).toBe("Discard your unsaved instructions changes?");
    await expect(window.getByTestId("settings-surface")).toBeVisible();
    await expect(editor).toHaveValue("Unsaved draft.\n");
  } finally {
    await harness.close();
  }
});

test("refuses to overwrite an external edit and keeps the newer text", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-conflict");
  const agentDir = join(userDataDir, "agent");
  const path = join(agentDir, INSTRUCTIONS_FILE);
  await mkdir(agentDir, { recursive: true });
  await writeFile(path, "Loaded.\n", "utf8");

  const { harness, window } = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    await writeFile(path, "Edited in the terminal.\n", "utf8");
    const later = new Date(Date.now() + 5_000);
    await utimes(path, later, later);

    await window.getByLabel("Agent instructions").fill("Edited here.\n");
    await window.getByRole("button", { name: "Save", exact: true }).click();

    await expect(window.getByTestId("instructions-status")).toContainText("changed on disk");
    expect(await readFile(path, "utf8")).toBe("Edited in the terminal.\n");
  } finally {
    await harness.close();
  }
});

test("stretches the editor to the window and leaves air below the card", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-fill");
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, INSTRUCTIONS_FILE), "# Rules\n", "utf8");

  const { harness, window } = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    const editor = window.getByLabel("Agent instructions");
    const tall = await editor.boundingBox();

    await harness.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1200, 720);
    });
    await expect
      .poll(async () => (await editor.boundingBox())?.height)
      .toBeLessThan(tall?.height ?? 0);
    const short = await editor.boundingBox();

    // The card keeps its own air below it instead of ending at the window edge.
    const card = window.locator(".settings-view--fill .settings-group");
    const cardBox = await card.boundingBox();
    const windowHeight = await window.evaluate(() => globalThis.innerHeight);
    expect(windowHeight - ((cardBox?.y ?? 0) + (cardBox?.height ?? 0))).toBeGreaterThanOrEqual(16);
    expect(short?.height ?? 0).toBeGreaterThanOrEqual(220);
  } finally {
    await harness.close();
  }
});

const STYLED_DOC = [
  "# House rules",
  "",
  "These apply to **every** workspace _without_ exception.",
  "",
  "- Read the whole diff first",
  "- Quote code like `createSession(input)`",
  "",
  "> Small and correct beats large and clever.",
  "",
  "See [the style guide](https://example.com/style).",
  "",
  "```ts",
  'const ok = run("pnpm check");',
  "```",
  "",
].join("\n");

test("shows markdown as styled source while keeping its marks editable", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-styled");
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, INSTRUCTIONS_FILE), STYLED_DOC, "utf8");

  const { harness, window } = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    const editor = window.getByLabel("Agent instructions");
    const layer = window.getByTestId("instructions-highlight");
    await expect(editor).toHaveValue(STYLED_DOC);
    await expect(layer).toHaveText(`${STYLED_DOC}\n`);

    // The file on screen is the source: marks are styled, never transformed away.
    const text = (selector: string) => window.locator(`${selector}:not(.md-source-mark)`).first();
    await expect(text(".md-source-strong")).toHaveText("every");
    await expect(text(".md-source-em")).toHaveText("without");
    await expect(text(".md-source-h1")).toHaveText("House rules");
    await expect(text(".md-source-code")).toHaveText("createSession(input)");
    await expect(
      window.locator(".md-source-link:not(.md-source-mark):not(.md-source-url)").first(),
    ).toHaveText("the style guide");
    await expect(window.locator(".md-source-strong.md-source-mark").first()).toHaveText("**");

    await editor.press("ControlOrMeta+a");
    await editor.type("## Typed **live**");
    await expect(layer).toHaveText("## Typed **live**\n");
    await expect(window.locator(".md-source-strong:not(.md-source-mark)").first()).toHaveText(
      "live",
    );
    expect(await editor.inputValue()).toBe("## Typed **live**");
  } finally {
    await harness.close();
  }
});

test("wraps and scrolls the styled copy with the textarea", async () => {
  const longDoc = Array.from(
    { length: 40 },
    (_, index) =>
      `Line ${index + 1}: a paragraph long enough to wrap inside the editor, with **bold ${index + 1}** text.`,
  ).join("\n\n");
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-wrap");
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, INSTRUCTIONS_FILE), longDoc, "utf8");

  const { harness, window } = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    const editor = window.getByLabel("Agent instructions");
    await expect(window.getByTestId("instructions-highlight")).toBeVisible();

    const measure = () =>
      window.evaluate(() => {
        const textarea = document.querySelector<HTMLTextAreaElement>(
          ".settings-instructions__editor",
        );
        const layer = document.querySelector<HTMLElement>(".settings-instructions__highlight");
        const content = document.querySelector<HTMLElement>(
          ".settings-instructions__highlight-content",
        );
        if (!textarea || !layer || !content) throw new Error("editor not mounted");
        const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight);
        const padding = Number.parseFloat(getComputedStyle(textarea).paddingTop) * 2;
        return {
          lineDelta: Math.abs(
            (textarea.scrollHeight - padding) / lineHeight - content.scrollHeight / lineHeight,
          ),
          widthDelta: Math.abs(layer.getBoundingClientRect().width - textarea.clientWidth),
        };
      });

    // Identical line boxes and content width are what keep the caret on its glyph.
    const parityHolds = async () => {
      const metrics = await measure();
      return metrics.lineDelta < 1 && metrics.widthDelta < 0.6;
    };
    await expect.poll(parityHolds).toBe(true);

    // The layer follows a window resize, including fractional widths.
    await harness.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1200, 720);
    });
    await expect.poll(parityHolds).toBe(true);

    await editor.evaluate((node) => {
      const textarea = node as HTMLTextAreaElement;
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      textarea.scrollTop = textarea.scrollHeight;
      textarea.dispatchEvent(new Event("scroll"));
    });
    const scrollTop = await editor.evaluate((node) => (node as HTMLTextAreaElement).scrollTop);
    expect(scrollTop).toBeGreaterThan(0);
    await expect(window.locator(".settings-instructions__highlight-content")).toHaveAttribute(
      "style",
      `transform: translateY(${-scrollTop}px);`,
    );
  } finally {
    await harness.close();
  }
});

test("falls back to the plain textarea above the highlighting cap", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("instructions-cap");
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  const oversized = `${"a".repeat(70_000)}\n`;
  await writeFile(join(agentDir, INSTRUCTIONS_FILE), oversized, "utf8");

  const { harness, window } = await openInstructionsPage(userDataDir, workspacePath, agentDir);
  try {
    const editor = window.getByLabel("Agent instructions");
    await expect(editor).toHaveValue(oversized);
    await expect(editor).toBeEnabled();
    await expect(window.getByTestId("instructions-highlight")).toHaveCount(0);
    await expect(window.locator(".settings-instructions__editor-shell--plain")).toBeVisible();
  } finally {
    await harness.close();
  }
});
