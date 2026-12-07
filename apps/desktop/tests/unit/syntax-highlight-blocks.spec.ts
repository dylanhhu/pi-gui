import { expect, test } from "@playwright/test";
import { codeThemeFor } from "../../contracts/theme";
import {
  ensureLanguage,
  highlightBlock,
  highlighterReady,
  isLanguageLoaded,
  languageForFence,
  MAX_HIGHLIGHTED_BLOCK_CHARS,
  MAX_HIGHLIGHTED_LINES,
} from "../../src/ui/syntax-highlight";

const light = "github-light-default";
const dark = "github-dark-default";

function textOf(lines: readonly (readonly { readonly content: string }[])[]): string {
  return lines.map((tokens) => tokens.map((token) => token.content).join("")).join("\n");
}

test("maps a fence tag to the grammar that can colour it", () => {
  expect(languageForFence("ts")).toBe("typescript");
  expect(languageForFence("TypeScript")).toBe("typescript");
  expect(languageForFence("sh")).toBe("bash");
  expect(languageForFence("yml")).toBe("yaml");
  expect(languageForFence("c++")).toBe("cpp");
  expect(languageForFence("c#")).toBe("csharp");
  expect(languageForFence("patch")).toBe("diff");
  expect(languageForFence("plaintext")).toBe("text");
  expect(languageForFence("")).toBeNull();
  expect(languageForFence(undefined)).toBeNull();
  expect(languageForFence("cobol")).toBeNull();
});

test("tokenises a block whole, so multi-line constructs keep their context", async () => {
  await highlighterReady;
  const code = "/* a comment\n   still a comment */\nconst value = 1;";
  const lines = highlightBlock(code, "typescript", light);
  expect(lines).not.toBeNull();
  expect(textOf(lines!)).toBe(code);
  // Line two only reads as a comment if the block was tokenised in one pass.
  expect(lines![1]!.every((token) => token.color !== undefined)).toBe(true);
  // The block's own foreground is dropped so plain runs inherit --code-ink.
  expect(lines![2]!.find((token) => token.content === "const")?.color).toMatch(/^#[0-9a-f]{6}$/);
});

test("colours the same block differently for each theme", async () => {
  await highlighterReady;
  const code = "const value = 1;";
  const lightKeyword = highlightBlock(code, "typescript", light)?.[0]?.find(
    (token) => token.content === "const",
  )?.color;
  const darkKeyword = highlightBlock(code, "typescript", dark)?.[0]?.find(
    (token) => token.content === "const",
  )?.color;
  expect(lightKeyword).toBeDefined();
  expect(darkKeyword).toBeDefined();
  expect(lightKeyword).not.toBe(darkKeyword);
});

test("loads a fence grammar on first use", async () => {
  await highlighterReady;
  expect(isLanguageLoaded("rust")).toBe(false);
  ensureLanguage("rust");
  await expect.poll(() => isLanguageLoaded("rust"), { timeout: 15_000 }).toBe(true);
  const keyword = highlightBlock("fn main() {}", "rust", light)?.[0]?.find(
    (token) => token.content === "fn",
  );
  expect(keyword?.color).toMatch(/^#[0-9a-f]{6}$/);
});

test("leaves blocks plain when they cannot be coloured", async () => {
  await highlighterReady;
  expect(highlightBlock("anything", "text", light)).toBeNull();
  expect(highlightBlock("anything", "cobol", light)).toBeNull();
  expect(highlightBlock("", "typescript", light)).toBeNull();
  expect(
    highlightBlock(`const a = "${"x".repeat(MAX_HIGHLIGHTED_BLOCK_CHARS)}";`, "typescript", light),
  ).toBeNull();
  const tall = Array.from({ length: MAX_HIGHLIGHTED_LINES + 1 }, () => "const a = 1;").join("\n");
  expect(highlightBlock(tall, "typescript", light)).toBeNull();
});

test("a code theme overrides the preset only for the variant it was chosen for", () => {
  expect(codeThemeFor("nord", "light", undefined)).toBe("nord-light");
  expect(codeThemeFor("nord", "dark", undefined)).toBe("nord");
  expect(codeThemeFor("nord", "light", { light: "dracula-light" })).toBe("dracula-light");
  expect(codeThemeFor("nord", "dark", { light: "dracula-light" })).toBe("nord");
});
