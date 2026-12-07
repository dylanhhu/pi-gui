import { LRUCache } from "lru-cache";
import bash from "@shikijs/langs/bash";
import javascript from "@shikijs/langs/javascript";
import json from "@shikijs/langs/json";
import python from "@shikijs/langs/python";
import tsx from "@shikijs/langs/tsx";
import typescript from "@shikijs/langs/typescript";
import catppuccinLatte from "@shikijs/themes/catppuccin-latte";
import catppuccinMocha from "@shikijs/themes/catppuccin-mocha";
import darkPlus from "@shikijs/themes/dark-plus";
import dracula from "@shikijs/themes/dracula";
import githubDarkDefault from "@shikijs/themes/github-dark-default";
import githubLightDefault from "@shikijs/themes/github-light-default";
import gruvboxDarkMedium from "@shikijs/themes/gruvbox-dark-medium";
import gruvboxLightMedium from "@shikijs/themes/gruvbox-light-medium";
import lightPlus from "@shikijs/themes/light-plus";
import nord from "@shikijs/themes/nord";
import tokyoNight from "@shikijs/themes/tokyo-night";
import { useSyncExternalStore } from "react";
import {
  createHighlighterCore,
  type HighlighterCore,
  type LanguageInput,
  type ThemeRegistration,
} from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import type { SyntaxThemeId } from "../../contracts/theme";
import draculaLight from "./syntax-themes/dracula-light.json";
import nordLight from "./syntax-themes/nord-light.json";
import tokyoNightLight from "./syntax-themes/tokyo-night-light.json";

/*
 * Code colours come from the active preset's VS Code theme file, the same file
 * its seed was taken from. Themes without a shiki bundle (Tokyo Night light,
 * Nord light, Dracula's Alucard) are shipped in ./syntax-themes.
 */

export const syntaxThemes: Readonly<Record<SyntaxThemeId, ThemeRegistration>> = {
  "github-light-default": githubLightDefault,
  "github-dark-default": githubDarkDefault,
  "catppuccin-latte": catppuccinLatte,
  "catppuccin-mocha": catppuccinMocha,
  "tokyo-night-light": tokyoNightLight as ThemeRegistration,
  "tokyo-night": tokyoNight,
  "nord-light": nordLight as ThemeRegistration,
  nord,
  "dracula-light": draculaLight as ThemeRegistration,
  dracula,
  "gruvbox-light-medium": gruvboxLightMedium,
  "gruvbox-dark-medium": gruvboxDarkMedium,
  "light-plus": lightPlus,
  "dark-plus": darkPlus,
};

/**
 * Grammars loaded with the highlighter. Everything else in the tag map below
 * loads on first use, because loading every Shiki grammar up front would put
 * megabytes into the startup chunk.
 */
const EAGER_LANGUAGES = ["typescript", "tsx", "javascript", "json", "python", "bash"];
const eagerGrammars = [typescript, tsx, javascript, json, python, bash];

/** Grammars that load on first use, keyed by the tag map's language ids. */
const LAZY_LANGUAGES: Readonly<Record<string, () => Promise<{ default: LanguageInput }>>> = {
  c: () => import("@shikijs/langs/c"),
  cpp: () => import("@shikijs/langs/cpp"),
  csharp: () => import("@shikijs/langs/csharp"),
  css: () => import("@shikijs/langs/css"),
  diff: () => import("@shikijs/langs/diff"),
  dockerfile: () => import("@shikijs/langs/dockerfile"),
  go: () => import("@shikijs/langs/go"),
  html: () => import("@shikijs/langs/html"),
  java: () => import("@shikijs/langs/java"),
  kotlin: () => import("@shikijs/langs/kotlin"),
  markdown: () => import("@shikijs/langs/markdown"),
  php: () => import("@shikijs/langs/php"),
  ruby: () => import("@shikijs/langs/ruby"),
  rust: () => import("@shikijs/langs/rust"),
  scss: () => import("@shikijs/langs/scss"),
  sql: () => import("@shikijs/langs/sql"),
  swift: () => import("@shikijs/langs/swift"),
  toml: () => import("@shikijs/langs/toml"),
  xml: () => import("@shikijs/langs/xml"),
  yaml: () => import("@shikijs/langs/yaml"),
};

/** Tag or extension to the Shiki grammar that can colour it. */
const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  javascript: "javascript",
  jsx: "tsx",
  json: "json",
  jsonc: "json",
  py: "python",
  python: "python",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  shell: "bash",
  console: "bash",
  rs: "rust",
  rust: "rust",
  go: "go",
  golang: "go",
  java: "java",
  kt: "kotlin",
  kotlin: "kotlin",
  cs: "csharp",
  csharp: "csharp",
  "c#": "csharp",
  c: "c",
  h: "c",
  cpp: "cpp",
  "c++": "cpp",
  cc: "cpp",
  hpp: "cpp",
  rb: "ruby",
  ruby: "ruby",
  php: "php",
  swift: "swift",
  sql: "sql",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  sass: "scss",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  xml: "xml",
  svg: "xml",
  diff: "diff",
  patch: "diff",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  md: "markdown",
  markdown: "markdown",
  text: "text",
  txt: "text",
  plaintext: "text",
  plain: "text",
  log: "text",
};

/**
 * The Shiki language a fenced block names, or null when it should stay plain
 * (no info string, or a language this app does not ship).
 */
export function languageForFence(info: string | undefined): string | null {
  const tag = info?.trim().toLowerCase();
  return tag ? (LANGUAGE_ALIASES[tag] ?? null) : null;
}

// Oniguruma (VS Code's regex engine, as wasm) tokenises several times faster
// than shiki's JavaScript engine. It loads asynchronously at startup; code
// renders plain until it is ready, then each grammar is compiled while idle so
// the first diff does not pay for it.
let highlighter: HighlighterCore | null = null;
const readyListeners = new Set<() => void>();
const loadedLanguages = new Set<string>();
const languageListeners = new Set<() => void>();
const languageLoads = new Map<string, Promise<void>>();

export const highlighterReady: Promise<void> = createHighlighterCore({
  themes: Object.values(syntaxThemes),
  langs: eagerGrammars,
  engine: createOnigurumaEngine(import("shiki/wasm")),
}).then(
  (created) => {
    highlighter = created;
    for (const language of created.getLoadedLanguages()) loadedLanguages.add(language);
    for (const listener of readyListeners) listener();
    warmGrammars(created);
  },
  (error: unknown) => {
    console.error("[renderer] syntax highlighter failed to load", error);
  },
);

/** Re-renders the caller once the highlighter has loaded. */
export function useHighlighterReady(): boolean {
  return useSyncExternalStore(
    (listener) => {
      readyListeners.add(listener);
      return () => {
        readyListeners.delete(listener);
      };
    },
    () => highlighter !== null,
  );
}

/** True once `language` can be tokenised synchronously. */
export function isLanguageLoaded(language: string): boolean {
  return language === "text" || loadedLanguages.has(language);
}

/**
 * Re-renders the caller when a grammar finishes loading. `language` is part of
 * the snapshot so one block's load does not re-render every other block.
 */
export function useLanguageReady(language: string | null): boolean {
  return useSyncExternalStore(
    (listener) => {
      languageListeners.add(listener);
      return () => {
        languageListeners.delete(listener);
      };
    },
    () => language !== null && isLanguageLoaded(language),
  );
}

/** Loads a fence language on demand; failures keep the block plain. */
export function ensureLanguage(language: string): void {
  if (isLanguageLoaded(language)) return;
  const load = LAZY_LANGUAGES[language];
  const created = highlighter;
  if (!load || !created || languageLoads.has(language)) return;
  const pending = load()
    .then((module) => created.loadLanguage(module.default))
    .then(() => {
      loadedLanguages.add(language);
      for (const listener of languageListeners) listener();
    })
    .catch((error: unknown) => {
      // A grammar that fails to load leaves its blocks plain, not broken.
      console.error(`[renderer] syntax grammar "${language}" failed to load`, error);
      languageLoads.delete(language);
    });
  languageLoads.set(language, pending);
}

function warmGrammars(created: HighlighterCore): void {
  const idle =
    typeof requestIdleCallback === "function"
      ? requestIdleCallback
      : (callback: () => void) => setTimeout(callback, 0);
  const pending = [...EAGER_LANGUAGES];
  const warmNext = (): void => {
    const language = pending.shift();
    if (!language) return;
    created.codeToTokensBase("const x = 1", { lang: language, theme: "github-light-default" });
    idle(warmNext);
  };
  idle(warmNext);
}

export const MAX_HIGHLIGHTED_LINES = 500;
/** Longest fence body worth tokenising; past this the block stays plain. */
export const MAX_HIGHLIGHTED_BLOCK_CHARS = 20_000;

// TextMate FontStyle.Italic (the enum is not re-exported by shiki).
const ITALIC = 1;

export interface HighlightToken {
  readonly content: string;
  readonly color?: string;
  readonly fontStyle?: "italic";
}

export type HighlightLine = readonly HighlightToken[];

/**
 * The grammar a file's extension maps to, or undefined when the editor cannot
 * colour it synchronously: its per-line tokeniser never waits for a load.
 */
export function extensionToLanguage(filePath: string): string | undefined {
  const dotIndex = filePath.lastIndexOf(".");
  if (dotIndex < 0) return undefined;
  const language = LANGUAGE_ALIASES[filePath.slice(dotIndex + 1).toLowerCase()];
  return language && EAGER_LANGUAGES.includes(language) ? language : undefined;
}

const lineCache = new LRUCache<string, HighlightLine>({ max: 5000 });

/**
 * Whole blocks are tokenised in one pass so multi-line constructs (template
 * literals, block comments, JSX, YAML scalars) keep their context. The cache is
 * bounded by characters, because streaming produces a new key every tick.
 */
const blockCache = new LRUCache<string, CachedBlock>({
  maxSize: 4 * 1024 * 1024,
  sizeCalculation: (entry) => entry.size,
});

interface CachedBlock {
  readonly lines: readonly HighlightLine[];
  readonly size: number;
}

/** Coloured tokens for one line, or null until the highlighter has loaded. */
export function highlightLine(
  line: string,
  language: string,
  theme: SyntaxThemeId,
): HighlightLine | null {
  if (!highlighter) return null;
  const cacheKey = `${theme}\0${language}\0${line}`;
  const cached = lineCache.get(cacheKey);
  if (cached) return cached;
  const themeName = syntaxThemes[theme].name ?? theme;
  const tokens = toHighlightTokens(
    highlighter.codeToTokensBase(line, { lang: language, theme: themeName })[0] ?? [],
    highlighter.getTheme(themeName).fg.toLowerCase(),
  );
  lineCache.set(cacheKey, tokens);
  return tokens;
}

/**
 * Coloured tokens for a fenced code block, or null when it should stay plain:
 * the highlighter or grammar is still loading, the block exceeds the highlight
 * budget, or the language has no colours.
 */
export function highlightBlock(
  code: string,
  language: string,
  theme: SyntaxThemeId,
): readonly HighlightLine[] | null {
  if (!highlighter || language === "text" || !isLanguageLoaded(language)) return null;
  if (code.length === 0 || code.length > MAX_HIGHLIGHTED_BLOCK_CHARS) return null;
  if (code.split("\n").length > MAX_HIGHLIGHTED_LINES) return null;
  const cacheKey = `${theme}\0${language}\0${code}`;
  const cached = blockCache.get(cacheKey);
  if (cached) return cached.lines;
  const themeName = syntaxThemes[theme].name ?? theme;
  const result = highlighter.codeToTokens(code, { lang: language, theme: themeName });
  const foreground = (result.fg ?? highlighter.getTheme(themeName).fg).toLowerCase();
  const lines = result.tokens.map((tokens) => toHighlightTokens(tokens, foreground));
  blockCache.set(cacheKey, { lines, size: code.length });
  return lines;
}

/**
 * Shiki colours the editor foreground on every plain run; dropping it lets that
 * text inherit the app's --code-ink, so plain code follows the surrounding copy.
 */
function toHighlightTokens(
  tokens: readonly {
    readonly content: string;
    readonly color?: string;
    readonly fontStyle?: number;
  }[],
  foreground: string,
): HighlightLine {
  return tokens.map((token): HighlightToken => {
    const color = token.color?.toLowerCase();
    return {
      content: token.content,
      ...(color && color !== foreground ? { color } : {}),
      ...(token.fontStyle !== undefined && token.fontStyle & ITALIC
        ? { fontStyle: "italic" as const }
        : {}),
    };
  });
}
