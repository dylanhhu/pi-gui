/** Sub-pixel slack: layout widths and scroll offsets are fractional on scaled displays. */
const EPSILON = 1;

/**
 * The edges a horizontal scroller should fade. Values name the faded edges, not the
 * scrolled position: a block flush with its start fades its `end` edge.
 */
export type ScrollFadeEdges = "none" | "start" | "end" | "both";

export interface HorizontalScrollMetrics {
  readonly clientWidth: number;
  readonly scrollLeft: number;
  readonly scrollWidth: number;
}

/**
 * An edge fades only when content continues past it, so a table flush left fades on
 * its right only, one scrolled into the middle fades on both, and a block that fits
 * fades nowhere.
 */
export function resolveScrollFadeEdges({
  clientWidth,
  scrollLeft,
  scrollWidth,
}: HorizontalScrollMetrics): ScrollFadeEdges {
  const overflow = scrollWidth - clientWidth;
  if (overflow <= EPSILON) {
    return "none";
  }
  const atStart = scrollLeft <= EPSILON;
  const atEnd = scrollLeft >= overflow - EPSILON;
  if (atStart && atEnd) {
    // Sub-pixel overflow: both edges are past, but nothing is meaningfully hidden.
    return "none";
  }
  if (atStart) {
    return "end";
  }
  if (atEnd) {
    return "start";
  }
  return "both";
}
