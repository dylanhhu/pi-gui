import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

const NOTE_TEXT = "checks are ready";

/**
 * A reasoning model that the composer can offer both high and low for, so the switch is a real
 * level change rather than a clamp.
 */
function reasoningModel() {
  const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
  return {
    id: "runner",
    name: "Mid-run runner",
    input: ["text"],
    reasoning: true,
    contextWindow: 128000,
    maxTokens: 16384,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    thinkingLevelMap: Object.fromEntries(levels.map((level) => [level, level])),
  };
}

/**
 * The thinking level reaches the provider as `reasoning_effort` on each request, so a scripted
 * endpoint can prove which level the next request in a live run actually used.
 */
test("a thinking level picked during a run applies to the run's next model request", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace("thinking-mid-run");
  const notePath = join(workspacePath, "note.txt");
  await writeFile(notePath, `${NOTE_TEXT}\n`, "utf8");

  // Request 1 stays open until the test changes the level, so the switch provably lands between
  // the two requests of one run instead of racing a stream that may already be finished.
  let releaseFirstRequest: (() => void) | undefined;
  const firstRequestHeld = new Promise<void>((resolve) => {
    releaseFirstRequest = resolve;
  });
  let answered = false;
  const server = await startScriptedOpenAiServer(async () => {
    if (!answered) {
      answered = true;
      await firstRequestHeld;
      return { tool: "read", args: { path: notePath } };
    }
    return { text: "Checks ran." };
  });

  await seedAgentDir(agentDir, {
    withOpenAiAuth: false,
    withDefaultModel: false,
    enabledModels: ["mid-run-test/runner"],
  });
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "mid-run-test",
      defaultModel: "runner",
      defaultThinkingLevel: "high",
      enabledModels: ["mid-run-test/runner"],
    }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "mid-run-test": {
          baseUrl: server.baseUrl,
          api: "openai-completions",
          apiKey: "unused",
          models: [reasoningModel()],
        },
      },
    }),
  );

  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    scrubProviderEnv: true,
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Mid-run thinking");
    const composer = window.locator(".composer");
    const transcript = window.getByTestId("transcript");
    const highBadge = composer.getByRole("button", { name: "high", exact: true });
    await expect(highBadge).toBeVisible();

    await window.getByTestId("composer").fill("Run the checks");
    await window.getByTestId("send").click();

    await expect.poll(() => server.requests.length, { timeout: 20_000 }).toBe(1);
    expect(server.requests[0]?.reasoningEffort).toBe("high");
    const stopButton = window.getByRole("button", { name: "Stop run" });
    await expect(stopButton).toBeVisible();
    // The run owns the model selection, but not the thinking level it applies to the next request.
    await expect(composer.locator(".model-selector__badge").first()).toBeDisabled();

    await highBadge.click();
    const thinkingMenu = window.locator(".model-selector__dropdown").last();
    await thinkingMenu.getByRole("button", { name: /^Low/ }).click();
    await expect(composer.getByRole("button", { name: "low", exact: true })).toBeVisible();
    await expect(transcript).toContainText("Thinking set to low");
    // The held run is still going, so the change did not end or restart it.
    await expect(stopButton).toBeVisible();

    releaseFirstRequest?.();

    await expect.poll(() => server.requests.length, { timeout: 30_000 }).toBe(2);
    expect(server.requests[1]?.reasoningEffort).toBe("low");
    await expect(transcript).toContainText("Checks ran.");
    await expect(window.getByRole("button", { name: "Send message" })).toBeVisible();
  } finally {
    releaseFirstRequest?.();
    await harness.close();
    await server.close();
  }
});
