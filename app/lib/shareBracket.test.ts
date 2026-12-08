import { describe, expect, it } from "vitest";

import { firstRound } from "./bracket.ts";
import type { BracketGame, PlayoffOdds } from "./seasonStats.ts";
import {
  bracketText, layoutBracket, layoutBracketGames, type BracketInput, type BracketItem,
} from "./shareBracket.ts";

const SEEDS = ["ann", "bo", "cy", "di", "ed", "flo"];

describe("the first round as the seeds fill it", () => {
  it("gives the top two of six a bye and pairs the rest, best seed first, when reseeded", () => {
    expect(firstRound(SEEDS, 3, true).map((g) => [g.high.seed, g.low?.seed ?? null]))
      .toEqual([[1, null], [2, null], [3, 6], [4, 5]]);
  });

  it("keeps bracket order on a fixed bracket, so each two games feed one", () => {
    expect(firstRound(SEEDS, 3, false).map((g) => [g.high.owner, g.low?.owner ?? null]))
      .toEqual([["ann", null], ["di", "ed"], ["bo", null], ["cy", "flo"]]);
  });

  it("pairs a full eight with neighbours meeting next", () => {
    const eight = ["1", "2", "3", "4", "5", "6", "7", "8"];

    expect(firstRound(eight, 3, false).map((g) => [g.high.seed, g.low!.seed]))
      .toEqual([[1, 8], [4, 5], [2, 7], [3, 6]]);
  });

  it("has nothing to say without seeds", () => {
    expect(firstRound([], 3, true)).toEqual([]);
  });
});

/** a team's odds with the bracket played out, three rounds, a bye for the top two */
function team(
  owner: string, playoffs: number, reach: number[], champion: number, seeds: number[],
): PlayoffOdds {
  return {
    owner, playoffs, first: 0, wins: 8, champion, reach, seeds,
    second: reach[2]! - champion, third: 0.05,
  };
}

const ODDS: PlayoffOdds[] = [
  team("ann", 1, [1, 1, 0.6, 0.35], 0.35, [0.8, 0.2]),
  team("bo", 1, [1, 1, 0.5, 0.3], 0.3, [0.2, 0.8]),
  team("me", 0.4, [0.4, 0.2, 0.1, 0.05], 0.05, [0, 0, 0, 0, 0, 0.4]),
  team("cy", 0.9, [0.9, 0.6, 0.3, 0.2], 0.2, [0, 0, 0.9]),
  { owner: "zed", playoffs: 0, first: 0, wins: 3, champion: 0, reach: [0, 0, 0, 0], seeds: [], second: 0, third: 0 },
];

const game = (a: string, b: string, share: number, aWins: number, round = 0): BracketGame =>
  ({ round, a, b, share, aWins });

const GAMES: BracketGame[][] = [
  [game("cy", "me", 0.4, 0.7), game("cy", "di", 0.5, 0.6), game("di", "ed", 0.6, 0.45),
    game("cy", "ed", 0.04, 0.5)],
  [game("ann", "cy", 0.3, 0.55, 1), game("bo", "me", 0.1, 0.8, 1)],
  [game("ann", "bo", 0.25, 0.52, 2)],
];

const INPUT: BracketInput = {
  league: "Test League",
  week: 12,
  odds: ODDS,
  games: GAMES,
  rounds: 3,
  playoffTeams: 6,
  reseed: true,
  mine: "me",
  seeds: ["ann", "bo", "cy", "di", "ed", "me"],
  seasons: 5000,
};

const of = <K extends BracketItem["kind"]>(items: BracketItem[], kind: K) =>
  items.filter((i): i is Extract<BracketItem, { kind: K }> => i.kind === kind);

describe("the bracket picture", () => {
  const picture = layoutBracket(INPUT);
  const said = bracketText(picture);

  it("says the league, the week and the site", () => {
    expect(said[0]).toBe("Test League");
    expect(picture.subtitle).toBe("the bracket, week 12");
    expect(picture.footer).toBe("onlydrafts · 5,000 seasons simulated");
  });

  it("draws the first round as the table seeds it today, byes and all", () => {
    const first = of(picture.items, "first");

    expect(said).toContain("if the season ended today");
    expect(first.map((g) => [g.high.name, g.low?.name ?? null]))
      .toEqual([["ann", null], ["bo", null], ["cy", "me"], ["di", "ed"]]);
    expect(said).toContain("sits out round one");
  });

  it("says how the bracket runs, the byes and the reseeding", () => {
    expect(said).toContain("6 teams make it, the top 2 sitting out round one.");
    expect(said).toContain("Reseeded after each round: the best seed left plays the worst.");
  });

  it("joins no games on a reseeded bracket, and joins each two on a fixed one", () => {
    expect(of(picture.items, "join")).toEqual([]);

    const fixed = layoutBracket({ ...INPUT, reseed: false });
    const tops = of(fixed.items, "first").map((g) => g.y);

    expect(of(fixed.items, "join").map((j) => [j.y - 28, j.to - 28]))
      .toEqual([[tops[0], tops[1]], [tops[2], tops[3]]]);
    expect(bracketText(fixed).join(" ")).toContain("winners of two joined games meet next");
  });

  it("calls the seeds the seeds once the regular season is over", () => {
    expect(bracketText(layoutBracket({ ...INPUT, final: true }))).toContain("the seeds");
  });

  it("leaves the first round out where the table is not known", () => {
    const blind = layoutBracket({ ...INPUT, seeds: undefined });

    expect(of(blind.items, "first")).toEqual([]);
    expect(bracketText(blind).join(" ")).toContain("6 teams make it");
  });

  it("heads a column for getting in, each round after the first, the title and the top 3", () => {
    const heads = of(picture.items, "label").find((l) => l.text === "team")!.heads;

    expect(heads.map((h) => h.text)).toEqual(["playoffs", "semis", "final", "title", "top 3"]);
    expect(heads.map((h) => h.x)).toEqual(picture.cols);
  });

  it("lists every team with a chance, the likeliest champion first, a cell under each head", () => {
    const rows = of(picture.items, "reach");

    expect(rows.map((r) => r.name)).toEqual(["ann", "bo", "cy", "me"]);
    expect(rows.every((r) => r.cells.length === picture.cols.length)).toBe(true);
    // the top 3 is the title, losing the final and winning the game for third
    expect(rows[0]!.cells).toEqual(["100%", "100%", "60%", "35%", "65%"]);
    expect(rows[3]!.cells).toEqual(["40%", "20%", "10%", "5%", "15%"]);
  });

  it("says each team's likeliest seed and how often", () => {
    const rows = of(picture.items, "reach");

    expect(rows[0]!.seed).toBe("1 seed in 80% of seasons");
    expect(rows[3]!.seed).toBe("6 seed in 40% of seasons");
  });

  it("names the teams out in every season, and says what the chances are of", () => {
    const words = said.join(" ");

    expect(words).toContain("Out in every season: zed.");
    expect(words).toContain("Chances out of 5,000 simulated seasons: making the playoffs");
    expect(words).toContain("A team sitting out round one counts as reaching the semifinal.");
    expect(words).toContain("Top 3: finishing first, second or third.");
  });

  it("lists the likeliest first-round games, how often each comes up and who is favoured", () => {
    const games = of(picture.items, "game");

    expect(said).toContain("most likely wild card games");
    expect(games.map((g) => [g.teams, g.share, g.edge])).toEqual([
      ["cy v me", "40%", "cy wins it 70% of the time"],
      ["cy v di", "50%", "cy wins it 60% of the time"],
      ["di v ed", "60%", "ed wins it 55% of the time"],
    ]);
  });

  it("marks your team wherever it is", () => {
    expect(of(picture.items, "reach").filter((r) => r.mine).map((r) => r.name)).toEqual(["me"]);
    expect(of(picture.items, "first").filter((g) => g.mine).map((g) => g.high.name)).toEqual(["cy"]);
    expect(of(picture.items, "game").filter((g) => g.mine).map((g) => g.teams)).toEqual(["cy v me"]);
  });

  it("tags a what-if as one", () => {
    expect(layoutBracket({ ...INPUT, whatIf: "2 picks" }).subtitle)
      .toBe("the bracket, what if 2 picks, week 12");
  });

  it("goes down the picture without two things in the same place", () => {
    const ys = picture.items.filter((i) => i.kind !== "join").map((i) => i.y);

    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(new Set(ys).size).toBe(ys.length);
    expect(picture.height).toBeGreaterThan(ys.at(-1)! + 76);
  });

  it("leaves the names room before the first column, and the columns room between them", () => {
    expect(picture.nameRoom).toBeGreaterThanOrEqual(240);
    picture.cols.slice(1).forEach((x, i) => expect(x - picture.cols[i]!).toBeGreaterThanOrEqual(110));
    expect(picture.cols.at(-1)).toBeLessThanOrEqual(picture.width - 40);
  });

  it("makes room for a fourth round", () => {
    const four = layoutBracket({ ...INPUT, rounds: 4, playoffTeams: 12 });
    const heads = of(four.items, "label").find((l) => l.text === "team")!.heads;

    expect(heads.map((h) => h.text))
      .toEqual(["playoffs", "quarters", "semis", "final", "title", "top 3"]);
    expect(four.nameRoom).toBeGreaterThanOrEqual(200);
  });
});

describe("the likeliest games picture", () => {
  const picture = layoutBracketGames(INPUT);
  const said = bracketText(picture);

  it("heads each round with its name and lists its likeliest games", () => {
    expect(of(picture.items, "label").map((l) => l.text)).toEqual(["wild card", "semifinal", "final"]);
    expect(of(picture.items, "game").map((g) => g.teams))
      .toEqual(["cy v me", "cy v di", "di v ed", "ann v cy", "bo v me", "ann v bo"]);
  });

  it("leaves out a game that comes up in fewer than one season in twenty", () => {
    expect(said).not.toContain("cy v ed");
  });

  it("says what the figures are", () => {
    expect(said).toContain("of seasons");
    expect(said.join(" ")).toContain("How often each pair meets in a round");
    expect(of(picture.items, "label").every((l) => l.heads[0]?.text === "how often")).toBe(true);
  });

  it("marks your games, and tags a what-if", () => {
    expect(of(picture.items, "game").filter((g) => g.mine).map((g) => g.teams))
      .toEqual(["cy v me", "bo v me"]);
    expect(picture.subtitle).toBe("most likely playoff games, week 12");
    expect(layoutBracketGames({ ...INPUT, whatIf: "you +10%" }).subtitle)
      .toBe("most likely playoff games, what if you +10%, week 12");
  });
});
