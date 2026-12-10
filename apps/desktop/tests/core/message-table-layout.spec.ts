import { expect, test, type Page } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedTranscriptMessages,
  waitForTimelineLayout,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";
import { TABLE_WRAP_FIXTURES, TABLE_WRAP_FIXTURE_MESSAGE } from "../helpers/table-wrap-fixtures";

// The table layout policy is inferred from cell content, so these fixtures are the
// regression surface for that inference: a wide matrix that must fit the measure, a
// compact key/value table that must stay content-sized, and a mostly-identifier
// column that must not split at its underscores.

interface FixtureLayout {
  readonly id: string;
  readonly tableWidth: number;
  readonly wrapperWidth: number;
  readonly overflows: boolean;
  /** Per body cell: text, whether it fits on one line, and its break-point count. */
  readonly cells: readonly {
    readonly text: string;
    readonly singleLine: boolean;
    readonly breaks: number;
  }[];
}

test("lays out table fixtures by inferred column kind", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("message-table-layout-workspace");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Table layout fixtures");
    await seedTranscriptMessages(harness, window, {
      count: 1,
      textFactory: () => TABLE_WRAP_FIXTURE_MESSAGE,
    });
    await expect(window.locator(".message__table-scroll")).toHaveCount(TABLE_WRAP_FIXTURES.length);
    await waitForTimelineLayout(window);

    const layouts = await measureFixtures(window);
    const byId = new Map(layouts.map((layout) => [layout.id, layout]));
    const fixture = (id: string): FixtureLayout => {
      const layout = byId.get(id);
      if (!layout) {
        throw new Error(`Fixture ${id} did not render`);
      }
      return layout;
    };

    // Nothing hides behind a horizontal scroller: the prose column absorbs the slack.
    expect(layouts.filter((layout) => layout.overflows).map((layout) => layout.id)).toEqual([]);

    // Short values keep their width; the prose column beside them wraps.
    const verdict = fixture("verdict");
    expect(cellByText(verdict, "Valid, wrong failure mode").singleLine).toBe(true);
    expect(cellContaining(verdict, "Replay is not a mutation").singleLine).toBe(false);

    // A short key/value table stays small instead of stretching to the measure the
    // prose table fills.
    expect(fixture("compact").tableWidth).toBeLessThan(verdict.tableWidth - 80);

    // Six columns, one 64-character checksum: the prose column keeps readable width.
    const matrix = fixture("matrix");
    expect(matrix.tableWidth).toBeLessThanOrEqual(matrix.wrapperWidth);
    expect(cellContaining(matrix, "GitHub prerelease").singleLine).toBe(false);

    // The reported defect: a pinned constraint name split at its underscore.
    const constraint = cellByText(fixture("mixed-risk"), "ck_positive_amount");
    expect(constraint.singleLine).toBe(true);
    expect(constraint.breaks).toBe(0);
  } finally {
    await harness.close();
  }
});

function cellByText(layout: FixtureLayout, text: string): FixtureLayout["cells"][number] {
  const cell = layout.cells.find((candidate) => candidate.text === text);
  if (!cell) {
    throw new Error(`No cell with text ${text} in fixture ${layout.id}`);
  }
  return cell;
}

function cellContaining(layout: FixtureLayout, fragment: string): FixtureLayout["cells"][number] {
  const cell = layout.cells.find((candidate) => candidate.text.includes(fragment));
  if (!cell) {
    throw new Error(`No cell containing ${fragment} in fixture ${layout.id}`);
  }
  return cell;
}

async function measureFixtures(window: Page): Promise<FixtureLayout[]> {
  return window.evaluate(
    ({ ids }) => {
      const wrappers = [...document.querySelectorAll<HTMLElement>(".message__table-scroll")];
      const tolerance = 1;
      const lineCount = (element: HTMLElement): number => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      };
      return wrappers.map((wrapper, index) => {
        const table = wrapper.querySelector("table");
        if (!table) {
          throw new Error(`Missing table at index ${index}`);
        }
        return {
          id: ids[index] ?? `fixture-${index}`,
          tableWidth: Math.round(table.getBoundingClientRect().width),
          wrapperWidth: wrapper.clientWidth,
          overflows: wrapper.scrollWidth > wrapper.clientWidth + tolerance,
          cells: [...table.querySelectorAll<HTMLElement>("tbody td")].map((cell) => ({
            text: (cell.textContent ?? "").trim(),
            singleLine: lineCount(cell) <= 1,
            breaks: cell.querySelectorAll("wbr").length,
          })),
        };
      });
    },
    { ids: TABLE_WRAP_FIXTURES.map((fixture) => fixture.id) },
  );
}
