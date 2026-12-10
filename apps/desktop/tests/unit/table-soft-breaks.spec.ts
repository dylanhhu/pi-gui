import { expect, test } from "@playwright/test";
import { softBreakSegments } from "../../src/features/conversation/table-soft-breaks";

test("short identifiers keep their integrity", () => {
  // The reported defect: a pinned constraint name split at its underscore because the
  // layout squeezed the column. No break points means the column must hold the token.
  for (const identifier of [
    "ck_positive_amount",
    "uq_tenant_slug",
    "withTenantTransaction",
    "updateManyAndReturn",
    "gen_random_uuid()",
    "pg_advisory_xact_lock",
  ]) {
    expect(softBreakSegments(identifier)).toEqual([identifier]);
  }
});

test("long identifiers get break points at their own delimiters", () => {
  expect(softBreakSegments("apps/desktop/src/features/conversation/message-markdown.tsx")).toEqual([
    "apps/",
    "desktop/",
    "src/",
    "features/",
    "conversation/",
    "message-",
    "markdown.",
    "tsx",
  ]);
});

test("opaque blobs are chunked so one hash cannot starve a table", () => {
  expect(softBreakSegments("abcdef0123456789abcdef0123456789")).toEqual([
    "abcdef01",
    "23456789",
    "abcdef01",
    "23456789",
  ]);
});

test("tokens without delimiters or case changes are left alone unless they are blobs", () => {
  expect(softBreakSegments("internationalizationmantra")).toEqual([
    "internationalizationmantra",
  ]);
  expect(softBreakSegments("a".repeat(40))).toEqual(["a".repeat(40)]);
});
