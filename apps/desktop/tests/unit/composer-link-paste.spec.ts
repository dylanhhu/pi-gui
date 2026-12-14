import { expect, test } from "@playwright/test";
import { buildMarkdownLinkPaste } from "../../src/features/conversation/composer-link-paste";

function paste(draft: string, selection: [number, number], clipboardText: string) {
  return buildMarkdownLinkPaste({
    draft,
    selectionStart: selection[0],
    selectionEnd: selection[1],
    clipboardText,
  });
}

const DOCS_URL = "https://example.com/docs/getting-started";

function link(label: string): string {
  return `[${label}](${DOCS_URL})`;
}

test("wraps the selected text as the label of the pasted link", () => {
  const draft = "read the docs now";
  expect(paste(draft, [9, 13], DOCS_URL)).toBe(`[docs](${DOCS_URL})`);
});

test("keeps surrounding draft text out of the replacement", () => {
  const draft = "see the release notes for details";
  expect(paste(draft, [4, 21], DOCS_URL)).toBe(`[the release notes](${DOCS_URL})`);
});

test("escapes brackets in the label so the link still parses", () => {
  expect(paste("[draft] notes", [0, 13], DOCS_URL)).toBe(`[\\[draft\\] notes](${DOCS_URL})`);
});

test("leaves an already escaped bracket alone", () => {
  expect(paste("a \\[b\\] c", [0, 9], DOCS_URL)).toBe(`[a \\[b\\] c](${DOCS_URL})`);
});

test("retargets an existing link instead of nesting a second one", () => {
  const draft = `read [the docs](https://old.example/page) first`;
  expect(paste(draft, [5, 41], DOCS_URL)).toBe(`[the docs](${DOCS_URL})`);
});

test("retargets a link whose label nests brackets", () => {
  const draft = "[the [core] docs](https://old.example)";
  expect(paste(draft, [0, 38], DOCS_URL)).toBe(`[the [core] docs](${DOCS_URL})`);
});

test("retargets a link that already used the pointy destination form", () => {
  const draft = `[notes](<https://old.example/a b>)`;
  expect(paste(draft, [0, draft.length], DOCS_URL)).toBe(`[notes](${DOCS_URL})`);
});

test("retargets a link whose label keeps its own Markdown", () => {
  const emphasis = "[*the* docs](https://old.example)";
  expect(paste(emphasis, [0, emphasis.length], DOCS_URL)).toBe(`[*the* docs](${DOCS_URL})`);

  const codeSpan = "[`a ]( b`](https://old.example)";
  expect(paste(codeSpan, [0, codeSpan.length], DOCS_URL)).toBe(link("`a ]( b`"));
});

test("retargets an autolink selection", () => {
  const draft = "<https://old.example/a>";
  expect(paste(draft, [0, draft.length], DOCS_URL)).toBe(`[https://old.example/a](${DOCS_URL})`);
});

test("wraps a bracket that makes the selection parse as something other than a link", () => {
  const draft = "[a *b](c)*](https://old.example)";
  expect(paste(draft, [0, draft.length], DOCS_URL)).toBe(
    `[\\[a *b\\](c)*\\](https://old.example)](${DOCS_URL})`,
  );
});

test("retargets a link with an empty label", () => {
  const draft = "[](https://old.example)";
  expect(paste(draft, [0, draft.length], DOCS_URL)).toBe(`[](${DOCS_URL})`);
});

test("wraps a destination Markdown would otherwise break on", () => {
  const url = "https://example.com/wiki/Rust_(programming_language)";
  expect(paste("rust", [0, 4], url)).toBe(`[rust](<${url}>)`);
});

test("accepts a clipboard URL already wrapped in pointy brackets", () => {
  expect(paste("notes", [0, 5], `<${DOCS_URL}>`)).toBe(`[notes](${DOCS_URL})`);
});

test("wraps a multi-line selection as the label", () => {
  const draft = "first line\nsecond line";
  expect(paste(draft, [0, draft.length], DOCS_URL)).toBe(`[first line\nsecond line](${DOCS_URL})`);
});

test("ignores a paste with nothing selected", () => {
  expect(paste("read the docs", [9, 9], DOCS_URL)).toBeNull();
});

test("ignores a selection that is only whitespace", () => {
  expect(paste("read   the docs", [4, 7], DOCS_URL)).toBeNull();
});

test("ignores clipboard text that is not a single web URL", () => {
  expect(paste("docs", [0, 4], "")).toBeNull();
  expect(paste("docs", [0, 4], "https://example.com two")).toBeNull();
  expect(paste("docs", [0, 4], "https://one.example\nhttps://two.example")).toBeNull();
  expect(paste("docs", [0, 4], "see https://example.com")).toBeNull();
});

test("ignores schemes the transcript renderer refuses to open", () => {
  expect(paste("docs", [0, 4], "ftp://example.com/file")).toBeNull();
  expect(paste("docs", [0, 4], "javascript:alert(1)")).toBeNull();
  expect(paste("docs", [0, 4], "file:///Users/me/notes.md")).toBeNull();
  expect(paste("docs", [0, 4], "example.com/docs")).toBeNull();
});

test("keeps the selection addressable when the recorded range runs past the draft", () => {
  expect(paste("docs", [0, 99], DOCS_URL)).toBe(`[docs](${DOCS_URL})`);
  expect(paste("docs", [-3, 4], DOCS_URL)).toBe(`[docs](${DOCS_URL})`);
});
