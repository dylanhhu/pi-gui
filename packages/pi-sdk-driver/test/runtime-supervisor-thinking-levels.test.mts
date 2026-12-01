import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeSupervisor } from "../dist/runtime-supervisor.js";

const PROVIDER_ID = "thinking-levels-test";

await test("runtime snapshot reports the thinking levels supported by each model", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-gui-thinking-levels-"));
  const agentDir = join(root, "agent");
  const workspacePath = join(root, "workspace");
  await mkdir(agentDir, { recursive: true });
  await mkdir(workspacePath, { recursive: true });
  await writeFile(join(agentDir, "auth.json"), "{}");
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ packages: [] }));
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        [PROVIDER_ID]: {
          baseUrl: "http://localhost:9/v1",
          api: "openai-completions",
          apiKey: "test-key",
          models: [
            {
              id: "limited",
              name: "Limited reasoning",
              input: ["text"],
              reasoning: true,
              contextWindow: 128000,
              maxTokens: 16384,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              thinkingLevelMap: {
                off: null,
                minimal: "minimal",
                low: "low",
                medium: "medium",
                high: "high",
                xhigh: null,
                max: null,
              },
            },
            {
              id: "plain",
              name: "No reasoning",
              input: ["text"],
              reasoning: false,
              contextWindow: 128000,
              maxTokens: 16384,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            },
          ],
        },
      },
    }),
  );

  const supervisor = new RuntimeSupervisor({ agentDir });
  const snapshot = await supervisor.getRuntimeSnapshot({
    workspaceId: "thinking-levels-workspace",
    path: workspacePath,
  });
  const limited = snapshot.models.find(
    (model) => model.providerId === PROVIDER_ID && model.modelId === "limited",
  );
  const plain = snapshot.models.find(
    (model) => model.providerId === PROVIDER_ID && model.modelId === "plain",
  );

  assert.deepEqual(limited?.thinkingLevels, ["minimal", "low", "medium", "high"]);
  assert.deepEqual(plain?.thinkingLevels, ["off"]);
});
