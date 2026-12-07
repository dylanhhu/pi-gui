import { expect, test } from "@playwright/test";
import { resolveScrollFadeEdges } from "../../src/ui/scroll-fade";

test("fades no edge for a block that fits its container", () => {
  expect(resolveScrollFadeEdges({ clientWidth: 400, scrollLeft: 0, scrollWidth: 400 })).toBe(
    "none",
  );
  expect(
    resolveScrollFadeEdges({ clientWidth: 400, scrollLeft: 0, scrollWidth: 400.6 }),
    "sub-pixel overflow is not a clipped edge",
  ).toBe("none");
});

test("fades the edge that still hides content", () => {
  const overflow = { clientWidth: 400, scrollWidth: 900 };
  expect(resolveScrollFadeEdges({ ...overflow, scrollLeft: 0 })).toBe("end");
  expect(resolveScrollFadeEdges({ ...overflow, scrollLeft: 250 })).toBe("both");
  expect(resolveScrollFadeEdges({ ...overflow, scrollLeft: 500 })).toBe("start");
});

test("treats rounding at the scroll limits as flush", () => {
  const overflow = { clientWidth: 400, scrollWidth: 900 };
  expect(resolveScrollFadeEdges({ ...overflow, scrollLeft: 0.4 })).toBe("end");
  expect(resolveScrollFadeEdges({ ...overflow, scrollLeft: 499.6 })).toBe("start");
  expect(resolveScrollFadeEdges({ ...overflow, scrollLeft: 2 })).toBe("both");
});

test("fades nothing while a scroll container is still growing into its width", () => {
  // Streaming content can report a scroll range before the container has a width.
  expect(resolveScrollFadeEdges({ clientWidth: 0, scrollLeft: 0, scrollWidth: 0 })).toBe("none");
});
