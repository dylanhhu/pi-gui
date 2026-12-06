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
  const tenths = Math.round(ms / 100) / 10;
  if (tenths < 60) {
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

/** Elapsed milliseconds since an ISO timestamp, or zero when it cannot be read. */
export function elapsedSince(startedAt: string, now: number = Date.now()): number {
  const startedMs = Date.parse(startedAt);
  return Number.isNaN(startedMs) ? 0 : Math.max(0, now - startedMs);
}
