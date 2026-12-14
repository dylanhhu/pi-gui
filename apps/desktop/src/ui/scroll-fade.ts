/** Sub-pixel slack: layout widths and scroll offsets are fractional on scaled displays. */
const EPSILON = 1;

/**
 * The edges a scroller should fade. Values name the faded edges, not the scrolled
 * position: a block flush with its start fades its `end` edge.
 */
export type ScrollFadeEdges = "none" | "start" | "end" | "both";

export interface HorizontalScrollMetrics {
  readonly clientWidth: number;
  readonly scrollLeft: number;
  readonly scrollWidth: number;
}

export interface VerticalScrollMetrics {
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly scrollTop: number;
}

function resolveEdges(overflow: number, offset: number): ScrollFadeEdges {
  if (overflow <= EPSILON) {
    return "none";
  }
  const atStart = offset <= EPSILON;
  const atEnd = offset >= overflow - EPSILON;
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
  return resolveEdges(scrollWidth - clientWidth, scrollLeft);
}

/**
 * The vertical counterpart: a transcript at its top fades its bottom edge, one in the
 * middle fades both, one at the bottom fades its top, and one that fits fades nowhere.
 */
export function resolveVerticalScrollFadeEdges({
  clientHeight,
  scrollHeight,
  scrollTop,
}: VerticalScrollMetrics): ScrollFadeEdges {
  return resolveEdges(scrollHeight - clientHeight, scrollTop);
}
