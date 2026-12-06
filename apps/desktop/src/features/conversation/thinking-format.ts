/** Below this many tenths of a second the header reads in tenths; above it, in minutes. */
const TENTHS_LIMIT = 60;

/** A live duration drawn in milliseconds or tenths needs a fast redraw to look like a clock. */
const FAST_TICK_MS = 100;

/** Once a duration reads in whole seconds and minutes, a second per tick is enough. */
const SLOW_TICK_MS = 1_000;

/** A measured duration in rounded tenths of a second, the unit the formatter compares against. */
function tenthsOfSecond(ms: number): number {
  return Math.round(ms / 100) / 10;
}

/**
 * A measured thinking duration, at the precision the reader can use: milliseconds below a
 * second, a tenth of a second below a minute, then minutes. A measured value never rounds
 * down to zero, so a fast thought reads "1ms" rather than nothing.
 */
export function formatThinkingDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs)) {
    return "";
  }

  const ms = Math.max(1, Math.round(durationMs));
  if (ms < 1000) {
    return `${ms}ms`;
  }

  // Round to tenths first, so 59.96s becomes "1m" rather than "60s".
  const tenths = tenthsOfSecond(ms);
  if (tenths < TENTHS_LIMIT) {
    return Number.isInteger(tenths) ? `${tenths.toFixed(0)}s` : `${tenths.toFixed(1)}s`;
  }

  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

/**
 * How long a live duration at this scale may sit before it is redrawn. The cadence follows
 * the precision `formatThinkingDuration` renders at, so a header showing milliseconds or
 * tenths advances ten times a second and a header showing minutes costs one redraw each.
 */
export function thinkingTickMs(durationMs: number): number {
  if (!Number.isFinite(durationMs)) {
    return SLOW_TICK_MS;
  }

  const ms = Math.max(1, Math.round(durationMs));
  if (ms < 1000) {
    return FAST_TICK_MS;
  }

  return tenthsOfSecond(ms) < TENTHS_LIMIT ? FAST_TICK_MS : SLOW_TICK_MS;
}

/** Elapsed milliseconds since an ISO timestamp, or zero when it cannot be read. */
export function elapsedSince(startedAt: string, now: number = Date.now()): number {
  const startedMs = Date.parse(startedAt);
  return Number.isNaN(startedMs) ? 0 : Math.max(0, now - startedMs);
}
