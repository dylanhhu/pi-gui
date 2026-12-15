import assert from "node:assert/strict";
import test from "node:test";
import { TOOL_ROW_DETAILS_KEY, type ToolRowSection, type ToolRowPayload } from "../dist/index.js";

// The desktop app's parser is the authority for this key; it reads the same literal.
assert.equal(TOOL_ROW_DETAILS_KEY, "pi-gui.row");

const section: ToolRowSection = {
  title: "Scheduled",
  rows: [{ label: "c1", value: "every 30m · 0/3 runs" }],
};

await test("a tool row payload describes a call without carrying app markup", () => {
  const payload: ToolRowPayload = {
    summary: "every 30m · check the build",
    sections: [section],
    code: { language: "json", text: '{"action":"add"}' },
  };
  assert.deepEqual(JSON.parse(JSON.stringify(payload)), {
    summary: "every 30m · check the build",
    sections: [{ title: "Scheduled", rows: [{ label: "c1", value: "every 30m · 0/3 runs" }] }],
    code: { language: "json", text: '{"action":"add"}' },
  });
});
