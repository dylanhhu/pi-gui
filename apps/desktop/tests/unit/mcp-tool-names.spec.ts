import { expect, test } from "@playwright/test";
import { mcpServerNameForTool, mcpServerNames } from "../../electron/conversation/mcp-tool-names";

test("maps configured MCP server names to the namespaces Pi puts in tool names", () => {
  const names = mcpServerNames([
    { name: "linear" },
    { name: "my-server" },
    // These share a namespace; Pi skips the second server it reads.
    { name: "a_b" },
    { name: "a-b" },
  ]);
  expect([...names.entries()]).toEqual([
    ["mcp__linear", "linear"],
    ["mcp__my_server", "my-server"],
    ["mcp__a_b", "a_b"],
  ]);

  expect(mcpServerNameForTool(names, "mcp__linear__create_comment")).toBe("linear");
  expect(mcpServerNameForTool(names, "mcp__my_server__get_issue")).toBe("my-server");
  expect(mcpServerNameForTool(names, "mcp__unknowable__tool")).toBeUndefined();
  expect(mcpServerNameForTool(names, "list_mcp_resources")).toBeUndefined();
  expect(mcpServerNameForTool(names, "read")).toBeUndefined();
});
