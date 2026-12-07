import { mkdtemp, readFile, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  AGENT_INSTRUCTIONS_MAX_BYTES,
  AgentInstructionsStore,
  resolveAgentDir,
} from "../../electron/settings/agent-instructions";

async function makeAgentDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "agent-instructions-"));
}

test("reads the file pi loads, preferring the override", async () => {
  const agentDir = await makeAgentDir();
  await writeFile(join(agentDir, "AGENTS.md"), "base\n", "utf8");
  await writeFile(join(agentDir, "AGENTS.override.md"), "override\n", "utf8");

  const snapshot = await new AgentInstructionsStore(agentDir).read();

  expect(snapshot.fileName).toBe("AGENTS.override.md");
  expect(snapshot.contents).toBe("override\n");
  expect(snapshot.exists).toBe(true);
  expect(snapshot.tooLarge).toBe(false);
  expect(typeof snapshot.modifiedAtMs).toBe("number");
  expect(snapshot.path.endsWith("/AGENTS.override.md")).toBe(true);
});

test("falls back to CLAUDE.md when no AGENTS file exists", async () => {
  const agentDir = await makeAgentDir();
  await writeFile(join(agentDir, "CLAUDE.md"), "claude\n", "utf8");

  const snapshot = await new AgentInstructionsStore(agentDir).read();

  expect(snapshot.fileName).toBe("CLAUDE.md");
  expect(snapshot.contents).toBe("claude\n");
});

test("points a new file at AGENTS.md without creating it", async () => {
  const agentDir = await makeAgentDir();

  const snapshot = await new AgentInstructionsStore(agentDir).read();

  expect(snapshot.fileName).toBe("AGENTS.md");
  expect(snapshot.exists).toBe(false);
  expect(snapshot.contents).toBe("");
  expect(snapshot.modifiedAtMs).toBeUndefined();
  await expect(stat(join(agentDir, "AGENTS.md"))).rejects.toMatchObject({ code: "ENOENT" });
});

test("saves through the file pi loads instead of shadowing it with AGENTS.md", async () => {
  const agentDir = await makeAgentDir();
  await writeFile(join(agentDir, "CLAUDE.md"), "claude\n", "utf8");
  const store = new AgentInstructionsStore(agentDir);
  const loaded = await store.read();

  const result = await store.write({
    fileName: loaded.fileName,
    contents: "edited claude\n",
    modifiedAtMs: loaded.modifiedAtMs,
  });

  expect(result.saved).toBe(true);
  expect(result.snapshot?.fileName).toBe("CLAUDE.md");
  expect(result.snapshot?.contents).toBe("edited claude\n");
  expect(await readFile(join(agentDir, "CLAUDE.md"), "utf8")).toBe("edited claude\n");
  await expect(stat(join(agentDir, "AGENTS.md"))).rejects.toMatchObject({ code: "ENOENT" });
});

test("creates AGENTS.md on the first save", async () => {
  const agentDir = await makeAgentDir();
  const store = new AgentInstructionsStore(agentDir);
  const loaded = await store.read();

  const result = await store.write({
    fileName: loaded.fileName,
    contents: "new instructions\n",
    modifiedAtMs: loaded.modifiedAtMs,
  });

  expect(result.saved).toBe(true);
  expect(result.snapshot?.exists).toBe(true);
  expect(await readFile(join(agentDir, "AGENTS.md"), "utf8")).toBe("new instructions\n");
  await expect(stat(join(agentDir, "AGENTS.md.bak"))).rejects.toMatchObject({ code: "ENOENT" });
});

test("refuses to overwrite a file that changed on disk", async () => {
  const agentDir = await makeAgentDir();
  const path = join(agentDir, "AGENTS.md");
  await writeFile(path, "original\n", "utf8");
  const store = new AgentInstructionsStore(agentDir);
  const loaded = await store.read();
  await writeFile(path, "edited elsewhere\n", "utf8");
  const later = new Date(Date.now() + 5_000);
  await utimes(path, later, later);

  const result = await store.write({
    fileName: loaded.fileName,
    contents: "my edit\n",
    modifiedAtMs: loaded.modifiedAtMs,
  });

  expect(result.saved).toBe(false);
  expect(result.error).toContain("changed on disk");
  expect(await readFile(path, "utf8")).toBe("edited elsewhere\n");
});

test("refuses to save when a higher-precedence file appeared after loading", async () => {
  const agentDir = await makeAgentDir();
  const store = new AgentInstructionsStore(agentDir);
  const loaded = await store.read();
  await writeFile(join(agentDir, "AGENTS.override.md"), "override\n", "utf8");

  const result = await store.write({
    fileName: loaded.fileName,
    contents: "my edit\n",
    modifiedAtMs: loaded.modifiedAtMs,
  });

  expect(result.saved).toBe(false);
  expect(result.error).toContain("AGENTS.override.md");
  await expect(stat(join(agentDir, "AGENTS.md"))).rejects.toMatchObject({ code: "ENOENT" });
});

test("refuses a file removed after loading", async () => {
  const agentDir = await makeAgentDir();
  const path = join(agentDir, "AGENTS.md");
  await writeFile(path, "gone soon\n", "utf8");
  const store = new AgentInstructionsStore(agentDir);
  const loaded = await store.read();
  await unlink(path);

  const result = await store.write({
    fileName: loaded.fileName,
    contents: "my edit\n",
    modifiedAtMs: loaded.modifiedAtMs,
  });

  expect(result.saved).toBe(false);
  expect(result.error).toContain("removed");
});

test("reports an oversized file instead of loading it", async () => {
  const agentDir = await makeAgentDir();
  await writeFile(
    join(agentDir, "AGENTS.md"),
    "x".repeat(AGENT_INSTRUCTIONS_MAX_BYTES + 1),
    "utf8",
  );
  const store = new AgentInstructionsStore(agentDir);

  const loaded = await store.read();
  expect(loaded.tooLarge).toBe(true);
  expect(loaded.contents).toBe("");

  const result = await store.write({
    fileName: loaded.fileName,
    contents: "small\n",
    modifiedAtMs: loaded.modifiedAtMs,
  });
  expect(result.saved).toBe(false);
  expect(result.error).toContain("1 MB");
});

test("refuses contents larger than the editor limit", async () => {
  const agentDir = await makeAgentDir();
  const store = new AgentInstructionsStore(agentDir);
  const loaded = await store.read();

  const result = await store.write({
    fileName: loaded.fileName,
    contents: "x".repeat(AGENT_INSTRUCTIONS_MAX_BYTES + 1),
    modifiedAtMs: loaded.modifiedAtMs,
  });

  expect(result.saved).toBe(false);
  await expect(stat(join(agentDir, "AGENTS.md"))).rejects.toMatchObject({ code: "ENOENT" });
});

test("preserves a byte-order mark the way pi strips it on read", async () => {
  const agentDir = await makeAgentDir();
  await writeFile(join(agentDir, "AGENTS.md"), "\uFEFFfirst\n", "utf8");
  const store = new AgentInstructionsStore(agentDir);

  const loaded = await store.read();
  expect(loaded.contents).toBe("\uFEFFfirst\n");

  const saved = await store.write({
    fileName: loaded.fileName,
    contents: loaded.contents,
    modifiedAtMs: loaded.modifiedAtMs,
  });
  expect(saved.saved).toBe(true);
  expect(await readFile(join(agentDir, "AGENTS.md"), "utf8")).toBe("\uFEFFfirst\n");
});

test("resolves the agent directory from PI_CODING_AGENT_DIR", () => {
  expect(resolveAgentDir({})).toBe(join(homedir(), ".pi", "agent"));
  expect(resolveAgentDir({ PI_CODING_AGENT_DIR: "/opt/pi-agent" })).toBe("/opt/pi-agent");
  expect(resolveAgentDir({ PI_CODING_AGENT_DIR: "~/custom-agent" })).toBe(
    join(homedir(), "custom-agent"),
  );
});
