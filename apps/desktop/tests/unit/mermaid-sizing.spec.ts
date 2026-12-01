import { expect, test } from "@playwright/test";
import {
  clampMermaidViewerOffset,
  isMermaidCodeClassName,
  layoutMermaidInline,
  parseMermaidSvgSize,
} from "../../src/features/conversation/mermaid-sizing";

test("parses the intrinsic size from a Mermaid SVG viewBox", () => {
  expect(
    parseMermaidSvgSize('<svg viewBox="0 0 240 96" style="max-width: 240px"><g /></svg>'),
  ).toEqual({ width: 240, height: 96 });
  expect(parseMermaidSvgSize('<svg width="180" height="320"></svg>')).toEqual({
    width: 180,
    height: 320,
  });
  expect(parseMermaidSvgSize('<svg width="100%" height="auto"></svg>')).toBeNull();
  expect(parseMermaidSvgSize("<svg></svg>")).toBeNull();
});

test("recognizes Mermaid fenced code classes", () => {
  expect(isMermaidCodeClassName("language-mermaid")).toBe(true);
  expect(isMermaidCodeClassName("lang language-mermaid extra")).toBe(true);
  expect(isMermaidCodeClassName("mermaid")).toBe(true);
  expect(isMermaidCodeClassName("language-typescript")).toBe(false);
  expect(isMermaidCodeClassName(undefined)).toBe(false);
});

test("fits compact diagrams without scaling up", () => {
  expect(
    layoutMermaidInline({
      size: { width: 240, height: 120 },
      availableWidth: 600,
      viewportHeight: 900,
    }),
  ).toEqual({ mode: "fit", maxHeight: 320, scale: 1, width: 240, height: 120 });
});

test("fits tall diagrams while the scaled text stays legible", () => {
  const layout = layoutMermaidInline({
    size: { width: 300, height: 400 },
    availableWidth: 600,
    viewportHeight: 900,
  });
  expect(layout.mode).toBe("fit");
  expect(layout.scale).toBeCloseTo(0.8);
  expect(layout.height).toBeCloseTo(320);
});

test("clips tall diagrams that would become unreadable", () => {
  const layout = layoutMermaidInline({
    size: { width: 300, height: 1000 },
    availableWidth: 600,
    viewportHeight: 900,
  });
  expect(layout.mode).toBe("clip");
  expect(layout.scale).toBeCloseTo(0.8);
  expect(layout.width).toBeCloseTo(240);
  expect(layout.height).toBeCloseTo(800);
});

test("keeps width-limited diagrams whole even when small", () => {
  const layout = layoutMermaidInline({
    size: { width: 1200, height: 120 },
    availableWidth: 600,
    viewportHeight: 900,
  });
  expect(layout.mode).toBe("fit");
  expect(layout.scale).toBeCloseTo(0.5);
  expect(layout.width).toBeCloseTo(600);
});

test("uses a viewport-relative height cap on short windows", () => {
  const layout = layoutMermaidInline({
    size: { width: 200, height: 400 },
    availableWidth: 600,
    viewportHeight: 500,
  });
  expect(layout.maxHeight).toBe(200);
  expect(layout.mode).toBe("clip");
  expect(layout.scale).toBeCloseTo(0.8);
});

test("clamps viewer panning so part of the diagram stays visible", () => {
  const input = {
    size: { width: 1000, height: 600 },
    fitScale: 1,
    zoom: 1,
    viewport: { width: 800, height: 600 },
  };
  expect(clampMermaidViewerOffset({ x: 5000, y: -5000 }, input)).toEqual({
    x: 804,
    y: -504,
  });
  expect(clampMermaidViewerOffset({ x: -5000, y: 5000 }, input)).toEqual({
    x: -804,
    y: 504,
  });
  expect(clampMermaidViewerOffset({ x: 24, y: -18 }, input)).toEqual({ x: 24, y: -18 });
});

test("tightens viewer pan bounds as zoom increases", () => {
  const offset = clampMermaidViewerOffset(
    { x: 10_000, y: 0 },
    {
      size: { width: 400, height: 300 },
      fitScale: 0.5,
      zoom: 2,
      viewport: { width: 800, height: 600 },
    },
  );
  expect(offset.x).toBe(504);
  expect(offset.y).toBe(0);
});

test("leaves the offset untouched when the diagram has no measurable size", () => {
  expect(
    clampMermaidViewerOffset(
      { x: 123, y: -45 },
      {
        size: null,
        fitScale: 1,
        zoom: 1,
        viewport: { width: 800, height: 600 },
      },
    ),
  ).toEqual({ x: 123, y: -45 });
});
