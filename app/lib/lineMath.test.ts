import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { apportion, lineMathOf, ourPartsOf } from "./lineMath.ts";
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

describe("what was put back on the mix", () => {
  // 0.1 × 12 + 0.45 × 14.5 + 0.45 × 16.6 = 15.2, then the corrections
  const fixed = row({
    ours: 12, sleeper: 14.5, espn: 16.6, blend: 13,
    adjust: { wind: -1.08, practice: -0.42, questionable: -0.7 }, wind: 20,
  });

  it("lists each correction after the mix, the whole still adding up to the line", () => {
    const math = lineMathOf(fixed, MIX)!;

    expect(math.kind).toBe("mix");
    expect(math.fixes!.map((f) => f.fix)).toEqual(["wind", "practice", "questionable"]);
    expect(sum([...math.parts.map((p) => p.adds), ...math.fixes!.map((f) => f.adds)])).toBe(13);
  });

  it("leaves off a correction that comes to nothing at a tenth", () => {
    const math = lineMathOf(row({ ours: 12, sleeper: 14.5, espn: 16.6, blend: 15.2, adjust: { spread: 0.03 } }), MIX)!;

    expect(math.fixes).toBeUndefined();
    expect(sum(math.parts.map((p) => p.adds))).toBe(15.2);
  });

  it("moves with a league that pays a catch differently", () => {
    const slate = readSlate({
      season: 2026, week: 15, perCatch: 0.5, mix: MIX,
      rows: [{ ...fixed, average: fixed.blend } as never],
    });
    const moved = slateUnder(slate, { rec: 1 } as never).rows[0]!;
    const math = lineMathOf(moved, MIX)!;

    expect(moved.adjust!["wind"]!).toBeLessThan(-1.08);
    expect(sum([...math.parts.map((p) => p.adds), ...math.fixes!.map((f) => f.adds)])).toBe(moved.blend);
  });
});

describe("our number as its own sum", () => {
  const built = { average: 6.28, form: 4.73, role: 3.48, matchup: -0.18, home: 0.09, vegas: 0.03 };

  it("lists the factors in order, each to a tenth, adding up to our number", () => {
    const parts = ourPartsOf({ ours: 14.6, built })!;

    expect(parts.map((p) => p.factor)).toEqual(["average", "form", "role", "matchup", "home"]);
    expect(sum(parts.map((p) => p.adds))).toBe(14.6);
    // nothing worth a tenth is left off: vegas came to 0.03
    expect(parts.find((p) => p.factor === "matchup")!.adds).toBe(-0.2);
  });

  it("gives the weather its own line, since the build applied it after", () => {
    const parts = ourPartsOf({ ours: 13.1, built, weatherLift: 0.9 })!;
    const weather = parts.find((p) => p.factor === "weather")!;

    expect(parts.at(-1)).toBe(weather);
    // 13.1 less 13.1 / 0.9, to the tenth the sum leaves it
    expect(Math.abs(weather.adds - (13.1 - 13.1 / 0.9))).toBeLessThan(0.1);
    expect(sum(parts.map((p) => p.adds))).toBe(13.1);
  });

  it("moves the factors with a league's price for a catch", () => {
    const at = (rec: number) => {
      const slate = slateUnder(
        { season: 2026, week: 14, generated: "", preseason: false, perCatch: 0.5,
          rows: [row({ ours: 14.4, sleeper: 15, espn: 14.6, blend: 14.8, catches: 6, built })] },
        { rec },
      );

      return lineMathOf(slate.rows[0], MIX)!;
    };

    for (const rec of [0, 0.5, 1]) {
      const math = at(rec);
      const ours = math.parts.find((p) => p.source === "ours")!.points;

      expect(sum(math.ours!.map((p) => p.adds))).toBe(Number(ours.toFixed(1)));
    }

    const standard = at(0).ours!.find((p) => p.factor === "form")!.adds;
    const full = at(1).ours!.find((p) => p.factor === "form")!.adds;

    expect(standard).toBeLessThan(full);
  });

  it("sums his number if he plays, where the report marked him down", () => {
    const math = lineMathOf(row({
      ours: 7.3, sleeper: 7, blend: 7.1, playChance: 0.5, built,
      full: { ours: 14.6, sleeper: 14, blend: 14.2, floor: 4, q1: 8 },
    }), MIX)!;

    expect(sum(math.ours!.map((p) => p.adds))).toBe(14.6);
  });

  it("says nothing where the factors are missing or no longer near our number", () => {
    expect(ourPartsOf({ ours: 14.6 })).toBeUndefined();
    expect(ourPartsOf({ ours: 0, built })).toBeUndefined();
    expect(ourPartsOf({ ours: 40, built })).toBeUndefined();
    expect(ourPartsOf({ ours: 14.6, built: { form: 14.6 } })).toBeUndefined();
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

        expect(sum([...math!.parts.map((p) => p.adds), ...(math!.fixes ?? []).map((f) => f.adds)]), r.name)
          .toBeCloseTo(math!.blend, 5);
      }
    }
  });
});

describe("the newest slate the build wrote", () => {
  const data = join(import.meta.dirname, "..", "..", "docs", "data");
  const index = JSON.parse(readFileSync(join(data, "index.json"), "utf8")) as {
    boardSeason: number; weeks: { season: number; week: number }[];
  };
  const week = Math.max(...index.weeks.filter((w) => w.season === index.boardSeason).map((w) => w.week));
  const slate = readSlate(JSON.parse(readFileSync(join(data, `slate-${index.boardSeason}-${week}.json`), "utf8")));

  // a slate from before the build wrote the factors has none, which is fine
  it("has factors for our number that add up to it, wherever it wrote them", () => {
    for (const pays of [{ rec: 0.5 }, { rec: 0 }, { rec: 1 }]) {
      const rows = slateUnder(slate, pays).rows.filter((r) => r.built && r.ours > 0);
      const told = rows.map((r) => ({ r, parts: ourPartsOf(r) })).filter(({ parts }) => parts);

      if (rows.length === 0) {
        continue;
      }

      expect(told.length / rows.length).toBeGreaterThan(0.95);

      for (const { r, parts } of told) {
        expect(sum(parts!.map((p) => p.adds)), r.name).toBeCloseTo(r.ours, 5);
      }
    }
  });
});
