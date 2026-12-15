import {
  TOOL_ROW_DETAILS_KEY,
  readToolRowPayload,
  type ToolRowPayload,
} from "../../../../contracts/tool-row-payload";
import { extensionToolRowLabel } from "../../../../contracts/tool-labels";
import { CopyIcon, SparkIcon } from "../../../ui/icons";
import { HighlightedCodeBlock } from "../../../ui/highlighted-code-block";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { copyToolText } from "./clipboard";
import { sectionsWithContent, toolNameStatusMeta } from "./describe";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/**
 * A row an extension described in its tool result's `details`. The app draws the validated
 * payload with its own components, so an extension chooses what the row says without
 * injecting markup, styles or actions. App presentations always win: this runs only for a
 * call none of them claimed.
 */
export function resolveExtensionRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item, extensionLabel } = context;
  const result = readToolRowPayload(item.output);
  if (result.kind === "absent") {
    return undefined;
  }
  if (result.kind === "invalid") {
    console.warn(`[renderer] ignored ${TOOL_ROW_DETAILS_KEY}: ${result.reason}`);
    return undefined;
  }
  const payload = result.row;
  const summary =
    payload.summary ??
    (extensionLabel === undefined ? item.label : extensionToolRowLabel(extensionLabel, item.input));

  return {
    kind: "extension",
    glyph: <SparkIcon />,
    summary,
    title: extensionLabel,
    meta: toolNameStatusMeta(item.toolName, item.status, item.durationMs),
    body: hasBody(payload) ? () => renderPayload(payload) : undefined,
  };
}

function hasBody(payload: ToolRowPayload): boolean {
  return payload.code !== undefined || sectionsWithContent(payload.sections).length > 0;
}

function renderPayload(payload: ToolRowPayload) {
  return (
    <>
      {sectionsWithContent(payload.sections).map((section, index) => (
        <section className="timeline-tool__section" key={`${section.title ?? "section"}:${index}`}>
          {section.title ? (
            <div className="timeline-tool__section-title">{section.title}</div>
          ) : null}
          <VerticalScrollFade as="dl" className="timeline-tool__args timeline-tool__scroll">
            {section.rows.map((row, rowIndex) => (
              <div className="timeline-tool__arg" key={`${row.label}:${rowIndex}`}>
                <dt className="timeline-tool__arg-name">{row.label}</dt>
                <dd className="timeline-tool__arg-value">{row.value}</dd>
              </div>
            ))}
          </VerticalScrollFade>
        </section>
      ))}
      {payload.code !== undefined ? (
        <section className="timeline-tool__section">
          <div className="timeline-tool__section-title">Code</div>
          <div className="timeline-tool__body-actions">
            <button
              className="icon-button timeline-tool__copy"
              type="button"
              onClick={() => copyToolText(payload.code?.text ?? "")}
              aria-label="Copy code"
            >
              <CopyIcon />
            </button>
          </div>
          <VerticalScrollFade as="pre" className="timeline-tool__pre timeline-tool__scroll">
            <HighlightedCodeBlock
              className="timeline-tool__code"
              code={payload.code.text}
              language={payload.code.language ?? null}
            />
          </VerticalScrollFade>
        </section>
      ) : null}
    </>
  );
}
