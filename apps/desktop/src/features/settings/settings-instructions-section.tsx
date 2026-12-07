import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_AGENT_INSTRUCTIONS_FILE_NAME } from "../../../contracts/ipc";
import { useTranslation } from "../../i18n";
import { markdownSourceSegments } from "../../lib/markdown-source-tokens";
import type { AgentInstructionsEditor } from "./use-agent-instructions";
import { SettingsGroup } from "./settings-utils";

interface SettingsInstructionsSectionProps {
  readonly editor: AgentInstructionsEditor;
}

/**
 * Edits the context file pi loads from its agent directory. Markdown is shown as
 * styled source: a transparent textarea owns the caret while a layer behind it
 * styles the same characters, so the marks stay visible and editable.
 */
export function SettingsInstructionsSection({ editor }: SettingsInstructionsSectionProps) {
  const { t } = useTranslation();
  const { snapshot } = editor;
  const segments = useMemo(() => markdownSourceSegments(editor.draft), [editor.draft]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const layerContentRef = useRef<HTMLDivElement>(null);
  const editable = snapshot !== undefined && !snapshot.tooLarge && !snapshot.readError;
  // An IME draws its composition text in the textarea itself, so the transparent
  // textarea would hide it. Plain text during composition keeps typing visible.
  const [composing, setComposing] = useState(false);
  const path = snapshot?.path ?? t("settings.instructions.pathPending");
  const fallbackFile =
    snapshot !== undefined && snapshot.fileName !== DEFAULT_AGENT_INSTRUCTIONS_FILE_NAME;

  // The layer renders the visible text, so it must wrap exactly where the textarea
  // does: copy the textarea's content width (scrollbars differ per platform) and
  // track its scroll position. Both are direct style writes, not React state, so
  // typing and scrolling never re-render the styled runs.
  const highlighting = segments !== undefined && !composing;
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || !highlighting) return;
    const sync = () => {
      if (layerRef.current) {
        // Content width, not the box width: excludes the scrollbar, keeps fractions.
        const scrollbar = textarea.offsetWidth - textarea.clientWidth;
        layerRef.current.style.width = `${textarea.getBoundingClientRect().width - scrollbar}px`;
      }
      if (layerContentRef.current) {
        layerContentRef.current.style.transform = `translateY(${-textarea.scrollTop}px)`;
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [highlighting]);

  // Content can shrink the scroll range without a scroll event; keep them aligned.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea && layerContentRef.current) {
      layerContentRef.current.style.transform = `translateY(${-textarea.scrollTop}px)`;
    }
  }, [segments]);

  const status = editor.error
    ? editor.error
    : editor.notice === "reloadDeferred"
      ? t("settings.instructions.status.reloadDeferred")
      : editor.notice === "saved"
        ? t("settings.instructions.status.saved")
        : editor.dirty
          ? t("settings.instructions.status.unsaved")
          : undefined;

  return (
    <SettingsGroup
      title={t("settings.instructions.groupFile")}
      description={t("settings.instructions.groupFile.description")}
    >
      <div className="settings-row settings-row--stacked">
        <p className="settings-instructions__path" data-testid="instructions-path">
          {path}
        </p>
        {fallbackFile ? (
          <p className="settings-row__description">
            {t("settings.instructions.fallbackFile", { fileName: snapshot.fileName })}
          </p>
        ) : null}
        {snapshot?.tooLarge ? (
          <p className="settings-row__description settings-warning">
            {t("settings.instructions.tooLarge", { fileName: snapshot.fileName })}
          </p>
        ) : null}
        {snapshot?.readError ? (
          <p className="settings-row__description settings-warning">
            {t("settings.instructions.readError", {
              fileName: snapshot.fileName,
              error: snapshot.readError,
            })}
          </p>
        ) : null}
        <div
          className={
            highlighting
              ? "settings-instructions__editor-shell"
              : "settings-instructions__editor-shell settings-instructions__editor-shell--plain"
          }
          data-disabled={!editable || editor.pending ? "true" : undefined}
        >
          {segments && !composing ? (
            <div
              aria-hidden="true"
              className="settings-instructions__highlight"
              data-testid="instructions-highlight"
              ref={layerRef}
            >
              <div className="settings-instructions__highlight-content" ref={layerContentRef}>
                {segments.map((segment) => (
                  <span className={segment.tokens.join(" ")} key={segment.start}>
                    {segment.text}
                  </span>
                ))}
                {"\n"}
              </div>
            </div>
          ) : null}
          <textarea
            aria-label={t("settings.instructions.editor.label")}
            className="settings-instructions__editor"
            disabled={!editable || editor.pending}
            placeholder={t("settings.instructions.editor.placeholder")}
            ref={textareaRef}
            rows={18}
            spellCheck={false}
            value={editor.draft}
            onChange={(event) => editor.setDraft(event.target.value)}
            onCompositionEnd={() => setComposing(false)}
            onCompositionStart={() => setComposing(true)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
                event.preventDefault();
                editor.save();
              }
            }}
            onScroll={(event) => {
              if (layerContentRef.current) {
                layerContentRef.current.style.transform = `translateY(${-event.currentTarget.scrollTop}px)`;
              }
            }}
          />
        </div>
        <div className="settings-instructions__footer">
          <span
            className={
              editor.error
                ? "settings-row__description settings-warning"
                : "settings-row__description"
            }
            data-testid="instructions-status"
          >
            {status}
          </span>
          <div className="settings-row__actions">
            <button
              className="button button--secondary"
              disabled={!editor.dirty || editor.pending}
              type="button"
              onClick={editor.reload}
            >
              {t("settings.instructions.action.reload")}
            </button>
            <button
              className="button button--primary"
              disabled={!editor.dirty || !editable || editor.pending}
              type="button"
              onClick={editor.save}
            >
              {t("settings.instructions.action.save")}
            </button>
          </div>
        </div>
      </div>
    </SettingsGroup>
  );
}
