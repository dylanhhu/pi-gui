import { useCallback, useRef, type Dispatch, type SetStateAction } from "react";
import type { DesktopAppState, WorkspaceSessionTarget } from "../../contracts/desktop-state";
import { updateSnapshot } from "./desktop-app-state";

interface ThreadSelectionOptions {
  readonly selectSession: (target: WorkspaceSessionTarget) => Promise<DesktopAppState>;
  readonly setSnapshot: Dispatch<SetStateAction<DesktopAppState | null>>;
  readonly currentWorkspaceId?: string;
  readonly currentSessionId?: string;
  readonly flushDraft: () => void;
  readonly saveViewport: () => void;
  readonly focusComposer: () => void;
}

/**
 * The one way the window changes the selected thread. It flushes the composer's debounced draft
 * write first, since a deferred write for the old thread would land on the new one, then saves
 * the timeline's scroll position and focuses the composer when the target is already on screen.
 *
 * The returned function keeps one identity for the session: the transcript's memoized rows
 * compare it as a prop, so a fresh closure on every snapshot tick would re-render every row.
 */
export function useThreadSelection(
  options: ThreadSelectionOptions,
): (target: WorkspaceSessionTarget) => void {
  const latest = useRef(options);
  latest.current = options;

  return useCallback((target: WorkspaceSessionTarget) => {
    const {
      selectSession,
      setSnapshot,
      currentWorkspaceId,
      currentSessionId,
      flushDraft,
      saveViewport,
      focusComposer,
    } = latest.current;
    flushDraft();
    saveViewport();
    if (target.workspaceId === currentWorkspaceId && target.sessionId === currentSessionId) {
      focusComposer();
    }
    void updateSnapshot(setSnapshot, () => selectSession(target)).catch((error: unknown) => {
      console.error("[renderer] selectSession failed", error);
    });
  }, []);
}
