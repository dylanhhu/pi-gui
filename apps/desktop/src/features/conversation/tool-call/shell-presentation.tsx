import { CopyIcon, TerminalIcon } from "../../../ui/icons";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { copyToolText } from "./clipboard";
import { isShellToolName, oneLine, shellCommand, toolOutputText, toolStatusMeta } from "./describe";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/**
 * Pi's shell tools. The row is the command itself, not a sentence about it; expanding shows
 * the command in full and the output, which is one stream because Pi merges stdout and stderr
 * before the result exists. A running call shows the tail it has streamed so far.
 */
export function resolveShellRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item } = context;
  if (!isShellToolName(item.toolName)) {
    return undefined;
  }
  const { command, timeoutSeconds } = shellCommand(item.input);
  const label = command || item.label;

  return {
    kind: "shell",
    glyph: <TerminalIcon />,
    summary: <code className="timeline-tool__command">{oneLine(label)}</code>,
    title: label,
    meta: toolStatusMeta(item.status, item.durationMs),
    body: () => renderShellBody(item, label, timeoutSeconds),
  };
}

function renderShellBody(
  item: ToolCallContext["item"],
  label: string,
  timeoutSeconds: number | undefined,
) {
  const bodyText = item.streamingText ?? toolOutputText(item.output);
  const streaming = item.status === "running" && item.streamingText !== undefined;
  const copyText = [label, bodyText].filter(Boolean).join("\n\n");

  return (
    <>
      <div className="timeline-tool__shell-header">
        <VerticalScrollFade
          as="code"
          className="timeline-tool__command-full timeline-tool__scroll timeline-tool__scroll--input"
        >
          {label}
        </VerticalScrollFade>
        {timeoutSeconds !== undefined ? (
          <span className="timeline-tool__timeout">timeout {timeoutSeconds}s</span>
        ) : null}
        <button
          className="icon-button timeline-tool__copy"
          type="button"
          onClick={() => copyToolText(copyText)}
          aria-label="Copy"
        >
          <CopyIcon />
        </button>
      </div>
      {bodyText !== undefined ? (
        <VerticalScrollFade
          as="pre"
          className="timeline-tool__pre timeline-tool__scroll"
          data-streaming={streaming ? "true" : "false"}
          data-testid="timeline-tool-stream"
        >
          {bodyText}
        </VerticalScrollFade>
      ) : null}
    </>
  );
}
