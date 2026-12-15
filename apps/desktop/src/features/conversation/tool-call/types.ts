import type { ReactNode } from "react";
import type { TimelineToolCall } from "../../../../contracts/timeline-types";

/** The presentation a tool row resolved to. A new kind is a new module plus a registry entry. */
export type ToolKind =
  | "shell"
  | "read"
  | "search"
  | "file-change"
  | "mcp"
  | "codemode"
  | "orchestration"
  | "scheduled"
  | "extension"
  | "generic";

export interface ToolCallContext {
  readonly item: TimelineToolCall;
  /** The label the tool's own extension registered, when it has one. */
  readonly extensionLabel?: string;
}

/** A thread a row's result names, in the form the window selects a thread by. */
export interface ToolRowThread {
  readonly workspaceId: string;
  readonly sessionId: string;
}

/**
 * Everything one tool row draws, resolved once from the call. `body` is a thunk so a
 * collapsed row never serializes a large result. The shell owns the chrome every kind
 * shares: glyph, chevron, status pip, images, error detail, and the expansion container.
 */
export interface ResolvedToolRow {
  readonly kind: ToolKind;
  readonly glyph: ReactNode;
  /** The one collapsed line, kept to a single line by its container. */
  readonly summary: ReactNode;
  /** Full text of the summary for a tooltip, when the visible line is shortened. */
  readonly title?: string;
  readonly meta: ReactNode;
  /** The expanded body; absent when the row has nothing to show. */
  readonly body?: () => ReactNode;
  /** Path the "View in changes" button opens. */
  readonly filePath?: string;
  /** Set when the result names a thread, which the row can open. */
  readonly thread?: ToolRowThread;
}
