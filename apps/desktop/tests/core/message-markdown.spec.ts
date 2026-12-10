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

// Both labels are wider than upstream's 120px wrap width but fit on one line at the
// app's: at 120 this diagram collapses into a column of "DesktopAppSt"/"ore" fragments.
const longLabelMermaidResponse = [
  "## Wide label proof",
  "",
  "```mermaid",
  "flowchart TD",
  '  A["DesktopAppStore"] --> B["Renderer feature"]',
  "```",
].join("\n");

const codeLanguagesResponse = [
  "## Code languages proof",
  "",
  "```rust",
  "fn main() {",
  '    println!("hi");',
  "}",
  "```",
  "",
  "```text",
  "no colours here",
  "```",
  "",
  "```cobol",
  "DISPLAY 'hi'.",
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
  `| desktop | macOS | arm64 | ${"pi-gui-release-artifact-".repeat(4)}.dmg | ${"abcdef0123456789".repeat(4)} | GitHub prerelease with automatic updates through the updater feed |`,
  "",
  "| Token | Note |",
  "| --- | --- |",
  `| ${"unbreakabletoken".repeat(12)} | No break opportunity exists in this cell |`,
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
    // The fence is coloured once the highlighter has loaded; inline code never is.
    await expect(messageRow.locator("pre code span[style*='color']").first()).toBeVisible();
    await expect(messageRow.locator(":not(pre) > code span")).toHaveCount(0);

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

test("colours fenced code by language and leaves the rest plain", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-code-languages-workspace");
  const firstRun = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  let workspaceId = "";
  let sessionId = "";
  try {
    const window = await firstRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Code languages thread");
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
    { role: "user", text: "Show me some code." },
    { role: "assistant", text: codeLanguagesResponse },
  ]);

  const secondRun = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await secondRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);

    const messageRow = window.locator(".timeline-item--assistant", {
      hasText: "Code languages proof",
    });
    await expect(messageRow).toBeVisible();
    const fences = messageRow.locator("pre code");
    await expect(fences).toHaveCount(3);

    // Rust is not preloaded, so this also proves the grammar loads on demand.
    const rustFence = fences.nth(0);
    await expect(rustFence).toContainText('println!("hi");');
    await expect(rustFence.locator("span[style*='color']").first()).toBeVisible({
      timeout: 15_000,
    });

    // `text` has no colours to add, and an unshipped language stays untouched.
    const textFence = fences.nth(1);
    await expect(textFence).toHaveText("no colours here");
    await expect(textFence.locator("span")).toHaveCount(0);
    const unknownFence = fences.nth(2);
    await expect(unknownFence).toHaveText("DISPLAY 'hi'.");
    await expect(unknownFence.locator("span")).toHaveCount(0);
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

test("keeps Mermaid node labels whole instead of wrapping them mid-word", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-mermaid-labels-workspace");
  const firstRun = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  let workspaceId = "";
  let sessionId = "";
  try {
    const window = await firstRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Wide label thread");
    const state = await getDesktopState(window);
    workspaceId = state.selectedWorkspaceId;
    sessionId = state.selectedSessionId;
  } finally {
    await firstRun.close();
  }

  const sessionFilePath = await sessionFilePathFromCatalog(userDataDir, { workspaceId, sessionId });
  await appendMessagesToSessionFile(sessionFilePath, [
    { role: "user", text: "Show a diagram with long labels." },
    { role: "assistant", text: longLabelMermaidResponse },
  ]);

  const secondRun = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await secondRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    const diagram = window
      .locator(".timeline-item--assistant", { hasText: "Wide label proof" })
      .getByTestId("mermaid-diagram");
    await expect(diagram).toHaveAttribute("data-state", "ready", { timeout: 20_000 });

    const drawn = await diagram.evaluate((element) => {
      const svg = element.querySelector("svg");
      if (!svg) {
        throw new Error("Expected a rendered diagram");
      }
      return {
        intrinsicWidth: svg.viewBox.baseVal.width,
        labelLines: [
          ...new Set(
            [...svg.querySelectorAll("tspan")].map((tspan) => tspan.textContent?.trim() ?? ""),
          ),
        ].filter(Boolean),
      };
    });

    // Upstream's 120px wrap cuts this label into "DesktopAppSt" and "ore" because the
    // word has no break opportunity before the wrap width; at the app's wrap width it
    // stays whole.
    expect(drawn.labelLines).toContain("DesktopAppStore");
    expect(drawn.labelLines).not.toContain("DesktopAppSt");
    // Both labels then size their nodes, so the diagram is no longer the 168px-wide
    // column upstream's wrap width produced.
    expect(drawn.intrinsicWidth).toBeGreaterThan(200);
  } finally {
    await secondRun.close();
  }
});

test("sizes table columns by content and wraps the prose column", async () => {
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
    await expect(tableScrollers).toHaveCount(3);

    await expect
      .poll(() =>
        messageRow.evaluate((element) => {
          const content = element.querySelector<HTMLElement>(".message__content");
          const transcript = document.querySelector<HTMLElement>('[data-testid="transcript"]');
          const scrollers = element.querySelectorAll<HTMLElement>(".message__table-scroll");
          if (!content || !transcript || scrollers.length !== 3) {
            throw new Error("Expected message content, transcript, and three table scrollers");
          }

          const compact = scrollers[0];
          const wide = scrollers[1];
          const unbreakable = scrollers[2];
          const tolerance = 1;
          const wrapsWithinOneLine = (cell: HTMLElement): boolean =>
            cell.clientHeight <= Number.parseFloat(getComputedStyle(cell).lineHeight) * 1.5;
          const wideCells = [...wide.querySelectorAll<HTMLElement>("tbody td")];
          const pinned = [...wide.querySelectorAll<HTMLElement>("tbody td[data-nowrap]")];
          const pinnedText = (cell: HTMLElement): string => (cell.textContent ?? "").trim();
          const breakPoints = (cell: HTMLElement): number => cell.querySelectorAll("wbr").length;
          return {
            compactUsesContentWidth: compact.clientWidth < content.clientWidth - 80,
            compactNeedsNoHorizontalScroll: compact.scrollWidth <= compact.clientWidth + tolerance,
            wideStaysWithinContent:
              wide.getBoundingClientRect().right <=
              content.getBoundingClientRect().right + tolerance,
            // The prose column wraps into the measure instead of scrolling.
            wideNeedsNoHorizontalScroll: wide.scrollWidth <= wide.clientWidth + tolerance,
            wideProseColumnWrapped: wideCells.some((cell) => !wrapsWithinOneLine(cell)),
            // Pinned columns keep their content: nothing is clipped or squeezed.
            widePinnedColumnsFit: pinned.every(
              (cell) => cell.scrollWidth <= cell.clientWidth + tolerance,
            ),
            // A pinned short identifier holds its column instead of splitting at a
            // delimiter; a long checksum is allowed break points so it cannot starve
            // the prose column beside it.
            pinnedShortIdentifiersHold: pinned
              .filter((cell) => pinnedText(cell).length > 0 && pinnedText(cell).length < 24)
              .every((cell) => breakPoints(cell) === 0),
            pinnedLongTokensGetRelief: pinned
              .filter((cell) => pinnedText(cell).length >= 32)
              .every((cell) => breakPoints(cell) > 0),
            // A cell with no break opportunity still falls back to local scrolling.
            unbreakableTokenScrollsLocally:
              unbreakable.scrollWidth > unbreakable.clientWidth + tolerance,
            transcriptHasNoHorizontalOverflow:
              transcript.scrollWidth <= transcript.clientWidth + tolerance,
          };
        }),
      )
      .toEqual({
        compactUsesContentWidth: true,
        compactNeedsNoHorizontalScroll: true,
        wideStaysWithinContent: true,
        wideNeedsNoHorizontalScroll: true,
        wideProseColumnWrapped: true,
        widePinnedColumnsFit: true,
        pinnedShortIdentifiersHold: true,
        pinnedLongTokensGetRelief: true,
        unbreakableTokenScrollsLocally: true,
        transcriptHasNoHorizontalOverflow: true,
      });

    // The fade affordance names the edges that still hide content, and only those edges
    // carry a mask. Wrapping tables fit the measure now, so the fade belongs only to the
    // table whose cell has no break opportunity and is allowed to scroll locally instead.
    const fadeState = () =>
      tableScrollers.evaluateAll((scrollers) =>
        scrollers.map((scroller) => ({
          edges: scroller.getAttribute("data-scroll-fade"),
          masked: getComputedStyle(scroller).maskImage !== "none",
        })),
      );
    const scrollUnbreakableTable = (fraction: number) =>
      tableScrollers.nth(2).evaluate((scroller, ratio) => {
        scroller.scrollLeft = Math.round((scroller.scrollWidth - scroller.clientWidth) * ratio);
      }, fraction);

    await expect.poll(fadeState).toEqual([
      { edges: "none", masked: false },
      { edges: "none", masked: false },
      { edges: "end", masked: true },
    ]);

    await scrollUnbreakableTable(0.5);
    await expect.poll(fadeState).toEqual([
      { edges: "none", masked: false },
      { edges: "none", masked: false },
      { edges: "both", masked: true },
    ]);

    await scrollUnbreakableTable(1);
    await expect.poll(fadeState).toEqual([
      { edges: "none", masked: false },
      { edges: "none", masked: false },
      { edges: "start", masked: true },
    ]);

    await scrollUnbreakableTable(0);
    await expect.poll(fadeState).toEqual([
      { edges: "none", masked: false },
      { edges: "none", masked: false },
      { edges: "end", masked: true },
    ]);
  } finally {
    await secondRun.close();
  }
});

test("renders Mermaid diagrams without making the window scrollable", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-mermaid-scroll-workspace");
  const firstRun = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  let workspaceId = "";
  let sessionId = "";
  try {
    const window = await firstRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Mermaid scroll thread");
    const state = await getDesktopState(window);
    workspaceId = state.selectedWorkspaceId;
    sessionId = state.selectedSessionId;
  } finally {
    await firstRun.close();
  }

  // A thread long enough to virtualize the answer row out of the rendered window: scrolling
  // back to it mounts a fresh diagram and starts a render mid-scroll.
  const sessionFilePath = await sessionFilePathFromCatalog(userDataDir, { workspaceId, sessionId });
  await appendMessagesToSessionFile(sessionFilePath, [
    ...Array.from({ length: 24 }, (_, index) => [
      { role: "user" as const, text: `Investigate step ${index}.` },
      {
        role: "assistant" as const,
        text: `${"Checked the step and recorded what it changed. ".repeat(6)}(${index})`,
      },
    ]).flat(),
    { role: "user", text: "Wrap up with the diagram." },
    { role: "assistant", text: mermaidResponse },
  ]);

  const secondRun = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await secondRun.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);

    const diagrams = window.getByTestId("mermaid-diagram");
    await expect(diagrams).toHaveCount(3);
    await expect(diagrams.nth(0)).toHaveAttribute("data-state", "ready", { timeout: 20_000 });

    await window.evaluate(() => {
      const pane = document.querySelector<HTMLDivElement>("[data-testid='timeline-pane']");
      if (!pane) {
        throw new Error("Timeline pane was unavailable");
      }
      pane.scrollTop = 0;
      pane.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    await expect(diagrams).toHaveCount(0);

    // Mermaid draws through a temporary node. While a render is in flight the document must
    // stay exactly as tall and as wide as the window: a root scrollbar appearing for even one
    // frame narrows the viewport and shifts the whole transcript sideways.
    const observed = await window.evaluate(async () => {
      const docEl = document.documentElement;
      const column = document.querySelector<HTMLElement>(".timeline");
      const pane = document.querySelector<HTMLDivElement>("[data-testid='timeline-pane']");
      if (!column || !pane) {
        throw new Error("Transcript was unavailable");
      }
      const columnLeft = Math.round(column.getBoundingClientRect().left * 10) / 10;
      const record = {
        renderObserved: false,
        maxRootScrollbarWidth: 0,
        maxRootOverflow: 0,
        maxColumnShift: 0,
      };
      const observer = new MutationObserver((records) => {
        for (const mutation of records) {
          for (const node of mutation.addedNodes) {
            const id = node instanceof Element ? node.id : "";
            if (id.startsWith("pi-mermaid-") || id.startsWith("dpi-mermaid-")) {
              record.renderObserved = true;
            }
          }
        }
      });
      observer.observe(docEl, { childList: true, subtree: true });

      let sampling = true;
      const sample = () => {
        if (!sampling) {
          return;
        }
        record.maxRootScrollbarWidth = Math.max(
          record.maxRootScrollbarWidth,
          globalThis.innerWidth - docEl.clientWidth,
        );
        record.maxRootOverflow = Math.max(
          record.maxRootOverflow,
          docEl.scrollHeight - docEl.clientHeight,
        );
        const left = Math.round(column.getBoundingClientRect().left * 10) / 10;
        record.maxColumnShift = Math.max(record.maxColumnShift, Math.abs(left - columnLeft));
        globalThis.requestAnimationFrame(sample);
      };
      globalThis.requestAnimationFrame(sample);

      pane.scrollTop = pane.scrollHeight;
      pane.dispatchEvent(new Event("scroll", { bubbles: true }));

      // Every diagram in the row renders through the shared queue, so wait for all of them
      // to settle rather than for the first one.
      const diagramNodes = () => [...document.querySelectorAll("[data-testid='mermaid-diagram']")];
      const deadline = Date.now() + 20_000;
      while (
        Date.now() < deadline &&
        (diagramNodes().length !== 3 ||
          diagramNodes().some((diagram) => diagram.getAttribute("data-state") === "loading"))
      ) {
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
      // A few frames past the last render, so a late scrollbar would still land in a sample.
      await new Promise((resolve) => setTimeout(resolve, 400));
      sampling = false;
      observer.disconnect();

      return {
        ...record,
        readyDiagrams: diagramNodes().filter(
          (diagram) => diagram.getAttribute("data-state") === "ready",
        ).length,
        leftoverRenderHosts: document.querySelectorAll("[data-testid='mermaid-render-host']")
          .length,
      };
    });

    expect(observed.renderObserved).toBe(true);
    expect(observed.readyDiagrams).toBe(2);
    expect(observed.maxRootScrollbarWidth).toBe(0);
    expect(observed.maxRootOverflow).toBe(0);
    expect(observed.maxColumnShift).toBe(0);
    expect(observed.leftoverRenderHosts).toBe(0);
  } finally {
    await secondRun.close();
  }
});
