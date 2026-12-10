import { expect, test, type Locator } from "@playwright/test";
import {
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";

/*
 * Headings in a reply used to rely on browser defaults: bold at 2em/1.5em with
 * block margins that grew as the level shrank, stacked on the 12px grid gap. A
 * heading then sat as far from the text it introduces as from the block above
 * it. This pins the corrected rule: a heading takes extra space above and only
 * less than the normal block gap below: h1-h4 move on the 30/24/20/16 size ramp,
 * and the last two levels step down in ink instead of dropping below body size.
 */

const headingMessage = [
  "Intro paragraph before the first heading.",
  "",
  "# Alpha heading",
  "",
  "Paragraph under alpha.",
  "",
  "## Beta heading",
  "",
  "Paragraph under beta.",
  "",
  "### Gamma heading",
  "",
  "Paragraph under gamma.",
  "",
  "#### Delta heading",
  "",
  "Paragraph under delta.",
  "",
  "##### Epsilon heading",
  "",
  "Paragraph under epsilon.",
  "",
  "###### Zeta heading",
  "",
  "####### Not a heading",
].join("\n");

interface HeadingMetrics {
  readonly levels: readonly {
    readonly level: string;
    readonly fontSize: number;
    readonly weight: number;
    readonly color: string;
    readonly gapAbove: number;
    readonly gapBelow: number;
  }[];
}

async function getHeadingMetrics(row: Locator): Promise<HeadingMetrics> {
  return row.evaluate((element) => {
    const content = (element as HTMLElement).querySelector<HTMLElement>(".message__content");
    if (!content) throw new Error("Expected a rendered markdown message");

    const children = Array.from(content.children) as HTMLElement[];
    const rect = (node: HTMLElement) => node.getBoundingClientRect();
    const headings = children
      .map((node, index) => ({ node, index }))
      .filter(({ node }) => /^H[1-6]$/.test(node.tagName));

    const gaps = headings.map(({ node, index }) => {
      const box = rect(node);
      const previous = children[index - 1];
      const next = children[index + 1];
      return {
        level: node.tagName.toLowerCase(),
        fontSize: Number.parseFloat(getComputedStyle(node).fontSize),
        weight: Number(getComputedStyle(node).fontWeight),
        color: getComputedStyle(node).color,
        // The grid gap sits between the boxes; a margin inside the heading's
        // grid area shows up as extra distance from the previous box.
        gapAbove: previous ? box.top - rect(previous).bottom : 0,
        gapBelow: next ? rect(next).top - box.bottom : 0,
      };
    });

    return { levels: gaps };
  });
}

test("keeps message headings closer to the text they introduce than to the block above", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-headings-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await window
      .getByRole("complementary")
      .getByRole("button", { name: "New thread", exact: true })
      .click();

    const prompt = window.getByLabel("New thread prompt");
    await expect(prompt).toBeVisible();
    await prompt.fill(headingMessage);
    await window.getByRole("button", { name: "Start thread" }).click();

    const row = window.locator(".timeline-item--user", { hasText: "Alpha heading" });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row.locator(".message__content h3")).toBeVisible();

    const metrics = await getHeadingMetrics(row);
    expect(metrics.levels.map((heading) => heading.level)).toEqual([
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
    ]);

    const expectedSize: Record<string, number> = {
      h1: 30,
      h2: 24,
      h3: 20,
      h4: 16,
      h5: 14,
      h6: 13,
    };

    for (const heading of metrics.levels) {
      // 30/24/20/16: steps shrink toward body size instead of dropping under it.
      expect(heading.fontSize, `${heading.level} size`).toBe(expectedSize[heading.level]);
      expect(heading.weight).toBe(600);
      // The bigger levels get more lead-in than the compact ones.
      const top = ["h1", "h2"].includes(heading.level);
      expect(heading.gapAbove, `${heading.level} gap above`).toBe(top ? 28 : 24);
      // Space below shrinks with the level: h1 12, h2 10, h3 and below 8.
      const expectedBelow: Record<string, number> = {
        h1: 12,
        h2: 10,
        h3: 8,
        h4: 8,
        h5: 8,
        h6: 8,
      };
      expect(heading.gapBelow, `${heading.level} gap below`).toBe(expectedBelow[heading.level]);
    }

    // h5 and h6 carry their step in ink, so they must differ from each other and
    // from h4.
    const colors = new Map(metrics.levels.map((heading) => [heading.level, heading.color]));
    expect(colors.get("h4")).not.toBe(colors.get("h5"));
    expect(colors.get("h5")).not.toBe(colors.get("h6"));

    await row.screenshot({ path: test.info().outputPath("message-headings.png") });
  } finally {
    await harness.close();
  }
});
