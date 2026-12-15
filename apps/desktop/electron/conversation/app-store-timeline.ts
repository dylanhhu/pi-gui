import { isCardEntryItem, sessionKey } from "@pi-gui/session-driver";
import type { SessionTranscriptItem, SessionTranscriptPin } from "@pi-gui/session-driver";
import type { SessionDriverEvent, SessionQueuedMessage, SessionRef } from "@pi-gui/session-driver";
import type { TranscriptMessage } from "../../contracts/desktop-state";
import type { SessionTranscriptThinkingPart } from "@pi-gui/session-driver";
import {
  extensionToolRowLabel,
  toolInputSummary,
  truncate,
  type ExtensionToolLabels,
} from "../../contracts/tool-labels";
import {
  formatElapsedDuration,
  makeActivityItem,
  makeSummaryItem,
  makeThinkingItem,
  makeToolItem,
  makeTranscriptMessage,
  makeTranscriptMessageWithAttachments,
} from "../application/app-store-utils";
import {
  archiveChildThreadsToolName,
  createChildThreadToolName,
  listThreadsToolName,
  orchestrationToolNames,
  readThreadToolName,
  sendMessageToThreadToolName,
} from "../orchestration/orchestration-runtime";

export interface RunMetrics {
  readonly startedAt: string;
  /** The run these counts belong to; a Stop settles a run without runCompleted. */
  readonly runId?: string;
  toolCount: number;
  searchCount: number;
  fileCount: number;
}

interface TimelineRuntimeState {
  readonly runMetricsBySession: Map<string, RunMetrics>;
  readonly runningSinceBySession: Map<string, string>;
  readonly activeAssistantMessageBySession: Map<string, string>;
  readonly pendingAssistantMessageBySession: Map<string, string>;
  /** The live thinking row of each session's current assistant message, while it has one. */
  readonly activeThinkingBySession: Map<string, string>;
  /** Labels of the tools the session's folder extensions registered. */
  readonly extensionToolLabels: (sessionRef: SessionRef) => ExtensionToolLabels;
  /**
   * The configured name behind an `mcp__<server>__<tool>` call, so a server named
   * `my-server` is drawn as itself rather than as its sanitized namespace. Absent when the
   * caller has no MCP configuration; the row then falls back to the namespace.
   */
  readonly mcpServerName?: (sessionRef: SessionRef, toolName: string) => string | undefined;
}

export function timelineFromDriverTranscript(
  items: readonly SessionTranscriptItem[],
  extensionToolLabels: ExtensionToolLabels,
  mcpServerName?: (toolName: string) => string | undefined,
): TranscriptMessage[] {
  return items.map((item) => {
    if (item.kind !== "tool") {
      return item;
    }
    const detail = detailFromOutput(item.output);
    const extensionLabel = extensionToolLabels.get(item.toolName);
    const mcpServer = mcpServerName?.(item.toolName);
    return {
      ...makeToolItem(
        item.callId,
        item.toolName,
        item.status,
        extensionLabel === undefined
          ? toolLabel(item.toolName, item.input)
          : extensionToolRowLabel(extensionLabel, item.input),
        {
          ...(detail !== undefined ? { detail } : {}),
          ...(item.input !== undefined ? { input: item.input } : {}),
          ...(item.output !== undefined ? { output: item.output } : {}),
          ...(item.durationMs !== undefined ? { durationMs: item.durationMs } : {}),
          ...(mcpServer !== undefined ? { mcpServerName: mcpServer } : {}),
        },
      ),
      createdAt: item.createdAt,
    };
  });
}

export function appendUserMessage(
  transcriptCache: Map<string, readonly TranscriptMessage[]>,
  sessionRef: SessionRef,
  text: string,
  attachments: NonNullable<Extract<TranscriptMessage, { kind: "message" }>["attachments"]> = [],
): string {
  const key = sessionKey(sessionRef);
  const transcript = [...(transcriptCache.get(key) ?? [])];
  const message =
    attachments.length > 0
      ? makeTranscriptMessageWithAttachments("user", text, attachments)
      : makeTranscriptMessage("user", text);
  transcript.push(message);
  transcriptCache.set(key, transcript);
  return message.id;
}

export function appendQueuedUserMessage(
  transcriptCache: Map<string, readonly TranscriptMessage[]>,
  sessionRef: SessionRef,
  message: SessionQueuedMessage,
): void {
  const key = sessionKey(sessionRef);
  const transcript = [...(transcriptCache.get(key) ?? [])];
  const existingIndex = transcript.findIndex(
    (item) => item.kind === "message" && item.id === message.id,
  );
  const nextMessage = {
    kind: "message" as const,
    id: message.id,
    role: "user" as const,
    text: message.text,
    createdAt: message.createdAt,
    ...(message.attachments?.length
      ? {
          attachments: message.attachments.map((attachment) => ({ ...attachment })),
        }
      : {}),
  };

  if (existingIndex >= 0) {
    transcript[existingIndex] = nextMessage;
  } else {
    transcript.push(nextMessage);
  }
  transcriptCache.set(key, transcript);
}

export function appendAssistantDelta(
  transcriptCache: Map<string, readonly TranscriptMessage[]>,
  activeAssistantMessageBySession: Map<string, string>,
  sessionRef: SessionRef,
  text: string,
): void {
  const key = sessionKey(sessionRef);
  const transcript = [...(transcriptCache.get(key) ?? [])];
  const activeId = activeAssistantMessageBySession.get(key);

  if (activeId) {
    const index = transcript.findIndex((message) => message.id === activeId);
    const current = index >= 0 ? transcript[index] : undefined;
    if (current?.kind === "message") {
      transcript[index] = {
        ...current,
        text: `${current.text}${text}`,
      };
    } else {
      const message = makeTranscriptMessage("assistant", text);
      transcript.push(message);
      activeAssistantMessageBySession.set(key, message.id);
    }
  } else {
    const message = makeTranscriptMessage("assistant", text);
    transcript.push(message);
    activeAssistantMessageBySession.set(key, message.id);
  }

  transcriptCache.set(key, transcript);
}

export function clearActiveAssistantMessage(
  activeAssistantMessageBySession: Map<string, string>,
  sessionRef: SessionRef,
): void {
  activeAssistantMessageBySession.delete(sessionKey(sessionRef));
}

/**
 * Appends streamed reasoning to the session's live thinking row, opening the row on the first
 * delta of a message whose provider emitted no start event it could observe.
 */
export function appendThinkingDelta(
  transcriptCache: Map<string, readonly TranscriptMessage[]>,
  activeThinkingBySession: Map<string, string>,
  sessionRef: SessionRef,
  text: string,
  timestamp: string,
): void {
  const key = sessionKey(sessionRef);
  const transcript = [...(transcriptCache.get(key) ?? [])];
  let activeId = activeThinkingBySession.get(key);

  if (!activeId) {
    const item = makeThinkingItem(timestamp);
    transcript.push(item);
    activeId = item.id;
    activeThinkingBySession.set(key, activeId);
  }

  const index = transcript.findIndex((item) => item.id === activeId);
  const current = index >= 0 ? transcript[index] : undefined;
  if (current?.kind === "thinking") {
    transcript[index] = { ...current, parts: appendThinkingText(current.parts, text) };
  }

  transcriptCache.set(key, transcript);
}

/** Streamed reasoning extends the last readable part, never a redacted one. */
function appendThinkingText(
  parts: readonly SessionTranscriptThinkingPart[],
  text: string,
): readonly SessionTranscriptThinkingPart[] {
  const last = parts[parts.length - 1];
  if (last?.kind === "text") {
    return [...parts.slice(0, -1), { kind: "text", text: `${last.text}${text}` }];
  }
  return [...parts, { kind: "text", text }];
}

/**
 * The next block of the same message continues the same reasoning: pi's own renderer joins
 * consecutive blocks with a blank line, and so does the saved message this row replaces.
 */
function endThinkingBlock(
  parts: readonly SessionTranscriptThinkingPart[],
): readonly SessionTranscriptThinkingPart[] {
  const last = parts[parts.length - 1];
  if (last?.kind !== "text") return parts;
  return [...parts.slice(0, -1), { kind: "text", text: `${last.text}\n\n` }];
}

/** A redacted block is a gap in the reasoning, and adjacent gaps read as one. */
function appendRedactedPart(
  parts: readonly SessionTranscriptThinkingPart[],
): readonly SessionTranscriptThinkingPart[] {
  return parts[parts.length - 1]?.kind === "redacted" ? parts : [...parts, { kind: "redacted" }];
}

export function clearActiveThinking(
  activeThinkingBySession: Map<string, string>,
  sessionRef: SessionRef,
): void {
  activeThinkingBySession.delete(sessionKey(sessionRef));
}

export function applyTimelineEvent(
  transcriptCache: Map<string, readonly TranscriptMessage[]>,
  event: SessionDriverEvent,
  state: TimelineRuntimeState,
): void {
  if (event.type === "assistantDelta") {
    return;
  }
  if (event.type === "thinkingDelta") {
    appendThinkingDelta(
      transcriptCache,
      state.activeThinkingBySession,
      event.sessionRef,
      event.text,
      event.timestamp,
    );
    return;
  }

  const key = sessionKey(event.sessionRef);
  const previous = transcriptCache.get(key);
  const transcript = [...(previous ?? [])];
  const currentMetrics = state.runMetricsBySession.get(key);

  switch (event.type) {
    case "thinkingStarted": {
      // Reasoning opens a fresh answer, so the previous reply's row stops growing here.
      clearActiveAssistantMessage(state.activeAssistantMessageBySession, event.sessionRef);
      const activeThinkingId = state.activeThinkingBySession.get(key);
      const thinkingIndex = activeThinkingId
        ? transcript.findIndex((item) => item.id === activeThinkingId)
        : -1;
      const openThinking = thinkingIndex >= 0 ? transcript[thinkingIndex] : undefined;
      if (openThinking?.kind === "thinking") {
        // A second block of the same message extends the row it already opened.
        transcript[thinkingIndex] = {
          ...openThinking,
          streaming: true,
          parts: event.redacted
            ? appendRedactedPart(openThinking.parts)
            : endThinkingBlock(openThinking.parts),
        };
        break;
      }
      const thinkingItem = makeThinkingItem(event.timestamp);
      transcript.push(
        event.redacted
          ? { ...thinkingItem, parts: appendRedactedPart(thinkingItem.parts) }
          : thinkingItem,
      );
      state.activeThinkingBySession.set(key, thinkingItem.id);
      break;
    }
    case "thinkingEnded": {
      const activeThinkingId = state.activeThinkingBySession.get(key);
      const thinkingIndex = activeThinkingId
        ? transcript.findIndex((item) => item.id === activeThinkingId)
        : -1;
      const openThinking = thinkingIndex >= 0 ? transcript[thinkingIndex] : undefined;
      if (openThinking?.kind !== "thinking") break;
      transcript[thinkingIndex] = {
        ...openThinking,
        durationMs: (openThinking.durationMs ?? 0) + event.durationMs,
        streaming: false,
      };
      break;
    }
    case "assistantMessageEnded": {
      // Reasoning cannot follow the message it belongs to, so its row is complete.
      clearActiveThinking(state.activeThinkingBySession, event.sessionRef);
      const activeId = state.activeAssistantMessageBySession.get(key);
      if (activeId) state.pendingAssistantMessageBySession.set(key, activeId);
      else state.pendingAssistantMessageBySession.delete(key);
      clearActiveAssistantMessage(state.activeAssistantMessageBySession, event.sessionRef);
      return;
    }
    case "assistantMessagePersisted": {
      const endedId = state.pendingAssistantMessageBySession.get(key);
      state.pendingAssistantMessageBySession.delete(key);
      const index = transcript.findIndex((item) => item.id === endedId);
      const ended = transcript[index];
      if (ended?.kind !== "message" || ended.role !== "assistant") return;
      transcript[index] = { ...ended, sourceMessageId: event.sourceMessageId };
      break;
    }
    case "sessionOpened":
      state.pendingAssistantMessageBySession.delete(key);
      transcript.push(
        makeActivityItem("Resumed session", { metadata: relativeDetail(event.timestamp) }),
      );
      break;
    case "sessionUpdated":
      // A Stop publishes only idle, so a new run id (not a missing start) begins a new run.
      if (
        event.snapshot.status === "running" &&
        event.snapshot.runningRunId &&
        (!state.runningSinceBySession.has(key) ||
          (currentMetrics?.runId !== undefined &&
            currentMetrics.runId !== event.snapshot.runningRunId))
      ) {
        state.runningSinceBySession.set(key, event.timestamp);
        state.runMetricsBySession.set(key, {
          startedAt: event.timestamp,
          runId: event.snapshot.runningRunId,
          toolCount: 0,
          searchCount: 0,
          fileCount: 0,
        });
      }
      break;
    case "queuedMessageStarted":
      state.pendingAssistantMessageBySession.delete(key);
      clearActiveAssistantMessage(state.activeAssistantMessageBySession, event.sessionRef);
      clearActiveThinking(state.activeThinkingBySession, event.sessionRef);
      appendQueuedUserMessage(transcriptCache, event.sessionRef, event.message);
      return;
    case "toolStarted": {
      clearActiveAssistantMessage(state.activeAssistantMessageBySession, event.sessionRef);
      const metrics = currentMetrics ?? {
        startedAt: event.timestamp,
        toolCount: 0,
        searchCount: 0,
        fileCount: 0,
      };
      metrics.toolCount += 1;
      const extensionLabel = state.extensionToolLabels(event.sessionRef).get(event.toolName);
      // Extension and thread tools count as tools: their names say nothing about files or searches.
      const nameHeuristics =
        extensionLabel === undefined && !orchestrationToolNames.has(event.toolName);
      if (nameHeuristics && looksLikeSearch(event.toolName, event.input)) {
        metrics.searchCount += 1;
      }
      if (nameHeuristics && looksLikeFileExplore(event.toolName, event.input)) {
        metrics.fileCount += 1;
      }
      state.runMetricsBySession.set(key, metrics);
      upsertToolRow(transcript, event.callId, {
        toolName: event.toolName,
        status: "running",
        label:
          extensionLabel === undefined
            ? toolLabel(event.toolName, event.input)
            : extensionToolRowLabel(extensionLabel, event.input),
        input: event.input,
        mcpServerName: state.mcpServerName?.(event.sessionRef, event.toolName),
      });
      break;
    }
    case "toolUpdated":
      upsertToolRow(transcript, event.callId, {
        status: "running",
        ...(event.text !== undefined ? { streamingText: toolStreamingTail(event.text) } : {}),
        ...(event.progress !== undefined ? { detail: progressLabel(event.progress) } : {}),
      });
      break;
    case "toolFinished":
      upsertToolRow(transcript, event.callId, {
        status: event.success ? "success" : "error",
        detail: detailFromOutput(event.output),
        output: event.output,
        ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
        clearStreamingText: true,
      });
      break;
    case "runCompleted": {
      const metrics = currentMetrics;
      settleThinkingRow(transcript, key, state);
      clearRunState(key, event.sessionRef, state);
      if (metrics) {
        const label = summaryLabel(metrics);
        if (label) {
          transcript.push(makeSummaryItem(label, { presentation: "inline" }));
        }
        // No "Worked for" row here: the renderer derives one per turn from
        // timestamps and places it above the turn's final reply.
      } else {
        transcript.push(
          makeSummaryItem("Completed", {
            presentation: "divider",
            metadata: relativeDetail(event.timestamp),
          }),
        );
      }
      break;
    }
    case "runFailed": {
      const metrics = currentMetrics;
      const latestToolError = metrics
        ? latestErrorToolDetail(transcript, metrics.startedAt)
        : undefined;
      const failureLabel = clearerRunFailureLabel(event.error.message, latestToolError);
      const failureDetail = event.error.code;
      settleThinkingRow(transcript, key, state);
      clearRunState(key, event.sessionRef, state);
      transcript.push(
        makeActivityItem(failureLabel, {
          tone: "error",
          metadata: metrics ? workedForLabel(metrics.startedAt, event.timestamp) : undefined,
          detail: failureDetail,
        }),
      );
      break;
    }
    case "sessionClosed":
      // A Stop can land while the model is still thinking: the row keeps the text it has.
      settleThinkingRow(transcript, key, state);
      clearRunState(key, event.sessionRef, state);
      transcript.push(makeActivityItem("Stopped", { metadata: relativeDetail(event.timestamp) }));
      break;
    case "transcriptItemAppended": {
      // A pin shows above the composer, so it never ends or moves a streaming reply.
      if (event.item.kind === "pin") {
        upsertPin(transcript, event.item);
        break;
      }
      // Same id as the persisted entry, so a transcript reload replaces rather than duplicates it.
      // A keyed card (or a pin's error row) that is already shown updates where it is, as the
      // session file projects it.
      const existingIndex = transcript.findIndex((item) => item.id === event.item.id);
      if (existingIndex >= 0) {
        if (!isCardEntryItem(event.item)) return;
        transcript[existingIndex] = event.item;
        break;
      }
      // pi saves a streaming reply only when it ends, so a card (or its error row) appended
      // mid-reply comes before that reply in the session file. Place it there now so a reload never moves it.
      const streamingId = state.activeAssistantMessageBySession.get(key);
      const streamingIndex =
        isCardEntryItem(event.item) && streamingId
          ? transcript.findIndex((item) => item.id === streamingId)
          : -1;
      if (streamingIndex >= 0) {
        transcript.splice(streamingIndex, 0, event.item);
        break;
      }
      // Otherwise it lands between assistant messages like a tool row: the reply above keeps
      // its row and later text starts a new one below.
      clearActiveAssistantMessage(state.activeAssistantMessageBySession, event.sessionRef);
      transcript.push(event.item);
      break;
    }
    case "hostUiRequest":
      // Notices show as toasts; only errors also stay in the transcript.
      if (event.request.kind === "notify" && event.request.level === "error") {
        transcript.push(
          makeActivityItem(event.request.message, {
            tone: "error",
            metadata: relativeDetail(event.timestamp),
          }),
        );
      }
      break;
    default:
      break;
  }

  // Keep the same array when nothing changed: the window skips publishing an unchanged
  // transcript by identity, and frequent events (title updates, running ticks) change nothing.
  if (previous ? sameItems(previous, transcript) : transcript.length === 0) return;
  transcriptCache.set(key, transcript);
}

function sameItems(a: readonly TranscriptMessage[], b: readonly TranscriptMessage[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/** Replaces a pin's earlier write, as the projection does; a pin written after removal is new. */
function upsertPin(transcript: TranscriptMessage[], pin: SessionTranscriptPin): void {
  const index = transcript.findIndex((item) => item.id === pin.id);
  const existing = transcript[index];
  if (existing?.kind === "pin" && (existing.card || !pin.card)) {
    transcript[index] = pin;
    return;
  }
  if (index >= 0) transcript.splice(index, 1);
  transcript.push(pin);
}

function upsertToolRow(
  transcript: TranscriptMessage[],
  callId: string,
  patch: {
    readonly toolName?: string;
    readonly status?: "running" | "success" | "error";
    readonly label?: string;
    readonly detail?: string;
    readonly input?: unknown;
    readonly output?: unknown;
    readonly durationMs?: number;
    /** The newest tail of a running call's output. */
    readonly streamingText?: string;
    /** The result has arrived, so its `output` replaces any streamed tail. */
    readonly clearStreamingText?: boolean;
    /** The configured MCP server name, once the caller resolved it. */
    readonly mcpServerName?: string;
  },
) {
  const index = transcript.findIndex((item) => item.kind === "tool" && item.callId === callId);
  const existing = index >= 0 ? transcript[index] : undefined;
  const existingTool = existing?.kind === "tool" ? existing : undefined;
  const next = makeToolItem(
    callId,
    patch.toolName ?? existingTool?.toolName ?? "tool",
    patch.status ?? existingTool?.status ?? "running",
    patch.label ?? existingTool?.label ?? "Working",
    {
      detail: patch.detail ?? existingTool?.detail,
      metadata: existingTool?.metadata,
      input: patch.input ?? existingTool?.input,
      output: patch.output ?? existingTool?.output,
      durationMs: patch.durationMs ?? existingTool?.durationMs,
      streamingText: patch.clearStreamingText
        ? undefined
        : (patch.streamingText ?? existingTool?.streamingText),
      mcpServerName: patch.mcpServerName ?? existingTool?.mcpServerName,
    },
  );

  if (index >= 0) {
    transcript[index] = {
      ...next,
      createdAt: existing?.createdAt ?? next.createdAt,
    };
    return;
  }

  transcript.push(next);
}

/**
 * A run that ends while its thinking row is still open leaves the text it has; the row stops
 * ticking, so a Stop or an interrupted stream cannot leave a live header behind.
 */
function settleThinkingRow(
  transcript: TranscriptMessage[],
  key: string,
  state: TimelineRuntimeState,
): void {
  const activeId = state.activeThinkingBySession.get(key);
  if (!activeId) return;
  const index = transcript.findIndex((item) => item.id === activeId);
  const current = index >= 0 ? transcript[index] : undefined;
  if (current?.kind === "thinking" && current.streaming) {
    transcript[index] = { ...current, streaming: false };
  }
}

function clearRunState(key: string, sessionRef: SessionRef, state: TimelineRuntimeState): void {
  clearActiveAssistantMessage(state.activeAssistantMessageBySession, sessionRef);
  clearActiveThinking(state.activeThinkingBySession, sessionRef);
  state.pendingAssistantMessageBySession.delete(key);
  state.runningSinceBySession.delete(key);
  state.runMetricsBySession.delete(key);
}

function toolLabel(toolName: string, input: unknown): string {
  const detail = toolInputSummary(input);
  if (toolName === createChildThreadToolName) {
    return detail ? `Started child thread: ${detail}` : "Started child thread";
  }
  if (toolName === listThreadsToolName) {
    return "Listed threads";
  }
  if (toolName === readThreadToolName) {
    return detail ? `Read thread: ${detail}` : "Read thread";
  }
  if (toolName === sendMessageToThreadToolName) {
    return detail ? `Sent message to thread: ${detail}` : "Sent message to thread";
  }
  if (toolName === archiveChildThreadsToolName) {
    return "Archived child threads";
  }
  if (looksLikeSearch(toolName, input)) {
    return detail ? `Searched ${detail}` : `Searched with ${toolName}`;
  }
  if (looksLikeFileExplore(toolName, input)) {
    if (toolName.toLowerCase() === "read") {
      return detail ? `Read ${detail}` : "Read a file";
    }
    return detail ? `Explored ${detail}` : `Explored files with ${toolName}`;
  }
  return detail ? `Ran ${toolName}: ${detail}` : `Ran ${toolName}`;
}

/**
 * How much of a running call's output the transcript keeps. Shell tools republish their whole
 * accumulated output on every tick, so keeping only the tail bounds the state and the IPC
 * payload; the finished result replaces it with Pi's truncated text anyway.
 */
export const STREAMING_TOOL_TEXT_MAX_CHARS = 8_000;

/** The end of `text`, marked as truncated, for a running call's row. */
export function toolStreamingTail(text: string): string {
  if (text.length <= STREAMING_TOOL_TEXT_MAX_CHARS) {
    return text;
  }
  return `…\n${text.slice(-STREAMING_TOOL_TEXT_MAX_CHARS)}`;
}

function progressLabel(progress: number | undefined): string | undefined {
  if (progress === undefined) {
    return undefined;
  }
  if (progress <= 1) {
    return `${Math.round(progress * 100)}%`;
  }
  return String(progress);
}

function detailFromOutput(output: unknown): string | undefined {
  if (isRecord(output)) {
    const directError =
      stringProperty(output, "error") ??
      stringProperty(output, "message") ??
      stringProperty(output, "stderr");
    if (directError) {
      return summarizeToolDetail(directError);
    }
  }
  if (isRecord(output) && Array.isArray(output.content)) {
    const text = output.content
      .map((part) =>
        isRecord(part) && part.type === "text" && typeof part.text === "string" ? part.text : "",
      )
      .join("\n")
      .trim();
    if (text) {
      return summarizeToolDetail(text);
    }
    // The row shows a tool's images itself, so the detail names them rather than dump their data.
    const images = output.content.flatMap((part) =>
      isRecord(part) && part.type === "image"
        ? [`[${stringProperty(part, "mimeType") ?? "image"} image]`]
        : [],
    );
    if (images.length > 0) {
      return summarizeToolDetail(images.join(" "));
    }
  }
  if (typeof output === "string") {
    return summarizeToolDetail(output);
  }
  if (output === undefined || output === null) {
    return undefined;
  }
  return truncate(JSON.stringify(output));
}

function looksLikeSearch(toolName: string, input: unknown): boolean {
  if (toolName.toLowerCase().includes("search")) {
    return true;
  }
  return typeof input === "string" && /https?:\/\/|site:|query|search/i.test(input);
}

function looksLikeFileExplore(toolName: string, input: unknown): boolean {
  if (/(read|glob|ls|list|open)/i.test(toolName)) {
    return true;
  }
  return typeof input === "string" && /\/|\.md|\.ts|file/i.test(input);
}

function summaryLabel(metrics: RunMetrics): string | undefined {
  const parts: string[] = [];
  if (metrics.fileCount > 0) {
    parts.push(`Explored ${metrics.fileCount} file${metrics.fileCount === 1 ? "" : "s"}`);
  }
  if (metrics.searchCount > 0) {
    parts.push(`${metrics.searchCount} search${metrics.searchCount === 1 ? "" : "es"}`);
  }
  if (parts.length === 0 && metrics.toolCount > 0) {
    parts.push(`Used ${metrics.toolCount} tool${metrics.toolCount === 1 ? "" : "s"}`);
  }
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function workedForLabel(startedAt: string, endedAt: string): string {
  return `Worked for ${formatElapsedDuration(startedAt, endedAt)}`;
}

function relativeDetail(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function summarizeToolDetail(value: string): string {
  return truncate(value);
}

function latestErrorToolDetail(
  transcript: readonly TranscriptMessage[],
  runStartedAt: string,
): string | undefined {
  const runStartedAtMs = Date.parse(runStartedAt);
  for (let index = transcript.length - 1; index >= 0; index -= 1) {
    const item = transcript[index];
    if (!item) {
      continue;
    }
    if (Number.isFinite(runStartedAtMs) && Date.parse(item.createdAt) < runStartedAtMs) {
      break;
    }
    if (item.kind === "tool" && item.status === "error" && item.detail) {
      return item.detail;
    }
  }
  return undefined;
}

function clearerRunFailureLabel(message: string, latestToolError: string | undefined): string {
  if (!latestToolError) {
    return message;
  }
  const normalized = message.trim().toLowerCase();
  if (
    normalized === "terminated" ||
    normalized === "failed" ||
    normalized === "error" ||
    normalized === "run failed"
  ) {
    return latestToolError;
  }
  return message;
}

function stringProperty(
  record: Readonly<Record<string, unknown>>,
  key: string,
): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
