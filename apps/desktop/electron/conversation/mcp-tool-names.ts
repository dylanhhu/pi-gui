/**
 * The namespace Pi builds for a server's tools (`mcp__<server>` with `-` written as `_`). This
 * mirrors pi-mcp's `mcpNamespace`; the desktop's Node tests cannot load the Pi runtime, and the
 * rule is one character replacement. `packages/pi-sdk-driver/src/mcp-config.ts` keeps the
 * driver's copy for reading and editing `mcp.json`.
 */
export function mcpToolNamespace(serverName: string): string {
  return `mcp__${serverName.replaceAll("-", "_")}`;
}

/**
 * Configured MCP server names, keyed by the tool namespace Pi builds from each. Pi sanitizes
 * `-` to `_` in a tool name, so the configuration is the only place the real name exists.
 * Names that share a namespace are skipped by Pi after the first, which is why this keeps the
 * first one it sees.
 */
export function mcpServerNames(
  servers: readonly { readonly name: string }[],
): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const server of servers) {
    const namespace = mcpToolNamespace(server.name);
    if (!names.has(namespace)) {
      names.set(namespace, server.name);
    }
  }
  return names;
}

/**
 * The configured server behind an `mcp__<server>__<tool>` call. A server an extension
 * registered has no entry, so the row falls back to the namespace it can see.
 */
export function mcpServerNameForTool(
  names: ReadonlyMap<string, string>,
  toolName: string,
): string | undefined {
  if (!toolName.startsWith("mcp__")) {
    return undefined;
  }
  for (const [namespace, name] of names) {
    if (toolName.startsWith(`${namespace}__`)) {
      return name;
    }
  }
  return undefined;
}
