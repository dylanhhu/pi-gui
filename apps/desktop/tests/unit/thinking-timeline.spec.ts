import { expect, test } from "@playwright/test";
import { sessionKey } from "@pi-gui/session-driver";
import type { SessionDriverEvent, SessionRef } from "@pi-gui/session-driver";
import type { TranscriptMessage } from "../../contracts/desktop-state";
import {
  appendAssistantDelta,
  applyTimelineEvent,
} from "../../electron/conversation/app-store-timeline";

const sessionRef: SessionRef = { workspaceId: "workspace", sessionId: "session" };
const key = sessionKey(sessionRef);
const timestamp = "2026-10-13T12:00:00.000Z";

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
  return { transcript, state, send, rows: () => transcript.get(key) ?? [] };
}

function thinking(
  type: "thinkingStarted" | "thinkingDelta" | "thinkingEnded",
  extra: Record<string, unknown> = {},
): SessionDriverEvent {
  return { type, sessionRef, timestamp, runId: "run-1", ...extra } as SessionDriverEvent;
}

test("streamed reasoning grows one row, then reports its measured duration", () => {
  const h = fixture();
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "Weighing " }));
  h.send(thinking("thinkingDelta", { text: "options." }));

  const [streaming] = h.rows();
  expect(streaming?.kind).toBe("thinking");
  if (streaming?.kind !== "thinking") return;
  expect(streaming.streaming).toBe(true);
  expect(streaming.parts).toEqual([{ kind: "text", text: "Weighing options." }]);
  expect(streaming.durationMs).toBeUndefined();

  h.send(thinking("thinkingEnded", { durationMs: 900 }));
  const [settled] = h.rows();
  if (settled?.kind !== "thinking") throw new Error("expected a thinking row");
  expect(settled.streaming).toBe(false);
  expect(settled.durationMs).toBe(900);
  expect(h.rows()).toHaveLength(1);
});

test("a second thinking run of the same message extends the row instead of adding one", () => {
  const h = fixture();
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "First." }));
  h.send(thinking("thinkingEnded", { durationMs: 400 }));
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "Second." }));
  h.send(thinking("thinkingEnded", { durationMs: 250 }));

  const rows = h.rows();
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row?.kind !== "thinking") throw new Error("expected a thinking row");
  // Blocks of one message read as one stream of reasoning, separated by a blank line.
  expect(row.parts).toEqual([{ kind: "text", text: "First.\n\nSecond." }]);
  expect(row.durationMs).toBe(650);
});

test("a redacted block keeps a placeholder gap in the live row too", () => {
  const h = fixture();
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "Visible first." }));
  h.send(thinking("thinkingEnded", { durationMs: 120 }));
  h.send(thinking("thinkingStarted", { redacted: true }));
  h.send(thinking("thinkingEnded", { durationMs: 5 }));
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "Visible again." }));

  const [row] = h.rows();
  if (row?.kind !== "thinking") throw new Error("expected a thinking row");
  expect(row.parts).toEqual([
    { kind: "text", text: "Visible first." },
    { kind: "redacted" },
    { kind: "text", text: "Visible again." },
  ]);
});

test("a new assistant message starts a new reasoning row", () => {
  const h = fixture();
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "First message." }));
  h.send(thinking("thinkingEnded", { durationMs: 100 }));
  h.send({ type: "assistantMessageEnded", sessionRef, timestamp });
  appendAssistantDelta(h.transcript, h.state.activeAssistantMessageBySession, sessionRef, "Reply.");
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "Second message." }));

  const kinds = h.rows().map((row) => row.kind);
  expect(kinds).toEqual(["thinking", "message", "thinking"]);
});

test("a run that ends mid-thought stops the live header", () => {
  const h = fixture();
  h.send(thinking("thinkingStarted"));
  h.send(thinking("thinkingDelta", { text: "Interrupted." }));
  h.send({
    type: "runFailed",
    sessionRef,
    timestamp,
    error: { message: "provider failed" },
  });

  const [row] = h.rows();
  if (row?.kind !== "thinking") throw new Error("expected a thinking row");
  expect(row.streaming).toBe(false);
  expect(h.state.activeThinkingBySession.size).toBe(0);
});

test("reopened reasoning arrives from the session projection with no duration", () => {
  // The projection builds the row from the saved message; no clock ran in this process.
  const h = fixture();
  h.transcript.set(key, [
    {
      kind: "thinking",
      id: "entry-1:thinking",
      createdAt: timestamp,
      parts: [
        { kind: "text", text: "First." },
        { kind: "redacted" },
        { kind: "text", text: "Second." },
      ],
    },
  ]);
  const [row] = h.rows();
  if (row?.kind !== "thinking") throw new Error("expected a thinking row");
  expect(row.durationMs).toBeUndefined();
  expect(row.streaming).toBeUndefined();
  expect(row.parts.map((part) => part.kind)).toEqual(["text", "redacted", "text"]);
});
