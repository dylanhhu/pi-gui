import { expect, test } from "@playwright/test";
import type { RuntimeSnapshot, RuntimeThinkingLevel } from "@pi-gui/session-driver/runtime-types";
import {
  clampThinkingLevelToModel,
  resolveThinkingLevelForModel,
  supportedThinkingLevelsForModel,
  thinkingLevelOptionsForModel,
} from "../../src/lib/thinking-level-options";

function runtimeWithThinkingLevels(
  thinkingLevels: readonly RuntimeThinkingLevel[],
): RuntimeSnapshot {
  return {
    workspace: { workspaceId: "thinking-options", path: "/thinking-options" },
    providers: [
      {
        id: "test",
        name: "Test provider",
        hasAuth: true,
        authType: "api_key",
        authSource: "auth_file",
        oauthSupported: false,
        apiKeySetupSupported: true,
      },
    ],
    models: [
      {
        providerId: "test",
        providerName: "Test provider",
        modelId: "reasoning",
        label: "Reasoning",
        available: true,
        authType: "api_key",
        reasoning: thinkingLevels.length > 1,
        thinkingLevels,
        supportsImages: false,
        scope: "all",
      },
    ],
    skills: [],
    extensions: [],
    settings: { enableSkillCommands: true, enabledModelPatterns: [] },
  };
}

test("thinking options mirror the selected model's reported levels", () => {
  const runtime = runtimeWithThinkingLevels(["off", "minimal", "low", "medium", "high"]);

  expect(
    thinkingLevelOptionsForModel(runtime, "test", "reasoning").map((option) => option.value),
  ).toEqual(["off", "minimal", "low", "medium", "high"]);
  expect(supportedThinkingLevelsForModel(runtime, "test", "missing")).toBeUndefined();
  expect(thinkingLevelOptionsForModel(runtime, undefined, undefined)).toEqual([]);
});

test("a non-reasoning model only offers off", () => {
  const runtime = runtimeWithThinkingLevels(["off"]);

  expect(
    thinkingLevelOptionsForModel(runtime, "test", "reasoning").map((option) => option.label),
  ).toEqual(["Off"]);
});

test("unsupported levels clamp to the nearest level the model reports", () => {
  const supported = ["off", "minimal", "low", "medium", "high"] as const;

  expect(clampThinkingLevelToModel("max", supported)).toBe("high");
  expect(clampThinkingLevelToModel("low", supported)).toBe("low");
  expect(clampThinkingLevelToModel("unknown", supported)).toBe("off");
  expect(clampThinkingLevelToModel("medium", undefined)).toBeUndefined();
});

test("resolved thinking level uses the first supported candidate", () => {
  const supported = ["off", "minimal", "high"] as const;

  expect(resolveThinkingLevelForModel([undefined, "medium", "minimal"], supported)).toBe("high");
  expect(resolveThinkingLevelForModel([undefined, "minimal"], supported)).toBe("minimal");
  expect(resolveThinkingLevelForModel([undefined], supported)).toBeUndefined();
});
