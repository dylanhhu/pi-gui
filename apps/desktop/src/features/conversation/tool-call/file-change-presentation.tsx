import { InlineDiff, extractDiffFromOutput } from "../../../ui/diff-inline";
import { extensionToLanguage } from "../../../ui/syntax-highlight";
import { CopyIcon, DiffIcon } from "../../../ui/icons";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { copyToolText } from "./clipboard";
import {
  countDiffStats,
  isFileChangeToolName,
  shortenPath,
  toolFilePath,
  toolNameStatusMeta,
} from "./describe";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/**
 * A write or edit whose result carries a diff. The row counts the changed lines, and the
 * body is the diff itself; a same-named tool with no diff in its output stays generic.
 */
export function resolveFileChangeRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item, extensionLabel } = context;
  // An extension's tool has its own label and parameters; only Pi's own write/edit are here.
  if (extensionLabel !== undefined || !isFileChangeToolName(item.toolName)) {
    return undefined;
  }
  const diff = extractDiffFromOutput(item.output);
  if (!diff) {
    return undefined;
  }
  const stats = countDiffStats(diff);
  const filePath = toolFilePath(item.input);
  const language = filePath ? extensionToLanguage(filePath) : undefined;

  return {
    kind: "file-change",
    glyph: <DiffIcon />,
    summary: (
      <>
        {`Edited ${filePath ? shortenPath(filePath) : item.label}`}
        <span className="timeline-tool__diff-stats">
          {" "}
          <span className="timeline-tool__stat-add">+{stats.added}</span>{" "}
          <span className="timeline-tool__stat-del">-{stats.removed}</span>
        </span>
      </>
    ),
    title: filePath || item.label,
    meta: toolNameStatusMeta(item.toolName, item.status, item.durationMs),
    filePath: filePath || undefined,
    body: () => (
      <>
        <div className="timeline-tool__diff-header">
          <span className="timeline-tool__diff-filename">
            {filePath || "Diff"}
            <span className="timeline-tool__diff-stats">
              {" "}
              <span className="timeline-tool__stat-add">+{stats.added}</span>{" "}
              <span className="timeline-tool__stat-del">-{stats.removed}</span>
            </span>
          </span>
          <button
            className="icon-button timeline-tool__copy"
            type="button"
            onClick={() => copyToolText(diff)}
            aria-label="Copy"
          >
            <CopyIcon />
          </button>
        </div>
        <VerticalScrollFade className="timeline-tool__scroll">
          <InlineDiff diff={diff} language={language} />
        </VerticalScrollFade>
      </>
    ),
  };
}
