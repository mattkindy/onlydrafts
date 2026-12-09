import { describe, expect, it } from "vitest";

import { draftOutcomes, parAt, playersAt, seasonPoints, SAME_SPOT } from "./draftOutcome.ts";
import type { Pays, Player } from "./scoring.ts";

const PAYS: Pays = { rec: 1 };

/** a receiver drafted at `adp` who caught `catches` balls for `yards` in each week played */
function wr(key: string, adp: number | null, weeks: [number, number][], position = "WR"): Player {
  return {
    name: key,
    key,
    position,
    adp,
    weeks: weeks.map(([recYds, receptions], i) => ({
      w: i + 1, opp: "v NE", of: 1, played: { recYds, receptions },
    })),
  } as Player;
}

describe("seasonPoints", () => {
  it("adds up the weeks he played in the league's scoring", () => {
    // 10 + 5 and 5 + 2
    expect(seasonPoints(wr("a", 1, [[100, 5], [50, 2]]), PAYS)).toBeCloseTo(22);
  });
});

describe("parAt", () => {
  const market = [
    wr("p10", 10, [[100, 0]]), wr("p12", 12, [[80, 0]]), wr("p14", 14, [[60, 0]]),
    wr("p13", 13, [[40, 0]]), wr("p11", 11, [[20, 0]]),
    wr("p40", 40, [[10, 0]]),
    wr("q12", 12, [[300, 0]], "QB"),
  ];
  const par = parAt(market, PAYS);

  it("averages the players at his position drafted nearest the pick", () => {
    // the four receivers nearest pick 12 besides the one taken: 10, 8, 4 and 2
    expect(SAME_SPOT).toBe(4);
    expect(par(12, wr("x", 12, []))).toBeCloseTo(6);
  });

  it("leaves the player himself out", () => {
    // p12 is measured against p10, p11, p13 and p14
    expect(par(12, market[1]!)).toBeCloseTo((10 + 2 + 4 + 6) / 4);
  });

  it("measures a quarterback against quarterbacks only", () => {
    expect(par(12, { ...wr("y", 12, []), position: "QB" })).toBeCloseTo(30);
  });

  it("leaves out kickers and players nobody drafted", () => {
    const withMore = parAt([...market, { ...wr("k", 12, [[900, 0]]), position: "K" }, wr("u", null, [[900, 0]])], PAYS);

    expect(withMore(12, wr("x", 12, []))).toBeCloseTo(6);
  });

  it("says a position the way a sentence wants it", () => {
    expect(playersAt("RB")).toBe("running backs");
    expect(playersAt("K")).toBe("players");
  });
});

describe("draftOutcomes", () => {
  const market = Array.from({ length: 30 }, (_, i) => wr(`m${i}`, i + 1, [[50, 0]]));
  const star = wr("star", 20, [[300, 0]]);
  const bust = wr("bust", 2, [[0, 0]]);
  const kicker = { ...wr("kick", null, [[0, 0]]), position: "K" } as Player;
  const outcomes = draftOutcomes([
    { owner: "Ann", took: [{ at: 20, p: star, kept: false }, { at: 30, p: kicker, kept: false }] },
    { owner: "Bo", took: [{ at: 2, p: bust, kept: true }] },
  ], [...market, star, bust], PAYS);

  it("puts the team whose picks most beat their spots first", () => {
    expect(outcomes.map((t) => t.owner)).toEqual(["Ann", "Bo"]);
  });

  it("adds what the picks scored, what their spots scored, and the difference", () => {
    const ann = outcomes[0]!;

    expect(ann.scored).toBeCloseTo(30);
    expect(ann.over).toBeCloseTo(ann.scored - ann.par);
    expect(ann.best?.p.key).toBe("star");
    expect(ann.worst).toBe(null);
  });

  it("leaves kickers out of the sums and counts them as skipped", () => {
    expect(outcomes[0]!.picks.map((t) => t.p.key)).toEqual(["star"]);
    expect(outcomes[0]!.skipped).toBe(1);
  });

  it("measures a bust against the spot he was taken at", () => {
    const bo = outcomes[1]!;

    expect(bo.scored).toBe(0);
    expect(bo.over).toBeLessThan(0);
    expect(bo.picks[0]!.kept).toBe(true);
  });
});
