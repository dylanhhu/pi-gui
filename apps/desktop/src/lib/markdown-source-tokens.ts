import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";

/**
 * Above this size the editor skips highlighting: parsing on every keystroke and
 * emitting a span per token stops being free. The plain textarea still edits.
 */
export const MARKDOWN_SOURCE_MAX_LENGTH = 64 * 1024;

/** CSS classes the highlight layer applies to a run of source characters. */
export type MarkdownSourceToken =
  | "md-source-h1"
  | "md-source-h2"
  | "md-source-h3"
  | "md-source-h4"
  | "md-source-h5"
  | "md-source-h6"
  | "md-source-strong"
  | "md-source-em"
  | "md-source-code"
  | "md-source-code-block"
  | "md-source-link"
  | "md-source-url"
  | "md-source-mark";

/** Fixed order so the same source always produces the same class list. */
const TOKEN_ORDER: readonly MarkdownSourceToken[] = [
  "md-source-h1",
  "md-source-h2",
  "md-source-h3",
  "md-source-h4",
  "md-source-h5",
  "md-source-h6",
  "md-source-strong",
  "md-source-em",
  "md-source-code",
  "md-source-code-block",
  "md-source-link",
  "md-source-url",
  "md-source-mark",
];

export interface MarkdownSourceSegment {
  /** Offset in the source, so React keys stay stable across edits. */
  readonly start: number;
  readonly text: string;
  readonly tokens: readonly MarkdownSourceToken[];
}

interface Range {
  readonly start: number;
  readonly end: number;
  readonly token: MarkdownSourceToken;
}

/**
 * Splits Markdown source into styled runs while keeping every source character.
 * A textarea renders the caret over these runs, so the copy is never transformed:
 * `**bold**` styles the word and keeps its asterisks.
 *
 * Returns undefined when the source is too large or the parser gives up; callers
 * then show the plain textarea.
 */
export function markdownSourceSegments(
  source: string,
): readonly MarkdownSourceSegment[] | undefined {
  if (source.length > MARKDOWN_SOURCE_MAX_LENGTH) return undefined;
  let root: Nodes;
  try {
    root = fromMarkdown(source);
  } catch {
    return undefined;
  }

  const ranges: Range[] = [];
  const push = (start: number, end: number, token: MarkdownSourceToken) => {
    const from = Math.max(0, Math.min(start, source.length));
    const to = Math.max(0, Math.min(end, source.length));
    if (to > from) ranges.push({ start: from, end: to, token });
  };
  visit(root, source, push);
  return segmentsFromRanges(source, ranges);
}

function visit(
  node: Nodes,
  source: string,
  push: (start: number, end: number, token: MarkdownSourceToken) => void,
): void {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return;

  switch (node.type) {
    case "heading": {
      push(start, end, headingToken(node.depth));
      if (source.startsWith("#", start)) {
        const marker = /^#{1,6}[ \t]*/.exec(source.slice(start, end))?.[0];
        if (marker) push(start, start + marker.length, "md-source-mark");
      } else {
        // Setext: the underline line is the marker, the text above is the heading.
        let contentEnd = end;
        while (contentEnd > start && /\s/.test(source[contentEnd - 1] ?? "")) contentEnd -= 1;
        const underlineStart = source.lastIndexOf("\n", contentEnd - 1) + 1;
        if (
          underlineStart > start &&
          /^[=-]+[ \t]*$/.test(source.slice(underlineStart, contentEnd))
        ) {
          push(underlineStart, contentEnd, "md-source-mark");
        }
      }
      visitChildren(node, source, push);
      return;
    }
    case "emphasis":
      push(start, end, "md-source-em");
      pushDelimiters(node, source, push);
      visitChildren(node, source, push);
      return;
    case "strong":
      push(start, end, "md-source-strong");
      pushDelimiters(node, source, push);
      visitChildren(node, source, push);
      return;
    case "inlineCode": {
      push(start, end, "md-source-code");
      const open = countRun(source, start, end, 1);
      const close = countRun(source, end - 1, start, -1);
      push(start, start + open, "md-source-mark");
      push(end - close, end, "md-source-mark");
      return;
    }
    case "code":
      push(start, end, "md-source-code-block");
      pushFenceMarkers(start, end, source, push);
      return;
    case "link":
    case "linkReference": {
      push(start, end, "md-source-link");
      const children = node.children;
      const first = children[0]?.position?.start.offset;
      const last = children[children.length - 1]?.position?.end.offset;
      if (first === undefined || last === undefined) {
        push(start, end, "md-source-mark");
        return;
      }
      push(start, first, "md-source-mark");
      // Inline links carry a destination; reference links only a label.
      const destination = source.slice(last, end).indexOf("](");
      if (destination === -1) {
        push(last, end, "md-source-mark");
      } else {
        const destinationStart = last + destination + 2;
        push(last, destinationStart, "md-source-mark");
        push(destinationStart, end - 1, "md-source-url");
        push(end - 1, end, "md-source-mark");
      }
      visitChildren(node, source, push);
      return;
    }
    case "image":
    case "imageReference":
      push(start, end, "md-source-mark");
      return;
    case "listItem": {
      const firstLineEnd = lineEnd(source, start, end);
      const match = /^[ \t]*([-*+]|\d{1,9}[.)])(?=[ \t]|$)/.exec(source.slice(start, firstLineEnd));
      const whole = match?.[0];
      const marker = match?.[1];
      if (whole !== undefined && marker !== undefined) {
        const markerStart = start + whole.length - marker.length;
        push(markerStart, markerStart + marker.length, "md-source-mark");
      }
      visitChildren(node, source, push);
      return;
    }
    case "blockquote":
      pushQuoteMarkers(start, end, source, push);
      visitChildren(node, source, push);
      return;
    case "thematicBreak":
    case "definition":
      push(start, end, "md-source-mark");
      return;
    default:
      visitChildren(node, source, push);
  }
}

function visitChildren(
  node: Nodes,
  source: string,
  push: (start: number, end: number, token: MarkdownSourceToken) => void,
): void {
  if (!("children" in node)) return;
  for (const child of node.children) visit(child, source, push);
}

/** The opening and closing markers of emphasis or strong, from the child bounds. */
function pushDelimiters(
  node: Nodes,
  source: string,
  push: (start: number, end: number, token: MarkdownSourceToken) => void,
): void {
  if (!("children" in node) || node.children.length === 0) return;
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  const first = node.children[0]?.position?.start.offset;
  const last = node.children[node.children.length - 1]?.position?.end.offset;
  if (start === undefined || end === undefined || first === undefined || last === undefined) {
    return;
  }
  push(start, first, "md-source-mark");
  push(last, end, "md-source-mark");
}

function headingToken(depth: number): MarkdownSourceToken {
  switch (depth) {
    case 1:
      return "md-source-h1";
    case 2:
      return "md-source-h2";
    case 3:
      return "md-source-h3";
    case 4:
      return "md-source-h4";
    case 5:
      return "md-source-h5";
    default:
      return "md-source-h6";
  }
}

/** Length of the run of `direction` characters at `from`, staying inside `stop`. */
function countRun(source: string, from: number, stop: number, direction: 1 | -1): number {
  const character = source.at(from);
  if (character === undefined) return 0;
  let length = 0;
  while (direction === 1 ? from + length < stop : from - length >= stop) {
    if (source.at(from + direction * length) !== character) break;
    length += 1;
  }
  return length;
}

function lineEnd(source: string, start: number, stop: number): number {
  const newline = source.indexOf("\n", start);
  return newline === -1 || newline > stop ? stop : newline;
}

function pushFenceMarkers(
  start: number,
  end: number,
  source: string,
  push: (start: number, end: number, token: MarkdownSourceToken) => void,
): void {
  const firstLineEnd = lineEnd(source, start, end);
  if (/^ {0,3}(`{3,}|~{3,})/.test(source.slice(start, firstLineEnd))) {
    push(start, firstLineEnd, "md-source-mark");
  }
  const lastLineStart = source.lastIndexOf("\n", end - 1) + 1;
  if (
    lastLineStart > start &&
    /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(source.slice(lastLineStart, end))
  ) {
    push(lastLineStart, end, "md-source-mark");
  }
}

function pushQuoteMarkers(
  start: number,
  end: number,
  source: string,
  push: (start: number, end: number, token: MarkdownSourceToken) => void,
): void {
  let lineStart = start;
  while (lineStart < end) {
    const stop = lineEnd(source, lineStart, end);
    let marker = lineStart;
    while (marker < stop && (source[marker] === " " || source[marker] === "\t")) marker += 1;
    while (marker < stop && source[marker] === ">") {
      const withSpace = source[marker + 1] === " " ? 2 : 1;
      push(marker, marker + withSpace, "md-source-mark");
      marker += withSpace;
    }
    lineStart = stop + 1;
  }
}

function segmentsFromRanges(source: string, ranges: readonly Range[]): MarkdownSourceSegment[] {
  const starts = new Map<number, MarkdownSourceToken[]>();
  const ends = new Map<number, MarkdownSourceToken[]>();
  const boundaries = new Set<number>([0, source.length]);
  for (const range of ranges) {
    boundaries.add(range.start);
    boundaries.add(range.end);
    appendTo(starts, range.start, range.token);
    appendTo(ends, range.end, range.token);
  }

  const counts = new Map<MarkdownSourceToken, number>();
  const offsets = [...boundaries].sort((left, right) => left - right);
  const segments: MarkdownSourceSegment[] = [];
  for (let index = 0; index < offsets.length; index += 1) {
    const start = offsets[index];
    if (start === undefined) continue;
    for (const token of ends.get(start) ?? []) adjust(counts, token, -1);
    for (const token of starts.get(start) ?? []) adjust(counts, token, 1);
    const end = offsets[index + 1];
    if (end === undefined || end <= start) continue;
    const tokens = TOKEN_ORDER.filter((token) => (counts.get(token) ?? 0) > 0);
    const text = source.slice(start, end);
    const previous = segments[segments.length - 1];
    if (previous && sameTokens(previous.tokens, tokens)) {
      segments[segments.length - 1] = { ...previous, text: previous.text + text };
    } else {
      segments.push({ start, text, tokens });
    }
  }
  return segments;
}

function appendTo(
  map: Map<number, MarkdownSourceToken[]>,
  offset: number,
  token: MarkdownSourceToken,
): void {
  const existing = map.get(offset);
  if (existing) {
    existing.push(token);
  } else {
    map.set(offset, [token]);
  }
}

function adjust(counts: Map<MarkdownSourceToken, number>, token: MarkdownSourceToken, by: number) {
  const next = (counts.get(token) ?? 0) + by;
  if (next > 0) {
    counts.set(token, next);
  } else {
    counts.delete(token);
  }
}

function sameTokens(
  left: readonly MarkdownSourceToken[],
  right: readonly MarkdownSourceToken[],
): boolean {
  return left.length === right.length && left.every((token, index) => token === right[index]);
}
