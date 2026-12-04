import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";
import { appendMessagesToSessionFile, sessionFilePathFromCatalog } from "../helpers/session-file";

const markdownResponse = [
  "## Markdown rendering proof",
  "",
  "Assistant responses should render **strong text**, *emphasis*, and `inline code`.",
  "",
  "- First bullet",
  "- Second bullet",
  "",
  "1. First numbered item",
  "2. Second numbered item",
  "",
  "```ts",
  'const rendered: string = "markdown";',
  "```",
  "",
  "Open the [issue](https://github.com/minghinmatthewlam/pi-gui/issues/19).",
].join("\n");

const mermaidResponse = [
  "## Mermaid rendering proof",
  "",
  "```mermaid",
  "flowchart LR",
  "  A[Start] --> B[Done]",
  "```",
  "",
  "```mermaid",
  "flowchart TD",
  "  A[One] --> B[Two] --> C[Three] --> D[Four] --> E[Five] --> F[Six] --> G[Seven]",
  "```",
  "",
  "```mermaid",
  "flowchart LR",
  "  broken -->",
  "```",
].join("\n");

const tableResponse = [
  "## Table layout proof",
  "",
  "| Key | Value |",
  "| --- | --- |",
  "| Status | Ready |",
  "",
  "| Package | Platform | Architecture | Artifact | Checksum | Distribution channel |",
  "| --- | --- | --- | --- | --- | --- |",
  `| desktop | macOS | arm64 | ${"pi-gui-release-artifact-".repeat(4)}.dmg | ${"abcdef0123456789".repeat(4)} | GitHub prerelease with automatic updates |`,
].join("\n");

test("renders markdown formatting in assistant responses", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const proofDir = process.env.PI_APP_MARKDOWN_RENDERING_PROOF_DIR?.trim();
  if (proofDir) {
    await mkdir(proofDir, { recursive: true });
  }
  const workspacePath = await makeWorkspace("message-markdown-workspace");
  const firstRun = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  let workspaceId = "";
  let sessionId = "";
  try {
    const window = await firstRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Markdown proof thread");
    const state = await getDesktopState(window);
    workspaceId = state.selectedWorkspaceId;
    sessionId = state.selectedSessionId;
    expect(workspaceId).toBeTruthy();
    expect(sessionId).toBeTruthy();
  } finally {
    await firstRun.close();
  }

  const sessionFilePath = await sessionFilePathFromCatalog(userDataDir, { workspaceId, sessionId });
  await appendMessagesToSessionFile(sessionFilePath, [
    { role: "user", text: "Return the verification report." },
    { role: "assistant", text: markdownResponse },
  ]);

  const secondRun = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await secondRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);

    const messageRow = window.locator(".timeline-item--assistant", {
      hasText: "Markdown rendering proof",
    });
    await expect(messageRow).toBeVisible();
    await expect(
      messageRow.getByRole("heading", { level: 2, name: "Markdown rendering proof" }),
    ).toBeVisible();
    await expect(messageRow.locator("strong")).toHaveText("strong text");
    await expect(messageRow.locator("em")).toHaveText("emphasis");
    await expect(messageRow.locator(":not(pre) > code")).toHaveText("inline code");
    await expect(messageRow.locator("ul > li")).toHaveText(["First bullet", "Second bullet"]);
    await expect(messageRow.locator("ol > li")).toHaveText([
      "First numbered item",
      "Second numbered item",
    ]);
    await expect(messageRow.locator("pre code")).toContainText(
      'const rendered: string = "markdown";',
    );

    const issueLink = messageRow.getByRole("link", { name: "issue" });
    await expect(issueLink).toHaveAttribute(
      "href",
      "https://github.com/minghinmatthewlam/pi-gui/issues/19",
    );
    await expect(messageRow).not.toContainText("## Markdown rendering proof");
    await expect(messageRow).not.toContainText("```ts");

    if (proofDir) {
      await window.screenshot({
        path: join(proofDir, "assistant-markdown-rendering.png"),
        fullPage: true,
      });
    }
  } finally {
    await secondRun.close();
  }
});

test("previews Mermaid diagrams and opens a zoomable viewer", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-mermaid-workspace");
  const firstRun = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  let workspaceId = "";
  let sessionId = "";
  try {
    const window = await firstRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Mermaid proof thread");
    const state = await getDesktopState(window);
    workspaceId = state.selectedWorkspaceId;
    sessionId = state.selectedSessionId;
  } finally {
    await firstRun.close();
  }

  const sessionFilePath = await sessionFilePathFromCatalog(userDataDir, { workspaceId, sessionId });
  await appendMessagesToSessionFile(sessionFilePath, [
    { role: "user", text: "Return diagrams." },
    { role: "assistant", text: mermaidResponse },
  ]);

  const secondRun = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await secondRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);

    const messageRow = window.locator(".timeline-item--assistant", {
      hasText: "Mermaid rendering proof",
    });
    await expect(messageRow).toBeVisible();
    await expect(messageRow.locator("pre:has(.mermaid-diagram)")).toHaveCount(0);

    const diagrams = messageRow.getByTestId("mermaid-diagram");
    await expect(diagrams).toHaveCount(3);
    await expect(diagrams.nth(0)).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
    await expect(diagrams.nth(1)).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
    await expect(diagrams.nth(2)).toHaveAttribute("data-state", "error", { timeout: 20_000 });

    await expect(diagrams.nth(0)).toHaveAttribute("data-mode", "fit");
    await expect(diagrams.nth(1)).toHaveAttribute("data-mode", "clip");
    await expect(diagrams.nth(0).locator("svg")).toBeVisible();
    await expect(diagrams.nth(1).getByTestId("mermaid-fade")).toBeVisible();
    await expect(diagrams.nth(2)).toContainText("broken -->");

    // A failed diagram must not leave Mermaid's temporary body-level render node behind:
    // it sits below the app in normal flow and turns the whole window into a scroller.
    const bodyNodes = await window.evaluate(() => ({
      stray: [...document.body.querySelectorAll("[id^='dpi-mermaid-']")].length,
      extraBodyChildren: document.body.children.length - 1,
      rootScrollRange:
        document.documentElement.scrollHeight - document.documentElement.clientHeight,
      bodyScrollRange: document.body.scrollHeight - document.body.clientHeight,
    }));
    expect(bodyNodes).toEqual({
      stray: 0,
      extraBodyChildren: 0,
      rootScrollRange: 0,
      bodyScrollRange: 0,
    });
    expect(
      await window.evaluate(() => {
        globalThis.scrollTo(0, 200);
        return globalThis.scrollY;
      }),
    ).toBe(0);

    await expect
      .poll(() =>
        messageRow.evaluate((element) => {
          const ready = [
            ...element.querySelectorAll<HTMLElement>(".mermaid-diagram[data-state='ready']"),
          ];
          return ready.map((diagram) => {
            const canvas = diagram.querySelector<HTMLElement>(".mermaid-diagram__canvas");
            const svg = diagram.querySelector<SVGElement>("svg");
            if (!canvas || !svg) {
              return Number.POSITIVE_INFINITY;
            }
            const delta = Math.abs(
              canvas.getBoundingClientRect().width - svg.getBoundingClientRect().width,
            );
            return delta < 1;
          });
        }),
      )
      .toEqual([true, true]);

    const expand = diagrams.nth(0).getByTestId("mermaid-expand");
    await expand.click();
    const viewer = window.getByTestId("mermaid-viewer");
    await expect(viewer).toBeVisible();
    const stage = window.getByTestId("mermaid-viewer-stage");
    const initialScale = Number(await stage.getAttribute("data-scale"));
    expect(initialScale).toBeGreaterThan(0);
    expect(
      await stage.evaluate((element) => {
        const canvas = element.querySelector<HTMLElement>(".mermaid-viewer__canvas");
        const svg = element.querySelector("svg");
        return canvas && svg
          ? Math.abs(element.clientWidth - canvas.clientWidth) < 1 &&
              Math.abs(canvas.getBoundingClientRect().width - svg.getBoundingClientRect().width) < 1
          : false;
      }),
    ).toBe(true);

    await viewer.getByRole("button", { name: "Zoom in" }).click();
    await expect
      .poll(async () => Number(await stage.getAttribute("data-scale")))
      .toBeGreaterThan(initialScale);

    await viewer.getByRole("button", { name: "Fit diagram" }).click();
    await expect
      .poll(async () => Math.abs(Number(await stage.getAttribute("data-scale")) - initialScale))
      .toBeLessThan(0.001);

    await window.keyboard.press("ArrowRight");
    await expect
      .poll(async () => Number(await stage.getAttribute("data-offset-x")))
      .toBeLessThan(0);

    for (let index = 0; index < 30; index += 1) {
      await window.keyboard.press("ArrowRight");
    }
    const clampedOffset = await stage.getAttribute("data-offset-x");
    await window.keyboard.press("ArrowRight");
    await expect.poll(async () => stage.getAttribute("data-offset-x")).toBe(clampedOffset);

    await viewer.getByRole("button", { name: "Fit diagram" }).click();
    await window.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(expand).toBeFocused();
  } finally {
    await secondRun.close();
  }
});

test("keeps compact GFM tables content-sized and scrolls wide tables locally", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-markdown-tables-workspace");
  const firstRun = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  let workspaceId = "";
  let sessionId = "";
  try {
    const window = await firstRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Markdown table proof thread");
    const state = await getDesktopState(window);
    workspaceId = state.selectedWorkspaceId;
    sessionId = state.selectedSessionId;
  } finally {
    await firstRun.close();
  }

  const sessionFilePath = await sessionFilePathFromCatalog(userDataDir, { workspaceId, sessionId });
  await appendMessagesToSessionFile(sessionFilePath, [
    { role: "user", text: "Return tables with compact and wide content." },
    { role: "assistant", text: tableResponse },
  ]);

  const secondRun = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await secondRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);

    const messageRow = window.locator(".timeline-item--assistant", {
      hasText: "Table layout proof",
    });
    await expect(messageRow).toBeVisible();
    const tableScrollers = messageRow.locator(".message__table-scroll");
    await expect(tableScrollers).toHaveCount(2);

    await expect
      .poll(() =>
        messageRow.evaluate((element) => {
          const content = element.querySelector<HTMLElement>(".message__content");
          const transcript = document.querySelector<HTMLElement>('[data-testid="transcript"]');
          const scrollers = element.querySelectorAll<HTMLElement>(".message__table-scroll");
          if (!content || !transcript || scrollers.length !== 2) {
            throw new Error("Expected message content, transcript, and two table scrollers");
          }

          const compact = scrollers[0];
          const wide = scrollers[1];
          const tolerance = 1;
          return {
            compactUsesContentWidth: compact.clientWidth < content.clientWidth - 80,
            compactNeedsNoHorizontalScroll: compact.scrollWidth <= compact.clientWidth + tolerance,
            wideStaysWithinContent:
              wide.getBoundingClientRect().right <=
              content.getBoundingClientRect().right + tolerance,
            wideHasLocalHorizontalScroll: wide.scrollWidth > wide.clientWidth + tolerance,
            transcriptHasNoHorizontalOverflow:
              transcript.scrollWidth <= transcript.clientWidth + tolerance,
          };
        }),
      )
      .toEqual({
        compactUsesContentWidth: true,
        compactNeedsNoHorizontalScroll: true,
        wideStaysWithinContent: true,
        wideHasLocalHorizontalScroll: true,
        transcriptHasNoHorizontalOverflow: true,
      });
  } finally {
    await secondRun.close();
  }
});
