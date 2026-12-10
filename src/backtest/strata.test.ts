import { describe, expect, it } from "vitest";

import { adjustedP, clusteredSlope, twoSidedP, type Observation } from "./strata.js";

/** a repeatable stand-in for a random number, so the tests do not flake */
function seeded(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296 - 0.5;
  };
}

describe("clusteredSlope", () => {
  it("finds a slope that is there and gives it a small error", () => {
    const noise = seeded(7);
    const rows: Observation[] = [];

    for (let week = 0; week < 30; week++) {
      for (let i = 0; i < 40; i++) {
        const x = noise() * 4;

        rows.push({ x, y: 0.5 * x + noise(), cluster: `w${week}` });
      }
    }

    const effect = clusteredSlope(rows);

    expect(effect.slope).toBeCloseTo(0.5, 1);
    expect(effect.z).toBeGreaterThan(10);
    expect(effect.n).toBe(1200);
    expect(effect.clusters).toBe(30);
  });

  it("widens the error when a week's rows move together", () => {
    const noise = seeded(11);
    const together: Observation[] = [];
    const apart: Observation[] = [];

    for (let week = 0; week < 30; week++) {
      const weekX = noise() * 4;
      const weekY = noise() * 4;

      for (let i = 0; i < 40; i++) {
        // the same x and nearly the same y for the whole week: 30 real points, not 1200
        together.push({ x: weekX, y: weekY + noise() * 0.01, cluster: `w${week}` });
        apart.push({ x: noise() * 4, y: noise() * 4, cluster: `w${week}` });
      }
    }

    expect(clusteredSlope(together).se).toBeGreaterThan(3 * clusteredSlope(apart).se);
  });

  it("answers NaN without enough clusters or any spread", () => {
    expect(clusteredSlope([{ x: 1, y: 1, cluster: "a" }, { x: 2, y: 2, cluster: "b" }]).se).toBeNaN();
    expect(clusteredSlope([
      { x: 1, y: 1, cluster: "a" }, { x: 1, y: 2, cluster: "b" }, { x: 1, y: 3, cluster: "c" },
    ]).slope).toBeNaN();
  });
});

describe("twoSidedP", () => {
  it("matches the normal table", () => {
    expect(twoSidedP(1.96)).toBeCloseTo(0.05, 3);
    expect(twoSidedP(-2.576)).toBeCloseTo(0.01, 3);
    expect(twoSidedP(0)).toBeCloseTo(1, 6);
  });
});

describe("adjustedP", () => {
  it("steps up as Benjamini and Hochberg do", () => {
    // sorted p times m over rank: .005*4/1, .02*4/2, .03*4/3, .5*4/4, then the running minimum from the top
    const out = adjustedP([0.02, 0.5, 0.005, 0.03]);

    expect(out[2]).toBeCloseTo(0.02, 10);
    expect(out[0]).toBeCloseTo(0.04, 10);
    expect(out[3]).toBeCloseTo(0.04, 10);
    expect(out[1]).toBeCloseTo(0.5, 10);
  });

  it("leaves a test with no p out of the count", () => {
    const out = adjustedP([0.01, NaN, 0.04]);

    expect(out[1]).toBeNaN();
    expect(out[0]).toBeCloseTo(0.02, 10);
    expect(out[2]).toBeCloseTo(0.04, 10);
  });
});
