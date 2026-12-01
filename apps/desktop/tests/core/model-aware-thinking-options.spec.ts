import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  createNamedThread,
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

function reasoningModel(id: string, name: string, fullRange: boolean) {
  return {
    id,
    name,
    input: ["text"],
    reasoning: true,
    contextWindow: 128000,
    maxTokens: 16384,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    thinkingLevelMap: fullRange
      ? {
          off: "off",
          minimal: "minimal",
          low: "low",
          medium: "medium",
          high: "high",
          xhigh: "xhigh",
          max: "max",
        }
      : {
          off: null,
          minimal: null,
          low: "low",
          medium: "medium",
          high: "high",
          xhigh: null,
          max: null,
        },
  };
}

test("thinking pickers list only the levels the current model reports", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace("thinking-levels-workspace");
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, "auth.json"), `${JSON.stringify({}, null, 2)}\n`, "utf8");
  await writeFile(
    join(agentDir, "settings.json"),
    `${JSON.stringify(
      {
        defaultProvider: "thinking-test",
        defaultModel: "limited",
        defaultThinkingLevel: "high",
        enabledModels: ["thinking-test/limited", "thinking-test/broad"],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  await writeFile(
    join(agentDir, "models.json"),
    `${JSON.stringify(
      {
        providers: {
          "thinking-test": {
            baseUrl: "http://localhost:9/v1",
            api: "openai-completions",
            apiKey: "test-key",
            models: [
              reasoningModel("limited", "Limited reasoning", false),
              reasoningModel("broad", "Broad reasoning", true),
            ],
          },
        },
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Thinking options session");
    const composer = window.getByTestId("composer");

    await composer.fill("/thinking");
    const slashOptions = window.getByTestId("slash-options-menu");
    await expect(slashOptions).toBeVisible();
    await expect(slashOptions).toContainText("Low");
    await expect(slashOptions).toContainText("Medium");
    await expect(slashOptions).toContainText("High");
    await expect(slashOptions).not.toContainText("Off");
    await expect(slashOptions).not.toContainText("Minimal");
    await expect(slashOptions).not.toContainText("Extra High");
    await expect(slashOptions).not.toContainText("Max");

    await slashOptions.getByText("High", { exact: true }).click();
    await expect(window.getByTestId("transcript")).toContainText("Thinking set to high");

    const thinkingBadge = window
      .locator(".composer")
      .getByRole("button", { name: "high", exact: true });
    await thinkingBadge.click();
    const badgeOptions = window.locator(".model-selector__dropdown").last();
    await expect(badgeOptions).toContainText("Low");
    await expect(badgeOptions).toContainText("Medium");
    await expect(badgeOptions).toContainText("High");
    await expect(badgeOptions).not.toContainText("Extra High");
    await expect(badgeOptions).not.toContainText("Max");
    await window.keyboard.press("Escape");

    await composer.fill("/model");
    const modelOptions = window.getByTestId("slash-options-menu");
    await modelOptions.getByText("thinking-test · Broad reasoning", { exact: true }).click();
    await expect(
      window.locator(".composer").getByRole("button", {
        name: "thinking-test:broad",
        exact: true,
      }),
    ).toBeVisible();

    await composer.fill("/thinking");
    await expect(slashOptions).toContainText("Minimal");
    await expect(slashOptions).toContainText("Extra High");
    await expect(slashOptions).toContainText("Max");
    await window.keyboard.press("Escape");

    await window.keyboard.press(desktopShortcut(","));
    await expect(window.getByTestId("settings-surface")).toBeVisible();
    await window.getByRole("button", { name: "Models", exact: true }).click();
    await expect(window.locator(".view-header__title")).toContainText("Models");
    const optionLabels = await window.getByLabel("Reasoning").locator("option").allTextContents();
    expect(optionLabels).toEqual(["Low", "Medium", "High"]);
  } finally {
    await harness.close();
  }
});
