import { describe, expect, it } from "vitest";

import { correctionTotal, lineCorrection } from "./lineCorrection.js";

describe("what the published lines underweight", () => {
  it("lifts a favourite's back and drops an underdog's", () => {
    const favoured = lineCorrection("RB", { spread: 7 });
    const underdog = lineCorrection("RB", { spread: -7 });

    expect(favoured.spread).toBeCloseTo(0.0705 * 7, 2);
    expect(lineCorrection("RB", { spread: 0 })).toEqual({});
    expect(underdog.spread).toBeLessThan(0);
  });

  it("drops a receiver who is questionable and limited, and leaves a cleared one alone", () => {
    const flagged = lineCorrection("WR", { limitedPractice: true, questionable: true });

    expect(flagged.practice).toBeCloseTo(-0.42, 2);
    expect(flagged.questionable).toBeCloseTo(-0.7, 2);
    expect(lineCorrection("WR", { limitedPractice: false, questionable: false })).toEqual({});
  });

  it("reads the wind only at quarterback and receiver", () => {
    expect(lineCorrection("QB", { wind: 20 }).wind).toBeCloseTo(-0.104 * (20 - 4.865), 2);
    expect(lineCorrection("QB", { wind: 0 }).wind).toBeGreaterThan(0);
    expect(lineCorrection("TE", { wind: 20 }).wind).toBeUndefined();
    expect(lineCorrection("RB", { wind: 20 }).wind).toBeUndefined();
  });

  it("does not read the report for a quarterback", () => {
    expect(lineCorrection("QB", { questionable: true, limitedPractice: true })).toEqual({});
  });

  it("adds nothing for what it was not told", () => {
    expect(lineCorrection("WR", {})).toEqual({});
    expect(lineCorrection("K", { spread: 10, wind: 25 })).toEqual({});
  });

  it("shrinks with a line under the five points it was fitted on", () => {
    expect(lineCorrection("RB", { spread: -10 }, 10).spread).toBeCloseTo(-0.7, 2);
    expect(lineCorrection("RB", { spread: -10 }, 2.5).spread).toBeCloseTo(-0.35, 2);
    expect(lineCorrection("RB", { spread: -10 }, 0)).toEqual({});
  });

  it("adds the parts up", () => {
    expect(correctionTotal({ spread: 0.4, wind: -1.1 })).toBeCloseTo(-0.7, 6);
    expect(correctionTotal({})).toBe(0);
  });
});
