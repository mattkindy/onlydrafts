import { describe, expect, it } from "vitest";
import {
  blendPoints, debiasedSleeper, fitBlendWeight, mixSaid, publishedLine, SHIPPED_BLEND_WEIGHT,
  SHIPPED_MIX, SLEEPER_QB_PRIOR, SLEEPER_QB_PRIOR_WEEKS, sleeperQbBias, type BlendEntry,
} from "./sleeperBlend.js";

describe("blendPoints", () => {
  it("keeps ours at weight zero and theirs at weight one", () => {
    expect(blendPoints(10, 20, 0)).toBe(10);
    expect(blendPoints(10, 20, 1)).toBe(20);
  });

  it("averages the two at half", () => {
    expect(blendPoints(10, 20, 0.5)).toBe(15);
  });
});

/** one slate where sleeper ranks the players correctly and ours does not */
const sleeperIsRight: BlendEntry[] = [
  { ours: 20, sleeper: 5, actual: 5 },
  { ours: 5, sleeper: 20, actual: 25 },
];

const oursIsRight: BlendEntry[] = [
  { ours: 20, sleeper: 5, actual: 25 },
  { ours: 5, sleeper: 20, actual: 5 },
];

describe("fitBlendWeight", () => {
  it("leans on sleeper when only sleeper gets the calls right", () => {
    const weight = fitBlendWeight([sleeperIsRight]);
    expect(weight).toBeGreaterThan(0.5);
    expect(blendPoints(20, 5, weight)).toBeLessThan(blendPoints(5, 20, weight));
  });

  it("keeps everything on ours when only ours gets the calls right", () => {
    expect(fitBlendWeight([oursIsRight])).toBe(0);
  });

  it("takes the smaller weight when the two are tied", () => {
    expect(fitBlendWeight([sleeperIsRight, oursIsRight])).toBe(0);
  });

  it("counts every slate it is given", () => {
    const weight = fitBlendWeight([sleeperIsRight, sleeperIsRight, oursIsRight]);
    expect(weight).toBeGreaterThan(0.5);
  });
});

describe("sleeperQbBias", () => {
  it("takes off the past seasons' figure before a week is played", () => {
    expect(sleeperQbBias([])).toBe(SLEEPER_QB_PRIOR);
  });

  it("moves toward what this season shows, the prior counting as so many weeks", () => {
    const season = Array.from({ length: SLEEPER_QB_PRIOR_WEEKS }, () => 0.8);

    expect(sleeperQbBias(season)).toBeCloseTo((SLEEPER_QB_PRIOR + 0.8) / 2, 6);
    expect(sleeperQbBias([...season, ...season, ...season]))
      .toBeCloseTo((SLEEPER_QB_PRIOR + 3 * 0.8) / 4, 6);
  });

  it("is taken off quarterbacks only", () => {
    expect(debiasedSleeper("QB", 20, 1.2)).toBeCloseTo(18.8, 6);
    expect(debiasedSleeper("WR", 20, 1.2)).toBe(20);
    expect(debiasedSleeper("QB", 20)).toBeCloseTo(20 - SLEEPER_QB_PRIOR, 6);
  });
});

describe("publishedLine", () => {
  it("is the two-way blend for a player ESPN has no number for", () => {
    expect(publishedLine(10, 14)).toBeCloseTo(blendPoints(10, 14, SHIPPED_BLEND_WEIGHT), 6);
  });

  it("mixes the three where ESPN has one, a tenth of it ours", () => {
    expect(publishedLine(10, 14, 16)).toBeCloseTo(1 + 6.3 + 7.2, 6);
  });

  it("counts an ESPN zero as a number, not as a missing one", () => {
    expect(publishedLine(10, 14, 0)).toBeCloseTo(1 + 6.3, 6);
  });

  it("has shares that add to one", () => {
    expect(SHIPPED_MIX.ours + SHIPPED_MIX.sleeper + SHIPPED_MIX.espn).toBeCloseTo(1, 9);
  });
});

describe("mixSaid", () => {
  it("writes down the shares publishedLine uses, and what comes off a quarterback", () => {
    expect(mixSaid(0.9641)).toEqual({
      ours: SHIPPED_MIX.ours,
      sleeper: SHIPPED_MIX.sleeper,
      espn: SHIPPED_MIX.espn,
      sleeperAlone: SHIPPED_BLEND_WEIGHT,
      qbOff: 0.96,
    });
  });
});
