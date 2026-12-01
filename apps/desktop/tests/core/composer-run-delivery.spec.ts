import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  clickSession,
  createNamedThread,
  desktopShortcut,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startHangingOpenAiServer } from "../helpers/hanging-openai-server";

/**
 * The delivery preference is app-wide and Enter takes it, so the shortcut row that used to steer
 * unconditionally now sends the opposite mode. Both halves are checked against a real run: the
 * driver keeps steers out of the composer's queue and follow-ups in it.
 */
async function launchHangingRun(slug: string) {
  const server = await startHangingOpenAiServer();
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace(slug);
  await seedAgentDir(agentDir, {
    withOpenAiAuth: false,
    withDefaultModel: false,
    enabledModels: ["slow-test/slow"],
  });
  await writeFile(
    join(agentDir, "settings.json"),
    `${JSON.stringify(
      { defaultProvider: "slow-test", defaultModel: "slow", enabledModels: ["slow-test/slow"] },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    join(agentDir, "models.json"),
    `${JSON.stringify(
      {
        providers: {
          "slow-test": {
            baseUrl: server.baseUrl,
            api: "openai-completions",
            apiKey: "unused",
            models: [{ id: "slow", input: ["text"] }],
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    scrubProviderEnv: true,
    testMode: "background",
  });
  return { harness, server, userDataDir };
}

async function startRun(window: Page, prompt: string): Promise<void> {
  const composer = window.getByTestId("composer");
  await composer.fill(prompt);
  await composer.press("Enter");
  await expect
    .poll(async () => {
      const state = await getDesktopState(window);
      const workspace = state.workspaces.find((entry) => entry.id === state.selectedWorkspaceId);
      return workspace?.sessions.find((entry) => entry.id === state.selectedSessionId)?.status;
    })
    .toBe("running");
}

function queuedTexts(window: Page): Promise<string[]> {
  return getDesktopState(window).then((state) =>
    state.queuedComposerMessages.map((message) => message.text),
  );
}

test("queues on Enter and steers on the shortcut by default", async () => {
  test.setTimeout(60_000);
  const { harness, server } = await launchHangingRun("composer-run-delivery-default");

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Run delivery default");
    await startRun(window, "Start a long reply");

    const composer = window.getByTestId("composer");
    await composer.fill("Queued by plain Enter");
    await composer.press("Enter");
    await expect.poll(() => queuedTexts(window)).toEqual(["Queued by plain Enter"]);

    await composer.fill("Steered by the shortcut");
    await composer.press(desktopShortcut("Enter"));
    // A steer reaches the transcript instead of the queue.
    await expect(window.getByTestId("transcript")).toContainText("Steered by the shortcut");
    await expect.poll(() => queuedTexts(window)).toEqual(["Queued by plain Enter"]);
  } finally {
    await harness.close();
    await server.close();
  }
});

test("takes the preference for Enter and its opposite for the shortcut", async () => {
  test.setTimeout(60_000);
  const { harness, server, userDataDir } = await launchHangingRun("composer-run-delivery-steer");

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Run delivery steer");

    await window.keyboard.press(desktopShortcut(","));
    const surface = window.getByTestId("settings-surface");
    await expect(surface).toBeVisible();
    await surface.getByRole("button", { name: "General", exact: true }).click();
    const deliveryGroup = surface.getByRole("group", {
      name: "Delivery while a run is in progress",
    });
    await expect(deliveryGroup.getByRole("button", { name: "Queue", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await deliveryGroup.getByRole("button", { name: "Steer", exact: true }).click();
    await expect(deliveryGroup.getByRole("button", { name: "Steer", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect
      .poll(async () => {
        const persisted = JSON.parse(
          await readFile(join(userDataDir, "ui-state.json"), "utf8"),
        ) as { readonly composerRunDelivery?: unknown };
        return persisted.composerRunDelivery;
      })
      .toBe("steer");

    await window.getByRole("button", { name: "Back to app" }).click();
    await clickSession(window, "Run delivery steer");
    await startRun(window, "Start a long reply");

    const composer = window.getByTestId("composer");
    await composer.fill("Steered by plain Enter");
    await composer.press("Enter");
    await expect(window.getByTestId("transcript")).toContainText("Steered by plain Enter");
    await expect.poll(() => queuedTexts(window)).toEqual([]);

    await composer.fill("Queued by the shortcut");
    await composer.press(desktopShortcut("Enter"));
    await expect.poll(() => queuedTexts(window)).toEqual(["Queued by the shortcut"]);
  } finally {
    await harness.close();
    await server.close();
  }
});
