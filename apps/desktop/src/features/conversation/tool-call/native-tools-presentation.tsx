import { truncate } from "../../../../contracts/tool-labels";
import { ArchiveIcon, ChatIcon, ClockIcon, ForkIcon } from "../../../ui/icons";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { sectionsWithContent, toolStatusMeta } from "./describe";
import type { ResolvedToolRow, ToolCallContext, ToolRowThread } from "./types";

/** Pi-gui's own tool names. The literals match the Electron runtimes that register them. */
const CREATE_CHILD_THREAD = "create_child_thread";
const LIST_THREADS = "list_threads";
const READ_THREAD = "read_thread";
const SEND_MESSAGE_TO_THREAD = "send_message_to_thread";
const ARCHIVE_CHILD_THREADS = "archive_child_threads";
const CREATE_SCHEDULED_TASK = "create_scheduled_task";
const LIST_SCHEDULED_TASKS = "list_scheduled_tasks";
const UPDATE_SCHEDULED_TASK = "update_scheduled_task";

const ORCHESTRATION_TOOLS = new Set([
  CREATE_CHILD_THREAD,
  LIST_THREADS,
  READ_THREAD,
  SEND_MESSAGE_TO_THREAD,
  ARCHIVE_CHILD_THREADS,
]);
const SCHEDULED_TOOLS = new Set([
  CREATE_SCHEDULED_TASK,
  LIST_SCHEDULED_TASKS,
  UPDATE_SCHEDULED_TASK,
]);
const NATIVE_TOOLS = new Set([...ORCHESTRATION_TOOLS, ...SCHEDULED_TOOLS]);

interface FieldRow {
  readonly label: string;
  readonly value: string;
  readonly tone?: "error";
}

interface ViewSection {
  readonly title: string;
  readonly rows?: readonly FieldRow[];
  readonly text?: string;
  readonly error?: boolean;
}

/** What a pi-gui tool's structured details say, kept plain so it can be tested without JSX. */
export interface NativeToolView {
  readonly summary: string;
  readonly sections: readonly ViewSection[];
}

/**
 * The five thread tools and three scheduled-task tools register their output as structured
 * `details`, so these rows can show titles, ids and per-thread status instead of the sentence
 * the model reads. Anything unrecognized falls back to the generic row, which keeps the text.
 */
export function resolveNativeToolRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item, extensionLabel } = context;
  if (extensionLabel !== undefined || !NATIVE_TOOLS.has(item.toolName)) {
    return undefined;
  }
  const view = nativeToolView(item.toolName, item.output);
  if (!view) {
    return undefined;
  }

  return {
    kind: ORCHESTRATION_TOOLS.has(item.toolName) ? "orchestration" : "scheduled",
    glyph: glyphFor(item.toolName),
    summary: view.summary,
    meta: toolStatusMeta(item.status, item.durationMs),
    thread: openableThread(item.toolName, item.output),
    body: () => renderNativeToolBody(view),
  };
}

/**
 * The thread a call's details name. `create_child_thread` reports the child as
 * `childWorkspaceId`/`childSessionId`; reading a thread and messaging one report the target as
 * `workspaceId`/`sessionId`. A listing names a thread per row instead, so it has no single one.
 */
export function openableThread(toolName: string, output: unknown): ToolRowThread | undefined {
  if (
    toolName !== CREATE_CHILD_THREAD &&
    toolName !== READ_THREAD &&
    toolName !== SEND_MESSAGE_TO_THREAD
  ) {
    return undefined;
  }
  const details = recordFrom(output, "details");
  if (!details) {
    return undefined;
  }
  const child = toolName === CREATE_CHILD_THREAD;
  const workspaceId = stringValue(child ? details.childWorkspaceId : details.workspaceId);
  const sessionId = stringValue(child ? details.childSessionId : details.sessionId);
  return workspaceId && sessionId ? { workspaceId, sessionId } : undefined;
}

/** The plain view for one pi-gui tool call, or undefined when its details are not recognized. */
export function nativeToolView(toolName: string, output: unknown): NativeToolView | undefined {
  const details = recordFrom(output, "details");
  if (!details) {
    return undefined;
  }
  switch (toolName) {
    case CREATE_CHILD_THREAD:
      return createChildThreadView(details);
    case LIST_THREADS:
      return listThreadsView(details);
    case READ_THREAD:
      return readThreadView(details);
    case SEND_MESSAGE_TO_THREAD:
      return sendMessageToThreadView(details);
    case ARCHIVE_CHILD_THREADS:
      return archiveChildThreadsView(details);
    case CREATE_SCHEDULED_TASK:
      return createScheduledTaskView(details);
    case LIST_SCHEDULED_TASKS:
      return listScheduledTasksView(details);
    case UPDATE_SCHEDULED_TASK:
      return updateScheduledTaskView(details);
    default:
      return undefined;
  }
}

function createChildThreadView(details: Record<string, unknown>): NativeToolView | undefined {
  const prompt = stringValue(details.prompt);
  if (!prompt) {
    return undefined;
  }
  const title = stringValue(details.title);
  return {
    summary: `Started child thread${title ? `: ${truncate(title, 80)}` : ""}`,
    sections: [
      {
        title: "Thread",
        rows: compactRows([
          row("Title", title),
          row("Status", stringValue(details.deliveryStatus)),
          row("Session", stringValue(details.childSessionId)),
        ]),
      },
      { title: "Prompt", text: prompt },
      ...errorSection(details),
    ],
  };
}

function listThreadsView(details: Record<string, unknown>): NativeToolView | undefined {
  const threads = arrayOf(details.threads);
  if (!threads) {
    return undefined;
  }
  const count = threads.length;
  return {
    summary: `Listed ${count} ${count === 1 ? "thread" : "threads"}`,
    sections: [
      {
        title: "Threads",
        rows: compactRows(
          threads.map((thread) =>
            row(
              stringValue(thread.title) ?? stringValue(thread.threadId) ?? "Untitled",
              [stringValue(thread.project), stringValue(thread.status)].filter(Boolean).join(" · "),
            ),
          ),
        ),
      },
      {
        title: "Coverage",
        rows: compactRows([
          row(
            "Omitted",
            details.omittedThreadCount === undefined
              ? undefined
              : String(details.omittedThreadCount),
          ),
          row("Scope", stringValue(details.workspace)),
        ]),
      },
      ...errorSection(details),
    ],
  };
}

function readThreadView(details: Record<string, unknown>): NativeToolView | undefined {
  const threadId = stringValue(details.threadId);
  if (!threadId) {
    return undefined;
  }
  const title = stringValue(details.title);
  const messages = arrayOf(details.messages) ?? [];
  return {
    summary: `Read thread${title ? `: ${truncate(title, 80)}` : `: ${threadId}`}`,
    sections: [
      {
        title: "Thread",
        rows: compactRows([
          row("Title", title),
          row("Status", stringValue(details.status)),
          row("Goal", stringValue(details.goal)),
        ]),
      },
      {
        title: "Messages",
        rows: compactRows(
          messages.map((message) =>
            row(
              stringValue(message.role) ?? "message",
              truncate(stringValue(message.text) ?? "", 600),
            ),
          ),
        ),
      },
      ...errorSection(details),
    ],
  };
}

function sendMessageToThreadView(details: Record<string, unknown>): NativeToolView | undefined {
  const threadId = stringValue(details.threadId);
  const message = stringValue(details.message);
  if (!threadId || !message) {
    return undefined;
  }
  const title = stringValue(details.title);
  return {
    summary: `Sent message to thread${title ? `: ${truncate(title, 80)}` : `: ${threadId}`}`,
    sections: [
      {
        title: "Thread",
        rows: compactRows([
          row("Title", title),
          row("Project", stringValue(details.project)),
          row("Status", stringValue(details.status)),
          row(
            "Queued",
            details.queuedMessageCount === undefined
              ? undefined
              : String(details.queuedMessageCount),
          ),
        ]),
      },
      { title: "Message", text: message },
      ...errorSection(details),
    ],
  };
}

function archiveChildThreadsView(details: Record<string, unknown>): NativeToolView | undefined {
  const archived = stringArray(details.archived);
  const skipped = arrayOf(details.skipped);
  if (!archived || !skipped) {
    return undefined;
  }
  const count = archived.length;
  return {
    summary: `Archived ${count} child ${count === 1 ? "thread" : "threads"}${
      skipped.length > 0 ? ` · ${skipped.length} skipped` : ""
    }`,
    sections: [
      { title: "Archived", rows: archived.map((id) => row(id, "archived")) },
      {
        title: "Skipped",
        rows: skipped.map((entry) =>
          row(
            stringValue(entry.threadId) ?? "thread",
            stringValue(entry.reason) ?? "skipped",
            "error",
          ),
        ),
      },
      ...errorSection(details),
    ],
  };
}

function createScheduledTaskView(details: Record<string, unknown>): NativeToolView | undefined {
  const title = stringValue(details.title);
  const taskId = stringValue(details.taskId);
  if (!title && !taskId) {
    return undefined;
  }
  return {
    summary: `Scheduled ${truncate(title ?? taskId ?? "task", 80)}`,
    sections: [
      {
        title: "Task",
        rows: compactRows([row("Title", title), row("Task", taskId)]),
      },
      ...errorSection(details),
    ],
  };
}

function listScheduledTasksView(details: Record<string, unknown>): NativeToolView | undefined {
  const tasks = arrayOf(details.tasks);
  if (!tasks) {
    return undefined;
  }
  const count = tasks.length;
  return {
    summary: `Listed ${count} scheduled ${count === 1 ? "task" : "tasks"}`,
    sections: [
      {
        title: "Tasks",
        rows: compactRows(
          tasks.map((task) =>
            row(
              stringValue(task.title) ?? stringValue(task.id) ?? "Untitled",
              [stringValue(task.status), stringValue(task.target)].filter(Boolean).join(" · "),
            ),
          ),
        ),
      },
      ...errorSection(details),
    ],
  };
}

function updateScheduledTaskView(details: Record<string, unknown>): NativeToolView | undefined {
  const taskId = stringValue(details.taskId);
  if (!taskId) {
    return undefined;
  }
  return {
    summary: `Updated scheduled task ${truncate(taskId, 40)}`,
    sections: [
      {
        title: "Task",
        rows: compactRows([row("Task", taskId), row("Status", stringValue(details.status))]),
      },
      ...errorSection(details),
    ],
  };
}

function renderNativeToolBody(view: NativeToolView) {
  return (
    <>
      {sectionsWithContent(view.sections).map((section) => (
        <section className="timeline-tool__section" key={section.title}>
          <div className="timeline-tool__section-title">{section.title}</div>
          {section.rows && section.rows.length > 0 ? (
            <VerticalScrollFade as="dl" className="timeline-tool__args timeline-tool__scroll">
              {section.rows.map((entry, index) => (
                <div className="timeline-tool__arg" key={`${entry.label}:${index}`}>
                  <dt
                    className={`timeline-tool__arg-name${entry.tone ? " timeline-tool__arg-name--error" : ""}`}
                  >
                    {entry.label}
                  </dt>
                  <dd className="timeline-tool__arg-value">{entry.value}</dd>
                </div>
              ))}
            </VerticalScrollFade>
          ) : null}
          {section.text !== undefined ? (
            <VerticalScrollFade
              as="pre"
              className="timeline-tool__pre timeline-tool__scroll"
              data-tone={section.error ? "error" : undefined}
            >
              {section.text}
            </VerticalScrollFade>
          ) : null}
        </section>
      ))}
    </>
  );
}

function glyphFor(toolName: string) {
  switch (toolName) {
    case CREATE_CHILD_THREAD:
      return <ForkIcon />;
    case ARCHIVE_CHILD_THREADS:
      return <ArchiveIcon />;
    case CREATE_SCHEDULED_TASK:
    case LIST_SCHEDULED_TASKS:
    case UPDATE_SCHEDULED_TASK:
      return <ClockIcon />;
    default:
      return <ChatIcon />;
  }
}

function errorSection(details: Record<string, unknown>): ViewSection[] {
  const error = stringValue(details.error);
  return error ? [{ title: "Error", text: error, error: true }] : [];
}

function recordFrom(value: unknown, key: string): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const nested = (value as Record<string, unknown>)[key];
  if (typeof nested !== "object" || nested === null || Array.isArray(nested)) {
    return undefined;
  }
  return nested as Record<string, unknown>;
}

function arrayOf(value: unknown): readonly Record<string, unknown>[] | undefined {
  return Array.isArray(value)
    ? value.flatMap((entry) =>
        typeof entry === "object" && entry !== null && !Array.isArray(entry)
          ? [entry as Record<string, unknown>]
          : [],
      )
    : undefined;
}

function stringArray(value: unknown): readonly string[] | undefined {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string")
    ? (value as string[])
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function row(label: string, value: string | undefined, tone?: "error"): FieldRow {
  return { label, value: value ?? "", ...(tone ? { tone } : {}) };
}

/** Drops rows whose value is empty, the way the other rows omit absent fields. */
function compactRows(rows: readonly FieldRow[]): readonly FieldRow[] {
  return rows.filter((entry) => entry.value !== "");
}
