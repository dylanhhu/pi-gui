import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSnapshot,
  determineRunOutcome,
  lastRunOutcome,
  sessionRunOutcome,
  messageText,
  messageThinkingParts,
  partialToolText,
  persistedToolOutput,
  shouldPersistSnapshotForAgentEvent,
  transcriptFromMessages,
} from "../dist/session-supervisor-utils.js";

const markdownParts = [
  "## Verification report",
  ["### Tests", "", "- Driver regression: passed", "- Electron projection: passed"].join("\n"),
  ["```text", "user prompt -> worker response", "```"].join("\n"),
];
const markdownReport = markdownParts.join("\n\n");

await test("messageText preserves Markdown newlines in array-shaped assistant content", () => {
  const message = {
    role: "assistant",
    content: [
      { type: "text", text: markdownParts[0] },
      { type: "thinking", thinking: "Internal reasoning must not create a Markdown block." },
      { type: "text", text: markdownParts[1] },
      { type: "text", text: "" },
      { type: "text", text: markdownParts[2] },
    ],
    api: "openai-responses",
    provider: "openai",
    model: "gpt-5.4",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
  };

  assert.equal(messageText(message), markdownReport);
});

await test("thinking parts keep redacted reasoning visible instead of merging its neighbours", () => {
  const message = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "First thought." },
      { type: "thinking", thinking: "  Still the first thought.  " },
      { type: "thinking", thinking: "[Reasoning redacted]", redacted: true },
      { type: "thinking", thinking: "Second thought." },
      { type: "thinking", thinking: "[Reasoning redacted]", redacted: true },
      { type: "text", text: "Answer." },
    ],
  };

  assert.deepEqual(messageThinkingParts(message), [
    { kind: "text", text: "First thought.\n\nStill the first thought." },
    { kind: "redacted" },
    { kind: "text", text: "Second thought." },
    { kind: "redacted" },
  ]);
  // The placeholder text pi stores for a redacted block never reaches the row, and no
  // reasoning ever contributes to the message text.
  assert.equal(messageText(message), "Answer.");
});

await test("a transcript draws reasoning above the reply it produced", () => {
  const transcript = transcriptFromMessages([
    { role: "user", content: "Hello?", timestamp: 1_000 },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "Consider the question." },
        { type: "text", text: "Hello." },
      ],
      stopReason: "stop",
      timestamp: 2_000,
    },
  ]);

  assert.deepEqual(
    transcript.map((item) => item.kind),
    ["message", "thinking", "message"],
  );

  const thinking = transcript[1];
  assert.equal(thinking?.kind, "thinking");
  if (thinking?.kind !== "thinking") return;
  assert.equal(thinking.id, "assistant-1:thinking");
  assert.equal(thinking.createdAt, new Date(2_000).toISOString());
  assert.deepEqual(thinking.parts, [{ kind: "text", text: "Consider the question." }]);
});

await test("reasoning reaches the transcript even when the reply carries no text", () => {
  const transcript = transcriptFromMessages([
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "Read the file before answering." },
        { type: "toolCall", id: "call-1", name: "read", arguments: { path: "a.ts" } },
      ],
      stopReason: "toolUse",
      timestamp: 3_000,
    },
  ]);

  assert.deepEqual(
    transcript.map((item) => item.kind),
    ["thinking", "tool"],
  );
});

await test("only a requested SDK abort is cancellation; actual provider errors remain failures", () => {
  const aborted = [
    { role: "assistant", stopReason: "aborted", errorMessage: "Request was aborted" },
  ];
  assert.deepEqual(determineRunOutcome(aborted, true), { status: "cancelled" });
  assert.deepEqual(determineRunOutcome(aborted), {
    status: "failed",
    error: { code: "ABORTED", message: "Request was aborted" },
  });
  assert.deepEqual(
    determineRunOutcome(
      [{ role: "assistant", stopReason: "error", errorMessage: "Request was aborted" }],
      true,
    ),
    {
      status: "failed",
      error: { code: "ERROR", message: "Request was aborted" },
    },
  );
  assert.deepEqual(determineRunOutcome([{ role: "assistant", stopReason: "stop" }], true), {
    status: "completed",
  });
});

await test("the persist policy exempts streaming partials and keeps every discrete event", () => {
  // Persisting per message_update cost an atomic catalog write (fsync + rename +
  // directory fsync) per streamed token, serialized on the catalog's single
  // mutation queue, which is what made createSession hang during a stream.
  // This covers the policy across event types; session-supervisor-persist.test.mts
  // covers handleAgentEvent actually applying it.
  assert.equal(shouldPersistSnapshotForAgentEvent("message_update"), false);

  // Crash-recovery state must stay current to the last message boundary.
  for (const eventType of [
    "message_start",
    "message_end",
    "tool_execution_start",
    "tool_execution_update",
    "tool_execution_end",
    "agent_end",
    "turn_start",
  ]) {
    assert.equal(shouldPersistSnapshotForAgentEvent(eventType), true, eventType);
  }
});

await test("persistedToolOutput keeps only the content and details Pi saves", () => {
  const content = [{ type: "text", text: "ok" }];
  const details = { exitCode: 0 };
  assert.deepEqual(
    persistedToolOutput({
      content,
      details,
      // Pi 0.99 bash results also carry up to 1 MiB of output here; Pi never saves it.
      structuredContent: { output: "ok", exit_code: 0 },
      isError: false,
    }),
    { content, details },
  );
  assert.deepEqual(persistedToolOutput({ content }), { content });
  assert.deepEqual(persistedToolOutput(undefined), {});
});

await test("partialToolText reads the output a running shell tool has streamed so far", () => {
  assert.equal(
    partialToolText({
      content: [
        { type: "text", text: "first" },
        { type: "text", text: "second" },
      ],
    }),
    "first\nsecond",
  );
  assert.equal(partialToolText("raw"), "raw");
  assert.equal(partialToolText(""), undefined);
  assert.equal(partialToolText({ content: [] }), undefined);
  assert.equal(partialToolText({ details: { calls: [] } }), undefined);
  assert.equal(partialToolText(0.5), undefined);
});

await test("a saved tool result keeps the wall time Pi measured", () => {
  const transcript = transcriptFromMessages([
    {
      role: "assistant",
      content: [{ type: "toolCall", id: "call-1", name: "bash", arguments: { command: "pwd" } }],
      stopReason: "toolUse",
      timestamp: 1_000,
    },
    {
      role: "toolResult",
      toolCallId: "call-1",
      toolName: "bash",
      content: [{ type: "text", text: "/tmp" }],
      isError: false,
      durationMs: 13.4,
      timestamp: 2_000,
    },
  ]);

  const tool = transcript.find((item) => item.kind === "tool");
  assert.equal(tool?.kind, "tool");
  if (tool?.kind !== "tool") return;
  assert.equal(tool.status, "success");
  assert.equal(tool.durationMs, 13);
  assert.deepEqual(tool.output, { content: [{ type: "text", text: "/tmp" }] });
});

await test("transcriptFromMessages shows displayed custom messages the way terminal pi does", () => {
  const custom = (id: string, display: boolean, content: unknown) => ({
    role: "custom",
    id,
    customType: "ci-status",
    content,
    display,
    timestamp: Date.parse("2026-09-30T00:00:00.000Z"),
  });
  const transcript = transcriptFromMessages([
    custom("shown", true, [
      { type: "text", text: "**Build** passed" },
      { type: "image", data: "", mimeType: "image/png" },
      { type: "text", text: "- 12 tests" },
    ]),
    custom("hidden", false, "only for the model"),
    custom("empty", true, [{ type: "image", data: "", mimeType: "image/png" }]),
    custom("plain", true, "  as a string  "),
  ]);

  assert.deepEqual(transcript, [
    {
      kind: "custom",
      id: "shown",
      createdAt: "2026-09-30T00:00:00.000Z",
      customType: "ci-status",
      text: "**Build** passed\n\n- 12 tests",
    },
    {
      kind: "custom",
      id: "plain",
      createdAt: "2026-09-30T00:00:00.000Z",
      customType: "ci-status",
      text: "as a string",
    },
  ]);
});

await test("lastRunOutcome reports how the newest assistant reply ended", () => {
  const reply = (stopReason: string) => [
    { role: "user", content: "go" },
    { role: "assistant", stopReason, content: "partial" },
  ];
  assert.equal(lastRunOutcome([]), undefined);
  assert.equal(lastRunOutcome([{ role: "user", content: "go" }]), undefined);
  assert.equal(lastRunOutcome(reply("stop")), "completed");
  assert.equal(lastRunOutcome(reply("aborted")), "stopped");
  assert.equal(lastRunOutcome(reply("error")), "failed");
  assert.equal(lastRunOutcome(reply("length")), "incomplete");
  assert.equal(lastRunOutcome(reply("toolUse")), "incomplete");
  assert.equal(lastRunOutcome([...reply("aborted"), { role: "toolResult" }]), "stopped");
  assert.equal(lastRunOutcome([...reply("stop"), { role: "user", content: "and?" }]), "incomplete");
});

await test("a session stopped after partial text snapshots as stopped, not completed", () => {
  const source = {
    ref: { workspaceId: "workspace", sessionId: "session" },
    workspace: { workspaceId: "workspace", path: "/synthetic/workspace" },
    title: "Stopped turn",
    status: "idle" as const,
    updatedAt: new Date().toISOString(),
    archivedAt: undefined,
    preview: undefined,
    config: undefined,
    runningRunId: undefined,
    queuedMessages: [],
  };
  const stopped = [
    { role: "user", content: "write the report" },
    { role: "assistant", stopReason: "aborted", content: "Here is the first half of" },
  ];
  assert.equal(
    buildSnapshot({ ...source, session: { messages: stopped } }).lastRunOutcome,
    "stopped",
  );
  assert.equal(buildSnapshot(source).lastRunOutcome, undefined);
});

await test("a stopped reply reads as stopped only while it is still the newest reply", () => {
  const reply = { role: "assistant", stopReason: "stop", content: "Review in progress" };
  const branch: unknown[] = [
    { type: "message", id: "u1", message: { role: "user" } },
    { type: "message", id: "a1", message: reply },
    { type: "custom_message", id: "c1" },
  ];
  const session = {
    messages: [{ role: "user", content: "review" }, reply],
    sessionManager: { getBranch: () => branch },
  };
  assert.equal(sessionRunOutcome({ session }), "completed");
  assert.equal(sessionRunOutcome({ session, stoppedReplyId: "a1" }), "stopped");
  // A newer reply, from this app or pi run elsewhere, or another branch, decides on its own.
  branch.push({ type: "message", id: "a2", message: reply });
  assert.equal(sessionRunOutcome({ session, stoppedReplyId: "a1" }), "completed");
});
