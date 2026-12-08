import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  DEFENCE_BRACKETS, drawnExtra, extrasExpected, extrasPerDrive,
  paysDefenceAsBuilt, paysExtras, STANDARD_DEFENCE,
} from "./defenceExtras.ts";
import { DEFENCE_WEEKS } from "./defenceWeekTable.ts";
import { payFor, scoredHere, type Player } from "./scoring.ts";
import { defenceWeeks, spreadOf } from "./spread.ts";

/** a league that pays return yards, fourth-down stops and its own brackets */
const mildred = JSON.parse(readFileSync(
  join(import.meta.dirname, "..", "fixtures", "sleeperScoringSettings.json"),
  "utf8",
)) as Record<string, number>;

/** a board defence's parts: rates and bracket chances */
const pittsburgh = {
  sack: 2.6886, int: 0.8254, fum_rec: 0.6325, def_td: 0.1013, safe: 0.0065,
  blk_kick: 0.0237, pts_allow_0: 0.0038, pts_allow_1_6: 0.0787,
  pts_allow_7_13: 0.195, pts_allow_14_20: 0.2241, pts_allow_21_27: 0.2904,
  pts_allow_28_34: 0.1207, pts_allow_35p: 0.0873,
};

/** a defence landing in each bracket as often as 2025's did */
const leagueAverage = Object.fromEntries(DEFENCE_BRACKETS.map((b) =>
  [b, (DEFENCE_WEEKS[b]?.length ?? 0) / 544]));

describe("which leagues pay a defence as the build did", () => {
  it("takes a league naming nothing, or the standard ladder, as built", () => {
    expect(paysDefenceAsBuilt({})).toBe(true);
    expect(paysDefenceAsBuilt({ ...STANDARD_DEFENCE, rec: 1 })).toBe(true);
    expect(paysExtras(STANDARD_DEFENCE)).toBe(false);
  });

  it("does not take one paying its own brackets or anything more", () => {
    expect(paysDefenceAsBuilt({ pts_allow_14_20: 2 })).toBe(false);
    expect(paysDefenceAsBuilt({ def_kr_yd: 0.01 })).toBe(false);
    expect(paysDefenceAsBuilt({ yds_allow_550p: -3 })).toBe(false);
    expect(paysDefenceAsBuilt(mildred)).toBe(false);
  });
});

describe("extrasExpected", () => {
  it("is nothing where a league pays nothing more", () => {
    expect(extrasExpected(pittsburgh, STANDARD_DEFENCE)).toBe(0);
  });

  it("gives back what 2025 paid a defence over the standard ladder", () => {
    // the bench measured 2.46 a week over 2025 in this league, brackets
    // included, out of the same weeks the table was written from
    const over = payFor(leagueAverage, mildred) - payFor(leagueAverage, STANDARD_DEFENCE) +
      extrasExpected(leagueAverage, mildred);

    expect(over).toBeCloseTo(2.46, 2);
  });

  it("pays a defence that gives up more points more return yards", () => {
    const returns = { def_kr_yd: 0.01 };
    const shutOut = extrasExpected({ pts_allow_1_6: 1 }, returns);
    const shelled = extrasExpected({ pts_allow_35p: 1 }, returns);

    expect(shelled).toBeGreaterThan(shutOut + 0.3);
  });

  it("counts assisted tackles and yards-allowed brackets from the table", () => {
    expect(extrasExpected(leagueAverage, { tkl_ast: 1 })).toBeCloseTo(26.6, 0);
    // every week lands in exactly one yards-allowed bracket
    const anyBracket = Object.fromEntries([
      "yds_allow_0_100", "yds_allow_100_199", "yds_allow_200_299",
      "yds_allow_300_349", "yds_allow_350_399", "yds_allow_400_449",
      "yds_allow_450_499", "yds_allow_500_549", "yds_allow_550p",
    ].map((b) => [b, 1]));

    expect(extrasExpected(leagueAverage, anyBracket)).toBeCloseTo(1, 6);
  });

  it("draws a real week's extras from the bracket asked for", () => {
    const yards = DEFENCE_WEEKS["pts_allow_0"]!.map((row) => row[0]! * 0.01);
    const drawn = drawnExtra("pts_allow_0", { def_kr_yd: 0.01 }, () => 0.5);

    expect(yards).toContain(drawn);
  });
});

describe("a defence's week drawn under a league's scoring", () => {
  it("draws the same weeks as before where a league pays nothing more", () => {
    expect(defenceWeeks(pittsburgh, {}, "pit"))
      .toEqual(defenceWeeks(pittsburgh, STANDARD_DEFENCE, "pit"));
  });

  it("moves the middle by what the league pays more and opens the range", () => {
    const standard = spreadOf(defenceWeeks(pittsburgh, STANDARD_DEFENCE, "pit"));
    const here = spreadOf(defenceWeeks(pittsburgh, mildred, "pit"));
    const moved = payFor(pittsburgh, mildred) - payFor(pittsburgh, STANDARD_DEFENCE) +
      extrasExpected(pittsburgh, mildred);

    expect(moved).toBeGreaterThan(2);
    expect(here.ev - standard.ev).toBeCloseTo(moved, 0);
    expect(here.high - here.low).toBeGreaterThan(standard.high - standard.low);
  });

  it("draws sacks and takeaways with the points allowed, keeping their average", () => {
    const standard = defenceWeeks(pittsburgh, STANDARD_DEFENCE, "pit", 20000);
    const average = standard.reduce((sum, n) => sum + n, 0) / standard.length;
    const sorted = [...standard].sort((a, b) => a - b);

    expect(average).toBeCloseTo(payFor(pittsburgh, STANDARD_DEFENCE), 0);
    // drawn apart, this defence's 10th to 90th ran 2 to 13; linked, 1 to 15
    expect(sorted[18000]! - sorted[2000]!).toBeGreaterThan(12);
  });

  it("puts the extras into the board's season number for a defence", () => {
    const board = { name: "PIT", key: "pit", position: "DEF", simulated: pittsburgh } as Player;

    expect(scoredHere(board, mildred) - scoredHere(board, STANDARD_DEFENCE))
      .toBeCloseTo(payFor(pittsburgh, mildred) - payFor(pittsburgh, STANDARD_DEFENCE) +
        extrasExpected(pittsburgh, mildred), 6);
  });

  it("gives the live engine extras per drive only where a league pays them", () => {
    expect(extrasPerDrive(STANDARD_DEFENCE)).toBe(0);
    expect(extrasPerDrive(mildred) * 10.7).toBeGreaterThan(2);
  });
});
