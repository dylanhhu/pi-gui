// Decides how a markdown table spends the transcript measure. Prose columns wrap
// into the slack; atomic columns (numbers, IDs, hashes, single identifiers) keep
// their content width so a narrow measure cannot shred them into slivers.
//
// The hint is inferred from cell content, never from source syntax: the assistant
// emits plain GFM, so nothing here depends on the model cooperating. Column-level
// kinds exist because a column reads as one thing — a mostly-code column should
// not wrap the one cell that happens to contain a sentence.

export type TableColumnKind = "prose" | "atomic" | "compact" | "mixed";

/** Below this, a cell with no internal whitespace is treated as one token. */
const ATOMIC_CELL_MAX_CHARS = 40;
/** Share of single-token cells that makes a whole column read as atomic. */
const ATOMIC_COLUMN_SHARE = 0.6;
/** A column whose longest token exceeds this cannot stay on one line anyway. */
const ATOMIC_COLUMN_MAX_TOKEN = 28;
/** A cell this wordy (or this long) reads as prose. */
const PROSE_CELL_WORDS = 5;
const PROSE_CELL_CHARS = 60;
/** Share of prose cells, or median cell length, that makes a column prose. */
const PROSE_COLUMN_SHARE = 0.4;
const PROSE_COLUMN_MEDIAN_CHARS = 40;
/** Short value columns: a verdict, a status, a file name. Longest cell, median. */
const COMPACT_CELL_MAX_CHARS = 32;
const COMPACT_COLUMN_MEDIAN_CHARS = 24;

interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: {
    hProperties?: Record<string, string>;
  };
}

export interface TableCellProfile {
  /** Cell text with inline code folded in, trimmed. */
  readonly text: string;
  readonly words: number;
  /** Longest whitespace-free run, the number that governs a column's floor. */
  readonly longestToken: number;
  /** One unbroken token: an ID, a number, a hash, a single identifier. */
  readonly atomic: boolean;
}

export function profileTableCell(cell: MarkdownNode): TableCellProfile {
  const text = cellText(cell).trim();
  const tokens = text.split(/\s+/).filter(Boolean);
  return {
    text,
    words: tokens.length,
    longestToken: tokens.reduce((longest, token) => Math.max(longest, token.length), 0),
    atomic: text.length > 0 && text.length <= ATOMIC_CELL_MAX_CHARS && tokens.length === 1,
  };
}

export function classifyTableColumn(profiles: readonly TableCellProfile[]): TableColumnKind {
  if (profiles.length === 0) {
    return "mixed";
  }
  const atomicShare = share(profiles, (profile) => profile.atomic);
  const longestToken = profiles.reduce(
    (longest, profile) => Math.max(longest, profile.longestToken),
    0,
  );
  const proseShare = share(
    profiles,
    (profile) => profile.words >= PROSE_CELL_WORDS || profile.text.length >= PROSE_CELL_CHARS,
  );
  const medianChars = median(profiles.map((profile) => profile.text.length));
  const longestCell = profiles.reduce(
    (longest, profile) => Math.max(longest, profile.text.length),
    0,
  );

  // Prose wins when both read plausible: wrapping the sentences is what keeps the
  // table readable, and single-token cells inside a prose column stay on one line
  // through the per-cell rule below.
  if (proseShare >= PROSE_COLUMN_SHARE || medianChars >= PROSE_COLUMN_MEDIAN_CHARS) {
    return "prose";
  }
  if (atomicShare >= ATOMIC_COLUMN_SHARE && longestToken <= ATOMIC_COLUMN_MAX_TOKEN) {
    return "atomic";
  }
  // Short values ("Valid, wrong failure mode", "in progress") read badly when they
  // wrap into a two-line column; keeping them whole costs the prose column only the
  // width of the longest value, which `<wbr>` then breaks if it truly cannot fit.
  if (longestCell <= COMPACT_CELL_MAX_CHARS && medianChars <= COMPACT_COLUMN_MEDIAN_CHARS) {
    return "compact";
  }
  return "mixed";
}

/**
 * Annotates every `th`/`td` with the kind of its column and whether that cell must
 * stay on one line. `data-nowrap` is what the stylesheet keys off; `data-col-kind`
 * stays in the DOM so a misclassification is visible rather than guessed at.
 */
export function remarkTableColumnHints() {
  return () => (tree: MarkdownNode) => {
    annotateTables(tree);
  };
}

function annotateTables(node: MarkdownNode): void {
  if (node.type === "table") {
    annotateTable(node);
    return;
  }
  for (const child of node.children ?? []) {
    annotateTables(child);
  }
}

function annotateTable(table: MarkdownNode): void {
  const rows = table.children ?? [];
  const columns: MarkdownNode[][] = [];
  for (const row of rows) {
    for (const [index, cell] of (row.children ?? []).entries()) {
      (columns[index] ??= []).push(cell);
    }
  }
  for (const [index, cells] of columns.entries()) {
    const profiles = cells.map(profileTableCell);
    const kind = classifyTableColumn(profiles);
    for (const [rowIndex, cell] of cells.entries()) {
      cell.data = {
        ...cell.data,
        hProperties: {
          ...cell.data?.hProperties,
          dataColIndex: String(index),
          dataColKind: kind,
          ...(kind !== "prose" && kind !== "mixed"
            ? { dataNowrap: "true" }
            : profiles[rowIndex]?.atomic
              ? { dataNowrap: "true" }
              : {}),
        },
      };
    }
  }
}

function cellText(cell: MarkdownNode): string {
  if (typeof cell.value === "string") {
    return cell.value;
  }
  if (!cell.children) {
    return "";
  }
  return cell.children.map(cellText).join("");
}

function share<T>(items: readonly T[], predicate: (item: T) => boolean): number {
  if (items.length === 0) {
    return 0;
  }
  return items.filter(predicate).length / items.length;
}

function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 0;
  }
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
