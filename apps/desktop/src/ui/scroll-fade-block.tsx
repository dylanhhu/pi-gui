import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  resolveScrollFadeEdges,
  resolveVerticalScrollFadeEdges,
  type ScrollFadeEdges,
} from "./scroll-fade";

/** The elements a scroll block is: a plain box, a code or text block, or a list. */
type FadeTag = "div" | "code" | "dl" | "pre" | "ul";

/** `data-*` attributes pass through, so the block keeps the state its CSS and tests read. */
type FadeDataAttributes = Record<`data-${string}`, string | undefined>;

export type ScrollFadeBlockProps = FadeDataAttributes & {
  /** Element the block renders as, so a caller keeps the one it already styles. */
  readonly as?: FadeTag;
  readonly className: string;
  readonly children: ReactNode;
};

/**
 * A scroll container that fades whichever edge still hides content. It renders the container
 * itself rather than wrapping one, so callers keep ownership of sizing and grid placement.
 */
function ScrollFadeBlock({
  as,
  axis,
  className,
  children,
  ...data
}: ScrollFadeBlockProps & { readonly axis: "horizontal" | "vertical" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<ScrollFadeEdges>("none");

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next =
        axis === "vertical"
          ? resolveVerticalScrollFadeEdges(element)
          : resolveScrollFadeEdges(element);
      setEdges((current) => (current === next ? current : next));
    };
    const schedule = () => {
      if (!frame) {
        frame = requestAnimationFrame(measure);
      }
    };

    // Measures before paint so a clipped block never shows an unflagged frame.
    measure();
    element.addEventListener("scroll", schedule, { passive: true });

    // A block larger than its container changes its scroll range without changing the
    // container's own box, so the scrolled content is observed directly and re-targeted
    // when a render replaces it.
    const resize = new ResizeObserver(schedule);
    resize.observe(element);
    let content: Element | null = null;
    const watchContent = () => {
      const next = element.firstElementChild;
      if (next === content) {
        return;
      }
      if (content) {
        resize.unobserve(content);
      }
      content = next;
      if (content) {
        resize.observe(content);
      }
    };
    watchContent();
    const mutations = new MutationObserver(() => {
      watchContent();
      schedule();
    });
    mutations.observe(element, { childList: true });

    return () => {
      if (frame) {
        cancelAnimationFrame(frame);
      }
      element.removeEventListener("scroll", schedule);
      mutations.disconnect();
      resize.disconnect();
    };
  }, [axis]);

  // One intrinsic element of the union above; the cast keeps the union out of the props type
  // while the ref stays a plain element ref.
  const Tag = (as ?? "div") as "div";

  return (
    <Tag {...data} className={className} data-scroll-fade={edges} ref={ref}>
      {children}
    </Tag>
  );
}

/** A block that scrolls sideways, fading the edge past which columns or code continue. */
export function HorizontalScrollFade(props: ScrollFadeBlockProps) {
  return <ScrollFadeBlock {...props} axis="horizontal" />;
}

/** A block that scrolls down, fading the edge past which text or rows continue. */
export function VerticalScrollFade(props: ScrollFadeBlockProps) {
  return <ScrollFadeBlock {...props} axis="vertical" />;
}
