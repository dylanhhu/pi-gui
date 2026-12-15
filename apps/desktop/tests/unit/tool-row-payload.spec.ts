import { expect, test } from "@playwright/test";
import {
  TOOL_ROW_DETAILS_KEY as EXTENSION_AUTHOR_KEY,
  type ToolRowPayload as ExtensionAuthorPayload,
} from "@pi-gui/extension-ui";
import {
  TOOL_ROW_DETAILS_KEY,
  readToolRowPayload,
  type ToolRowPayload,
} from "../../contracts/tool-row-payload";

/**
 * A payload an extension writes must mean the same thing here as in the author package.
 * Both directions are assignable or `tsc` fails, and the key itself is compared at runtime.
 */
function mirroredForAuthor(payload: ToolRowPayload): ExtensionAuthorPayload {
  return payload;
}

function mirroredForRenderer(payload: ExtensionAuthorPayload): ToolRowPayload {
  return payload;
}

test("keeps the extension author surface in step with the renderer's parser", () => {
  expect(EXTENSION_AUTHOR_KEY).toBe(TOOL_ROW_DETAILS_KEY);
  const payload: ToolRowPayload = {
    summary: "every 30m · check the build",
    sections: [{ title: "Scheduled", rows: [{ label: "c1", value: "every 30m · 0/3 runs" }] }],
    code: { language: "json", text: "{}" },
  };
  expect(mirroredForAuthor(payload)).toEqual(payload);
  expect(mirroredForRenderer(payload)).toEqual(payload);
});

test("reads a payload out of a tool result's details", () => {
  expect(readToolRowPayload(undefined)).toEqual({ kind: "absent" });
  expect(readToolRowPayload("plain text")).toEqual({ kind: "absent" });
  expect(readToolRowPayload({ content: [] })).toEqual({ kind: "absent" });
  expect(readToolRowPayload({ details: {} })).toEqual({ kind: "absent" });
  // Pi's own details stay untouched; only the one key is read.
  expect(
    readToolRowPayload({
      details: { action: "add", [TOOL_ROW_DETAILS_KEY]: { summary: "scheduled" } },
    }),
  ).toEqual({
    kind: "valid",
    row: { summary: "scheduled", sections: [] },
  });
});

test("rejects a payload that cannot be drawn, with a reason to log", () => {
  const reason = (payload: unknown) =>
    readToolRowPayload({ details: { [TOOL_ROW_DETAILS_KEY]: payload } });

  expect(reason("summary")).toEqual({
    kind: "invalid",
    reason: "its data must be an object",
  });
  expect(reason([])).toEqual({ kind: "invalid", reason: "its data must be an object" });
  expect(reason({})).toEqual({
    kind: "invalid",
    reason: "it has no summary, sections or code",
  });
  expect(reason({ summary: "   " })).toEqual({
    kind: "invalid",
    reason: "it has no summary, sections or code",
  });
  expect(reason({ sections: {} })).toEqual({
    kind: "invalid",
    reason: "its `sections` must be an array",
  });
  expect(reason({ sections: [{ title: "No rows" }] })).toEqual({
    kind: "invalid",
    reason: "each section needs a `rows` array",
  });
  expect(reason({ sections: [{ rows: [{ label: "only a label" }] }] })).toEqual({
    kind: "invalid",
    reason: "each row needs a non-empty `label` and `value`",
  });
  expect(reason({ code: "x" })).toEqual({
    kind: "invalid",
    reason: "its `code` must be an object",
  });
  expect(reason({ code: { text: "  " } })).toEqual({
    kind: "invalid",
    reason: "its `code.text` must be a non-empty string",
  });
});

test("cuts a payload to what the transcript can show", () => {
  const section = (index: number) => ({
    title: `Section ${index}`,
    rows: Array.from({ length: 40 }, (_, row) => ({
      label: `label ${row}`,
      value: `value ${row}`,
    })),
  });
  const result = readToolRowPayload({
    details: {
      [TOOL_ROW_DETAILS_KEY]: {
        summary: `  ${"s".repeat(400)}  `,
        sections: Array.from({ length: 12 }, (_, index) => section(index)),
        code: { language: "l".repeat(40), text: "c".repeat(25_000) },
        // Unknown fields are ignored rather than rejected.
        actions: [{ label: "hidden" }],
      },
    },
  });
  if (result.kind !== "valid") {
    throw new Error(`expected a valid payload, got ${result.kind}`);
  }
  expect(result.row.summary).toHaveLength(300);
  expect(result.row.sections).toHaveLength(8);
  expect(result.row.sections[0]?.rows).toHaveLength(32);
  expect(result.row.sections[0]?.title).toBe("Section 0");
  expect(result.row.code?.language).toHaveLength(32);
  expect(result.row.code?.text).toHaveLength(20_000);

  const longLabel = readToolRowPayload({
    details: {
      [TOOL_ROW_DETAILS_KEY]: {
        sections: [
          { title: "t".repeat(80), rows: [{ label: "l".repeat(200), value: "v".repeat(400) }] },
        ],
      },
    },
  });
  if (longLabel.kind !== "valid") {
    throw new Error(`expected a valid payload, got ${longLabel.kind}`);
  }
  expect(longLabel.row.sections[0]?.title).toHaveLength(60);
  expect(longLabel.row.sections[0]?.rows[0]?.label).toHaveLength(120);
  expect(longLabel.row.sections[0]?.rows[0]?.value).toHaveLength(300);
});
