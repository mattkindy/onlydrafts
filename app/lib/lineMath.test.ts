import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { apportion, lineMathOf } from "./lineMath.ts";
import { readSlate, slateUnder, type SlateMix, type SlateRow } from "./slate.ts";

const MIX: SlateMix = { ours: 0.1, sleeper: 0.45, espn: 0.45, sleeperAlone: 0.8, qbOff: 1 };

const row = (extra: Partial<SlateRow>): SlateRow => ({
  playerId: "one", name: "A Player", position: "WR", team: "BUF", opponent: "NYJ",
  home: true, ours: 12, sleeper: 14, blend: 13.5, floor: 4, ceiling: 22,
  catches: 4, questionable: false, ruledOut: false, gamesMissedRecent: 0, absenceShare: 0,
  ...extra,
});

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 10) / 10;

describe("parts to a tenth that add up to the line", () => {
  it("gives the tenth rounding lost to the part it cost most", () => {
    expect(apportion([1.24, 6.53, 7.47], 15.2)).toEqual([1.2, 6.5, 7.5]);
    // rounded alone these make 15.4, so the part rounding helped least goes down
    expect(apportion([1.26, 6.57, 7.47], 15.3)).toEqual([1.2, 6.6, 7.5]);
  });

  it("takes a tenth back off the part that rounding helped most", () => {
    expect(sum(apportion([1.29, 6.59, 7.49], 15.3))).toBe(15.3);
  });
});

describe("how a week's line adds up", () => {
  it("mixes ours, Sleeper's and ESPN's at the slate's shares", () => {
    const math = lineMathOf(row({ ours: 12, sleeper: 14.5, espn: 16.6, blend: 15.2 }), MIX)!;

    expect(math.kind).toBe("mix");
    expect(math.parts.map((p) => [p.source, p.share])).toEqual([
      ["ours", 0.1], ["sleeper", 0.45], ["espn", 0.45],
    ]);
    expect(sum(math.parts.map((p) => p.adds))).toBe(15.2);
    expect(math.line).toBe(15.2);
  });

  it("takes the quarterback lean off Sleeper's number before the mix", () => {
    const math = lineMathOf(
      row({ position: "QB", ours: 19.9, sleeper: 19.6, espn: 20, blend: 19.3 }), MIX)!;
    const sleeper = math.parts.find((p) => p.source === "sleeper")!;

    expect(sleeper.less).toBe(1);
    expect(sum(math.parts.map((p) => p.adds))).toBe(19.3);
  });

  it("mixes two where ESPN has no number for him", () => {
    const math = lineMathOf(row({ ours: 10, sleeper: 15, blend: 14 }), MIX)!;

    expect(math.parts.map((p) => [p.source, p.share])).toEqual([["ours", 0.2], ["sleeper", 0.8]]);
    expect(sum(math.parts.map((p) => p.adds))).toBe(14);
  });

  it("sums his week if he plays, then marks it down by his chance", () => {
    const fair = lineMathOf(row({
      ours: 9.6, sleeper: 11.6, espn: 13.3, blend: 12.2, playChance: 0.8,
      full: { ours: 12, sleeper: 14.5, espn: 16.6, blend: 15.2, floor: 4, q1: 8 },
    }), MIX)!;

    expect(fair.blend).toBe(15.2);
    expect(fair.chance).toBe(0.8);
    expect(fair.line).toBe(12.2);
    expect(sum(fair.parts.map((p) => p.adds))).toBe(15.2);
  });

  it("is ours alone where Sleeper has no line for him", () => {
    const math = lineMathOf(row({ ours: 8.4, sleeper: null, blend: 8.4 }), MIX)!;

    expect(math.kind).toBe("ours");
    expect(math.parts).toEqual([
      { source: "ours", points: 8.4, less: 0, share: 1, adds: 8.4 },
    ]);
  });

  it("is ours alone for a defence, which the build does not mix", () => {
    const math = lineMathOf(
      row({ position: "DEF", ours: 9.1, sleeper: 7.5, blend: 9.1 }), MIX)!;

    expect(math.kind).toBe("ours");
  });

  it("says he sits where Sleeper lists him without a number", () => {
    expect(lineMathOf(row({ ours: 6, sleeper: 0, espn: 5, blend: 0 }), MIX)?.kind)
      .toBe("benched");
  });

  it("carries what the weather did to ours, and where ours came from", () => {
    const math = lineMathOf(row({
      ours: 11, sleeper: 14, espn: 14, blend: 13.7, weatherLift: 0.91, lineFrom: "board",
    }), MIX)!;

    expect(math.weatherLift).toBe(0.91);
    expect(math.fromBoard).toBe(true);
  });

  it("says nothing it cannot add up: an old slate, a bye, a man ruled out", () => {
    expect(lineMathOf(row({ espn: 16, blend: 15 }), undefined)).toBeNull();
    expect(lineMathOf(row({ bye: true }), MIX)).toBeNull();
    expect(lineMathOf(row({ ruledOut: true, blend: 0 }), MIX)).toBeNull();
    expect(lineMathOf(undefined, MIX)).toBeNull();
    // numbers that do not make the blend at these shares
    expect(lineMathOf(row({ ours: 12, sleeper: 14, espn: 16, blend: 9 }), MIX)).toBeNull();
  });
});

describe("the shipped slate", () => {
  const path = join(import.meta.dirname, "..", "..", "docs", "data", "slate-2026-14.json");
  const slate = readSlate(JSON.parse(readFileSync(path, "utf8")));

  it("adds up on nearly every row, in the build's scoring and in a league's", () => {
    for (const pays of [{ rec: 0.5 }, { rec: 0 }, { rec: 1 }]) {
      const scored = slateUnder(slate, pays);
      const said = scored.rows
        .filter((r) => !r.bye && !r.ruledOut)
        .map((r) => ({ r, math: lineMathOf(r, scored.mix) }));
      const explained = said.filter(({ math }) => math !== null);

      expect(explained.length / said.length).toBeGreaterThan(0.97);

      for (const { r, math } of explained) {
        if (math!.kind === "benched") {
          continue;
        }

        expect(sum(math!.parts.map((p) => p.adds)), r.name).toBeCloseTo(math!.blend, 5);
      }
    }
  });
});
