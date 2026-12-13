import { describe, expect, it } from "vitest";

import { STANDARD_DEFENCE } from "./defenceExtras.ts";
import {
  allowedOf, bracketOf, bracketPay, defenceLiveOf, defenceToCome,
  stillToAllow, TYPICAL_BRACKETS,
} from "./liveDefence.ts";
import { liveDraws, type GameState } from "./matchups.ts";
import type { SlateRow } from "./slate.ts";

const mean = (its: number[]) => its.reduce((a, b) => a + b, 0) / its.length;

/** the Raiders' week 14 line, parts and all */
const PARTS = {
  pts_allow_0: 0.012, pts_allow_1_6: 0.0446, pts_allow_7_13: 0.1558,
  pts_allow_14_20: 0.2827, pts_allow_21_27: 0.2852, pts_allow_28_34: 0.1601,
  pts_allow_35p: 0.0595, sack: 3.2061, int: 0.721, fum_rec: 0.5987,
  def_td: 0.0271, safe: 0.013, blk_kick: 0.0415,
};

const defence = (blend: number): SlateRow => ({
  playerId: "LV", name: "LV", position: "DEF", team: "LV", opponent: "v LAC",
  home: true, ours: blend, sleeper: blend, blend,
  floor: 1, q1: 4, q3: 10, ceiling: 14,
  catches: 0, questionable: false, ruledOut: false,
  gamesMissedRecent: 0, absenceShare: 0, parts: PARTS,
});

describe("the brackets", () => {
  it("puts a score in the bracket that holds it", () => {
    expect(bracketOf(0)).toBe("pts_allow_0");
    expect(bracketOf(6)).toBe("pts_allow_1_6");
    expect(bracketOf(7)).toBe("pts_allow_7_13");
    expect(bracketOf(20)).toBe("pts_allow_14_20");
    expect(bracketOf(34)).toBe("pts_allow_28_34");
    expect(bracketOf(35)).toBe("pts_allow_35p");
    expect(bracketPay(0, {})).toBe(10);
    expect(bracketPay(17, { pts_allow_14_20: 2 })).toBe(2);
  });

  it("reads about 21 points against off the Raiders' line, 23 off a typical one", () => {
    expect(allowedOf(PARTS)).toBeCloseTo(20.6, 0);
    expect(allowedOf(TYPICAL_BRACKETS)).toBeCloseTo(23, 0);
  });
});

describe("stillToAllow", () => {
  it("adds up to one, around the points asked for", () => {
    const totals = stillToAllow(21);
    const chance = totals.reduce((s, [, p]) => s + p, 0);
    const points = totals.reduce((s, [n, p]) => s + n * p, 0);

    expect(chance).toBeCloseTo(1, 5);
    expect(points).toBeCloseTo(21, 1);
    expect(totals[0]).toEqual([0, expect.any(Number)]);
  });

  it("is nothing more with no time left", () => {
    expect(stillToAllow(0)).toEqual([[0, 1]]);
  });
});

describe("defenceToCome", () => {
  const weeks = [2, 5, 7, 9, 14];
  const us = [0.1, 0.3, 0.5, 0.7, 0.9];

  it("gives back the pregame week at kickoff, with the shutout's 10 already in", () => {
    const live = defenceLiveOf(PARTS, undefined,
      { points: 10, stats: { kind: "defence", line: { allowed: 0, sacks: 0, picks: 0, recovered: 0, defTd: 0 } } },
      1);
    const toCome = defenceToCome(weeks, us, live);

    toCome.forEach((n, i) => expect(10 + n).toBeCloseTo(weeks[i]!, 9));
  });

  it("has nothing left to add once the clock is out", () => {
    const live = defenceLiveOf(PARTS, undefined,
      { points: 6, stats: { kind: "defence", line: { allowed: 17, sacks: 5, picks: 0, recovered: 0, defTd: 0 } } },
      0);

    expect(defenceToCome(weeks, us, live)).toEqual([0, 0, 0, 0, 0]);
  });

  it("takes the shutout back off as the time runs down with nobody scoring", () => {
    const at = (left: number) => mean(defenceToCome(weeks, us, defenceLiveOf(PARTS, undefined,
      { points: 10, stats: { kind: "defence", line: { allowed: 0, sacks: 0, picks: 0, recovered: 0, defTd: 0 } } },
      left)));

    // still a shutout, so the 10 is worth more the less time is left
    expect(10 + at(0.75)).toBeGreaterThan(10 + at(1));
    expect(10 + at(0.25)).toBeGreaterThan(10 + at(0.75));
    expect(10 + at(0.25)).toBeLessThan(10);
  });

  it("pays the league's own brackets", () => {
    const pays = { ...STANDARD_DEFENCE, pts_allow_14_20: 2, pts_allow_28_34: -2 };
    const live = defenceLiveOf(PARTS, pays,
      { points: 2, stats: { kind: "defence", line: { allowed: 17, sacks: 0, picks: 0, recovered: 0, defTd: 0 } } },
      0.01);

    expect(live.paidNow).toBe(2);
  });

  it("knows a total of zero with no stat line has no bracket in it yet", () => {
    expect(defenceLiveOf(PARTS, undefined, { points: 0 }, 1).paidNow).toBe(0);
    expect(defenceLiveOf(PARTS, undefined, { points: 10 }, 1).paidNow).toBe(10);
    expect(defenceLiveOf(undefined, undefined, { points: 10 }, 1).parts)
      .toBe(TYPICAL_BRACKETS);
  });
});

describe("a defence in liveDraws", () => {
  const rows = new Map([["lv", defence(7.1)]]);
  const at = (state: GameState, points: number, allowed: number) => liveDraws(
    [{
      key: "lv", slot: "DEF", points,
      stats: { kind: "defence", line: { allowed, sacks: 0, picks: 0, recovered: 0, defTd: 0 } },
    }],
    rows, new Map([["LV", state]]), 4000);

  it("ends near its pregame line at kickoff instead of 10 over it", () => {
    const live = at({ where: "in", left: 1 }, 10, 0);
    const finish = 10 + mean(live.toCome("lv"));
    const pregame = mean(liveDraws(
      [{ key: "lv", slot: "DEF", points: 0 }], rows,
      new Map([["LV", { where: "pre", left: 1 } as GameState]]), 4000).toCome("lv"));

    expect(finish).toBeCloseTo(pregame, 6);
    expect(live.drawingOf("lv")).toBeNull();
  });

  it("drops a defence that has given up 24 by half time below its line", () => {
    const live = at({ where: "in", left: 0.5 }, 0, 24);

    expect(0 + mean(live.toCome("lv"))).toBeLessThan(5);
  });
});
