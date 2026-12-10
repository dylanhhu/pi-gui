import { expect, test } from "@playwright/test";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import {
  classifyTableColumn,
  profileTableCell,
  remarkTableColumnHints,
} from "../../src/features/conversation/table-column-hints";

interface AnnotatedNode {
  type: string;
  value?: string;
  children?: AnnotatedNode[];
  data?: {
    hProperties?: Record<string, string>;
  };
}

function annotate(markdown: string): AnnotatedNode {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkTableColumnHints());
  return processor.runSync(processor.parse(markdown)) as AnnotatedNode;
}

function firstTable(tree: AnnotatedNode): AnnotatedNode {
  const table = findTable(tree);
  if (!table) {
    throw new Error("Expected a table in the parsed markdown");
  }
  return table;
}

function findTable(node: AnnotatedNode): AnnotatedNode | null {
  if (node.type === "table") {
    return node;
  }
  for (const child of node.children ?? []) {
    const found = findTable(child);
    if (found) {
      return found;
    }
  }
  return null;
}

/** Kind of every cell in `column`, header row first. */
function columnKinds(table: AnnotatedNode, column: number): string[] {
  return (table.children ?? []).map(
    (row) => row.children?.[column]?.data?.hProperties?.dataColKind ?? "?",
  );
}

/** Whether the cell at `column` is pinned to one line, header row first. */
function columnWrap(table: AnnotatedNode, column: number): string[] {
  return (table.children ?? []).map((row) =>
    row.children?.[column]?.data?.hProperties?.dataNowrap === "true" ? "nowrap" : "wrap",
  );
}

const VERDICT_TABLE = [
  "| # | Verdict | Correction |",
  "| --- | --- | --- |",
  "| 1 | Valid, mis-framed | Replay is not a mutation, so it needs no `FOR SHARE` — only the status check every request already does. |",
  "| 2 | Valid, wrong failure mode | `updateManyAndReturn` already exists for this exact case; the real risks are a concurrent purge. |",
  "| 3 | Valid, keep | Repo maps every unique `uq_*`; the constraint name is the live fallback. |",
  "| 4 | Valid, near-unreachable | One-line fix; classify as 404, not 409 |",
  "| 5 | Wrong | Catching outside `withTenantTransaction` is the established pattern; 25P02 only arises inside. |",
].join("\n");

test("profileTableCell treats single tokens as atomic", () => {
  const atomic = profileTableCell({
    type: "tableCell",
    children: [{ type: "text", value: "404" }],
  });
  expect(atomic).toEqual({ text: "404", words: 1, longestToken: 3, atomic: true });

  const wrapped = profileTableCell({
    type: "tableCell",
    children: [{ type: "text", value: "Catching outside the transaction" }],
  });
  expect(wrapped.atomic).toBe(false);
  expect(wrapped.words).toBe(4);

  const tooLong = profileTableCell({
    type: "tableCell",
    children: [{ type: "text", value: "a".repeat(48) }],
  });
  expect(tooLong.atomic).toBe(false);
});

test("classifyTableColumn separates value columns from prose columns", () => {
  const numbers = ["1", "2", "3"].map((value) =>
    profileTableCell({ type: "tableCell", children: [{ type: "text", value }] }),
  );
  expect(classifyTableColumn(numbers)).toBe("atomic");

  const prose = [
    "Replay is not a mutation, so it needs no FOR SHARE — only the status check.",
    "One-line fix; classify as 404, not 409",
    "Catching outside the transaction is the established pattern.",
  ].map((value) => profileTableCell({ type: "tableCell", children: [{ type: "text", value }] }));
  expect(classifyTableColumn(prose)).toBe("prose");

  // Two single-token cells out of five: short values that still need to wrap when
  // the measure is tight, which is the band where per-cell rules decide.
  const verdicts = [
    "Valid, mis-framed",
    "Valid, wrong failure mode",
    "Valid, near-unreachable",
    "Valid, keep",
    "Wrong",
  ].map((value) => profileTableCell({ type: "tableCell", children: [{ type: "text", value }] }));
  expect(classifyTableColumn(verdicts)).toBe("compact");
});

test("classifyTableColumn lets prose win over a mostly-atomic column", () => {
  const mostlyIds = [
    "uq_tenant_slug",
    "fk_tenant_id",
    "ck_positive_amount",
    "Grants the purge cascade a foreign key it can follow",
    "A constraint name long enough to read as prose in the cell text",
  ].map((value) => profileTableCell({ type: "tableCell", children: [{ type: "text", value }] }));
  expect(classifyTableColumn(mostlyIds)).toBe("prose");
});

test("classifyTableColumn keeps long cells out of the compact band", () => {
  // One cell past the compact ceiling is enough: the column has to be able to wrap
  // or it would hold the measure hostage.
  const longValues = [
    "Valid, keep",
    "Wrong",
    "Valid, mis-framed",
    "Valid but the failure mode is reported against the wrong envelope type",
  ].map((value) => profileTableCell({ type: "tableCell", children: [{ type: "text", value }] }));
  expect(classifyTableColumn(longValues)).toBe("mixed");
});

test("remarkTableColumnHints pins identifier and number columns to one line", () => {
  const table = firstTable(annotate(VERDICT_TABLE));
  expect(columnKinds(table, 0)).toEqual([
    "atomic",
    "atomic",
    "atomic",
    "atomic",
    "atomic",
    "atomic",
  ]);
  expect(columnWrap(table, 0)).toEqual([
    "nowrap",
    "nowrap",
    "nowrap",
    "nowrap",
    "nowrap",
    "nowrap",
  ]);
});

test("remarkTableColumnHints lets the prose column absorb the measure", () => {
  const table = firstTable(annotate(VERDICT_TABLE));
  expect(columnKinds(table, 2)).toEqual(["prose", "prose", "prose", "prose", "prose", "prose"]);
  // The header is one token, so it keeps its width even in a prose column.
  expect(columnWrap(table, 2)).toEqual(["nowrap", "wrap", "wrap", "wrap", "wrap", "wrap"]);
});

test("remarkTableColumnHints keeps short value columns whole", () => {
  const table = firstTable(annotate(VERDICT_TABLE));
  expect(columnKinds(table, 1)[0]).toBe("compact");
  // "Valid, wrong failure mode" reads badly split over two lines beside the prose.
  expect(columnWrap(table, 1)).toEqual([
    "nowrap",
    "nowrap",
    "nowrap",
    "nowrap",
    "nowrap",
    "nowrap",
  ]);
});

test("remarkTableColumnHints still wraps a column with one over-long cell", () => {
  const table = firstTable(
    annotate(
      [
        "| # | Verdict | Correction |",
        "| --- | --- | --- |",
        "| 1 | Valid, keep | Replay is not a mutation, so it needs no rewrite. |",
        "| 2 | Valid but the failure mode is reported against the wrong envelope type | Rewrite the classifier. |",
      ].join("\n"),
    ),
  );
  expect(columnKinds(table, 1)[0]).toBe("mixed");
  // The one-word header stays intact; the value cells wrap instead of holding width.
  expect(columnWrap(table, 1)).toEqual(["nowrap", "wrap", "wrap"]);
});

test("remarkTableColumnHints annotates every cell with its column index", () => {
  const table = firstTable(annotate(VERDICT_TABLE));
  const header = table.children?.[0];
  expect(header?.children?.map((cell) => cell.data?.hProperties?.dataColIndex)).toEqual([
    "0",
    "1",
    "2",
  ]);
});
