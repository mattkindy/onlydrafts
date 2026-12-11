import { describe, expect, it } from "vitest";

import type { Observation } from "../backtest/strata.js";
import {
  chanceMiss,
  clusteredCorrelation,
  recentWork,
  shrunkRate,
  splitByQuality,
  splitMiss,
  varianceShares,
} from "./workloadLine.js";

/** a repeatable stand-in for a random number, so the tests do not flake */
function seeded(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296 - 0.5;
  };
}

describe("recentWork", () => {
  it("reads the last game, the last four and the whole season", () => {
    const recent = recentWork([2, 4, 6, 8, 10, 12]);

    expect(recent.last).toBe(12);
    expect(recent.lastFour).toBe(9);
    expect(recent.all).toBe(7);
    expect(recent.games).toBe(6);
  });

  it("averages what there is when he has fewer than four games", () => {
    const recent = recentWork([5, 9]);

    expect(recent.last).toBe(9);
    expect(recent.lastFour).toBe(7);
    expect(recent.all).toBe(7);
  });

  it("has nothing to say with no earlier game", () => {
    const recent = recentWork([]);

    expect(recent.last).toBeNaN();
    expect(recent.lastFour).toBeNaN();
    expect(recent.all).toBeNaN();
    expect(recent.games).toBe(0);
  });
});

describe("splitMiss", () => {
  it("adds up to the miss exactly", () => {
    const input = { sideTotal: 70, share: 0.25, sideRecent: 60, shareRecent: 0.2, implied: 11 };
    const parts = splitMiss(input);

    expect(parts.volume + parts.share + parts.both + parts.usage)
      .toBeCloseTo(input.sideTotal * input.share - input.implied, 10);
    expect(parts.volume).toBeCloseTo(2, 10);
    expect(parts.share).toBeCloseTo(3, 10);
    expect(parts.both).toBeCloseTo(0.5, 10);
    expect(parts.usage).toBeCloseTo(1, 10);
  });

  it("puts a busy side with an unchanged role wholly on volume", () => {
    const parts = splitMiss({ sideTotal: 80, share: 0.2, sideRecent: 60, shareRecent: 0.2, implied: 12 });

    expect(parts.volume).toBeCloseTo(4, 10);
    expect(parts.share).toBeCloseTo(0, 10);
    expect(parts.both).toBeCloseTo(0, 10);
    expect(parts.usage).toBeCloseTo(0, 10);
  });

  it("puts a bigger role on a usual day wholly on share", () => {
    const parts = splitMiss({ sideTotal: 60, share: 0.3, sideRecent: 60, shareRecent: 0.2, implied: 12 });

    expect(parts.volume).toBeCloseTo(0, 10);
    expect(parts.share).toBeCloseTo(6, 10);
    expect(parts.both).toBeCloseTo(0, 10);
  });
});

describe("splitByQuality", () => {
  it("adds up to the miss and keeps the two apart", () => {
    const input = { workload: 14, counted: 10, rateRecent: 1.2, implied: 11 };
    const parts = splitByQuality(input);

    expect(parts.looks + parts.quality).toBeCloseTo(input.workload - input.implied, 10);
    expect(parts.looks).toBeCloseTo(1, 10);
    expect(parts.quality).toBeCloseTo(2, 10);
  });

  it("calls it all looks when each look was worth what his recent ones were", () => {
    const parts = splitByQuality({ workload: 12, counted: 10, rateRecent: 1.2, implied: 9 });

    expect(parts.looks).toBeCloseTo(3, 10);
    expect(parts.quality).toBeCloseTo(0, 10);
  });
});

describe("varianceShares", () => {
  it("adds up to one when the parts add up to the total", () => {
    const noise = seeded(3);
    const a = Array.from({ length: 400 }, () => noise() * 3);
    const b = Array.from({ length: 400 }, () => noise());
    const c = a.map((v) => -0.3 * v + noise());
    const total = a.map((v, i) => v + b[i]! + c[i]!);
    const shares = varianceShares(total, [a, b, c]);

    expect(shares[0]! + shares[1]! + shares[2]!).toBeCloseTo(1, 10);
    expect(shares[0]!).toBeGreaterThan(shares[1]!);
  });

  it("splits two independent parts by their variances", () => {
    const noise = seeded(5);
    const a = Array.from({ length: 20000 }, () => noise() * 2);
    const b = Array.from({ length: 20000 }, () => noise());
    const shares = varianceShares(a.map((v, i) => v + b[i]!), [a, b]);

    expect(shares[0]!).toBeCloseTo(0.8, 1);
    expect(shares[1]!).toBeCloseTo(0.2, 1);
  });

  it("gives a part that cancels another a negative share", () => {
    const noise = seeded(9);
    const a = Array.from({ length: 500 }, () => noise());
    const b = a.map((v) => -0.5 * v);
    const shares = varianceShares(a.map((v, i) => v + b[i]!), [a, b]);

    expect(shares[0]!).toBeCloseTo(2, 10);
    expect(shares[1]!).toBeCloseTo(-1, 10);
  });
});

describe("shrunkRate", () => {
  it("is the position's rate with nothing behind him", () => {
    expect(shrunkRate(0, 0, 0.9, 100)).toBeCloseTo(0.9, 10);
  });

  it("moves toward his own rate as his workload grows", () => {
    const little = shrunkRate(15, 10, 1, 100);
    const lots = shrunkRate(600, 400, 1, 100);

    expect(little).toBeGreaterThan(1);
    expect(little).toBeLessThan(1.1);
    expect(lots).toBeCloseTo(1.4, 10);
  });

  it("is his own rate with no shrink and the position's with all of it", () => {
    expect(shrunkRate(30, 20, 1, 0)).toBeCloseTo(1.5, 10);
    expect(shrunkRate(30, 20, 1, Infinity)).toBe(1);
  });

  it("falls back to the position when there is nothing to divide by", () => {
    expect(shrunkRate(3, -2, 0.95, 0)).toBe(0.95);
  });
});

describe("chanceMiss", () => {
  it("is two over e at a rate of one", () => {
    expect(chanceMiss(1)).toBeCloseTo(2 / Math.E, 10);
  });

  it("matches the miss added up outcome by outcome", () => {
    const rate = 6.4;
    let chance = Math.exp(-rate);
    let total = 0;

    for (let count = 0; count < 80; count++) {
      total += chance * Math.abs(count - rate);
      chance *= rate / (count + 1);
    }

    expect(chanceMiss(rate)).toBeCloseTo(total, 8);
  });

  it("grows with the rate, about as its square root", () => {
    expect(chanceMiss(16)).toBeGreaterThan(chanceMiss(4));
    expect(chanceMiss(16) / chanceMiss(4)).toBeCloseTo(2, 0);
  });

  it("is nothing for a player projected for nothing", () => {
    expect(chanceMiss(0)).toBe(0);
    expect(chanceMiss(NaN)).toBe(0);
  });
});

describe("clusteredCorrelation", () => {
  it("finds a correlation that is there and gives it a small error", () => {
    const noise = seeded(7);
    const rows: Observation[] = [];

    for (let week = 0; week < 30; week++) {
      for (let i = 0; i < 40; i++) {
        const x = noise();

        rows.push({ x, y: x + noise(), cluster: `w${week}` });
      }
    }

    const found = clusteredCorrelation(rows);

    // equal variances in the signal and the noise put it at one over root two
    expect(found.r).toBeCloseTo(Math.SQRT1_2, 1);
    expect(found.se).toBeGreaterThan(0);
    expect(found.se).toBeLessThan(0.05);
    expect(found.n).toBe(1200);
    expect(found.clusters).toBe(30);
  });

  it("is exactly one or minus one on a straight line", () => {
    const rows: Observation[] = [1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 3 - 2 * x, cluster: `w${x % 3}` }));

    expect(clusteredCorrelation(rows).r).toBeCloseTo(-1, 10);
  });

  it("widens the error when a week's rows move together", () => {
    const noise = seeded(11);
    const byWeek: Observation[] = [];

    for (let week = 0; week < 20; week++) {
      // each week has its own pull of x on y, which a row-by-row error would miss
      const pull = noise() * 3;

      for (let i = 0; i < 30; i++) {
        const x = noise();

        byWeek.push({ x, y: pull * x + noise(), cluster: `w${week}` });
      }
    }

    // the same rows dealt out across the clusters, so no cluster is one week
    const dealt = byWeek.map((o, i) => ({ ...o, cluster: `w${i % 20}` }));

    expect(clusteredCorrelation(byWeek).r).toBeCloseTo(clusteredCorrelation(dealt).r, 10);
    expect(clusteredCorrelation(byWeek).se).toBeGreaterThan(2 * clusteredCorrelation(dealt).se);
  });

  it("gives no error with two weeks, and no correlation with no spread", () => {
    const two: Observation[] = [
      { x: 1, y: 1, cluster: "a" }, { x: 2, y: 3, cluster: "a" },
      { x: 3, y: 2, cluster: "b" }, { x: 4, y: 5, cluster: "b" },
    ];

    expect(clusteredCorrelation(two).se).toBeNaN();
    expect(clusteredCorrelation(two).r).toBeGreaterThan(0);
    expect(clusteredCorrelation([
      { x: 1, y: 1, cluster: "a" }, { x: 1, y: 2, cluster: "b" }, { x: 1, y: 3, cluster: "c" },
    ]).r).toBeNaN();
  });
});
