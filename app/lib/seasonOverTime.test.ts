import { describe, expect, it } from "vitest";

import type { Matchup } from "./providers.ts";
import {
  allPlayByWeek, chanceLines, recentPoints, replayFrom, seasonsByWeek, type ReplayAsk,
} from "./seasonOverTime.ts";
import { seasonOf, winShare, type Strength } from "./seasonStats.ts";

const game = (a: string, pa: number, b: string, pb: number): Matchup => ({
  sides: [
    { owner: a, points: pa, starters: [], bench: [] },
    { owner: b, points: pb, starters: [], bench: [] },
  ],
});

// four teams over three weeks: ann outscores the league in two of them,
// and bo and dee tie on 95 in the second
const played = [
  { week: 1, games: [game("ann", 120, "bo", 100), game("cy", 90, "dee", 80)] },
  { week: 2, games: [game("ann", 110, "cy", 115), game("bo", 95, "dee", 95)] },
  { week: 3, games: [game("ann", 130, "dee", 70), game("bo", 105, "cy", 100)] },
];

describe("each team's all-play record, week by week", () => {
  const lines = allPlayByWeek(seasonsByWeek(played));

  it("adds each week's scores against every other team's to the weeks before", () => {
    // ann beats all three, then two of three, then all three: 3-0, 5-1, 8-1
    expect(lines.get("ann")![0]).toBeCloseTo(1);
    expect(lines.get("ann")![1]).toBeCloseTo(5 / 6);
    expect(lines.get("ann")![2]).toBeCloseTo(8 / 9);
  });

  it("counts a tie as half a win", () => {
    // dee: 0-3, then a tie with bo and two losses, then 0-3 again
    expect(lines.get("dee")).toEqual([0, expect.closeTo(0.5 / 6), expect.closeTo(0.5 / 9)]);
  });

  it("ends where the season table does", () => {
    for (const team of seasonOf(played, null, () => undefined)) {
      expect(lines.get(team.owner)![2])
        .toBeCloseTo(winShare(team.allWins, team.allLosses, team.allTies));
    }
  });

  it("has no figure for a team before its first game", () => {
    const late = allPlayByWeek(seasonsByWeek([
      { week: 1, games: [game("ann", 100, "bo", 90)] },
      { week: 2, games: [game("ann", 100, "bo", 90), game("cy", 95, "dee", 80)] },
    ]));

    // cy's 95 beats bo's 90 and dee's 80 and loses to ann's 100
    expect(late.get("cy")![0]).toBeNull();
    expect(late.get("cy")![1]).toBeCloseTo(2 / 3);
  });
});

describe("a team's recent scoring", () => {
  it("averages each week with the two before it", () => {
    expect(recentPoints([100, 80, 120, 90, 110])).toEqual([
      null, null, 100, expect.closeTo(96.67, 1), expect.closeTo(106.67, 1),
    ]);
  });

  it("leaves a week without a game out of the average", () => {
    expect(recentPoints([100, 80, 120, 90, null, 110]).slice(4)).toEqual([105, 100]);
  });

  it("is each week's own score over a span of one", () => {
    expect(recentPoints([100, null, 90], 1)).toEqual([100, null, 90]);
  });
});

describe("the season played out from one week", () => {
  const even = (mean: number): Map<string, Strength> =>
    new Map(["ann", "bo", "cy", "dee"].map((o) => [o, { mean, sd: 20 }]));
  const ask = (over: Partial<ReplayAsk>): ReplayAsk => ({
    after: 0,
    table: ["ann", "bo", "cy", "dee"].map((owner) => ({ owner, wins: 0, ties: 0, pf: 0 })),
    weeks: [],
    byWeek: [],
    strength: even(100),
    playoffTeams: 2,
    rules: { seedBy: "wins", ties: ["pf"], divisions: false },
    divisionOf: new Map(),
    draws: 1000,
    ...over,
  });
  const pairs: [string, string][][] = [
    [["ann", "bo"], ["cy", "dee"]], [["ann", "cy"], ["bo", "dee"]], [["ann", "dee"], ["bo", "cy"]],
  ];

  it("settles a season with nothing left to play by the table", () => {
    const said = replayFrom(ask({
      after: 3,
      table: [
        { owner: "ann", wins: 3, ties: 0, pf: 360 }, { owner: "bo", wins: 2, ties: 0, pf: 300 },
        { owner: "cy", wins: 1, ties: 0, pf: 305 }, { owner: "dee", wins: 0, ties: 0, pf: 245 },
      ],
    }));

    expect(said).toEqual({ ann: 1, bo: 1, cy: 0, dee: 0 });
  });

  it("plays the weeks left from each week's own strengths", () => {
    const strong = even(100);

    strong.set("dee", { mean: 200, sd: 10 });

    const said = replayFrom(ask({ weeks: pairs, byWeek: pairs.map(() => strong) }));

    expect(said.dee).toBeGreaterThan(0.99);
    expect(said.ann! + said.bo! + said.cy! + said.dee!).toBeCloseTo(2);
  });
});

describe("the chances as lines", () => {
  it("lays each team's chance out by the week it was played from", () => {
    const lines = chanceLines([
      { after: 0, chances: { ann: 0.5, bo: 0.5 } },
      { after: 2, chances: { ann: 1 } },
    ]);

    expect(lines.get("ann")).toEqual([0.5, null, 1]);
    expect(lines.get("bo")).toEqual([0.5, null, null]);
  });
});
