/**
 * The tool-row payload an extension writes under `details["pi-gui.row"]`. It is display data
 * only: the app draws it with its own components, so a row cannot inject markup, styles or
 * actions. `packages/extension-ui` exports the same key and shape for authors; this parser is
 * what decides whether a payload is shown.
 *
 * Unknown fields are ignored and oversized values are cut, so an older or newer extension
 * cannot make the transcript unbounded. A payload with nothing to show is rejected with a
 * reason the row logs instead of drawing half a row.
 */
export const TOOL_ROW_DETAILS_KEY = "pi-gui.row";

const MAX_SUMMARY_CHARS = 300;
const MAX_SECTIONS = 8;
const MAX_ROWS_PER_SECTION = 32;
const MAX_LABEL_CHARS = 120;
const MAX_VALUE_CHARS = 300;
const MAX_SECTION_TITLE_CHARS = 60;
const MAX_CODE_CHARS = 20_000;
const MAX_LANGUAGE_CHARS = 32;

export interface ToolRowField {
  readonly label: string;
  readonly value: string;
}

export interface ToolRowSection {
  readonly title?: string;
  readonly rows: readonly ToolRowField[];
}

export interface ToolRowCode {
  readonly language?: string;
  readonly text: string;
}

export interface ToolRowPayload {
  readonly summary?: string;
  readonly sections: readonly ToolRowSection[];
  readonly code?: ToolRowCode;
}

export type ToolRowPayloadResult =
  | { readonly kind: "absent" }
  | { readonly kind: "invalid"; readonly reason: string }
  | { readonly kind: "valid"; readonly row: ToolRowPayload };

/** Reads the payload from a tool result's `output`, if the extension wrote one. */
export function readToolRowPayload(output: unknown): ToolRowPayloadResult {
  if (typeof output !== "object" || output === null) {
    return { kind: "absent" };
  }
  const { details } = output as Record<string, unknown>;
  if (typeof details !== "object" || details === null) {
    return { kind: "absent" };
  }
  const payload = (details as Record<string, unknown>)[TOOL_ROW_DETAILS_KEY];
  if (payload === undefined) {
    return { kind: "absent" };
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { kind: "invalid", reason: "its data must be an object" };
  }
  return parsePayload(payload as Record<string, unknown>);
}

function parsePayload(payload: Record<string, unknown>): ToolRowPayloadResult {
  const summary = text(payload.summary, MAX_SUMMARY_CHARS);
  const sections = parseSections(payload.sections);
  if (typeof sections === "string") {
    return { kind: "invalid", reason: sections };
  }
  const code = parseCode(payload.code);
  if (typeof code === "string") {
    return { kind: "invalid", reason: code };
  }
  if (!summary && sections.length === 0 && !code) {
    return { kind: "invalid", reason: "it has no summary, sections or code" };
  }
  return {
    kind: "valid",
    row: {
      ...(summary ? { summary } : {}),
      sections,
      ...(code ? { code } : {}),
    },
  };
}

function parseSections(value: unknown): readonly ToolRowSection[] | string {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return "its `sections` must be an array";
  }
  const sections: ToolRowSection[] = [];
  for (const entry of value.slice(0, MAX_SECTIONS)) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return "each section must be an object";
    }
    const record = entry as Record<string, unknown>;
    const rowsValue = record.rows;
    if (!Array.isArray(rowsValue)) {
      return "each section needs a `rows` array";
    }
    const rows: ToolRowField[] = [];
    for (const row of rowsValue.slice(0, MAX_ROWS_PER_SECTION)) {
      if (typeof row !== "object" || row === null || Array.isArray(row)) {
        return "each row must be an object";
      }
      const fields = row as Record<string, unknown>;
      const label = text(fields.label, MAX_LABEL_CHARS);
      const valueText = text(fields.value, MAX_VALUE_CHARS);
      if (!label || !valueText) {
        return "each row needs a non-empty `label` and `value`";
      }
      rows.push({ label, value: valueText });
    }
    const title = text(record.title, MAX_SECTION_TITLE_CHARS);
    sections.push({ ...(title ? { title } : {}), rows });
  }
  return sections;
}

function parseCode(value: unknown): ToolRowCode | string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "its `code` must be an object";
  }
  const record = value as Record<string, unknown>;
  const code = typeof record.text === "string" ? record.text.slice(0, MAX_CODE_CHARS) : "";
  if (!code.trim()) {
    return "its `code.text` must be a non-empty string";
  }
  const language = text(record.language, MAX_LANGUAGE_CHARS);
  return { ...(language ? { language } : {}), text: code };
}

/** A trimmed string within `limit` characters, or undefined when it is empty. */
function text(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, limit) : undefined;
}
