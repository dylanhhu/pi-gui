import { useLayoutEffect, useState, type RefObject } from "react";

interface Options {
  readonly bodyRef: RefObject<HTMLDivElement | null>;
  readonly contentRef: RefObject<HTMLDivElement | null>;
  /** Whether the row draws its clamped preview, rather than only its header or all of it. */
  readonly preview: boolean;
  /** Whether the model is still producing this reasoning. */
  readonly streaming: boolean;
}

/**
 * A closed thinking row shows a fixed number of rendered lines. While the model is still
 * thinking those are the newest lines: the clamped body stays scrolled to its bottom, so the
 * preview tails the reasoning as it arrives. The moment the row settles it snaps back to its
 * first line, in the same frame as the fold mask moves to the opposite edge, so a finished
 * thought never reads from its middle.
 *
 * Returns whether the body overflows its clamp at all: a trace shorter than the preview is
 * already fully visible and must not be ghosted by the fold fade.
 */
export function useCollapsedThinkingBody({
  bodyRef,
  contentRef,
  preview,
  streaming,
}: Options): boolean {
  const [folded, setFolded] = useState(false);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    const content = contentRef.current;
    if (!preview || !body || !content) {
      setFolded(false);
      // An opened row reads from its top, even if the trace was already tailing when it opened.
      if (body) body.scrollTop = 0;
      return undefined;
    }

    const measure = (): void => {
      setFolded(content.scrollHeight > body.clientHeight + 1);
      // An `overflow: hidden` body still holds a scroll offset, so the tail needs no visible
      // scrollbar, and assigning the full height clamps to the maximum on its own.
      body.scrollTop = streaming ? body.scrollHeight : 0;
    };

    measure();
    // A streaming trace grows without changing the clamped body, so measure its content box.
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    observer.observe(body);
    return () => {
      observer.disconnect();
    };
  }, [preview, streaming, bodyRef, contentRef]);

  return folded;
}
