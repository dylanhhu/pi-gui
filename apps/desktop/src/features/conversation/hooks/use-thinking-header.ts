import { useEffect, useState } from "react";
import type { SessionTranscriptThinking } from "@pi-gui/session-driver";
import { elapsedSince, formatThinkingDuration, thinkingTickMs } from "../thinking-format";

function labelFor(item: SessionTranscriptThinking, elapsedMs: number): string {
  if (item.streaming) {
    return `Thinking for ${formatThinkingDuration(elapsedMs)}`;
  }
  return item.durationMs === undefined
    ? "Thought"
    : `Thought for ${formatThinkingDuration(item.durationMs)}`;
}

/**
 * A thinking row's header. While the model is thinking it reports live elapsed time; once the
 * row settles it reports the measured total, and a duration nobody observed (a reopened
 * thread) is never guessed, so the header drops the time instead.
 *
 * The live redraws are chained timers rather than one fixed interval, so the cadence can
 * follow the rendered precision as the row ages: ten redraws a second while it reads in
 * milliseconds and tenths, one a second once it has settled into seconds and minutes.
 */
export function useThinkingHeader(item: SessionTranscriptThinking): string {
  const [elapsedMs, setElapsedMs] = useState(() => elapsedSince(item.createdAt));

  useEffect(() => {
    if (!item.streaming) {
      return undefined;
    }

    let timer: number | undefined;
    const tick = (): void => {
      const elapsed = elapsedSince(item.createdAt);
      setElapsedMs(elapsed);
      timer = window.setTimeout(tick, thinkingTickMs(elapsed));
    };

    setElapsedMs(elapsedSince(item.createdAt));
    timer = window.setTimeout(tick, thinkingTickMs(elapsedSince(item.createdAt)));
    return () => {
      window.clearTimeout(timer);
    };
  }, [item.streaming, item.createdAt]);

  return labelFor(item, elapsedMs);
}
