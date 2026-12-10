import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import DOMPurify from "dompurify";
import type { ThemeTokens } from "../../../contracts/theme";
import { useActiveTheme } from "../../ui/active-theme";
import { trapDialogFocus } from "../../ui/dialog-focus";
import {
  clampMermaidViewerOffset,
  layoutMermaidInline,
  parseMermaidSvgSize,
  type MermaidDiagramSize,
  type MermaidViewerOffset,
} from "./mermaid-sizing";

type MermaidModule = typeof import("mermaid").default;

type RenderState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly svg: string; readonly size: MermaidDiagramSize | null };

let mermaidPromise: Promise<MermaidModule> | null = null;
let renderQueue: Promise<unknown> = Promise.resolve();
let renderSequence = 0;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
// Trackpad pinch arrives as a ctrlKey wheel event with small deltas; this
// coefficient keeps the gesture lively without making small movements jumpy.
const PINCH_ZOOM_GAIN = 0.006;
const VIEWER_PADDING_X = 96;
const VIEWER_PADDING_Y = 144;

export const MermaidDiagram = memo(function MermaidDiagram({ code }: { readonly code: string }) {
  const theme = useActiveTheme();
  const tokens = theme.tokens;
  const [state, setState] = useState<RenderState>({ status: "loading" });
  const [open, setOpen] = useState(false);
  const [availableWidth, setAvailableWidth] = useState(0);
  const viewport = useViewport();
  const previewRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const element = previewRef.current;
    if (!element) {
      return;
    }
    const measure = () => setAvailableWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [state.status]);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    void renderMermaidSvg(code, tokens)
      .then((svg) => {
        if (!cancelled) {
          setState({ status: "ready", svg, size: parseMermaidSvgSize(svg) });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: "error" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [code, tokens]);

  const layout = useMemo(
    () =>
      layoutMermaidInline({
        size: state.status === "ready" ? state.size : null,
        availableWidth,
        viewportHeight: viewport.height,
      }),
    [state, availableWidth, viewport.height],
  );

  if (state.status !== "ready") {
    return (
      <pre
        className="mermaid-diagram__fallback"
        data-state={state.status}
        data-testid="mermaid-diagram"
      >
        <code>{code}</code>
      </pre>
    );
  }

  const canvasStyle: CSSProperties = {
    width: layout.width > 0 ? `${layout.width}px` : "100%",
    height: layout.height > 0 ? `${layout.height}px` : undefined,
  };
  const frameStyle: CSSProperties | undefined =
    layout.mode === "clip" ? { maxHeight: `${layout.maxHeight}px` } : undefined;

  return (
    <>
      <div
        className="mermaid-diagram"
        data-mode={layout.mode}
        data-state="ready"
        data-testid="mermaid-diagram"
        ref={previewRef}
      >
        <button
          aria-label="Expand diagram"
          className="mermaid-diagram__trigger"
          data-testid="mermaid-expand"
          ref={triggerRef}
          style={frameStyle}
          type="button"
          onClick={() => setOpen(true)}
        >
          <span
            className="mermaid-diagram__canvas"
            dangerouslySetInnerHTML={{ __html: state.svg }}
            style={canvasStyle}
          />
        </button>
        {layout.mode === "clip" ? (
          <span aria-hidden="true" className="mermaid-diagram__fade" data-testid="mermaid-fade" />
        ) : null}
        <span aria-hidden="true" className="mermaid-diagram__expand">
          Expand
        </span>
      </div>
      {open ? (
        <MermaidViewer
          size={state.size}
          svg={state.svg}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
});

function MermaidViewer({
  size,
  svg,
  onClose,
}: {
  readonly size: MermaidDiagramSize | null;
  readonly svg: string;
  readonly onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const zoomRef = useRef(1);
  const dragRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const viewport = useViewport();

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const fitScale = useMemo(() => {
    if (!size) {
      return 1;
    }
    return Math.max(
      0.05,
      Math.min(
        1,
        (viewport.width - VIEWER_PADDING_X) / size.width,
        (viewport.height - VIEWER_PADDING_Y) / size.height,
      ),
    );
  }, [size, viewport]);

  const clampOffset = useCallback(
    (offset: MermaidViewerOffset, zoomValue: number) =>
      clampMermaidViewerOffset(offset, { size, fitScale, zoom: zoomValue, viewport }),
    [fitScale, size, viewport],
  );

  const applyZoom = useCallback(
    (nextZoom: number, clientX?: number, clientY?: number) => {
      const previous = zoomRef.current;
      const bounded = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
      const ratio = bounded / previous;
      zoomRef.current = bounded;
      setZoom(bounded);
      setOffset((current) => {
        const moved =
          clientX !== undefined && clientY !== undefined && ratio !== 1
            ? zoomOffset(current, ratio, clientX, clientY, viewport.width, viewport.height)
            : current;
        return clampOffset(moved, bounded);
      });
    },
    [clampOffset, viewport],
  );

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        applyZoom(
          zoomRef.current * Math.exp(-event.deltaY * PINCH_ZOOM_GAIN),
          event.clientX,
          event.clientY,
        );
      } else {
        setOffset((current) =>
          clampOffset(
            { x: current.x - event.deltaX, y: current.y - event.deltaY },
            zoomRef.current,
          ),
        );
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [applyZoom, clampOffset]);

  const zoomBy = (factor: number) => applyZoom(zoomRef.current * factor);
  const reset = () => {
    zoomRef.current = 1;
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      trapDialogFocus(event, dialogRef.current);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomBy(1.25);
      return;
    }
    if (event.key === "-") {
      event.preventDefault();
      zoomBy(0.8);
      return;
    }
    if (event.key === "0") {
      event.preventDefault();
      reset();
      return;
    }
    const panStep = 32;
    const pan = {
      ArrowLeft: { x: panStep, y: 0 },
      ArrowRight: { x: -panStep, y: 0 },
      ArrowUp: { x: 0, y: panStep },
      ArrowDown: { x: 0, y: -panStep },
    }[event.key];
    if (pan) {
      event.preventDefault();
      setOffset((current) =>
        clampOffset({ x: current.x + pan.x, y: current.y + pan.y }, zoomRef.current),
      );
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    setOffset(
      clampOffset(
        {
          x: drag.offsetX + event.clientX - drag.x,
          y: drag.offsetY + event.clientY - drag.y,
        },
        zoomRef.current,
      ),
    );
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    event.currentTarget.releasePointerCapture(event.pointerId);
    dragRef.current = null;
  };

  const stageStyle: CSSProperties = {
    transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
    width: size?.width ? `${size.width * fitScale}px` : "min(100%, 1200px)",
    height: size?.height ? `${size.height * fitScale}px` : undefined,
  };

  return createPortal(
    <div
      aria-label="Expanded Mermaid diagram"
      aria-modal="true"
      className="mermaid-viewer"
      data-testid="mermaid-viewer"
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="mermaid-viewer__stage"
        data-offset-x={offset.x}
        data-offset-y={offset.y}
        data-scale={fitScale * zoom}
        data-testid="mermaid-viewer-stage"
        style={stageStyle}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="mermaid-viewer__canvas" dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      <button
        aria-label="Close diagram"
        className="mermaid-viewer__close"
        ref={closeRef}
        type="button"
        onClick={onClose}
      >
        ×
      </button>
      <div className="mermaid-viewer__toolbar" role="group" aria-label="Diagram zoom controls">
        <button aria-label="Zoom out" type="button" onClick={() => zoomBy(0.8)}>
          −
        </button>
        <span data-testid="mermaid-viewer-zoom">{Math.round(fitScale * zoom * 100)}%</span>
        <button aria-label="Zoom in" type="button" onClick={() => zoomBy(1.25)}>
          +
        </button>
        <button aria-label="Fit diagram" type="button" onClick={reset}>
          Fit
        </button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Width a node label wraps at, in CSS pixels.
 *
 * Upstream defaults this to 120px, narrower than most node labels an assistant writes:
 * "DesktopAppStore" breaks after eleven characters. The text has no break opportunity
 * there, so the wrap lands mid-word and a realistic flowchart collapses into a
 * two-hundred-pixel column of stacked fragments. 280px holds a typical label on one line
 * and still fits two long ones side by side within the transcript measure.
 */
const LABEL_WRAP_WIDTH = 280;

function mermaidConfig(tokens?: ThemeTokens) {
  return {
    startOnLoad: false,
    securityLevel: "strict" as const,
    htmlLabels: false,
    // The transcript shows its own fallback for a diagram it cannot parse. Mermaid's
    // error renderer is not used, and asking for it would draw into a temporary node
    // it appends to the render host and then leaves behind on the parse-error path.
    suppressErrorRendering: true,
    theme: "base" as const,
    // Each diagram family that wraps node labels reads the width from its own block.
    flowchart: { wrappingWidth: LABEL_WRAP_WIDTH },
    agentflow: { wrappingWidth: LABEL_WRAP_WIDTH },
    state: { wrappingWidth: LABEL_WRAP_WIDTH },
    usecase: { wrappingWidth: LABEL_WRAP_WIDTH },
    ...(tokens ? { themeVariables: themeVariables(tokens) } : {}),
  };
}

function themeVariables(tokens: ThemeTokens) {
  return {
    background: tokens["--main"] ?? "transparent",
    primaryColor: tokens["--surface-muted"] ?? tokens["--surface"] ?? "#ffffff",
    primaryTextColor: tokens["--text-strong"] ?? "#111111",
    primaryBorderColor: tokens["--line-strong"] ?? "#888888",
    lineColor: tokens["--muted-strong"] ?? "#666666",
    secondaryColor: tokens["--surface"] ?? "#ffffff",
    tertiaryColor: tokens["--code-block-bg"] ?? "transparent",
    textColor: tokens["--text"] ?? tokens["--text-strong"] ?? "#111111",
    fontFamily: "var(--font-mono)",
  };
}

function renderMermaidSvg(code: string, tokens: ThemeTokens): Promise<string> {
  return enqueueMermaidRender(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize(mermaidConfig(tokens));
    const id = `pi-mermaid-${++renderSequence}`;
    const host = createMermaidRenderHost();
    try {
      const { svg } = await mermaid.render(id, code, host);
      return DOMPurify.sanitize(svg);
    } finally {
      // The host is the only place Mermaid can leave a node: a render that never reaches
      // its own cleanup still goes away with it.
      host.remove();
    }
  });
}

/**
 * Host for one Mermaid render.
 *
 * Mermaid draws through a temporary node it appends to the container it is handed,
 * defaulting to <body>. In <body> that node sits below the app in normal flow, so for the
 * duration of a render the document is taller than the window: the window flashes a root
 * scrollbar and the whole transcript shifts sideways, which reads as a glitch while
 * scrolling a long thread whose rows mount their diagrams on demand.
 *
 * Rendering into a fixed, hidden host keeps the laid-out measurement tree Mermaid needs
 * (visibility, not display) without contributing anything to document flow.
 */
function createMermaidRenderHost(): HTMLDivElement {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.setAttribute("data-testid", "mermaid-render-host");
  host.style.cssText = [
    "position: fixed",
    "top: 0",
    "left: 0",
    // Match the width Mermaid would have measured against in <body>, so percentage-sized
    // diagram internals lay out the same way. A hidden window can report no width at all;
    // Mermaid still needs one to lay the diagram out against.
    `width: ${Math.max(document.documentElement.clientWidth, 320)}px`,
    "height: 0",
    "overflow: hidden",
    "visibility: hidden",
  ].join(";");
  document.body.append(host);
  return host;
}

function loadMermaid(): Promise<MermaidModule> {
  mermaidPromise ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize(mermaidConfig());
    return mermaid;
  });
  return mermaidPromise;
}

function enqueueMermaidRender<T>(task: () => Promise<T>): Promise<T> {
  const result = renderQueue.then(task, task);
  renderQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function useViewport(): { readonly width: number; readonly height: number } {
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  useEffect(() => {
    const measure = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return viewport;
}

function zoomOffset(
  offset: { readonly x: number; readonly y: number },
  ratio: number,
  clientX: number,
  clientY: number,
  viewportWidth: number,
  viewportHeight: number,
): { readonly x: number; readonly y: number } {
  const centerX = viewportWidth / 2;
  const centerY = viewportHeight / 2;
  const pointerX = clientX - centerX;
  const pointerY = clientY - centerY;
  return {
    x: pointerX - (pointerX - offset.x) * ratio,
    y: pointerY - (pointerY - offset.y) * ratio,
  };
}
