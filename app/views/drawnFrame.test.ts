import { describe, expect, it } from "vitest";

import { CHART_MOST, drawnHeight, drawnWidth } from "./drawnFrame.ts";

describe("the size a chart is drawn at", () => {
  it("takes its column's width, from its usual width up to the cap", () => {
    expect(drawnWidth(358, 340, CHART_MOST)).toBe(358);
    expect(drawnWidth(992, 340, CHART_MOST)).toBe(CHART_MOST);
    // narrower than usual: drawn at the usual width and scaled down to fit
    expect(drawnWidth(300, 340, CHART_MOST)).toBe(340);
  });

  it("grows its height by a quarter of the width it gained", () => {
    expect(drawnHeight(340, { w: 340, h: 178 })).toBe(178);
    expect(drawnHeight(640, { w: 340, h: 178 })).toBe(253);
    expect(drawnHeight(300, { w: 340, h: 178 })).toBe(178);
  });
});
