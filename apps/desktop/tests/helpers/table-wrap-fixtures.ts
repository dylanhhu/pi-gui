// Markdown table fixtures for judging table layout policy. They are deliberately
// representative of what the assistant emits for review verdicts, release
// matrices, metrics and file inventories, plus the pathological ones (one giant
// token, a column that is mostly IDs with one sentence) where a heuristic can
// visibly misbehave.

export interface TableWrapFixture {
  readonly id: string;
  readonly markdown: string;
}

export const TABLE_WRAP_FIXTURES: readonly TableWrapFixture[] = [
  {
    id: "verdict",
    markdown: [
      "| # | Verdict | Correction |",
      "| --- | --- | --- |",
      "| 1 | Valid, mis-framed | Replay is not a mutation, so it needs no `FOR SHARE` — only the status check every request already does. |",
      "| 2 | Valid, wrong failure mode | `updateManyAndReturn` already exists for this exact case; the real risks are a concurrent purge and a stale read. |",
      "| 3 | Valid, keep | Repo maps every unique `uq_*`; the constraint name is the live fallback for `meta.table`. |",
      "| 4 | Valid, near-unreachable | One-line fix; classify as 404, not 409 |",
      "| 5 | Wrong | Catching outside `withTenantTransaction` is the established pattern; 25P02 only arises inside. |",
    ].join("\n"),
  },
  {
    id: "compact",
    markdown: [
      "| Key | Value |",
      "| --- | --- |",
      "| Status | Ready |",
      "| Owner | platform |",
    ].join("\n"),
  },
  {
    id: "matrix",
    markdown: [
      "| Package | Platform | Arch | Artifact | Checksum | Channel |",
      "| --- | --- | --- | --- | --- | --- |",
      "| desktop | macOS | arm64 | pi-gui-release-artifact-2025.11.3.dmg | abcdef0123456789abcdef0123456789 | GitHub prerelease with automatic updates through the updater feed |",
      "| desktop | Windows | x64 | pi-gui-release-artifact-2025.11.3.exe | 0123456789abcdef0123456789abcdef | GitHub prerelease with automatic updates through the updater feed |",
    ].join("\n"),
  },
  {
    id: "numeric",
    markdown: [
      "| Migration | Rows | Duration | Notes |",
      "| --- | ---: | ---: | --- |",
      "| 20251103_add_index | 18420 | 412 | Needs `CONCURRENTLY` or the table locks for the whole backfill |",
      "| 20251103_drop_legacy | 0 | 8 | Safe; nothing reads the column any more |",
      "| 20251104_backfill_tenant | 18420 | 2280 | Batched at 500, resumable, aborts on a missing tenant row |",
    ].join("\n"),
  },
  {
    id: "paths",
    markdown: [
      "| File | Line | Change |",
      "| --- | ---: | --- |",
      "| apps/desktop/src/features/conversation/message-markdown.tsx | 63 | Adds the `th`/`td` overrides that carry the column hints |",
      "| apps/desktop/src/features/conversation/table-column-hints.ts | 1 | New classifier plus the remark plugin that annotates cells |",
      "| apps/desktop/src/styles/timeline.css | 1067 | Table policy; the legacy block is prototype scaffolding |",
    ].join("\n"),
  },
  {
    id: "enums",
    markdown: [
      "| Severity | Count | Owner | Follow-up |",
      "| --- | ---: | --- | --- |",
      "| high | 2 | platform | Land the guard before the next release train leaves |",
      "| medium | 5 | data | Schedule with the tenant backfill so the lock budget is shared |",
      "| low | 11 | platform | Track in the cleanup epic; no user-visible effect today |",
    ].join("\n"),
  },
  {
    id: "blob",
    markdown: [
      "| Key | Fingerprint |",
      "| --- | --- |",
      "| release | 9f2c1a77be04d53e9f2c1a77be04d53e9f2c1a77be04d53e |",
      "| staging | 1a77be04d53e9f2c1a77be04d53e9f2c1a77be04d53e9f2c |",
    ].join("\n"),
  },
  {
    id: "mixed-risk",
    markdown: [
      "| Constraint | Behaviour |",
      "| --- | --- |",
      "| uq_tenant_slug | Rejects a duplicate tenant slug at insert time |",
      "| fk_tenant_id | Cascades the purge |",
      "| ck_positive_amount | Rejects a non-positive amount |",
      "| ix_created_at | Makes the cursor pagination cheap |",
      "| n/a | `ALTER TABLE ... VALIDATE CONSTRAINT` scans the table once and takes only a `SHARE UPDATE EXCLUSIVE` lock, which is why this migration is safe to run online |",
    ].join("\n"),
  },
];

/** One assistant message holding every fixture, so one launch can capture them all. */
export const TABLE_WRAP_FIXTURE_MESSAGE = TABLE_WRAP_FIXTURES.map(
  (fixture) => `## ${fixture.id}\n\n${fixture.markdown}`,
).join("\n\n");
