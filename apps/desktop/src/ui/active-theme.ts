import { useSyncExternalStore } from "react";
import { isThemePresetId, type ThemePresetId } from "../../contracts/desktop-state";
import {
  codeThemeFor,
  isSyntaxThemeId,
  themeTokensFor,
  type CodeThemeByVariant,
  type ResolvedTheme,
  type SyntaxThemeId,
  type ThemeTokens,
} from "../../contracts/theme";

/*
 * The one place the renderer's theme is applied. `applyTheme` writes every
 * derived token as a CSS variable; components that cannot read CSS (the
 * terminal, the syntax highlighter, extension views) subscribe with
 * `useActiveTheme`.
 */

export interface ActiveTheme {
  readonly presetId: ThemePresetId;
  readonly variant: ResolvedTheme;
  readonly tokens: ThemeTokens;
  /** The code theme in force: the preset's, unless the user chose one. */
  readonly syntaxTheme: SyntaxThemeId;
}

const STYLE_ELEMENT_ID = "pi-theme";
// Remembers the last theme so the next launch paints it before state loads.
const LAST_THEME_KEY = "pi-gui.last-theme";
const LAST_CODE_THEME_KEY = "pi-gui.last-code-theme";

let active: ActiveTheme = createActiveTheme("default", "light", undefined);
const listeners = new Set<() => void>();

export function applyTheme(
  presetId: ThemePresetId,
  variant: ResolvedTheme,
  codeThemeByVariant?: CodeThemeByVariant,
): void {
  const syntaxTheme = codeThemeFor(presetId, variant, codeThemeByVariant);
  if (
    active.presetId !== presetId ||
    active.variant !== variant ||
    active.syntaxTheme !== syntaxTheme ||
    !styleElement()
  ) {
    active = createActiveTheme(presetId, variant, codeThemeByVariant);
    writeTokens(active);
    for (const listener of listeners) listener();
  }
  try {
    localStorage.setItem(LAST_THEME_KEY, `${presetId}:${variant}`);
    localStorage.setItem(LAST_CODE_THEME_KEY, JSON.stringify(codeThemeByVariant ?? {}));
  } catch {
    // Storage can be unavailable; the next launch then starts from Default.
  }
}

/** Writes the preference that `tab-size` reads, shared by every code surface. */
export function applyCodeTabSize(size: number): void {
  document.documentElement.style.setProperty("--code-tab-size", String(size));
}

/** Applies the theme saved by the previous launch, or Default light. */
export function applyLastTheme(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(LAST_THEME_KEY);
  } catch {
    saved = null;
  }
  const [presetId, variant] = saved?.split(":") ?? [];
  applyTheme(
    isThemePresetId(presetId) ? presetId : "default",
    variant === "dark" ? "dark" : "light",
    lastCodeTheme(),
  );
}

export function useActiveTheme(): ActiveTheme {
  return useSyncExternalStore(subscribe, getActiveTheme);
}

export function getActiveTheme(): ActiveTheme {
  return active;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function lastCodeTheme(): CodeThemeByVariant | undefined {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LAST_CODE_THEME_KEY) ?? "{}");
    if (typeof saved !== "object" || saved === null) return undefined;
    const record = saved as Record<string, unknown>;
    return {
      ...(isSyntaxThemeId(record.light) ? { light: record.light } : {}),
      ...(isSyntaxThemeId(record.dark) ? { dark: record.dark } : {}),
    };
  } catch {
    return undefined;
  }
}

function createActiveTheme(
  presetId: ThemePresetId,
  variant: ResolvedTheme,
  codeThemeByVariant: CodeThemeByVariant | undefined,
): ActiveTheme {
  return {
    presetId,
    variant,
    tokens: themeTokensFor(presetId, variant),
    syntaxTheme: codeThemeFor(presetId, variant, codeThemeByVariant),
  };
}

function styleElement(): HTMLStyleElement | null {
  return document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
}

function writeTokens(theme: ActiveTheme): void {
  const root = document.documentElement;
  let element = styleElement();
  if (!element) {
    element = document.createElement("style");
    element.id = STYLE_ELEMENT_ID;
    document.head.append(element);
  }
  const declarations = Object.entries(theme.tokens)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n");
  element.textContent = `:root {\n  color-scheme: ${theme.variant};\n${declarations}\n}\n`;
  root.classList.toggle("dark", theme.variant === "dark");
  root.dataset.themePreset = theme.presetId;
}
