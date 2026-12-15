import { extensionToolRowLabel } from "../../../../contracts/tool-labels";
import { CopyIcon, SparkIcon } from "../../../ui/icons";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { stringifyToolValue } from "../tool-output-images";
import { copyToolText } from "./clipboard";
import {
  formatToolContent,
  isFileChangeToolName,
  toolFilePath,
  toolNameStatusMeta,
  toolOutputText,
} from "./describe";
import { toolGlyph } from "./glyphs";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/**
 * Anything without a presentation of its own: an extension tool, an MCP server tool, or a
 * built-in that has not been given a row yet. Arguments and the result stay available as
 * text, and Pi's `details` sits behind its own disclosure rather than replacing either.
 *
 * The body is built only when the row is expanded: serializing a 50 KB result is exactly
 * the work a collapsed transcript must not do on every streaming tick.
 */
export function resolveGenericRow(context: ToolCallContext): ResolvedToolRow {
  const { item, extensionLabel } = context;
  const hasBody = item.input !== undefined || item.output !== undefined;
  const filePath = isFileChangeToolName(item.toolName)
    ? toolFilePath(item.input) || undefined
    : undefined;

  return {
    kind: "generic",
    glyph: extensionLabel === undefined ? toolGlyph(item.toolName) : <SparkIcon />,
    summary:
      extensionLabel === undefined ? item.label : extensionToolRowLabel(extensionLabel, item.input),
    meta: toolNameStatusMeta(item.toolName, item.status, item.durationMs),
    filePath,
    body: hasBody ? () => renderGenericBody(item) : undefined,
  };
}

function renderGenericBody(item: ToolCallContext["item"]) {
  const inputText =
    item.input === undefined
      ? undefined
      : typeof item.input === "string"
        ? item.input
        : stringifyToolValue(item.input);
  const resultText =
    toolOutputText(item.output) ??
    (item.output === undefined ? undefined : stringifyToolValue(item.output));
  const details = outputDetails(item.output);

  return (
    <>
      <div className="timeline-tool__body-actions">
        <button
          className="icon-button timeline-tool__copy"
          type="button"
          onClick={() => copyToolText(formatToolContent(item.input, item.output))}
          aria-label="Copy"
        >
          <CopyIcon />
        </button>
      </div>
      {inputText !== undefined ? (
        <section className="timeline-tool__section">
          <div className="timeline-tool__section-title">Arguments</div>
          <VerticalScrollFade
            as="pre"
            className="timeline-tool__pre timeline-tool__scroll timeline-tool__scroll--input"
          >
            {inputText}
          </VerticalScrollFade>
        </section>
      ) : null}
      {resultText !== undefined ? (
        <section className="timeline-tool__section">
          <div className="timeline-tool__section-title">Result</div>
          <VerticalScrollFade as="pre" className="timeline-tool__pre timeline-tool__scroll">
            {resultText}
          </VerticalScrollFade>
        </section>
      ) : null}
      {details !== undefined ? (
        <details className="timeline-tool__details">
          <summary className="timeline-tool__section-title">Details</summary>
          <VerticalScrollFade as="pre" className="timeline-tool__pre timeline-tool__scroll">
            {stringifyToolValue(details)}
          </VerticalScrollFade>
        </details>
      ) : null}
    </>
  );
}

/** Pi's `details`, unless it is missing or an empty object with nothing to show. */
function outputDetails(output: unknown): unknown {
  if (typeof output !== "object" || output === null) {
    return undefined;
  }
  const { details } = output as Record<string, unknown>;
  if (details === undefined) {
    return undefined;
  }
  if (typeof details === "object" && details !== null && Object.keys(details).length === 0) {
    return undefined;
  }
  return details;
}
