import { stringifyToolValue } from "../tool-output-images";

/** Pi's own shell tools. Names are matched exactly: an extension tool named `run_tests` is not one. */
export function isShellToolName(toolName: string): boolean {
  return toolName === "bash" || toolName === "powershell";
}

/** Names whose result may carry a unified diff, as `write` and `edit` do. */
export function isFileChangeToolName(toolName: string): boolean {
  return /write|edit|patch|apply/i.test(toolName);
}

/** The command Pi's shell tools ran, and the timeout they were given. */
export function shellCommand(input: unknown): {
  readonly command: string;
  readonly timeoutSeconds?: number;
} {
  if (typeof input === "string") {
    return { command: input };
  }
  if (typeof input !== "object" || input === null) {
    return { command: "" };
  }
  const record = input as Record<string, unknown>;
  const command = typeof record.command === "string" ? record.command : "";
  const timeout =
    typeof record.timeout === "number" && record.timeout > 0 ? record.timeout : undefined;
  return { command, ...(timeout !== undefined ? { timeoutSeconds: timeout } : {}) };
}

/** A command collapsed onto one line, for the row that shows it. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The text of a tool result: a bare string from a fixture, or Pi's content blocks. Images
 * and other blocks are left to the row's image strip, never turned into text here.
 */
export function toolOutputText(output: unknown): string | undefined {
  if (typeof output === "string") {
    return output || undefined;
  }
  if (typeof output !== "object" || output === null) {
    return undefined;
  }
  const { content } = output as Record<string, unknown>;
  if (!Array.isArray(content)) {
    return undefined;
  }
  const text = content
    .flatMap((part) =>
      typeof part === "object" &&
      part !== null &&
      (part as { type?: unknown }).type === "text" &&
      typeof (part as { text?: unknown }).text === "string"
        ? [(part as { text: string }).text]
        : [],
    )
    .join("\n");
  return text || undefined;
}

/** Everything a Copy button copies for a row with no presentation of its own. */
export function formatToolContent(input: unknown, output: unknown): string {
  const parts: string[] = [];
  if (input !== undefined) {
    parts.push(typeof input === "string" ? input : stringifyToolValue(input));
  }
  if (output !== undefined) {
    parts.push(typeof output === "string" ? output : stringifyToolValue(output));
  }
  return parts.join("\n\n");
}

/** Wall time as terminal pi prints it: `840ms`, `1.4s`, `2m 3s`, `1h 5m`. */
export function formatToolDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    return "";
  }
  const ms = Math.round(durationMs);
  if (ms < 1_000) {
    return `${ms}ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1_000).toFixed(1)}s`;
  }
  const totalSeconds = Math.round(ms / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes > 0 ? `${hours}h ${restMinutes}m` : `${hours}h`;
}

export function toolStatusLabel(status: "running" | "success" | "error"): string {
  if (status === "running") return "running";
  if (status === "success") return "done";
  return "failed";
}

/** `done · 1.4s`, or just `running` when the call has no measured time yet. */
export function toolStatusMeta(
  status: "running" | "success" | "error",
  durationMs?: number,
): string {
  const label = toolStatusLabel(status);
  if (durationMs === undefined) {
    return label;
  }
  const duration = formatToolDuration(durationMs);
  return duration ? `${label} · ${duration}` : label;
}

/** `bash · done · 1.4s`: the raw name stays visible for tools without a row of their own. */
export function toolNameStatusMeta(
  toolName: string,
  status: "running" | "success" | "error",
  durationMs?: number,
): string {
  const base = `${toolName} · ${toolStatusLabel(status)}`;
  const duration = durationMs === undefined ? "" : formatToolDuration(durationMs);
  return duration ? `${base} · ${duration}` : base;
}

/** The file a write-like call targets, for the row and its Changes button. */
export function toolFilePath(input: unknown): string {
  if (typeof input !== "object" || input === null) {
    return "";
  }
  const record = input as Record<string, unknown>;
  const path = record.path ?? record.filePath ?? record.file_path ?? record.filename;
  return typeof path === "string" ? path : "";
}

/** Last few path segments, enough to recognize the file without the whole checkout path. */
export function shortenPath(filePath: string): string {
  const parts = filePath.split("/");
  if (parts.length <= 3) {
    return filePath;
  }
  return parts.slice(-3).join("/");
}

/** Added and removed line counts of a unified diff, ignoring its file headers. */
export function countDiffStats(diff: string): { readonly added: number; readonly removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) {
      added += 1;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      removed += 1;
    }
  }
  return { added, removed };
}

/**
 * The bracketed notice Pi appends to a result's text: a blank line, then `[...]`, at the end.
 * Only a block whose text matches `pattern` is split off, so a result that happens to end in
 * brackets keeps its own text. `pattern` must not be a global regular expression.
 */
export function splitTrailingNotice(
  text: string,
  pattern: RegExp,
): { readonly text: string; readonly notice?: string } {
  const match = text.match(/\n\n\[([^\n]*)\]$/);
  const notice = match?.[1];
  if (!notice || !pattern.test(notice)) {
    return { text };
  }
  return { text: text.slice(0, match.index).trimEnd(), notice };
}

/**
 * A section with no rows and no text is dropped: a title alone tells a reader nothing. Both
 * the app's own rows and an extension's payload go through this, so they behave alike.
 */
export function sectionsWithContent<
  T extends { readonly rows?: readonly unknown[]; readonly text?: string },
>(sections: readonly T[]): readonly T[] {
  return sections.filter(
    (section) => (section.rows?.length ?? 0) > 0 || section.text !== undefined,
  );
}
