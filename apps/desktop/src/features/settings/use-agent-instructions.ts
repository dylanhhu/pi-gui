import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AgentInstructionsSaveResult,
  AgentInstructionsSnapshot,
} from "../../../contracts/ipc";

/**
 * The Instructions page's file, its unsaved draft, and the save in flight. The state
 * lives above {@link SettingsView}'s sections so switching Settings pages (which
 * unmounts them) does not throw away text the user has not saved yet.
 */
export interface AgentInstructionsEditor {
  readonly snapshot: AgentInstructionsSnapshot | undefined;
  readonly draft: string;
  readonly dirty: boolean;
  readonly pending: boolean;
  readonly error: string | undefined;
  /** A save or reload finished; shown until the next edit. */
  readonly notice: "saved" | "reloadDeferred" | undefined;
  readonly setDraft: (text: string) => void;
  /** Re-reads the file, discarding the draft; the page asks before calling this. */
  readonly reload: () => void;
  readonly save: () => void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useAgentInstructions(
  api: NonNullable<typeof window.piApp>,
  enabled: boolean,
): AgentInstructionsEditor {
  const [snapshot, setSnapshot] = useState<AgentInstructionsSnapshot | undefined>();
  const [draft, setDraftState] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<AgentInstructionsEditor["notice"]>();
  const dirty = snapshot !== undefined && draft !== snapshot.contents;
  // Read inside effects without re-running them on every keystroke.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  /** Identifies the newest read so a slower, older answer cannot replace it. */
  const readRequest = useRef(0);

  const read = useCallback(
    (reason: "background" | "explicit") => {
      // A draft always wins over a background read (focus, page switch).
      if (reason === "background" && dirtyRef.current) return;
      const request = readRequest.current + 1;
      readRequest.current = request;
      api
        .readAgentInstructions()
        .then((next) => {
          if (request !== readRequest.current) return;
          setSnapshot(next);
          setDraftState(next.contents);
          setError(undefined);
        })
        .catch((readError: unknown) => {
          if (request !== readRequest.current) return;
          setError(describeError(readError));
        });
    },
    [api],
  );

  useEffect(() => {
    if (enabled) read("background");
  }, [enabled, read]);

  // pi in the terminal may have edited the file while the app was in the background.
  // Saving compares mtimes, so a stale copy is refused rather than clobbering it.
  useEffect(() => {
    if (!enabled) return;
    return api.onWindowFocused(() => read("background"));
  }, [api, enabled, read]);

  const setDraft = useCallback((text: string) => {
    setDraftState(text);
    setNotice(undefined);
  }, []);

  const reload = useCallback(() => {
    setNotice(undefined);
    read("explicit");
  }, [read]);

  const current = snapshot;
  const save = useCallback(() => {
    if (!current || pending || draft === current.contents) return;
    setPending(true);
    setError(undefined);
    setNotice(undefined);
    api
      .saveAgentInstructions({
        fileName: current.fileName,
        contents: draft,
        modifiedAtMs: current.modifiedAtMs,
      })
      .then((result: AgentInstructionsSaveResult) => {
        if (!result.saved) {
          setError(result.error ?? "The instructions could not be saved.");
          return;
        }
        setSnapshot(result.snapshot);
        setDraftState(result.snapshot?.contents ?? draft);
        setNotice(result.reloadDeferred ? "reloadDeferred" : "saved");
      })
      .catch((saveError: unknown) => setError(describeError(saveError)))
      .finally(() => setPending(false));
  }, [api, current, draft, pending]);

  return {
    snapshot,
    draft,
    dirty,
    pending,
    error,
    notice,
    setDraft,
    reload,
    save,
  };
}
