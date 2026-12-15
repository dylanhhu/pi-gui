import { expect, test } from "@playwright/test";
import { sessionKey } from "@pi-gui/session-driver";
import type { SessionDriverEvent, SessionRef } from "@pi-gui/session-driver";
import type { TranscriptMessage } from "../../contracts/desktop-state";
import {
  STREAMING_TOOL_TEXT_MAX_CHARS,
  applyTimelineEvent,
  timelineFromDriverTranscript,
  toolStreamingTail,
} from "../../electron/conversation/app-store-timeline";

const sessionRef: SessionRef = { workspaceId: "workspace", sessionId: "session" };
const key = sessionKey(sessionRef);
const timestamp = "2026-12-11T12:00:00.000Z";

function fixture() {
  const transcript = new Map<string, readonly TranscriptMessage[]>();
  const state: Parameters<typeof applyTimelineEvent>[2] = {
    activeAssistantMessageBySession: new Map(),
    activeThinkingBySession: new Map(),
    pendingAssistantMessageBySession: new Map(),
    extensionToolLabels: () => new Map(),
    runningSinceBySession: new Map(),
    runMetricsBySession: new Map(),
  };
  const send = (event: SessionDriverEvent) => applyTimelineEvent(transcript, event, state);
  const row = () => {
    const rows = transcript.get(key) ?? [];
    return rows.find((item) => item.kind === "tool" && item.callId === "call-1");
  };
  return { send, row };
}

const started: Extract<SessionDriverEvent, { type: "toolStarted" }> = {
  type: "toolStarted",
  sessionRef,
  timestamp,
  callId: "call-1",
  toolName: "bash",
  input: { command: "make test" },
};

test("keeps a running call's newest output tail and drops it when the result lands", () => {
  const { send, row } = fixture();
  send(started);
  expect(row()).toMatchObject({ kind: "tool", status: "running", streamingText: undefined });

  send({ type: "toolUpdated", sessionRef, timestamp, callId: "call-1", text: "compiling\n" });
  expect(row()).toMatchObject({ status: "running", streamingText: "compiling\n" });

  send({
    type: "toolUpdated",
    sessionRef,
    timestamp,
    callId: "call-1",
    text: "compiling\nlinking\n",
  });
  expect(row()).toMatchObject({ streamingText: "compiling\nlinking\n" });

  send({
    type: "toolFinished",
    sessionRef,
    timestamp,
    callId: "call-1",
    success: true,
    durationMs: 1_400,
    output: { content: [{ type: "text", text: "all tests passed" }] },
  });
  expect(row()).toMatchObject({
    status: "success",
    durationMs: 1_400,
    streamingText: undefined,
    output: { content: [{ type: "text", text: "all tests passed" }] },
  });
});

test("keeps only the tail of a chatty running call", () => {
  const text = `${"x".repeat(STREAMING_TOOL_TEXT_MAX_CHARS)}tail`;
  const tail = toolStreamingTail(text);
  expect(tail.startsWith("…\n")).toBe(true);
  expect(tail).toHaveLength(STREAMING_TOOL_TEXT_MAX_CHARS + 2);
  expect(tail.endsWith("tail")).toBe(true);
  expect(toolStreamingTail("short")).toBe("short");
});

test("drops the streamed tail when a progress update arrives without text", () => {
  const { send, row } = fixture();
  send(started);
  send({ type: "toolUpdated", sessionRef, timestamp, callId: "call-1", text: "partial" });
  send({ type: "toolUpdated", sessionRef, timestamp, callId: "call-1", progress: 0.5 });
  // A progress tick must not erase what the call already streamed.
  expect(row()).toMatchObject({ streamingText: "partial", detail: "50%" });
});

test("a reloaded call keeps the duration Pi saved", () => {
  const transcript = timelineFromDriverTranscript(
    [
      {
        kind: "tool",
        id: "call-1",
        callId: "call-1",
        toolName: "bash",
        status: "success",
        input: { command: "pwd" },
        output: {
          content: [{ type: "text", text: "/tmp" }],
        },
        durationMs: 13,
        createdAt: timestamp,
      },
    ],
    new Map(),
  );
  expect(transcript[0]).toMatchObject({ kind: "tool", status: "success", durationMs: 13 });
});
