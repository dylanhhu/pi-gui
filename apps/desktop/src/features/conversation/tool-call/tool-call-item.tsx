import type { TimelineToolCall } from "../../../../contracts/timeline-types";
import { useExtensionToolLabel } from "../../extensions/extension-tool-labels";
import { ImageAttachmentThumb } from "../image-attachment-thumb";
import { toolOutputImages } from "../tool-output-images";
import { ChevronRightIcon, DiffIcon } from "../../../ui/icons";
import { resolveToolRow } from "./registry";

/**
 * One tool call in the transcript. The chrome is shared: glyph, one-line summary, error
 * detail, status and wall time, tool images, and the expansion body. What a call actually
 * looks like belongs to its presentation in `registry.ts`.
 */
export function ToolCallItem({
  item,
  expanded,
  onToggle,
  onViewFileInDiff,
  onOpenThread,
}: {
  readonly item: TimelineToolCall;
  readonly expanded: boolean;
  readonly onToggle?: (callId: string) => void;
  readonly onViewFileInDiff?: (path: string) => void;
  readonly onOpenThread?: (target: { workspaceId: string; sessionId: string }) => void;
}) {
  const extensionLabel = useExtensionToolLabel(item.toolName);
  const row = resolveToolRow({ item, extensionLabel });
  const images = toolOutputImages(item.output);
  const body = row.body;
  const filePath = row.filePath;
  const thread = row.thread;
  const inlineDetail = item.status === "error" ? item.detail : undefined;

  return (
    <article className={`timeline-tool timeline-tool--${item.status}`} data-tool-kind={row.kind}>
      <div className="timeline-tool__header-row">
        <span className="timeline-tool__glyph" aria-hidden="true">
          {row.glyph}
        </span>
        <button
          className="timeline-tool__header"
          type="button"
          aria-expanded={expanded}
          disabled={body === undefined}
          onClick={() => onToggle?.(item.callId)}
        >
          {body !== undefined ? (
            <span
              className={`timeline-tool__chevron ${expanded ? "timeline-tool__chevron--expanded" : ""}`}
            >
              <ChevronRightIcon />
            </span>
          ) : null}
          <span className="timeline-tool__label" title={row.title}>
            {row.summary}
          </span>
          {inlineDetail ? <span className="timeline-tool__detail">{inlineDetail}</span> : null}
          <span className="timeline-tool__meta-inline">
            <span className="timeline-tool__status-pip" aria-hidden="true" />
            {row.meta}
          </span>
        </button>
        {filePath && onViewFileInDiff ? (
          <button
            aria-label={`View ${filePath} in changes`}
            className="icon-button timeline-tool__view-in-diff"
            data-testid="timeline-tool-view-in-diff"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onViewFileInDiff(filePath);
            }}
          >
            <DiffIcon />
          </button>
        ) : null}
        {thread && onOpenThread ? (
          // A word rather than a glyph: the row's own glyph already stands for a thread, so a
          // second chat bubble would not say what the button does.
          <button
            className="timeline-tool__row-action"
            data-testid="timeline-tool-open-thread"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpenThread(thread);
            }}
          >
            Open thread
          </button>
        ) : null}
      </div>
      {images.length > 0 ? (
        // Shown while collapsed too: an image a tool made is a result in itself.
        <div className="timeline-tool__images" data-testid="timeline-tool-images">
          {images.map((image, index) => (
            <ImageAttachmentThumb
              className="timeline-tool__image"
              key={`${item.callId}:${index}`}
              name={`${item.toolName} image ${index + 1}`}
              src={image.src}
            />
          ))}
        </div>
      ) : null}
      {expanded && body !== undefined ? <div className="timeline-tool__body">{body()}</div> : null}
    </article>
  );
}
