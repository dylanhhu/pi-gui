import { useEffect, useState } from "react";
import type { SessionTranscriptThinking } from "@pi-gui/session-driver";
import { elapsedSince, formatThinkingDuration } from "../thinking-format";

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
 */
export function useThinkingHeader(item: SessionTranscriptThinking): string {
  const [elapsedMs, setElapsedMs] = useState(() => elapsedSince(item.createdAt));

  useEffect(() => {
    if (!item.streaming) {
      return undefined;
    }

    setElapsedMs(elapsedSince(item.createdAt));
    const timer = window.setInterval(() => {
      setElapsedMs(elapsedSince(item.createdAt));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [item.streaming, item.createdAt]);

  return labelFor(item, elapsedMs);
}
