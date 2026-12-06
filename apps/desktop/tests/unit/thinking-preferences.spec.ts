import { expect, test } from "@playwright/test";
import {
  elapsedSince,
  formatThinkingDuration,
  thinkingTickMs,
} from "../../src/features/conversation/thinking-format";
import {
  DEFAULT_THINKING_PREFERENCES,
  MAX_THINKING_PREVIEW_LINES,
  MIN_THINKING_PREVIEW_LINES,
  normalizeThinkingPreferences,
} from "../../contracts/desktop-state";

test("a thinking duration never rounds a measured value away", () => {
  expect(formatThinkingDuration(0)).toBe("1ms");
  expect(formatThinkingDuration(1)).toBe("1ms");
  expect(formatThinkingDuration(820)).toBe("820ms");
  expect(formatThinkingDuration(999)).toBe("999ms");
});

test("seconds carry one decimal only when it says something", () => {
  expect(formatThinkingDuration(1_000)).toBe("1s");
  expect(formatThinkingDuration(1_040)).toBe("1s");
  expect(formatThinkingDuration(1_400)).toBe("1.4s");
  expect(formatThinkingDuration(12_340)).toBe("12.3s");
  // Rounded to tenths first, so this reads as a minute rather than "60s".
  expect(formatThinkingDuration(59_960)).toBe("1m");
});

test("a long thought reads in minutes and hours", () => {
  expect(formatThinkingDuration(60_000)).toBe("1m");
  expect(formatThinkingDuration(72_000)).toBe("1m 12s");
  expect(formatThinkingDuration(3_600_000)).toBe("1h");
  expect(formatThinkingDuration(3_780_000)).toBe("1h 3m");
});

test("the live redraw cadence follows the precision the header renders at", () => {
  // Milliseconds and tenths need ten redraws a second to read as a running clock.
  expect(thinkingTickMs(0)).toBe(100);
  expect(thinkingTickMs(999)).toBe(100);
  expect(thinkingTickMs(1_400)).toBe(100);
  expect(thinkingTickMs(59_940)).toBe(100);
  // The minute boundary is the formatter's, so the cadence changes where the text does.
  expect(formatThinkingDuration(59_940)).toBe("59.9s");
  expect(thinkingTickMs(59_960)).toBe(1_000);
  expect(formatThinkingDuration(59_960)).toBe("1m");
  expect(thinkingTickMs(72_000)).toBe(1_000);
  expect(thinkingTickMs(3_780_000)).toBe(1_000);
  // An unreadable duration has no precision to chase.
  expect(thinkingTickMs(Number.NaN)).toBe(1_000);
});

test("elapsed time from an unreadable timestamp is zero, not NaN", () => {
  expect(elapsedSince("not-a-date", 10_000)).toBe(0);
  const start = "2024-01-01T00:00:00.000Z";
  expect(elapsedSince(start, Date.parse(start) + 2_500)).toBe(2_500);
});

test("thinking preferences are clamped to what the timeline can draw", () => {
  expect(normalizeThinkingPreferences(undefined)).toEqual(DEFAULT_THINKING_PREFERENCES);
  expect(normalizeThinkingPreferences({ previewLines: 0 }).previewLines).toBe(
    MIN_THINKING_PREVIEW_LINES,
  );
  expect(normalizeThinkingPreferences({ previewLines: 500 }).previewLines).toBe(
    MAX_THINKING_PREVIEW_LINES,
  );
  expect(normalizeThinkingPreferences({ previewLines: 4.6 }).previewLines).toBe(5);
  // A stored value of the wrong type falls back instead of poisoning the state.
  expect(normalizeThinkingPreferences({ previewLines: Number.NaN }).previewLines).toBe(
    DEFAULT_THINKING_PREFERENCES.previewLines,
  );
  expect(normalizeThinkingPreferences({ collapsedByDefault: true })).toEqual({
    previewLines: DEFAULT_THINKING_PREFERENCES.previewLines,
    collapsedByDefault: true,
  });
});
