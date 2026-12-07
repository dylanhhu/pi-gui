import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { resolveScrollFadeEdges, type ScrollFadeEdges } from "./scroll-fade";

/**
 * A horizontally scrollable block that fades whichever edge still hides content.
 * It renders the scroll container itself rather than wrapping one, so callers keep
 * ownership of sizing and grid placement, and forward `className` for styling.
 */
export function HorizontalScrollFade({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className: string;
}) {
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
      const next = resolveScrollFadeEdges(element);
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

    // A block wider than its container changes its scroll range without changing the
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
  }, []);

  return (
    <div className={className} data-scroll-fade={edges} ref={ref}>
      {children}
    </div>
  );
}
