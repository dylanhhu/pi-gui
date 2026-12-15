import { truncate } from "../../../../contracts/tool-labels";
import { CopyIcon } from "../../../ui/icons";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { stringifyToolValue } from "../tool-output-images";
import { copyToolText } from "./clipboard";
import { toolOutputText, toolStatusMeta } from "./describe";
import { toolGlyph } from "./glyphs";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/** Pi's MCP resource tools, which reach every server instead of one. */
const MCP_RESOURCE_TOOLS = new Set([
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
]);

const RESOURCE_LABELS: Readonly<Record<string, string>> = {
  list_mcp_resources: "List resources",
  list_mcp_resource_templates: "List resource templates",
  read_mcp_resource: "Read resource",
};

export function isMcpToolName(toolName: string): boolean {
  return toolName.startsWith("mcp__") || MCP_RESOURCE_TOOLS.has(toolName);
}

/**
 * `mcp__<server>__<tool>` as its two halves. A server or tool name may itself contain `__`
 * (`a__b` is a legal server name), so the split is a best guess; the raw name stays in the
 * body so a wrong guess costs nothing. Names too long for a provider are shortened with a
 * hash suffix, which the split leaves on the tool half.
 */
export function parseMcpToolName(
  toolName: string,
): { readonly server?: string; readonly tool: string } | undefined {
  if (!toolName.startsWith("mcp__") || MCP_RESOURCE_TOOLS.has(toolName)) {
    return undefined;
  }
  const rest = toolName.slice("mcp__".length);
  const boundary = rest.indexOf("__");
  if (boundary <= 0) {
    return { tool: rest };
  }
  return { server: rest.slice(0, boundary), tool: rest.slice(boundary + 2) || rest };
}

/** The first string argument, which is usually the one a reader recognizes the call by. */
export function firstScalarArgument(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  for (const value of Object.values(input)) {
    if (typeof value === "string" && value.trim()) {
      return truncate(value, 80);
    }
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
  }
  return undefined;
}

/**
 * A tool an MCP server registered. The row names the configured server and the tool, the body
 * lists the arguments and the result, and the raw name stays visible because splitting it is a
 * guess. Resources use the same shape without a server.
 */
export function resolveMcpRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item, extensionLabel } = context;
  if (extensionLabel !== undefined || !isMcpToolName(item.toolName)) {
    return undefined;
  }
  const parsed = parseMcpToolName(item.toolName);
  const resourceLabel = RESOURCE_LABELS[item.toolName];
  const server = parsed?.server ? (item.mcpServerName ?? parsed.server) : undefined;
  const tool = resourceLabel ?? parsed?.tool ?? item.toolName;
  const argumentHint = firstScalarArgument(item.input);
  const hasBody = hasArguments(item.input) || toolOutputText(item.output) !== undefined;

  return {
    kind: "mcp",
    glyph: toolGlyph(item.toolName),
    summary: (
      <>
        {server ? (
          <>
            <span className="timeline-tool__mcp-server">{server}</span>
            {" · "}
          </>
        ) : null}
        <code className="timeline-tool__command">{tool}</code>
        {argumentHint ? (
          <>
            {" "}
            <span className="timeline-tool__mcp-arg">{argumentHint}</span>
          </>
        ) : null}
      </>
    ),
    title: [server, item.toolName].filter(Boolean).join(" · "),
    meta: toolStatusMeta(item.status, item.durationMs),
    body: hasBody ? () => renderMcpBody(item) : undefined,
  };
}

function hasArguments(input: unknown): boolean {
  return typeof input === "object" && input !== null && Object.keys(input).length > 0;
}

function renderMcpBody(item: ToolCallContext["item"]) {
  const resultText = toolOutputText(item.output);
  const copyText = [stringifyToolValue(item.input), resultText].filter(Boolean).join("\n\n");

  return (
    <>
      <div className="timeline-tool__body-actions">
        <button
          className="icon-button timeline-tool__copy"
          type="button"
          onClick={() => copyToolText(copyText)}
          aria-label="Copy"
        >
          <CopyIcon />
        </button>
      </div>
      {hasArguments(item.input) ? (
        <section className="timeline-tool__section">
          <div className="timeline-tool__section-title">Arguments</div>
          <VerticalScrollFade
            as="dl"
            className="timeline-tool__args timeline-tool__scroll timeline-tool__scroll--input"
          >
            {Object.entries(item.input as Record<string, unknown>).map(([name, value]) => (
              <div className="timeline-tool__arg" key={name}>
                <dt className="timeline-tool__arg-name">{name}</dt>
                <dd className="timeline-tool__arg-value">
                  {isScalar(value) ? String(value) : stringifyToolValue(value)}
                </dd>
              </div>
            ))}
          </VerticalScrollFade>
        </section>
      ) : null}
      {resultText !== undefined ? (
        <section className="timeline-tool__section">
          <div className="timeline-tool__section-title">Result</div>
          <VerticalScrollFade as="pre" className="timeline-tool__pre timeline-tool__scroll">
            {resultText}
          </VerticalScrollFade>
        </section>
      ) : null}
      <div className="timeline-tool__footer">{item.toolName}</div>
    </>
  );
}

function isScalar(value: unknown): boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
