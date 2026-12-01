export interface MermaidDiagramSize {
  readonly width: number;
  readonly height: number;
}

export interface MermaidInlineLayout {
  /** `fit` shows the whole diagram; `clip` keeps a readable crop of a tall one. */
  readonly mode: "fit" | "clip";
  readonly maxHeight: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

export interface MermaidViewerViewport {
  readonly width: number;
  readonly height: number;
}

export interface MermaidViewerOffset {
  readonly x: number;
  readonly y: number;
}

export const MERMAID_INLINE_MAX_HEIGHT = 320;
export const MERMAID_INLINE_VIEWPORT_FRACTION = 0.4;
export const MERMAID_MIN_LEGIBLE_SCALE = 0.65;
export const MERMAID_CLIPPED_PREVIEW_SCALE = 0.8;
export const MERMAID_MIN_VISIBLE_SIZE = 96;

const NUMBER = "[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?";
const VIEW_BOX = new RegExp(
  `viewBox\\s*=\\s*["']\\s*(${NUMBER})\\s+(${NUMBER})\\s+(${NUMBER})\\s+(${NUMBER})\\s*["']`,
  "i",
);

/** Parses the intrinsic diagram size Mermaid writes into its SVG. */
export function parseMermaidSvgSize(svg: string): MermaidDiagramSize | null {
  const viewBox = VIEW_BOX.exec(svg);
  if (viewBox) {
    return size(Number(viewBox[3]), Number(viewBox[4]));
  }
  return size(numericAttribute(svg, "width"), numericAttribute(svg, "height"));
}

export function isMermaidCodeClassName(className: unknown): boolean {
  if (typeof className !== "string") {
    return false;
  }
  return /(^|\s)language-mermaid(\s|$)/.test(className) || /(^|\s)mermaid(\s|$)/.test(className);
}

/**
 * Chooses the inline presentation from the diagram's intrinsic dimensions.
 *
 * The preview defaults to a complete fit. A tall diagram that would become
 * unreadable is clipped at a slightly reduced width-fit scale instead; height
 * is the only case where cropping helps, so width-limited diagrams show in full.
 */
export function layoutMermaidInline({
  size,
  availableWidth,
  viewportHeight,
}: {
  readonly size: MermaidDiagramSize | null;
  readonly availableWidth: number;
  readonly viewportHeight: number;
}): MermaidInlineLayout {
  const maxHeight = Math.max(
    160,
    Math.min(MERMAID_INLINE_MAX_HEIGHT, viewportHeight * MERMAID_INLINE_VIEWPORT_FRACTION),
  );
  if (!size || size.width <= 0 || size.height <= 0 || availableWidth <= 0) {
    return { mode: "fit", maxHeight, scale: 1, width: size?.width ?? 0, height: size?.height ?? 0 };
  }

  const widthScale = Math.min(1, availableWidth / size.width);
  const heightScale = maxHeight / size.height;
  const fitScale = Math.min(widthScale, heightScale);
  const heightIsLimiting = heightScale < widthScale;
  const mode = fitScale >= MERMAID_MIN_LEGIBLE_SCALE || !heightIsLimiting ? "fit" : "clip";
  const scale =
    mode === "clip"
      ? Math.min(
          widthScale,
          Math.max(MERMAID_MIN_LEGIBLE_SCALE, widthScale * MERMAID_CLIPPED_PREVIEW_SCALE),
        )
      : fitScale;

  return {
    mode,
    maxHeight,
    scale,
    width: size.width * scale,
    height: size.height * scale,
  };
}

/** Keeps a panned, zoomed diagram at least `MERMAID_MIN_VISIBLE_SIZE` px on screen. */
export function clampMermaidViewerOffset(
  offset: MermaidViewerOffset,
  {
    size,
    fitScale,
    zoom,
    viewport,
  }: {
    readonly size: MermaidDiagramSize | null;
    readonly fitScale: number;
    readonly zoom: number;
    readonly viewport: MermaidViewerViewport;
  },
): MermaidViewerOffset {
  if (!size || viewport.width <= 0 || viewport.height <= 0) {
    return { x: offset.x, y: offset.y };
  }
  return {
    x: clampAxis(offset.x, viewport.width, (size.width * fitScale * zoom) / 2),
    y: clampAxis(offset.y, viewport.height, (size.height * fitScale * zoom) / 2),
  };
}

function clampAxis(offset: number, viewportSize: number, halfSize: number): number {
  const min = MERMAID_MIN_VISIBLE_SIZE - viewportSize / 2 - halfSize;
  const max = viewportSize / 2 - MERMAID_MIN_VISIBLE_SIZE + halfSize;
  return min > max ? 0 : Math.min(max, Math.max(min, offset));
}

function size(width: number, height: number): MermaidDiagramSize | null {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? { width, height }
    : null;
}

function numericAttribute(svg: string, name: string): number {
  const match = new RegExp(`${name}\\s*=\\s*["']\\s*(${NUMBER})`, "i").exec(svg);
  return match ? Number(match[1]) : Number.NaN;
}
