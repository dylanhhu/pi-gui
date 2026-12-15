import { resolveCodemodeRow } from "./codemode-presentation";
import { resolveExtensionRow } from "./extension-row-presentation";
import { resolveFileChangeRow } from "./file-change-presentation";
import { resolveGenericRow } from "./generic-presentation";
import { resolveMcpRow } from "./mcp-presentation";
import { resolveNativeToolRow } from "./native-tools-presentation";
import { resolveReadRow } from "./read-presentation";
import { resolveSearchRow } from "./search-presentation";
import { resolveShellRow } from "./shell-presentation";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/** Ordered: the first app presentation that claims the call draws it. */
const APP_RESOLVERS = [
  resolveReadRow,
  resolveFileChangeRow,
  resolveShellRow,
  resolveSearchRow,
  resolveMcpRow,
  resolveCodemodeRow,
  resolveNativeToolRow,
] as const;

/**
 * The row for one tool call. App presentations own their tools, an extension's validated
 * payload draws tools they do not describe, and everything else falls back to the generic
 * row, so a new tool is presentable before it gets a presentation of its own.
 */
export function resolveToolRow(context: ToolCallContext): ResolvedToolRow {
  for (const resolve of APP_RESOLVERS) {
    const row = resolve(context);
    if (row !== undefined) {
      return row;
    }
  }
  return resolveExtensionRow(context) ?? resolveGenericRow(context);
}
