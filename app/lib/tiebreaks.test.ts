import { describe, expect, it } from "vitest";
import week12 from "../fixtures/standings-2026-week12.json";
import { playoffOdds, standingsNow, withGames, type SeedRow } from "./seasonStats.ts";
import type { Tiebreak } from "./playoffRules.ts";
import { placeSays, seedTable, tiesAtTheLine, type SeedRules, type TableNumbers } from "./tiebreaks.ts";

/**
 * A table from the games that made it: each team's division and points,
 * and the games as [winner, loser]. Records come from the games given, so
 * a test only spells out the games that matter and pads the rest with
 * `wins`, which is added to what the games say.
 */
function tableOf(
  teams: { name: string; division?: number; pf?: number; pa?: number; wins?: number }[],
  games: [string, string][],
): { table: TableNumbers; at: (name: string) => number; names: (order: number[]) => string[] } {
  const n = teams.length;
  const at = new Map(teams.map((t, i) => [t.name, i]));
  const wins = teams.map((t) => t.wins ?? 0);
  const pairWon = new Array<number>(n * n).fill(0);
  const pairGames = new Array<number>(n * n).fill(0);

  for (const [won, lost] of games) {
    const w = at.get(won)!;
    const l = at.get(lost)!;

    wins[w]!++;
    pairWon[w * n + l]!++;
    pairGames[w * n + l]!++;
    pairGames[l * n + w]!++;
  }

  return {
    table: {
      primary: wins, wins,
      pf: teams.map((t) => t.pf ?? 0),
      pa: teams.map((t) => t.pa ?? 0),
      allWon: new Array<number>(n).fill(0),
      allGames: new Array<number>(n).fill(0),
      pairWon, pairGames,
      division: teams.map((t) => t.division ?? null),
    },
    at: (name) => at.get(name)!,
    names: (order) => order.map((i) => teams[i]!.name),
  };
}

// the Mildred League's tiebreakers
const DIVISION: Tiebreak[] = ["h2h", "division", "pf", "paMost"];
const WILD: Tiebreak[] = ["sweep", "pf", "paMost"];
const MILDRED: SeedRules = { seedBy: "wins", ties: DIVISION, divisions: true, wildTies: WILD };
const neverFlip = () => 0;

describe("a division's three-way tie", () => {
  // ann, bo and cy all finish level. Over their six games with each other
  // each beat one of the others twice and lost to the third twice, so
  // head-to-head among the three leaves them all at .500
  const games: [string, string][] = [
    ["ann", "bo"], ["ann", "bo"], ["bo", "cy"], ["bo", "cy"], ["cy", "ann"], ["cy", "ann"],
    // against di, ann won both and bo and cy split, so the division record has ann on top
    ["ann", "di"], ["ann", "di"], ["bo", "di"], ["di", "bo"], ["cy", "di"], ["di", "cy"],
  ];
  const fill = (name: string, wins: number, pf: number) =>
    ({ name, division: 1, wins, pf });

  it("goes past a head-to-head that leaves all three level, to the division record", () => {
    const { table, names } = tableOf(
      [fill("ann", 3, 900), fill("bo", 4, 1000), fill("cy", 4, 1100), fill("di", 0, 800),
        { name: "eve", division: 2, wins: 0 }, { name: "fy", division: 2, wins: 0 }],
      games,
    );
    const placed = seedTable(table, MILDRED, 4, neverFlip);

    // all three at 7 wins; ann's division record is the best of them
    expect(names(placed.winners)[0]).toBe("ann");
  });

  it("settles the two left over by their own games, not by points", () => {
    const { table, names } = tableOf(
      [fill("ann", 3, 900), fill("bo", 4, 1000), fill("cy", 4, 1100), fill("di", 0, 800),
        { name: "eve", division: 2, wins: 0 }, { name: "fy", division: 2, wins: 0 }],
      games,
    );
    const placed = seedTable(table, { ...MILDRED, divisions: false, wildTies: undefined }, 4, neverFlip);

    // once ann is placed, bo and cy start over: bo beat cy twice, so bo is
    // second though cy scored more and has the same division record
    expect(names(placed.order).slice(0, 3)).toEqual(["ann", "bo", "cy"]);
  });
});

describe("a wild card tied three ways, each from a different division", () => {
  // each starts from enough wins that, with the games given, all three
  // finish on nine
  const teams = (pf: [number, number, number], games: [string, string][]) =>
    (["ann", "bo", "cy"] as const).map((name, k) => ({
      name, division: k + 1, pf: pf[k],
      wins: 9 - games.filter(([won]) => won === name).length,
    }));
  // nobody else is tied, and the three divisions' winners are ahead of them
  const winners = [
    { name: "w1", division: 1, wins: 12 }, { name: "w2", division: 2, wins: 12 },
    { name: "w3", division: 3, wins: 12 },
  ];
  const wildOrder = (pf: [number, number, number], games: [string, string][]) => {
    const { table, names } = tableOf([...teams(pf, games), ...winners], games);
    const placed = seedTable(table, MILDRED, 6, neverFlip);

    return names(placed.seeds).slice(3);
  };

  it("goes first to a team that beat both the others, whatever the points", () => {
    expect(wildOrder([800, 1000, 1100], [["ann", "bo"], ["ann", "cy"], ["cy", "bo"]]))
      .toEqual(["ann", "cy", "bo"]);
  });

  it("skips head-to-head when nobody swept, then settles the last two by their own game", () => {
    // ann beat bo, bo beat cy, cy beat ann: no sweep, so points for picks
    // cy first. Then ann and bo start over as two teams, and ann beat bo,
    // though bo scored more
    expect(wildOrder([800, 1000, 1100], [["ann", "bo"], ["bo", "cy"], ["cy", "ann"]]))
      .toEqual(["cy", "ann", "bo"]);
  });

  it("puts a team that lost to both last, and the other two by their own game", () => {
    // cy lost to both, so drops out; ann and bo start over and bo beat ann,
    // though ann scored more
    expect(wildOrder([1000, 900, 1100], [["bo", "ann"], ["ann", "cy"], ["bo", "cy"]]))
      .toEqual(["bo", "ann", "cy"]);
  });

  it("does not call it a sweep where the teams have not all played", () => {
    // ann beat bo and never played cy, so ann swept nobody and cy, who
    // lost to bo, did not lose to everyone: points for picks cy, then ann
    // and bo by their own game
    expect(wildOrder([800, 1000, 1100], [["ann", "bo"], ["bo", "cy"]]))
      .toEqual(["cy", "ann", "bo"]);
  });
});

describe("the wild card filter", () => {
  it("leaves a division's lower team out until the one its division ranked ahead is placed", () => {
    // in division 2, yan and yo split their two games and yan has the
    // better division record, so yan is ranked ahead. yo beat zed, zed beat
    // yan, and yo beat nobody else: without the filter nobody swept and
    // yo's points would put him first
    const { table, names } = tableOf([
      { name: "x1", division: 1, wins: 12 },
      { name: "y0", division: 2, wins: 12 },
      { name: "z0", division: 3, wins: 12 },
      { name: "yan", division: 2, wins: 6, pf: 900 },
      { name: "yo", division: 2, wins: 6, pf: 1200 },
      { name: "zed", division: 3, wins: 7, pf: 1000 },
      { name: "low", division: 2, wins: 0 },
    ], [
      ["yan", "yo"], ["yo", "yan"], ["yan", "low"], ["low", "yo"],
      ["yo", "zed"], ["zed", "yan"],
    ]);
    const placed = seedTable(table, MILDRED, 6, neverFlip);

    // yan, yo and zed all finish on eight wins
    expect(names(placed.seeds).slice(3)).toEqual(["zed", "yan", "yo"]);
  });
});

describe("seeding the division winners", () => {
  it("seeds the winners by the wild card tiebreakers, a sweep among three", () => {
    // all three finish on eleven wins; a beat both the others
    const { table, names } = tableOf([
      { name: "a", division: 1, wins: 9, pf: 900 },
      { name: "b", division: 2, wins: 10, pf: 1000 },
      { name: "c", division: 3, wins: 11, pf: 1100 },
    ], [["a", "b"], ["a", "c"], ["b", "c"]]);

    expect(names(seedTable(table, MILDRED, 3, neverFlip).seeds)).toEqual(["a", "b", "c"]);
  });
});

describe("a tie through every tiebreaker", () => {
  it("is a coin flip", () => {
    const { table, names } = tableOf([
      { name: "a", wins: 5, pf: 900 }, { name: "b", wins: 5, pf: 900 },
    ], []);
    const rules: SeedRules = { seedBy: "wins", ties: ["pf"], divisions: false };

    expect(names(seedTable(table, rules, 1, () => 0).seeds)).toEqual(["a"]);
    expect(names(seedTable(table, rules, 1, () => 0.99).seeds)).toEqual(["b"]);
  });
});

describe("a real league's table", () => {
  it("comes out as the league's own site ranked it, three-way ties and all", () => {
    // after week 12 of 2026: three 5-7 teams, one from each division, where
    // one beat both the others, then two left over by their own game; and
    // four 4-8 teams, two from one division, where only the higher of those
    // two is compared until it is placed, and a three-way sweep puts the
    // team with the fewest points ninth
    const table = week12.table as unknown as (SeedRow & { division: number })[];
    const placed = standingsNow({
      table, playoffTeams: 6, rules: MILDRED,
      divisionOf: new Map(table.map((t) => [t.owner, t.division])),
    });

    expect(placed.order).toEqual(week12.order);
  });

  it("says how each tie was broken, the way the league's site does", () => {
    const table = week12.table as unknown as (SeedRow & { division: number })[];
    const placed = standingsNow({
      table, playoffTeams: 6, rules: MILDRED,
      divisionOf: new Map(table.map((t) => [t.owner, t.division])),
      divisionNames: new Map([[1, "Nats Park"], [2, "Hot Takes"], [3, "AFC Eastish"]]),
    });

    expect(placed.ties.map((t) => t.line)).toEqual([
      "3rd in Nats Park: Kaifeng over AlwaysBrave7, by head-to-head",
      "1st: mballen31 over Sprg, by points for (no game between them)",
      "6th: jakercasado over BradSticks and mattkindy, by a 3-team head-to-head sweep",
      "7th: BradSticks over mattkindy, by head-to-head",
      "9th: VABeachWarriors7 over Kaifeng and TurboTommy, by a 3-team head-to-head sweep. " +
        "AlwaysBrave7 waits behind Kaifeng, ranked above it in their division",
      "10th: Kaifeng over TurboTommy, by head-to-head. " +
        "AlwaysBrave7 waits behind Kaifeng, ranked above it in their division",
      "11th: AlwaysBrave7 over TurboTommy, by head-to-head",
    ]);
  });
});

describe("a tie in words", () => {
  it("says when nobody swept, and what decided it instead", () => {
    const { table, at } = tableOf([
      { name: "ann", wins: 8, pf: 800 }, { name: "bo", wins: 8, pf: 1000 },
      { name: "cy", wins: 8, pf: 1100 },
    ], [["ann", "bo"], ["bo", "cy"], ["cy", "ann"]]);
    const names = ["ann", "bo", "cy"];
    const placed = seedTable(table, { seedBy: "wins", ties: WILD, divisions: false }, 3, neverFlip, true);
    const said = placed.notes!.map((note) => placeSays(note, (i) => names[i]!));

    expect(at("cy")).toBe(2);
    expect(said).toEqual([
      "1st: cy over ann and bo, by points for (no 3-team head-to-head sweep)",
      "2nd: ann over bo, by head-to-head",
    ]);
  });

  it("says nothing where nobody was level", () => {
    const { table } = tableOf([{ name: "ann", wins: 9 }, { name: "bo", wins: 8 }], []);

    expect(seedTable(table, { seedBy: "wins", ties: WILD, divisions: false }, 2, neverFlip, true).notes)
      .toEqual([]);
  });
});

describe("the table with this week's finished games", () => {
  it("adds the result, the points both ways and the meeting", () => {
    const [a, b] = withGames([
      { owner: "ann", wins: 4, ties: 0, pf: 900, pa: 800, versus: {} },
      { owner: "bo", wins: 4, ties: 0, pf: 850, pa: 820, versus: { ann: { won: 1, games: 1 } } },
    ], [{ a: "bo", b: "ann", points: [70, 90] }]);

    expect(a).toMatchObject({ wins: 5, pf: 990, pa: 870, versus: { bo: { won: 1, games: 1 } } });
    expect(b).toMatchObject({ wins: 4, pf: 920, pa: 910, versus: { ann: { won: 1, games: 2 } } });
  });
});

describe("the ties that decide who makes it", () => {
  const fates = (teams: Parameters<typeof tableOf>[0], games: [string, string][], playoffTeams: number) => {
    const { table, names } = tableOf(teams, games);
    const placed = seedTable(table, MILDRED, playoffTeams, neverFlip, true);

    return tiesAtTheLine(placed, table.primary, table.division)
      .map((f) => ({ team: names([f.team])[0], won: f.won, against: names([f.against])[0], by: f.by }));
  };

  it("finds a wild card settled on points between two divisions", () => {
    expect(fates([
      { name: "ann", division: 1, wins: 10 }, { name: "bo", division: 1, wins: 8, pf: 1200 },
      { name: "cy", division: 2, wins: 10 }, { name: "di", division: 2, wins: 8, pf: 1100 },
    ], [], 3)).toEqual([
      { team: "bo", won: true, against: "di", by: "pf" },
      { team: "di", won: false, against: "bo", by: "pf" },
    ]);
  });

  it("leaves out a division winner that was in on its title, whatever its record", () => {
    // cy wins the second division at 6 wins; eve at 6 in the first is out,
    // but cy was never in a tie with her
    expect(fates([
      { name: "ann", division: 1, wins: 10 }, { name: "bo", division: 1, wins: 9 },
      { name: "eve", division: 1, wins: 6 },
      { name: "cy", division: 2, wins: 6 }, { name: "di", division: 2, wins: 3 },
    ], [], 3)).toEqual([]);
  });

  it("counts a division title won on head-to-head", () => {
    expect(fates([
      { name: "ann", division: 1, wins: 8 }, { name: "bo", division: 1, wins: 9, pf: 2000 },
      { name: "cy", division: 2, wins: 5 }, { name: "di", division: 2, wins: 3 },
    ], [["ann", "bo"]], 2)).toEqual([
      { team: "ann", won: true, against: "bo", by: "h2h" },
      { team: "bo", won: false, against: "ann", by: "h2h" },
    ]);
  });

  it("is counted across the simulated seasons, on final records", () => {
    // nothing left to play: bo and di finish level and bo has the points
    const row = (owner: string, wins: number, pf: number): SeedRow =>
      ({ owner, wins, ties: 0, pf, pa: 0, versus: {} });
    const run = playoffOdds({
      table: [row("ann", 10, 900), row("bo", 8, 1200), row("cy", 10, 900), row("di", 8, 1100)],
      weeks: [], strength: new Map(), playoffTeams: 3, rules: MILDRED,
      divisionOf: new Map([["ann", 1], ["bo", 1], ["cy", 2], ["di", 2]]), draws: 50,
    });
    const of = (owner: string) => run.odds.find((o) => o.owner === owner)!.ties;

    expect(of("bo")).toMatchObject({ won: 1, lost: 0, by: [{ by: "pf", share: 1 }], against: [{ owner: "di" }] });
    expect(of("di")).toMatchObject({ won: 0, lost: 1 });
    expect(of("ann")).toBeUndefined();
  });
});
