import { describe, expect, it } from "vitest";

import {
  bracketAhead, likeliestSeeds, meeting, placeBracket, type AheadGame,
} from "./bracket.ts";
import type { BracketGame, PlayoffOdds } from "./seasonStats.ts";

const SEEDS = ["ann", "bo", "cy", "di", "ed", "flo"];

const game = (round: number, a: string, b: string, share: number, aWins: number): BracketGame =>
  ({ round, a, b, share, aWins });

/** the two teams of a game by seed, the bye written as null */
const seedsOf = (g: AheadGame) => [g.high.seed, g.low?.seed ?? null];

describe("how often two teams meet, and who wins", () => {
  const games = [[game(0, "cy", "flo", 0.4, 0.7)], [game(1, "ann", "cy", 0.2, 0.6)]];

  it("reads the round asked for, either way round", () => {
    expect(meeting(games, 0, "flo", "cy")).toEqual({ share: 0.4, xWins: expect.closeTo(0.3) });
  });

  it("takes the winner from another round where this one never had them, at no share", () => {
    expect(meeting(games, 2, "cy", "ann")).toEqual({ share: 0, xWins: expect.closeTo(0.4) });
    expect(meeting(games, 0, "ann", "zed")).toEqual({ share: 0, xWins: null });
  });
});

describe("the bracket played forward from its seeds", () => {
  // the 6 seed beats the 3 and the 4 beats the 5, so reseeding sends the
  // 6 to the top seed, and a fixed bracket sends it to the 2
  const games = [
    [game(0, "cy", "flo", 0.5, 0.4), game(0, "di", "ed", 0.5, 0.6)],
    [game(1, "ann", "flo", 0.3, 0.7), game(1, "bo", "di", 0.3, 0.45),
      game(1, "ann", "di", 0.2, 0.65), game(1, "bo", "flo", 0.2, 0.55)],
    [game(2, "ann", "di", 0.15, 0.58), game(2, "bo", "ann", 0.1, 0.48)],
  ];

  it("reseeds after each round, the best seed left playing the worst", () => {
    const final = bracketAhead(SEEDS, games, 3, true)!;
    const [top, low] = final.from;

    expect(seedsOf(top!)).toEqual([1, 6]);
    expect(seedsOf(low!)).toEqual([2, 4]);
    expect(low!.winner.owner).toBe("di");
    expect(seedsOf(final)).toEqual([1, 4]);
    expect(final.winner.owner).toBe("ann");
    expect(final.highWins).toBeCloseTo(0.58);
    expect(final.share).toBeCloseTo(0.15);
    // the top seed's semifinal came off its bye and the game the 6 won
    expect(top!.from.map(seedsOf)).toEqual([[1, null], [3, 6]]);
  });

  it("draws the top seed's half first even where the top seed goes out", () => {
    const upset = games.map((round) => round.map((g) =>
      g.a === "ann" && g.b === "flo" ? { ...g, aWins: 0.3 } : g));
    const final = bracketAhead(SEEDS, upset, 3, true)!;

    expect(final.from.map(seedsOf)).toEqual([[1, 6], [2, 4]]);
    expect(seedsOf(final)).toEqual([4, 6]);
  });

  it("keeps a fixed bracket's halves, so the 6 meets the 2", () => {
    const final = bracketAhead(SEEDS, games, 3, false)!;

    expect(final.from.map(seedsOf)).toEqual([[1, 4], [2, 6]]);
    expect(final.from[0]!.from.map(seedsOf)).toEqual([[1, null], [4, 5]]);
  });

  it("sends the higher seed on where the seasons never had the game", () => {
    const final = bracketAhead(SEEDS, [], 3, true)!;

    expect(final.winner.owner).toBe("ann");
    expect(final.highWins).toBeNull();
    expect(seedsOf(final)).toEqual([1, 2]);
  });

  it("has no bracket without seeds", () => {
    expect(bracketAhead([], games, 3, true)).toBeNull();
  });
});

describe("the bracket laid out top to bottom", () => {
  it("draws six teams two games wide, each wild card game over its semifinal", () => {
    const final = bracketAhead(SEEDS, [], 3, true)!;
    const { width, rows } = placeBracket(final);

    expect(width).toBe(2);
    expect(rows.map((row) => row.map((p) => [p.col, p.span]))).toEqual([
      [[0, 1], [1, 1]],
      [[0, 1], [1, 1]],
      [[0, 2]],
    ]);
    // the byes are not drawn, so each semifinal has one line in, straight down
    expect(rows[1]!.map((p) => p.feeds.map((f) => f.at))).toEqual([[0.5], [0.5]]);
    expect(rows[2]![0]!.feeds.map((f) => f.at)).toEqual([0.25, 0.75]);
    expect(rows[0]!.map((p) => seedsOf(p.game))).toEqual([[4, 5], [3, 6]]);
  });

  it("draws a full eight four games wide, each later game over the two that fed it", () => {
    const eight = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const { width, rows } = placeBracket(bracketAhead(eight, [], 3, false)!);

    expect(width).toBe(4);
    expect(rows.map((row) => row.length)).toEqual([4, 2, 1]);
    expect(rows[1]!.map((p) => [p.col, p.span])).toEqual([[0, 2], [2, 2]]);
    expect(rows[1]![0]!.feeds.map((f) => f.at)).toEqual([0.25, 0.75]);
  });
});

describe("the likeliest seeds", () => {
  const odds = (owner: string, seeds: number[]): PlayoffOdds =>
    ({ owner, playoffs: seeds.reduce((a, b) => a + b, 0), first: 0, wins: 0, seeds });

  it("gives a team the seed it holds in every season, whatever today's table says", () => {
    // the last week: today's table has me third, but a win all but done
    // makes me second in every season played out
    const seeds = likeliestSeeds([
      odds("top", [0.9, 0, 0.1]),
      odds("was2", [0.1, 0, 0.6, 0.3]),
      odds("me", [0, 1]),
      odds("four", [0, 0, 0.3, 0.7]),
    ], 4, ["top", "was2", "me", "four"]);

    expect(seeds).toEqual(["top", "me", "was2", "four"]);
  });

  it("takes the surest seed first, and leaves out a team on no seed", () => {
    const seeds = likeliestSeeds([
      odds("a", [0.5, 0.5]),
      odds("b", [0.45, 0.1]),
      odds("c", [0.05, 0.4]),
      odds("out", []),
    ], 2);

    // a is as likely first as second, and first is the better seed
    expect(seeds).toEqual(["a", "c"]);
  });

  it("breaks a tie by today's table", () => {
    expect(likeliestSeeds([odds("x", [0.5]), odds("y", [0.5])], 1, ["y", "x"]))
      .toEqual(["y"]);
  });

  it("stops at a seed nobody holds", () => {
    expect(likeliestSeeds([odds("a", [1])], 4)).toEqual(["a"]);
  });
});
