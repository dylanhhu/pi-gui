import { expect, test } from "@playwright/test";
import {
  MARKDOWN_SOURCE_MAX_LENGTH,
  markdownSourceSegments,
} from "../../src/lib/markdown-source-tokens";

function segments(source: string) {
  const parsed = markdownSourceSegments(source);
  expect(parsed).toBeDefined();
  return parsed ?? [];
}

/** Tokens of the segment holding the first occurrence of `needle`. */
function tokensAt(source: string, needle: string): readonly string[] {
  const index = source.indexOf(needle);
  expect(index).toBeGreaterThanOrEqual(0);
  const segment = segments(source).find(
    (candidate) => candidate.start <= index && index < candidate.start + candidate.text.length,
  );
  expect(segment).toBeDefined();
  return segment?.tokens ?? [];
}

test("keeps every source character while styling it", () => {
  const source = [
    "# Title",
    "",
    "Some **bold**, _italic_ and `code * not emphasis`.",
    "",
    "[docs](https://example.com/docs)",
    "",
    "- one",
    "1. two",
    "",
    "> quoted",
    "",
    "```ts",
    "const a = 1;",
    "```",
    "",
    "---",
    "",
    "Setext",
    "======",
  ].join("\n");

  expect(
    segments(source)
      .map((segment) => segment.text)
      .join(""),
  ).toBe(source);
});

test("styles heading text and dims its markers", () => {
  const source = "## Title\n";
  expect(tokensAt(source, "##")).toEqual(["md-source-h2", "md-source-mark"]);
  expect(tokensAt(source, "Title")).toEqual(["md-source-h2"]);
});

test("styles setext headings above their underline", () => {
  const source = "Title\n=====\n";
  expect(tokensAt(source, "Title")).toEqual(["md-source-h1"]);
  expect(tokensAt(source, "=====")).toEqual(["md-source-h1", "md-source-mark"]);
});

test("styles emphasis and strong but keeps their asterisks", () => {
  const source = "a **bold** and _italic_ and ***both***";
  expect(tokensAt(source, "**")).toEqual(["md-source-strong", "md-source-mark"]);
  expect(tokensAt(source, "bold")).toEqual(["md-source-strong"]);
  expect(tokensAt(source, "_")).toEqual(["md-source-em", "md-source-mark"]);
  expect(tokensAt(source, "italic")).toEqual(["md-source-em"]);
  const both = tokensAt(source, "both");
  expect(both).toContain("md-source-strong");
  expect(both).toContain("md-source-em");
});

test("does not read markers inside code spans or escapes", () => {
  const code = "a `x * y` b";
  expect(tokensAt(code, "*")).toEqual(["md-source-code"]);
  expect(tokensAt(code, "`")).toEqual(["md-source-code", "md-source-mark"]);

  const escaped = "a \\*not emphasis\\* b";
  expect(segments(escaped).flatMap((segment) => segment.tokens)).toEqual([]);
});

test("separates link text from its destination", () => {
  const source = "see [the docs](https://example.com/x) now";
  expect(tokensAt(source, "the docs")).toEqual(["md-source-link"]);
  expect(tokensAt(source, "[")).toEqual(["md-source-link", "md-source-mark"]);
  expect(tokensAt(source, "https://example.com/x")).toEqual(["md-source-link", "md-source-url"]);
});

test("dims list, quote and rule markers", () => {
  expect(tokensAt("- one", "-")).toEqual(["md-source-mark"]);
  expect(tokensAt("12. twelve", "12.")).toEqual(["md-source-mark"]);
  expect(tokensAt("> quoted", ">")).toEqual(["md-source-mark"]);
  expect(tokensAt("> > nested", ">")).toEqual(["md-source-mark"]);
  expect(tokensAt("---", "---")).toEqual(["md-source-mark"]);
});

test("styles fenced code while dimming both fences", () => {
  const source = "```ts\nconst a = 1;\n```\n";
  expect(tokensAt(source, "```")).toEqual(["md-source-code-block", "md-source-mark"]);
  expect(tokensAt(source, "const a")).toEqual(["md-source-code-block"]);
});

test("merges neighbouring runs with the same styling", () => {
  const source = "plain text with no markup at all\n";
  expect(segments(source)).toHaveLength(1);
});

test("skips highlighting past the size cap instead of parsing", () => {
  expect(markdownSourceSegments("x".repeat(MARKDOWN_SOURCE_MAX_LENGTH + 1))).toBeUndefined();
  expect(markdownSourceSegments("x".repeat(MARKDOWN_SOURCE_MAX_LENGTH))).toBeDefined();
});
