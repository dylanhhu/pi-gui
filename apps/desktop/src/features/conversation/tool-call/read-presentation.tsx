import { CopyIcon, FileIcon } from "../../../ui/icons";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { HighlightedCodeBlock } from "../../../ui/highlighted-code-block";
import { extensionToLanguage } from "../../../ui/syntax-highlight";
import { copyToolText } from "./clipboard";
import { shortenPath, toolFilePath, toolNameStatusMeta, toolOutputText } from "./describe";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/** `offset` and `limit` from the read call, as the range the row names. */
export function readRange(
  input: unknown,
): { readonly from: number; readonly to?: number } | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  const record = input as Record<string, unknown>;
  const offset = typeof record.offset === "number" && record.offset > 0 ? record.offset : undefined;
  const limit = typeof record.limit === "number" && record.limit > 0 ? record.limit : undefined;
  if (offset === undefined && limit === undefined) {
    return undefined;
  }
  const from = offset ?? 1;
  return { from, ...(limit !== undefined ? { to: from + limit - 1 } : {}) };
}

/**
 * The truncation notice Pi appends to a read result. It belongs in the row's footer, not in
 * the file text, which is the part a reader wants to scan and copy.
 */
export function splitReadNotice(text: string): {
  readonly text: string;
  readonly notice?: string;
} {
  const match = text.match(/\n\n\[([^\n]*)\]$/);
  const notice = match?.[1];
  if (!notice || !/(use offset=|limit|full output)/i.test(notice)) {
    return { text };
  }
  return { text: text.slice(0, match.index).trimEnd(), notice };
}

/**
 * Pi's file read. The row names the file and the range it asked for; the body is the file
 * text, highlighted when the language is known and the block fits the highlighter's budget.
 */
export function resolveReadRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item, extensionLabel } = context;
  if (extensionLabel !== undefined || item.toolName !== "read") {
    return undefined;
  }
  const filePath = toolFilePath(item.input);
  const range = readRange(item.input);
  const rangeLabel = range ? `:${range.from}${range.to !== undefined ? `-${range.to}` : ""}` : "";
  const name = filePath ? `${shortenPath(filePath)}${rangeLabel}` : item.label;

  return {
    kind: "read",
    glyph: <FileIcon />,
    summary: name,
    title: filePath ? `${filePath}${rangeLabel}` : item.label,
    meta: toolNameStatusMeta(item.toolName, item.status, item.durationMs),
    body: () => renderReadBody(item.output, filePath),
  };
}

function renderReadBody(output: unknown, filePath: string) {
  const raw = toolOutputText(output);
  if (raw === undefined) {
    return null;
  }
  const { text, notice } = splitReadNotice(raw);
  const language = filePath ? (extensionToLanguage(filePath) ?? null) : null;

  return (
    <>
      <div className="timeline-tool__body-actions">
        <button
          className="icon-button timeline-tool__copy"
          type="button"
          onClick={() => copyToolText(text)}
          aria-label="Copy"
        >
          <CopyIcon />
        </button>
      </div>
      <VerticalScrollFade as="pre" className="timeline-tool__pre timeline-tool__scroll">
        <HighlightedCodeBlock className="timeline-tool__code" code={text} language={language} />
      </VerticalScrollFade>
      {notice ? <div className="timeline-tool__footer">{notice}</div> : null}
    </>
  );
}
