import type { CodeTabSize, ThemeMode, ThemePresetId } from "../../../contracts/desktop-state";
import { codeTabSizes } from "../../../contracts/desktop-state";
import {
  SettingsSegmented,
  SettingsSelect,
  SettingsSwitch,
  type SettingsSegmentedOption,
} from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import type { CSSProperties } from "react";
import {
  syntaxThemeOptions,
  syntaxThemeVariants,
  themePreset,
  themePresets,
  themeSwatches,
  themeTokensFor,
  type CodeThemeByVariant,
  type ResolvedTheme,
  type SyntaxThemeId,
} from "../../../contracts/theme";
import { LOCALES, useI18n, type LocalePreference, type MessageKey } from "../../i18n";
import { useActiveTheme } from "../../ui/active-theme";

interface SettingsAppearanceSectionProps {
  readonly themeMode: ThemeMode;
  readonly themePresetId: ThemePresetId;
  readonly codeTabSize: CodeTabSize;
  readonly codeThemeByVariant: CodeThemeByVariant;
  readonly onSetThemeMode: (mode: ThemeMode) => void;
  readonly onSetThemePresetId: (presetId: ThemePresetId) => void;
  readonly onSetCodeTabSize: (size: CodeTabSize) => void;
  readonly onSetCodeTheme: (variant: ResolvedTheme, themeId: SyntaxThemeId | null) => void;
  readonly enableTransparency: boolean;
  readonly onSetEnableTransparency: (enabled: boolean) => void;
}

/** Preset copy lives in the message catalogs, so the picker reads in the chosen language. */
const PRESET_DESCRIPTION_KEYS: Readonly<Record<ThemePresetId, MessageKey>> = {
  default: "settings.appearance.preset.default",
  catppuccin: "settings.appearance.preset.catppuccin",
  "tokyo-night": "settings.appearance.preset.tokyo-night",
  nord: "settings.appearance.preset.nord",
  dracula: "settings.appearance.preset.dracula",
  gruvbox: "settings.appearance.preset.gruvbox",
  github: "settings.appearance.preset.github",
  vscode: "settings.appearance.preset.vscode",
};

export function SettingsAppearanceSection({
  themeMode,
  themePresetId,
  codeTabSize,
  codeThemeByVariant,
  onSetThemeMode,
  onSetThemePresetId,
  onSetCodeTabSize,
  onSetCodeTheme,
  enableTransparency,
  onSetEnableTransparency,
}: SettingsAppearanceSectionProps) {
  const { t, preference, setPreference } = useI18n();
  const { variant } = useActiveTheme();
  // Only themes of the app's current variant are offered: a dark code theme on
  // the light surface would be unreadable, and the choice is kept per variant.
  const codeThemeOptions: readonly SettingsSegmentedOption<string>[] = [
    { value: "preset", label: t("settings.appearance.codeTheme.preset") },
    ...syntaxThemeOptions
      .filter((option) => syntaxThemeVariants[option.id] === variant)
      .map((option) => ({ value: option.id, label: option.name })),
  ];
  const tabSizeOptions: readonly SettingsSegmentedOption<`${CodeTabSize}`>[] = codeTabSizes.map(
    (size) => ({ value: `${size}`, label: t("settings.appearance.tabSize.option", { size }) }),
  );
  const themeModes: readonly { readonly mode: ThemeMode; readonly label: MessageKey }[] = [
    { mode: "system", label: "settings.appearance.mode.system" },
    { mode: "light", label: "settings.appearance.mode.light" },
    { mode: "dark", label: "settings.appearance.mode.dark" },
  ];
  // Registered locales label themselves, so a new language needs no copy or edits here.
  const languageOptions: readonly SettingsSegmentedOption<LocalePreference>[] = [
    { value: "system", label: t("settings.appearance.language.system") },
    ...LOCALES.map((locale) => ({ value: locale.id, label: locale.label })),
  ];
  return (
    <>
      <SettingsGroup>
        <SettingsRow
          title={t("settings.appearance.language.title")}
          description={t("settings.appearance.language.description")}
        >
          <SettingsSelect
            label={t("settings.appearance.language.label")}
            options={languageOptions}
            value={preference}
            onChange={setPreference}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.appearance.groupTheme")} plain>
        <div
          aria-label={t("settings.appearance.themeLabel")}
          className="theme-mode-tiles"
          role="radiogroup"
          style={tilePalette(themePresetId)}
        >
          {themeModes.map((option) => (
            <label className="theme-mode-tile" key={option.mode}>
              <input
                checked={themeMode === option.mode}
                name="theme-mode"
                type="radio"
                onChange={() => onSetThemeMode(option.mode)}
              />
              <span
                aria-hidden="true"
                className={`theme-mode-tile__preview theme-mode-tile__preview--${option.mode}`}
              >
                <span className="theme-mode-tile__window">
                  <span className="theme-mode-tile__line theme-mode-tile__line--title" />
                  <span className="theme-mode-tile__line" />
                  <span className="theme-mode-tile__line" />
                </span>
              </span>
              <span className="theme-mode-tile__label">{t(option.label)}</span>
            </label>
          ))}
        </div>
      </SettingsGroup>

      <SettingsGroup>
        <SettingsRow
          title={t("settings.appearance.colorPreset.title")}
          description={t(PRESET_DESCRIPTION_KEYS[themePreset(themePresetId).id])}
        >
          <span className="settings-preset-control">
            <span aria-hidden="true" className="settings-preset-swatches">
              {themeSwatches(themePresetId, variant).map((swatch, index) => (
                <span key={index} style={{ background: swatch }} />
              ))}
            </span>
            <SettingsSelect
              label={t("settings.appearance.colorPreset.label")}
              options={themePresets.map((preset) => ({ value: preset.id, label: preset.name }))}
              value={themePresetId}
              onChange={onSetThemePresetId}
            />
          </span>
        </SettingsRow>
        <SettingsRow
          title={t("settings.appearance.codeTheme.title")}
          description={t("settings.appearance.codeTheme.description")}
        >
          <SettingsSelect
            label={t("settings.appearance.codeTheme.label")}
            options={codeThemeOptions}
            value={codeThemeByVariant[variant] ?? "preset"}
            onChange={(value) =>
              onSetCodeTheme(variant, value === "preset" ? null : (value as SyntaxThemeId))
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.appearance.tabSize.title")}
          description={t("settings.appearance.tabSize.description")}
        >
          <SettingsSegmented
            label={t("settings.appearance.tabSize.label")}
            options={tabSizeOptions}
            value={`${codeTabSize}`}
            onChange={(value) => onSetCodeTabSize(Number(value) as CodeTabSize)}
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.appearance.transparency.title")}
          description={t("settings.appearance.transparency.description")}
        >
          <SettingsSwitch
            checked={enableTransparency}
            label={t("settings.appearance.transparency.label")}
            onChange={onSetEnableTransparency}
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

function tilePalette(presetId: ThemePresetId): CSSProperties {
  const light = themeTokensFor(presetId, "light");
  const dark = themeTokensFor(presetId, "dark");
  return {
    "--tile-light-bg": light["--sidebar"],
    "--tile-light-window": light["--main"],
    "--tile-light-line": light["--line-strong"],
    "--tile-dark-bg": dark["--sidebar"],
    "--tile-dark-window": dark["--main"],
    "--tile-dark-line": dark["--line-strong"],
  } as CSSProperties;
}
