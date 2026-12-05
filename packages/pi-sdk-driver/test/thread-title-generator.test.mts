import test from "node:test";
import assert from "node:assert/strict";
import { normalizeThreadTitle } from "../dist/thread-title-generator.js";

await test("normalizeThreadTitle keeps a full-length title that the topbar can show", () => {
  const title = "Audit pi-gui dependency vulnerabilities and refresh the lockfile";

  assert.equal(normalizeThreadTitle(title), title);
});

await test("normalizeThreadTitle strips labels, quotes and trailing punctuation", () => {
  assert.equal(
    normalizeThreadTitle('  Title: "Fix the worktree race".  '),
    "Fix the worktree race",
  );
  assert.equal(normalizeThreadTitle("Update pi to 1.6.0?"), "Update pi to 1.6.0");
});

await test("normalizeThreadTitle collapses whitespace and rejects empty titles", () => {
  assert.equal(normalizeThreadTitle("Rewrite\n the   title flow"), "Rewrite the title flow");
  assert.equal(normalizeThreadTitle("   \n  "), null);
  assert.equal(normalizeThreadTitle('""'), null);
});

await test("normalizeThreadTitle truncates only runaway model output", () => {
  const runaway = "Refactor ".repeat(40).trim();

  const normalized = normalizeThreadTitle(runaway);

  assert.ok(normalized);
  assert.ok(normalized.length <= 120, `unexpected length ${normalized.length}`);
  assert.ok(normalized.endsWith("..."));
  assert.ok(runaway.startsWith(normalized.slice(0, -3)));
});
