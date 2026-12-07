import type { ReactNode } from "react";
import type {
  RuntimeSettingsSnapshot,
  RuntimeSnapshot,
} from "@pi-gui/session-driver/runtime-types";
import type {
  ComposerRunDelivery,
  ModelSettingsScopeMode,
  NotificationPreferences,
  ThinkingPreferences,
  CodeTabSize,
  ThemePresetId,
  WorkspaceRecord,
} from "../../../contracts/desktop-state";
import type { CodeThemeByVariant, ResolvedTheme, SyntaxThemeId } from "../../../contracts/theme";
import type {
  CustomProviderConfig,
  DesktopNotificationPermissionStatus,
} from "../../../contracts/ipc";
import { useTranslation } from "../../i18n";
import { SettingsAppearanceSection } from "./settings-appearance-section";
import { SettingsGeneralSection } from "./settings-general-section";
import { SettingsInstructionsSection } from "./settings-instructions-section";
import { type McpSettingsActions, SettingsMcpSection } from "./settings-mcp-section";
import { SettingsModelsSection } from "./settings-models-section";
import { SettingsNotificationsSection } from "./settings-notifications-section";
import { SettingsProvidersSection } from "./settings-providers-section";
import { type SettingsSection, settingsSectionDefinition } from "./settings-sections";
import { SettingsShortcutsSection } from "./settings-shortcuts-section";
import type { AgentInstructionsEditor } from "./use-agent-instructions";

export type { SettingsSection } from "./settings-sections";

interface SettingsViewProps {
  readonly workspace?: WorkspaceRecord;
  readonly runtime?: RuntimeSnapshot;
  readonly section: SettingsSection;
  readonly platform: NodeJS.Platform;
  /** Shown beside the page title, such as the workspace a page edits. */
  readonly headerAccessory?: ReactNode;
  readonly onSelectSection: (section: SettingsSection) => void;
  readonly notificationPreferences: NotificationPreferences;
  readonly thinkingPreferences: ThinkingPreferences;
  readonly notificationPermissionStatus: DesktopNotificationPermissionStatus;
  readonly notificationPermissionPending: boolean;
  readonly modelSettingsScopeMode: ModelSettingsScopeMode;
  readonly composerRunDelivery: ComposerRunDelivery;
  readonly integratedTerminalShell: string;
  readonly instructionsEditor: AgentInstructionsEditor;
  readonly themeMode: "system" | "light" | "dark";
  readonly themePresetId: ThemePresetId;
  readonly codeTabSize: CodeTabSize;
  readonly codeThemeByVariant: CodeThemeByVariant;
  readonly enableTransparency: boolean;
  readonly onSetModelSettingsScopeMode: (mode: ModelSettingsScopeMode) => void;
  readonly onSetComposerRunDelivery: (delivery: ComposerRunDelivery) => void;
  readonly onSetDefaultModel: (provider: string, modelId: string) => void;
  readonly onSetThinkingLevel: (
    thinkingLevel: RuntimeSettingsSnapshot["defaultThinkingLevel"],
  ) => void;
  readonly onToggleSkillCommands: (enabled: boolean) => void;
  readonly onSetScopedModelPatterns: (patterns: readonly string[]) => void;
  readonly onLoginProvider: (providerId: string) => void;
  readonly onLogoutProvider: (providerId: string) => void;
  readonly onSetProviderApiKey: (providerId: string, apiKey: string) => Promise<string | undefined>;
  readonly onRemoveProviderApiKey: (providerId: string) => Promise<string | undefined>;
  readonly onSaveCustomProvider: (config: CustomProviderConfig) => Promise<string | undefined>;
  readonly onDeleteCustomProvider: (providerId: string) => Promise<string | undefined>;
  readonly onSetNotificationPreferences: (preferences: Partial<NotificationPreferences>) => void;
  readonly onSetThinkingPreferences: (preferences: Partial<ThinkingPreferences>) => void;
  readonly onSetIntegratedTerminalShell: (shellPath: string) => void;
  readonly onRequestNotificationPermission: () => void;
  readonly onOpenSystemNotificationSettings: () => void;
  readonly onSetThemeMode: (mode: "system" | "light" | "dark") => void;
  readonly onSetThemePresetId: (presetId: ThemePresetId) => void;
  readonly onSetCodeTabSize: (size: CodeTabSize) => void;
  readonly onSetCodeTheme: (variant: ResolvedTheme, themeId: SyntaxThemeId | null) => void;
  readonly onSetEnableTransparency: (enabled: boolean) => void;
  readonly mcpActions: McpSettingsActions;
}

export function SettingsView({
  workspace,
  runtime,
  section,
  platform,
  headerAccessory,
  onSelectSection,
  notificationPreferences,
  thinkingPreferences,
  notificationPermissionStatus,
  notificationPermissionPending,
  modelSettingsScopeMode,
  composerRunDelivery,
  integratedTerminalShell,
  instructionsEditor,
  themeMode,
  themePresetId,
  codeTabSize,
  codeThemeByVariant,
  enableTransparency,
  onSetModelSettingsScopeMode,
  onSetComposerRunDelivery,
  onSetDefaultModel,
  onSetThinkingLevel,
  onToggleSkillCommands,
  onSetScopedModelPatterns,
  onLoginProvider,
  onLogoutProvider,
  onSetProviderApiKey,
  onRemoveProviderApiKey,
  onSaveCustomProvider,
  onDeleteCustomProvider,
  onSetNotificationPreferences,
  onSetThinkingPreferences,
  onSetIntegratedTerminalShell,
  onRequestNotificationPermission,
  onOpenSystemNotificationSettings,
  onSetThemeMode,
  onSetThemePresetId,
  onSetCodeTabSize,
  onSetCodeTheme,
  onSetEnableTransparency,
  mcpActions,
}: SettingsViewProps) {
  const { t } = useTranslation();
  const definition = settingsSectionDefinition(section);
  const header = (
    <header className="view-header">
      <div>
        <h1 className="view-header__title">{t(definition.titleKey)}</h1>
        <p className="view-header__body">
          {t(definition.descriptionKey, {
            workspace: workspace?.name ?? t("settings.thisWorkspace"),
          })}
        </p>
      </div>
      {headerAccessory ? <div className="view-header__actions">{headerAccessory}</div> : null}
    </header>
  );

  if (!workspace && definition.needsWorkspace) {
    return (
      <section className="canvas">
        <div className="conversation settings-view">
          {header}
          <div className="settings-group">
            <div className="settings-row">
              <div className="settings-row__label">
                <div className="settings-row__title">{t("settings.selectWorkspace.title")}</div>
                <div className="settings-row__description">
                  {t("settings.selectWorkspace.body")}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // The Instructions page is one document: it fills the surface instead of leaving
  // the page short with dead space below the editor.
  const fillsHeight = section === "instructions";

  return (
    <section className={fillsHeight ? "canvas canvas--fill" : "canvas"}>
      <div
        className={
          fillsHeight
            ? "conversation settings-view settings-view--fill"
            : "conversation settings-view"
        }
      >
        {header}

        <div className="settings-grid">
          {section === "appearance" ? (
            <SettingsAppearanceSection
              themeMode={themeMode}
              themePresetId={themePresetId}
              codeTabSize={codeTabSize}
              codeThemeByVariant={codeThemeByVariant}
              onSetThemeMode={onSetThemeMode}
              onSetThemePresetId={onSetThemePresetId}
              onSetCodeTabSize={onSetCodeTabSize}
              onSetCodeTheme={onSetCodeTheme}
              enableTransparency={enableTransparency}
              onSetEnableTransparency={onSetEnableTransparency}
            />
          ) : null}

          {section === "general" ? (
            <SettingsGeneralSection
              runtime={runtime}
              modelSettingsScopeMode={modelSettingsScopeMode}
              composerRunDelivery={composerRunDelivery}
              integratedTerminalShell={integratedTerminalShell}
              thinkingPreferences={thinkingPreferences}
              onSetThinkingPreferences={onSetThinkingPreferences}
              onSetModelSettingsScopeMode={onSetModelSettingsScopeMode}
              onSetComposerRunDelivery={onSetComposerRunDelivery}
              onSetIntegratedTerminalShell={onSetIntegratedTerminalShell}
              onToggleSkillCommands={onToggleSkillCommands}
            />
          ) : null}

          {section === "shortcuts" ? <SettingsShortcutsSection platform={platform} /> : null}

          {section === "providers" ? (
            <SettingsProvidersSection
              runtime={runtime}
              onLoginProvider={onLoginProvider}
              onLogoutProvider={onLogoutProvider}
              onSetProviderApiKey={onSetProviderApiKey}
              onRemoveProviderApiKey={onRemoveProviderApiKey}
              onSaveCustomProvider={onSaveCustomProvider}
              onDeleteCustomProvider={onDeleteCustomProvider}
            />
          ) : null}

          {section === "models" ? (
            <SettingsModelsSection
              runtime={runtime}
              onOpenProviders={() => onSelectSection("providers")}
              onSetDefaultModel={onSetDefaultModel}
              onSetScopedModelPatterns={onSetScopedModelPatterns}
              onSetThinkingLevel={onSetThinkingLevel}
            />
          ) : null}

          {section === "mcp" && workspace ? (
            <SettingsMcpSection actions={mcpActions} workspaceId={workspace.id} />
          ) : null}

          {section === "instructions" ? (
            <SettingsInstructionsSection editor={instructionsEditor} />
          ) : null}

          {section === "notifications" ? (
            <SettingsNotificationsSection
              notificationPreferences={notificationPreferences}
              notificationPermissionStatus={notificationPermissionStatus}
              notificationPermissionPending={notificationPermissionPending}
              onSetNotificationPreferences={onSetNotificationPreferences}
              onRequestNotificationPermission={onRequestNotificationPermission}
              onOpenSystemNotificationSettings={onOpenSystemNotificationSettings}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
