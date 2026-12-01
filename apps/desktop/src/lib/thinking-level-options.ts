import type { SessionConfig } from "@pi-gui/session-driver";
import {
  RUNTIME_THINKING_LEVELS,
  type RuntimeModelRecord,
  type RuntimeSnapshot,
  type RuntimeThinkingLevel,
} from "@pi-gui/session-driver/runtime-types";

export interface ThinkingLevelOption {
  readonly value: RuntimeThinkingLevel;
  readonly label: string;
  readonly description: string;
}

export const THINKING_LEVEL_OPTIONS: readonly ThinkingLevelOption[] = [
  {
    value: "off",
    label: "Off",
    description: "No additional reasoning",
  },
  {
    value: "minimal",
    label: "Minimal",
    description: "Very light reasoning",
  },
  {
    value: "low",
    label: "Low",
    description: "Fast responses with lighter reasoning",
  },
  {
    value: "medium",
    label: "Medium",
    description: "Balances speed and reasoning depth for everyday tasks",
  },
  {
    value: "high",
    label: "High",
    description: "Greater reasoning depth for complex problems",
  },
  {
    value: "xhigh",
    label: "Extra High",
    description: "Extra high reasoning depth for complex problems",
  },
  {
    value: "max",
    label: "Max",
    description: "Maximum reasoning depth for supported models",
  },
] as const;

export function findRuntimeModel(
  runtime: RuntimeSnapshot | undefined,
  providerId: string | undefined,
  modelId: string | undefined,
): RuntimeModelRecord | undefined {
  if (!runtime || !providerId || !modelId) {
    return undefined;
  }
  return runtime.models.find(
    (model) => model.providerId === providerId && model.modelId === modelId,
  );
}

export function supportedThinkingLevelsForModel(
  runtime: RuntimeSnapshot | undefined,
  providerId: string | undefined,
  modelId: string | undefined,
): readonly RuntimeThinkingLevel[] | undefined {
  return findRuntimeModel(runtime, providerId, modelId)?.thinkingLevels;
}

export function thinkingLevelOptionsForModel(
  runtime: RuntimeSnapshot | undefined,
  providerId: string | undefined,
  modelId: string | undefined,
): readonly ThinkingLevelOption[] {
  const supportedLevels = supportedThinkingLevelsForModel(runtime, providerId, modelId);
  if (!supportedLevels) {
    return [];
  }
  const supported = new Set(supportedLevels);
  return THINKING_LEVEL_OPTIONS.filter((option) => supported.has(option.value));
}

export function clampThinkingLevelToModel(
  level: string | undefined,
  supportedLevels: readonly RuntimeThinkingLevel[] | undefined,
): RuntimeThinkingLevel | undefined {
  if (!level || !supportedLevels || supportedLevels.length === 0) {
    return undefined;
  }
  if (supportedLevels.some((supported) => supported === level)) {
    return level as RuntimeThinkingLevel;
  }

  const requestedIndex = RUNTIME_THINKING_LEVELS.indexOf(level as RuntimeThinkingLevel);
  if (requestedIndex === -1) {
    return supportedLevels[0];
  }
  for (let index = requestedIndex; index < RUNTIME_THINKING_LEVELS.length; index += 1) {
    const candidate = RUNTIME_THINKING_LEVELS[index];
    if (candidate && supportedLevels.includes(candidate)) {
      return candidate;
    }
  }
  for (let index = requestedIndex - 1; index >= 0; index -= 1) {
    const candidate = RUNTIME_THINKING_LEVELS[index];
    if (candidate && supportedLevels.includes(candidate)) {
      return candidate;
    }
  }
  return supportedLevels[0];
}

export function resolveConversationThinkingContext(
  runtime: RuntimeSnapshot | undefined,
  sessionConfig: SessionConfig | undefined,
  modelOptions: readonly { readonly providerId: string; readonly modelId: string }[],
): {
  readonly provider: string | undefined;
  readonly modelId: string | undefined;
  readonly thinkingLevel: RuntimeThinkingLevel | undefined;
} {
  const defaultProvider = runtime?.settings.defaultProvider;
  const defaultModelId = runtime?.settings.defaultModelId;
  const defaultEnabled = modelOptions.some(
    (option) => option.providerId === defaultProvider && option.modelId === defaultModelId,
  );
  const provider = sessionConfig?.provider ?? (defaultEnabled ? defaultProvider : undefined);
  const modelId = sessionConfig?.modelId ?? (defaultEnabled ? defaultModelId : undefined);
  return {
    provider,
    modelId,
    thinkingLevel: resolveConversationThinkingLevel(runtime, provider, modelId, [
      sessionConfig?.thinkingLevel,
      runtime?.settings.defaultThinkingLevel,
    ]),
  };
}

export function resolveConversationThinkingLevel(
  runtime: RuntimeSnapshot | undefined,
  providerId: string | undefined,
  modelId: string | undefined,
  candidates: readonly (string | undefined)[],
): RuntimeThinkingLevel | undefined {
  const supportedLevels = supportedThinkingLevelsForModel(runtime, providerId, modelId);
  const level = resolveThinkingLevelForModel(candidates, supportedLevels);
  if (supportedLevels?.length === 1 && supportedLevels[0] === "off") {
    return undefined;
  }
  return level;
}

export function resolveThinkingLevelForModel(
  candidates: readonly (string | undefined)[],
  supportedLevels: readonly RuntimeThinkingLevel[] | undefined,
): RuntimeThinkingLevel | undefined {
  if (!supportedLevels || supportedLevels.length === 0) {
    return undefined;
  }
  for (const candidate of candidates) {
    const resolved = clampThinkingLevelToModel(candidate, supportedLevels);
    if (resolved) {
      return resolved;
    }
  }
  return undefined;
}
