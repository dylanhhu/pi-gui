import { expect, test, type Locator } from "@playwright/test";
import {
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";

/*
 * A standalone `---` used to fall through to Chromium's default `<hr>`: an inset
 * two-edge border in UI gray with 0.5em block margins stacked on the 12px grid
 * gap. It now borrows the transcript's divider treatment: one hairline in the
 * border token across the full measure, with a 4px step of extra space above and
 * below. This pins those metrics, including the trimmed edge when the rule is the
 * message's first or last block.
 */

const ruleMessage = [
  "---",
  "",
  "Paragraph above the rule.",
  "",
  "---",
  "",
  "Paragraph below the rule.",
  "",
  "> Quoted paragraph above a nested rule.",
  ">",
  "> ---",
  ">",
  "> Quoted paragraph below a nested rule.",
  "",
  "Setext title",
  "---",
  "",
  "Paragraph after the setext heading.",
  "",
  "---",
].join("\n");

interface RuleMetrics {
  readonly lineColor: string;
  readonly contentWidth: number;
  readonly trailingRuleFlush: number | null;
  readonly blockTags: readonly string[];
  readonly rules: readonly {
    readonly height: number;
    readonly width: number;
    readonly borderTopWidth: string;
    readonly borderBottomWidth: string;
    readonly background: string;
    readonly gapAbove: number | null;
    readonly gapBelow: number | null;
    readonly nested: boolean;
  }[];
}

async function getRuleMetrics(row: Locator): Promise<RuleMetrics> {
  return row.evaluate((element) => {
    const content = element.querySelector<HTMLElement>(".message__content");
    if (!content) throw new Error("Expected a rendered markdown message");

    const rect = (node: Element) => node.getBoundingClientRect();
    const children = Array.from(content.children) as HTMLElement[];
    const last = children[children.length - 1];

    // Resolve the token the same way the browser resolves the rule's background,
    // so the assertion follows theme changes instead of hard-coding a colour.
    const probe = document.createElement("div");
    probe.style.background = "var(--line)";
    document.body.append(probe);
    const lineColor = getComputedStyle(probe).backgroundColor;
    probe.remove();

    const rules = Array.from(content.querySelectorAll("hr")).map((node) => {
      const style = getComputedStyle(node);
      const box = rect(node);
      const previous = node.previousElementSibling;
      const next = node.nextElementSibling;
      return {
        height: box.height,
        width: box.width,
        borderTopWidth: style.borderTopWidth,
        borderBottomWidth: style.borderBottomWidth,
        background: style.backgroundColor,
        gapAbove: previous ? box.top - rect(previous).bottom : null,
        gapBelow: next ? rect(next).top - box.bottom : null,
        nested: node.closest("blockquote") !== null,
      };
    });

    return {
      lineColor,
      contentWidth: rect(content).width,
      trailingRuleFlush: last?.tagName === "HR" ? rect(content).bottom - rect(last).bottom : null,
      blockTags: children.map((node) => node.tagName),
      rules,
    };
  });
}

test("styles Markdown rules as transcript hairlines", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-hr-workspace");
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
    await prompt.fill(ruleMessage);
    await window.getByRole("button", { name: "Start thread" }).click();

    const row = window.locator(".timeline-item--user", { hasText: "Paragraph above the rule." });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row.locator(".message__content hr")).toHaveCount(4);

    const metrics = await getRuleMetrics(row);
    // The rules are standalone blocks; `Setext title\n---` is an h2 instead.
    expect(metrics.blockTags).toEqual(["HR", "P", "HR", "P", "BLOCKQUOTE", "H2", "P", "HR"]);
    await expect(row.getByRole("heading", { level: 2, name: "Setext title" })).toBeVisible();

    for (const rule of metrics.rules) {
      expect(rule.height).toBe(1);
      expect(rule.borderTopWidth).toBe("0px");
      expect(rule.borderBottomWidth).toBe("0px");
      expect(rule.background).toBe(metrics.lineColor);
    }

    // Direct children of the grid span the measure and sit 12px gap + 4px margin
    // from their neighbours. A rule nested in a blockquote is off the grid, so its
    // margin is the only spacing it gets.
    const [leading, middle, nested, trailing] = metrics.rules;
    expect(leading?.width).toBe(metrics.contentWidth);
    expect(leading?.gapAbove).toBeNull();
    expect(leading?.gapBelow).toBe(16);
    expect(middle?.width).toBe(metrics.contentWidth);
    expect(middle?.gapAbove).toBe(16);
    expect(middle?.gapBelow).toBe(16);
    expect(nested?.nested).toBe(true);
    expect(nested?.gapAbove).toBe(4);
    expect(nested?.gapBelow).toBe(4);
    expect(trailing?.width).toBe(metrics.contentWidth);
    expect(trailing?.gapAbove).toBe(16);
    expect(trailing?.gapBelow).toBeNull();
    expect(metrics.trailingRuleFlush).not.toBeNull();
    expect(Math.abs(metrics.trailingRuleFlush ?? 1)).toBeLessThan(0.5);

    await row.screenshot({ path: test.info().outputPath("message-hr.png") });
  } finally {
    await harness.close();
  }
});
