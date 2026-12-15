import { CopyIcon, SparkIcon } from "../../../ui/icons";
import { HighlightedCodeBlock } from "../../../ui/highlighted-code-block";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { copyToolText } from "./clipboard";
import { formatToolDuration, oneLine, toolOutputText, toolStatusMeta } from "./describe";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/** One nested call a code-mode script made, as Pi reports it in the result's details. */
export interface CodemodeCall {
  readonly name: string;
  readonly args: string;
  readonly status: "running" | "ok" | "error" | "cancelled";
  readonly durationMs?: number;
  readonly cost?: number;
  readonly error?: string;
}

/** The script a codemode call ran, including its `// @options:` line when it has one. */
export function codemodeScript(input: unknown): string {
  if (typeof input !== "object" || input === null) {
    return "";
  }
  const code = (input as Record<string, unknown>).code;
  return typeof code === "string" ? code : "";
}

/** One line of the script for the collapsed row, without its options comment. */
export function codemodeSummary(script: string): string {
  return oneLine(script.replace(/^\s*\/\/\s*@options:[^\n]*\n?/, ""));
}

/**
 * The nested calls Pi saved in `details.calls`. Each call is validated as it is read: the
 * data comes from a sandboxed script run and from older session files, so a malformed entry
 * is skipped rather than drawn.
 */
export function codemodeCalls(output: unknown): readonly CodemodeCall[] {
  if (typeof output !== "object" || output === null) {
    return [];
  }
  const { details } = output as Record<string, unknown>;
  if (typeof details !== "object" || details === null) {
    return [];
  }
  const { calls } = details as Record<string, unknown>;
  if (!Array.isArray(calls)) {
    return [];
  }
  return calls.flatMap((value): CodemodeCall[] => {
    if (typeof value !== "object" || value === null) {
      return [];
    }
    const record = value as Record<string, unknown>;
    if (typeof record.name !== "string" || typeof record.status !== "string") {
      return [];
    }
    if (!isCodemodeCallStatus(record.status)) {
      return [];
    }
    return [
      {
        name: record.name,
        args: typeof record.args === "string" ? record.args : "",
        status: record.status,
        ...(typeof record.durationMs === "number" && Number.isFinite(record.durationMs)
          ? { durationMs: record.durationMs }
          : {}),
        ...(typeof record.cost === "number" && Number.isFinite(record.cost)
          ? { cost: record.cost }
          : {}),
        ...(typeof record.error === "string" ? { error: record.error } : {}),
      },
    ];
  });
}

function isCodemodeCallStatus(value: string): value is CodemodeCall["status"] {
  return value === "running" || value === "ok" || value === "error" || value === "cancelled";
}

/**
 * The script's own output. Pi prefixes the result with its untiled "Script completed /
 * Wall time / Output:" header, which the row already reports through its own header.
 */
export function codemodeOutputText(output: unknown): string | undefined {
  const text = toolOutputText(output);
  if (text === undefined) {
    return undefined;
  }
  const header = text.match(/^Script (?:completed|failed)\nWall time [\d.]+ seconds\n(Output:\n)?/);
  const body = header ? text.slice(header[0].length) : text;
  return body.trim() || undefined;
}

/**
 * Code mode: the script the model wrote and the tools it called while running. Nested calls
 * are not transcript rows of their own, so this row is the only place they appear.
 */
export function resolveCodemodeRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item, extensionLabel } = context;
  if (extensionLabel !== undefined || item.toolName !== "codemode") {
    return undefined;
  }
  const script = codemodeScript(item.input);
  const calls = codemodeCalls(item.output);
  const outputText = codemodeOutputText(item.output);
  const hasBody = script !== "" || calls.length > 0 || outputText !== undefined;

  return {
    kind: "codemode",
    glyph: <SparkIcon />,
    summary: (
      <code className="timeline-tool__command">{codemodeSummary(script) || item.label}</code>
    ),
    title: script || item.label,
    meta: toolStatusMeta(item.status, item.durationMs),
    body: hasBody ? () => renderCodemodeBody(script, calls, outputText) : undefined,
  };
}

function renderCodemodeBody(
  script: string,
  calls: readonly CodemodeCall[],
  outputText: string | undefined,
) {
  return (
    <>
      {script ? (
        <>
          <div className="timeline-tool__body-actions">
            <button
              className="icon-button timeline-tool__copy"
              type="button"
              onClick={() => copyToolText(script)}
              aria-label="Copy script"
            >
              <CopyIcon />
            </button>
          </div>
          <VerticalScrollFade
            as="pre"
            className="timeline-tool__pre timeline-tool__scroll timeline-tool__scroll--input"
          >
            <HighlightedCodeBlock
              className="timeline-tool__code"
              code={script}
              language="javascript"
            />
          </VerticalScrollFade>
        </>
      ) : null}
      {calls.length > 0 ? (
        <section className="timeline-tool__section">
          <div className="timeline-tool__section-title">Tool calls</div>
          <VerticalScrollFade as="ul" className="timeline-tool__calls timeline-tool__scroll">
            {calls.map((call, index) => (
              <li
                className="timeline-tool__call"
                data-status={call.status}
                key={`${call.name}:${index}`}
              >
                <span className="timeline-tool__call-name">{call.name}</span>
                <span className="timeline-tool__call-args">{call.args}</span>
                {call.durationMs !== undefined ? (
                  <span className="timeline-tool__call-time">
                    {formatToolDuration(call.durationMs)}
                  </span>
                ) : null}
                {call.error ? (
                  <span className="timeline-tool__call-error">{oneLine(call.error)}</span>
                ) : null}
              </li>
            ))}
          </VerticalScrollFade>
        </section>
      ) : null}
      {outputText !== undefined ? (
        <section className="timeline-tool__section">
          <div className="timeline-tool__section-title">Output</div>
          <VerticalScrollFade as="pre" className="timeline-tool__pre timeline-tool__scroll">
            {outputText}
          </VerticalScrollFade>
        </section>
      ) : null}
    </>
  );
}
