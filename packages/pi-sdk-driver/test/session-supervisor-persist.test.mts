import test from "node:test";
import assert from "node:assert/strict";
import { SessionSupervisor } from "../dist/session-supervisor.js";

/**
 * Guards the call site, not the predicate: these drive the real
 * handleAgentEvent -> queueDriverEvents -> persistSnapshot path with a counting
 * catalog, so deleting the shouldPersistSnapshotForAgentEvent call in
 * handleAgentEvent fails them.
 */

function makeCountingCatalog() {
  const calls: string[] = [];
  return {
    calls,
    sessions: {
      upsertSession: async (entry: { title: string }) => {
        calls.push(entry.title);
      },
    },
    setSessionFile: async () => undefined,
  };
}

function makeRecord() {
  const emitted: Array<{ type: string }> = [];
  const record = {
    ref: { workspaceId: "ws-1", sessionId: "sess-1" },
    workspace: { workspaceId: "ws-1", path: "/tmp/ws-1", displayName: "ws-1" },
    title: "persist probe",
    runtime: undefined,
    session: undefined,
    sessionFile: undefined,
    status: "running",
    updatedAt: new Date().toISOString(),
    archivedAt: undefined,
    preview: undefined,
    config: undefined,
    runningRunId: "run-1",
    queuedMessages: [],
    closed: false,
    listeners: new Set([
      (event: { type: string }) => {
        emitted.push(event);
      },
    ]),
    eventQueue: Promise.resolve(),
    unsubscribeAgent: undefined,
    pendingHostUiRequests: new Map(),
    extensionUiState: { dialogs: [], notices: [] },
    bindingExtensions: false,
    sessionCommands: [],
    leasePath: undefined,
    transcriptDiskMtimeMs: undefined,
    thinkingRunStartedAt: undefined,
    thinkingRunMs: 0,
  };
  return { record, emitted };
}

async function drive(event: unknown) {
  const catalog = makeCountingCatalog();
  const supervisor = new SessionSupervisor({
    catalogStorage: catalog as never,
  }) as unknown as {
    handleAgentEvent: (record: unknown, event: unknown) => void;
  };
  const { record, emitted } = makeRecord();
  supervisor.handleAgentEvent(record, event);
  await record.eventQueue;
  return { catalogWrites: catalog.calls.length, emitted };
}

const assistantDelta = {
  type: "message_update",
  message: { role: "assistant", content: [{ type: "text", text: "hello" }] },
  assistantMessageEvent: { type: "text_delta", delta: "hello" },
};

await test("a streaming partial emits its driver events without writing the catalog", async () => {
  const { catalogWrites, emitted } = await drive(assistantDelta);

  // The event still reaches the UI...
  assert.ok(
    emitted.some((event) => event.type === "assistantDelta"),
    `expected an assistantDelta, got ${JSON.stringify(emitted.map((e) => e.type))}`,
  );
  // ...but costs no durable catalog write. This is the whole fix: without it
  // every streamed token queues an fsync ahead of every other session
  // operation.
  assert.equal(catalogWrites, 0);
});

await test("a discrete agent event still writes the catalog", async () => {
  const { catalogWrites, emitted } = await drive({
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: "done" }] },
  });

  assert.ok(emitted.length > 0, "expected the discrete event to emit");
  assert.equal(catalogWrites, 1);
});

async function driveSequence(events: readonly unknown[]) {
  const catalog = makeCountingCatalog();
  const supervisor = new SessionSupervisor({
    catalogStorage: catalog as never,
  }) as unknown as {
    handleAgentEvent: (record: unknown, event: unknown) => void;
  };
  const { record, emitted } = makeRecord();
  for (const event of events) {
    supervisor.handleAgentEvent(record, event);
    await record.eventQueue;
  }
  return { record, emitted, catalogWrites: catalog.calls.length };
}

const thinkingStart = {
  type: "message_update",
  message: {
    role: "assistant",
    content: [{ type: "thinking", thinking: "" }],
  },
  assistantMessageEvent: {
    type: "thinking_start",
    contentIndex: 0,
    partial: { role: "assistant", content: [{ type: "thinking", thinking: "" }] },
  },
};

const thinkingDelta = {
  type: "message_update",
  message: {
    role: "assistant",
    content: [{ type: "thinking", thinking: "Weighing options." }],
  },
  assistantMessageEvent: {
    type: "thinking_delta",
    contentIndex: 0,
    delta: "Weighing options.",
    partial: {
      role: "assistant",
      content: [{ type: "thinking", thinking: "Weighing options." }],
    },
  },
};

const thinkingEnd = {
  type: "message_update",
  message: {
    role: "assistant",
    content: [{ type: "thinking", thinking: "Weighing options." }],
  },
  assistantMessageEvent: {
    type: "thinking_end",
    contentIndex: 0,
    content: "Weighing options.",
    partial: {
      role: "assistant",
      content: [{ type: "thinking", thinking: "Weighing options." }],
    },
  },
};

await test("reasoning reaches the app as a start, its text, and one measured duration", async () => {
  const { emitted, catalogWrites } = await driveSequence([
    thinkingStart,
    thinkingDelta,
    thinkingEnd,
  ]);

  const types = emitted.map((event) => event.type).filter((type) => type.startsWith("thinking"));
  assert.deepEqual(types, ["thinkingStarted", "thinkingDelta", "thinkingEnded"]);

  const ended = emitted.find((event) => event.type === "thinkingEnded") as
    { durationMs?: number } | undefined;
  assert.ok(ended, "expected a thinkingEnded event");
  assert.equal(typeof ended.durationMs, "number");
  assert.ok(Number.isFinite(ended.durationMs) && ended.durationMs >= 0);
  // Streaming reasoning is as cheap to publish as streaming text: no catalog write.
  assert.equal(catalogWrites, 0);
});

await test("a new assistant message restarts the reasoning clock", async () => {
  const { record, emitted } = await driveSequence([
    thinkingStart,
    thinkingEnd,
    // Pi starts the next response of a tool loop; its reasoning must not inherit the last total.
    {
      type: "message_start",
      message: { role: "assistant", content: [] },
    },
    thinkingStart,
    thinkingEnd,
  ]);

  const durations = emitted
    .filter((event) => event.type === "thinkingEnded")
    .map((event) => (event as { durationMs: number }).durationMs);
  assert.equal(durations.length, 2);
  for (const duration of durations) {
    assert.ok(Number.isFinite(duration) && duration >= 0);
  }
  assert.equal(record.thinkingRunMs, durations[0]! + durations[1]!);
  assert.equal(record.thinkingRunStartedAt, undefined);
});

await test("a redacted block is reported at its start, since it will emit no text", async () => {
  const message = {
    role: "assistant",
    content: [{ type: "thinking", thinking: "[Reasoning redacted]", redacted: true }],
  };
  const { emitted } = await driveSequence([
    {
      type: "message_update",
      message,
      assistantMessageEvent: { type: "thinking_start", contentIndex: 0, partial: message },
    },
    {
      type: "message_update",
      message,
      assistantMessageEvent: {
        type: "thinking_end",
        contentIndex: 0,
        content: "[Reasoning redacted]",
        partial: message,
      },
    },
  ]);

  const started = emitted.find((event) => event.type === "thinkingStarted") as
    { redacted?: boolean } | undefined;
  assert.equal(started?.redacted, true);
  // The placeholder pi stores must never be streamed as if the model wrote it.
  assert.ok(!emitted.some((event) => event.type === "thinkingDelta"));
});
