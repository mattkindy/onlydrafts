import { describe, expect, it } from "vitest";
import {
  chainSays, chainText, clinching, minimize, mostAGameFrom, needsSays, pathsText, scoresFor,
  type Atom, type Goal, type GoalPaths,
} from "./clinching.ts";
import { standingsNow, withGames, type SeedRow } from "./seasonStats.ts";
import type { SeedRules } from "./tiebreaks.ts";

const row = (owner: string, wins: number, pf: number): SeedRow =>
  ({ owner, wins, ties: 0, pf, pa: 0, versus: {} });
const byPoints: SeedRules = { seedBy: "wins", ties: ["pf"], divisions: false };

/** what each team's needs say, by team */
function said(result: ReturnType<typeof clinching>) {
  return Object.fromEntries(result.teams.map((t) =>
    [t.owner, t.needs.map((need) => needsSays(t.owner, need))]));
}

describe("clinching", () => {
  // four teams, two get in, one week left: ann v bo and cy v di. Points
  // for breaks ties, and a team scores at most 200 a game
  const table = [row("ann", 4, 1000), row("bo", 3, 900), row("cy", 3, 100), row("di", 0, 50)];
  const run = (rows = table) => clinching({
    table: rows, toCome: [[["ann", "bo"], ["cy", "di"]]], playoffTeams: 2, byes: 0,
    rules: byPoints, mostAGame: 200,
  });

  it("says who is in and who is out whatever happens", () => {
    const standing = Object.fromEntries(run().teams.map((t) => [t.owner, t.playoffs]));

    // ann at 4 can only be caught by bo on points, and is still second at worst
    expect(standing).toEqual({ ann: "clinched", bo: "open", cy: "open", di: "out" });
  });

  it("says what the coming week can settle, a team's own result first", () => {
    expect(said(run())).toEqual({
      ann: [],
      bo: [
        // a win leaves bo level with ann at worst, and ahead of cy on points
        "bo clinches a playoff spot with a win",
        // a loss still does it if cy loses too, since bo is ahead of cy on points
        "bo clinches a playoff spot with a loss and di beating cy",
        // and is out if cy wins, since cy then passes bo on record
        "bo is out of the playoffs with a loss and cy beating di",
      ],
      cy: [
        // a win needs ann to beat bo, or cy is third on points among three at 4
        "cy clinches a playoff spot with a win and ann beating bo",
        "cy is out of the playoffs with a loss",
      ],
      di: [],
    });
  });

  it("breaks each open team's way in out into the fewest results", () => {
    const words = (owner: string) => {
      const found = run().scenariosFor!(owner)!;

      return found.sure.map((results) => results.map((r) => `${r.winner} over ${r.loser}`));
    };

    // bo is in with a win, or whatever bo does if di beats cy
    expect(words("bo")).toEqual(expect.arrayContaining([["bo over ann"], ["di over cy"]]));
    expect(words("bo")).toHaveLength(2);
    // cy needs both, its own game first
    expect(words("cy")).toEqual([["cy over di", "ann over bo"]]);
    // a settled team has none
    expect(run().scenariosFor!("ann")).toBeNull();
  });

  /**
   * One place left. A win puts "me" in. With a loss, jake and brave can
   * draw level, and the three went round in a circle: me beat brave,
   * brave beat jake, jake beat me. Two level is head-to-head, three level
   * with no sweep is points. So a loss is fine while jake loses, fatal if
   * jake wins alone, and down to points only when both win.
   */
  it("names every result a points way takes, and who the points are with", () => {
    const met = (won: number) => ({ won, games: 1 });
    const circle = clinching({
      table: [
        { ...row("me", 6, 1213), versus: { brave: met(1), jake: met(0) } },
        { ...row("jake", 5, 1251), versus: { me: met(1), brave: met(0) } },
        { ...row("brave", 5, 1174), versus: { jake: met(1), me: met(0) } },
        row("x", 0, 0), row("y", 0, 0), row("z", 0, 0),
      ],
      toCome: [[["me", "x"], ["jake", "y"], ["brave", "z"]]],
      playoffTeams: 1, byes: 0,
      rules: { seedBy: "wins", ties: ["sweep", "pf"], divisions: false },
      mostAGame: 200,
    });
    const found = circle.scenariosFor!("me")!;
    const words = (ways: typeof found.sure) =>
      ways.map((results) => results.map((r) => `${r.winner} beats ${r.loser}`));

    expect(words(found.sure)).toEqual(expect.arrayContaining([
      ["me beats x"], ["y beats jake"],
    ]));
    // not "brave beats z" on its own, which is in whatever the points
    // when jake loses as well
    expect(words(found.onPoints)).toEqual([
      ["x beats me", "jake beats y", "brave beats z"],
    ]);
    expect(found.pointsWith).toEqual(expect.arrayContaining(["jake", "brave"]));
    expect(found.pointsWith).toHaveLength(2);
  });

  /**
   * Both games are decided and both counted as over, me and rival level
   * on five wins with me twenty ahead on points. The rival has a player
   * still to go, worth up to thirty more, so a points tie at the line is
   * not settled until he has played.
   */
  it("allows for points still to come in a game counted as over", () => {
    const run = (stillToCome?: [number, number]) => clinching({
      table: [row("me", 4, 1030), row("rival", 4, 990), row("x", 0, 0), row("y", 0, 0)],
      toCome: [[]], playoffTeams: 1, byes: 0, rules: byPoints, mostAGame: 200,
      over: [
        { a: "me", b: "y", points: [80, 60] },
        { a: "rival", b: "x", points: [100, 50], ...(stillToCome ? { stillToCome } : {}) },
      ],
    }).teams.find((t) => t.owner === "me")!.playoffs;

    expect(run()).toBe("clinched");
    expect(run([10, 0])).toBe("clinched");
    expect(run([30, 0])).toBe("open");
  });

  it("does not call it clinched where points could still go either way", () => {
    // one place, ann and bo both at 4 and fifty points apart, each playing
    // somebody else: two wins leave them level, and a week can close fifty
    const close = clinching({
      table: [row("ann", 4, 1000), row("bo", 4, 950), row("cy", 0, 0), row("di", 0, 0)],
      toCome: [[["ann", "cy"], ["bo", "di"]]], playoffTeams: 1, byes: 0,
      rules: byPoints, mostAGame: 200,
    });
    const ann = close.teams.find((t) => t.owner === "ann")!;

    expect(ann.playoffs).toBe("open");
    expect(ann.needs.map((need) => needsSays("ann", need))).toEqual([
      "ann clinches a playoff spot with a win and di beating bo",
      "ann clinches a playoff spot with a win and enough points",
      "ann is out of the playoffs with a loss and bo beating di",
    ]);
  });

  it("works out divisions and byes by the league's own rules", () => {
    const rules: SeedRules = { seedBy: "wins", ties: ["pf"], divisions: true };
    const result = clinching({
      table: [row("ann", 6, 900), row("bo", 2, 800), row("cy", 5, 700), row("di", 4, 600)],
      toCome: [[["ann", "bo"], ["cy", "di"]]], playoffTeams: 3, byes: 1,
      rules, divisionOf: new Map([["ann", 1], ["bo", 1], ["cy", 2], ["di", 2]]), mostAGame: 200,
    });
    const of = (who: string) => result.teams.find((t) => t.owner === who)!;

    expect(of("ann")).toMatchObject({ playoffs: "clinched", division: "clinched", bye: "clinched" });
    expect(of("bo")).toMatchObject({ playoffs: "out", division: "out" });
    expect(of("cy").division).toBe("open");
    expect(said(result)["cy"]).toContain("cy clinches the division with a win");
  });

  it("counts a game this week that is already over as played, at its score", () => {
    // cy has already beaten di: bo's loss can no longer be rescued by di
    const result = clinching({
      table, toCome: [[["ann", "bo"], ["cy", "di"]]], playoffTeams: 2, byes: 0,
      rules: byPoints, mostAGame: 200, over: [{ a: "cy", b: "di", points: [120, 80] }],
    });

    expect(said(result)["bo"]).toEqual([
      "bo clinches a playoff spot with a win",
      "bo is out of the playoffs with a loss",
    ]);
    expect(result.teams.find((t) => t.owner === "di")!.playoffs).toBe("out");
  });

  it("says nothing once too many games are left to try them all", () => {
    const week: [string, string][] = [["ann", "bo"], ["cy", "di"]];

    expect(clinching({
      table, toCome: Array.from({ length: 7 }, () => week), playoffTeams: 2, byes: 0,
      rules: byPoints, mostAGame: 200,
    }).worked).toBe(false);
  });
});

/** a goal's paths for a team, as the card says them */
function cardOf(result: ReturnType<typeof clinching>, owner: string) {
  const paths = result.pathsFor!(owner)!;

  return Object.fromEntries(paths.open.map((g) => [g.goal, pathsText(owner, g)]));
}

/** a seeded generator, so a failing league can be had again */
function seeded(seed: number) {
  let s = seed;

  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);

    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** whether a chain's conditions hold for these scores this week */
function atomHolds(atom: Atom, pf: Map<string, number>, s: Map<string, number>): boolean {
  switch (atom.kind) {
    case "result": return s.get(atom.winner)! > s.get(atom.loser)!;
    case "margin": {
      const by = s.get(atom.winner)! - s.get(atom.loser)!;

      return atom.more ? by > atom.gap : by > 0 && by < atom.gap;
    }
    case "ahead":
      return pf.get(atom.team)! + s.get(atom.team)! > pf.get(atom.of)! + s.get(atom.of)!;
    case "either": return atom.options.some((option) => atomHolds(option, pf, s));
    case "points": throw new Error("a rough condition in an exact goal");
  }
}

/**
 * Plays the week many times with scores to the hundredth, ranks each by
 * the league's own standings code, and checks every team's goals come
 * out exactly where its chains say: reached whenever a chain holds, and
 * only then. Says how many goals it checked, and how many of them open.
 */
function checkAgainstStandings(input: {
  table: SeedRow[]; games: [string, string][]; playoffTeams: number; byes: number;
  rules: SeedRules; divisionOf?: Map<string, number>; mostAGame: number; plays: number;
  random: () => number;
}): { goals: number; open: number } {
  const result = clinching({
    table: input.table, toCome: [input.games], playoffTeams: input.playoffTeams,
    byes: input.byes, rules: input.rules, mostAGame: input.mostAGame,
    ...(input.divisionOf ? { divisionOf: input.divisionOf } : {}),
  });
  const pf = new Map(input.table.map((t) => [t.owner, t.pf]));
  const opponent = new Map(input.games.flatMap(([a, b]) => [[a, b], [b, a]] as [string, string][]));
  const goals = input.table.flatMap((t) => {
    const paths = result.pathsFor!(t.owner)!;

    return [
      ...paths.open.filter((g) => g.exact).map((g) => ({
        owner: t.owner, goal: g.goal, paths: g as GoalPaths | null, always: false,
      })),
      ...paths.settled.map((g) => ({
        owner: t.owner, goal: g.goal, paths: null, always: g.standing === "clinched",
      })),
    ];
  });

  for (let play = 0; play < input.plays; play++) {
    const s = new Map(input.table.map((t) => [
      t.owner, opponent.has(t.owner) ? Math.round(input.random() * input.mostAGame * 100) / 100 : 0,
    ]));
    const finals = input.table.map((t) => t.pf + s.get(t.owner)!);
    const level = input.games.some(([a, b]) => s.get(a) === s.get(b)) ||
      finals.some((x, i) => finals.some((y, j) => j > i && Math.abs(x - y) < 1e-6));

    if (level) {
      continue;
    }

    const now = standingsNow({
      table: withGames(input.table, input.games.map(([a, b]) => ({ a, b, points: [s.get(a)!, s.get(b)!] as [number, number] }))),
      playoffTeams: input.playoffTeams, rules: input.rules,
      ...(input.divisionOf ? { divisionOf: input.divisionOf } : {}),
    });
    const reached = (owner: string, goal: Goal) => goal === "playoffs" ? now.seeds.includes(owner)
      : goal === "division" ? now.winners.includes(owner)
      : now.seeds.includes(owner) && now.seeds.indexOf(owner) < input.byes;

    for (const g of goals) {
      const want = reached(g.owner, g.goal);

      if (!g.paths) {
        expect(want, `${g.owner} ${g.goal} settled`).toBe(g.always);
        continue;
      }

      const won = s.get(g.owner)! > s.get(opponent.get(g.owner) ?? g.owner)!;
      const said = g.paths.chains.some((chain) =>
        (!g.paths!.win || won) && chain.every((atom) => atomHolds(atom, pf, s)));

      expect(said, `${g.owner} ${g.goal} with ${JSON.stringify([...s])}:\n` +
        pathsText(g.owner, g.paths).join("\n")).toBe(want);
    }
  }

  return { goals: goals.length, open: goals.filter((g) => g.paths).length };
}

describe("ways to clinch, in the fewest conditions", () => {
  /**
   * The bye race on the league's own scenarios screen: the leader at 10-3
   * plays the team a game back, which trails it by 127.92 in points for,
   * while the other team a game back, 12.78 behind the leader, plays
   * somebody who cannot catch any of them. Two byes.
   */
  const bye = () => clinching({
    table: [
      row("mill", 10, 1500), row("matt", 9, 1372.08), row("tbd", 9, 1487.22),
      row("sftb", 7, 1300), row("x", 3, 1000), row("y", 2, 900),
    ],
    toCome: [[["matt", "mill"], ["tbd", "sftb"], ["x", "y"]]],
    playoffTeams: 4, byes: 2, rules: byPoints, mostAGame: 200,
  });

  it("says a points tie with the team you play as a margin, and others' as total points", () => {
    expect(cardOf(bye(), "mill").bye).toEqual([
      "Any one of these:",
      "Win",
      "tbd loss",
      // ahead of matt: a win, or a loss by less than its lead
      "Lose by less than 127.92",
      "Stay ahead of tbd (lead: 12.78) in total points",
    ]);
    expect(cardOf(bye(), "matt").bye).toEqual([
      "Any one of these:",
      "Win · tbd loss",
      "Win by 127.93+",
      "Win · Outscore tbd by 115.15+ this week",
      // the league's own screen leaves this one off: both lose, and matt
      // is level with tbd for the second bye
      "tbd loss · Outscore tbd by 115.15+ this week",
    ]);
  });

  it("names the games each goal turns on, the team's own first", () => {
    const paths = bye().pathsFor!("matt")!;

    expect(paths.open.map((g) => g.goal)).toEqual(["bye"]);
    expect(paths.open[0]!.games).toEqual([["matt", "mill"], ["tbd", "sftb"]]);
    expect(paths.settled).toEqual([{ goal: "playoffs", standing: "clinched" }]);
  });

  /**
   * Three teams a game back of three spots: one in with a win only if a
   * rival loses and it passes him on points, each rival a different gap
   * away. Every way takes the win, so the win is said once.
   */
  it("lifts out a win every way takes", () => {
    const result = clinching({
      table: [
        row("sftb", 7, 1000), row("mike", 8, 1002.78), row("murray", 8, 966.28),
        row("austin", 8, 1174.9), row("o1", 0, 0), row("o2", 0, 0), row("o3", 0, 0), row("o4", 0, 0),
      ],
      toCome: [[["sftb", "o1"], ["mike", "o2"], ["murray", "o3"], ["austin", "o4"]]],
      playoffTeams: 3, byes: 0, rules: byPoints, mostAGame: 200,
    });
    const playoffs = result.pathsFor!("sftb")!.open[0]!;

    expect(playoffs.win).toBe(true);
    expect(pathsText("sftb", playoffs)).toEqual([
      "Win · Plus any one of these:",
      "murray loss · Stay ahead of murray (lead: 33.72) in total points",
      "mike loss · Outscore mike by 2.79+ this week",
      "austin loss · Outscore austin by 174.91+ this week",
    ]);
    expect(playoffs.games.map(([a]) => a)).toEqual(["sftb", "murray", "mike", "austin"]);
  });

  it("leaves out a gap no week can close", () => {
    // austin is more than the most a team scores in a week ahead
    const result = clinching({
      table: [
        row("sftb", 7, 1000), row("austin", 8, 1250), row("o1", 0, 0), row("o2", 0, 0),
      ],
      toCome: [[["sftb", "o1"], ["austin", "o2"]]],
      playoffTeams: 1, byes: 0, rules: byPoints, mostAGame: 200,
    });

    expect(result.pathsFor!("sftb")!.open).toEqual([]);
    expect(result.pathsFor!("sftb")!.settled).toEqual([{ goal: "playoffs", standing: "out" }]);
  });

  /**
   * The circle again, two spots this time: me beat brave, brave beat
   * jake, jake beat me. All three level, the best on points goes first
   * and the other two by their own game, so me is in unless brave tops
   * the three on points: me ahead of brave, or jake ahead of brave.
   */
  it("says where two other teams' order on points decides it", () => {
    const met = (won: number) => ({ won, games: 1 });
    const table = [
      { ...row("me", 6, 1000), versus: { brave: met(1), jake: met(0) } },
      { ...row("jake", 6, 1050), versus: { me: met(1), brave: met(0) } },
      { ...row("brave", 6, 980), versus: { jake: met(1), me: met(0) } },
      row("x", 0, 0), row("y", 0, 0), row("z", 0, 0),
    ];
    const rules: SeedRules = { seedBy: "wins", ties: ["sweep", "pf"], divisions: false };
    const result = clinching({
      table, toCome: [[["me", "x"], ["jake", "y"], ["brave", "z"]]], playoffTeams: 2, byes: 0,
      rules, mostAGame: 200,
    });
    const lines = cardOf(result, "me").playoffs!;

    expect(lines.some((line) => line.includes("jake stays ahead of brave in total points (lead: 70.00)")))
      .toBe(true);
    expect(checkAgainstStandings({
      table, games: [["me", "x"], ["jake", "y"], ["brave", "z"]], playoffTeams: 2, byes: 0,
      rules, mostAGame: 200, plays: 600, random: seeded(7),
    }).open).toBeGreaterThan(0);
  });

  it("matches the standings for every way the week can go, on the bye race", () => {
    expect(checkAgainstStandings({
      table: [
        row("mill", 10, 1500), row("matt", 9, 1372.08), row("tbd", 9, 1487.22),
        row("sftb", 7, 1300), row("x", 3, 1000), row("y", 2, 900),
      ],
      games: [["matt", "mill"], ["tbd", "sftb"], ["x", "y"]],
      playoffTeams: 4, byes: 2, rules: byPoints, mostAGame: 200, plays: 800, random: seeded(1),
    })).toEqual({ goals: 12, open: 3 });
  });

  /**
   * Leagues made up at random, divisions and head-to-head among them,
   * records bunched so ties are common: every goal of every team checked
   * against the standings over hundreds of weeks played out.
   */
  it("matches the standings in leagues made up at random", () => {
    const random = seeded(2026);
    let checked = 0;
    let open = 0;

    for (let league = 0; league < 24; league++) {
      const n = random() < 0.5 ? 6 : 8;
      const names = Array.from({ length: n }, (_, k) => `t${k}`);
      const versus = new Map(names.map((name) => [name, {} as Record<string, { won: number; games: number }>]));

      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          if (random() < 0.5) {
            const won = random() < 0.5 ? 1 : 0;

            versus.get(names[a]!)![names[b]!] = { won, games: 1 };
            versus.get(names[b]!)![names[a]!] = { won: 1 - won, games: 1 };
          }
        }
      }

      const table = names.map((name) => ({
        ...row(name, 4 + Math.floor(random() * 3), Math.round((1000 + random() * 250) * 100) / 100),
        versus: versus.get(name)!,
      }));
      const order = [...names].sort(() => random() - 0.5);
      const games = Array.from({ length: n / 2 }, (_, k) => [order[2 * k]!, order[2 * k + 1]!] as [string, string]);
      const divided = random() < 0.5;
      const ties = [["pf"], ["h2h", "pf"], ["sweep", "pf"]][Math.floor(random() * 3)] as SeedRules["ties"];
      const playoffTeams = 2 + Math.floor(random() * 2);

      const found = checkAgainstStandings({
        table, games, playoffTeams, byes: random() < 0.5 ? 1 : 0,
        rules: { seedBy: "wins", ties, divisions: divided },
        ...(divided ? { divisionOf: new Map(names.map((name, k) => [name, k % 2])) } : {}),
        mostAGame: 200, plays: 150, random,
      });

      checked += found.goals;
      open += found.open;
    }

    expect(checked).toBeGreaterThan(100);
    expect(open).toBeGreaterThan(40);
  });

  it("says each condition plainly, with the leads to keep in one", () => {
    const keep: Atom[] = [
      { kind: "result", winner: "me", loser: "x", week: 0, about: "loser" },
      { kind: "result", winner: "y", loser: "ann", week: 0, about: "loser" },
      { kind: "ahead", team: "me", of: "ann", lead: 36.24 },
      { kind: "ahead", team: "me", of: "bo", lead: 151.38 },
      { kind: "ahead", team: "me", of: "cy", lead: 172.1 },
    ];

    expect(chainText("me", keep)).toBe("Win · ann loss · Stay ahead of ann (lead: 36.24), " +
      "bo (lead: 151.38) and cy (lead: 172.10) in total points");
    expect(chainText("me", [
      { kind: "margin", winner: "di", loser: "me", gap: 20.5, more: false },
      { kind: "either", options: [
        { kind: "result", winner: "z", loser: "jo", week: 0, about: "loser" },
        { kind: "ahead", team: "me", of: "jo", lead: -3.1 },
      ] },
      { kind: "ahead", team: "jo", of: "di", lead: 4 },
    ])).toBe("Lose by less than 20.50 · jo loss or outscore jo by 3.11+ this week · " +
      "jo stays ahead of di in total points (lead: 4.00)");
    // with more than one week left, a result says its week
    expect(chainText("me", [{ kind: "result", winner: "ann", loser: "bo", week: 1, about: "loser" }], 13))
      .toBe("bo loss in week 14");
    // names stand out, and so does the team's own win
    expect(chainSays("me", keep.slice(0, 2))).toEqual([
      [{ text: "Win", tone: "win" }],
      [{ text: "ann", tone: "team" }, { text: " loss" }],
    ]);
  });

  it("checks points roughly where more than one week is left", () => {
    const result = clinching({
      table: [row("ann", 4, 1000), row("bo", 4, 950), row("cy", 0, 0), row("di", 0, 0)],
      toCome: [[["ann", "cy"], ["bo", "di"]], [["ann", "di"], ["bo", "cy"]]],
      playoffTeams: 1, byes: 0, rules: byPoints, mostAGame: 200,
    });
    const playoffs = result.pathsFor!("ann")!.open[0]!;

    expect(playoffs.exact).toBe(false);
    expect(pathsText("ann", playoffs, 13)).toContain("Win · Win in week 14 · Win the tiebreak on total points");
  });
});

describe("the tools under it", () => {
  it("finds scores that meet every bound, or says none can", () => {
    // two teams, node 2 is zero: each scores 0 to 100, the first 30 more than the second
    const base = [0, 2, 0, 2, 0, 100, 1, 2, 0, 2, 1, 100];
    const s = scoresFor(2, [...base, 0, 1, -30])!;

    expect(s[0]! - s[1]!).toBeGreaterThanOrEqual(30);
    expect(scoresFor(2, [...base, 0, 1, -130])).toBeNull();
  });

  it("covers what is wanted in the fewest cubes, using what cannot happen", () => {
    // two conditions: wanted where either holds, and the both-hold way cannot happen
    const value = Int8Array.from([0, 1, 1, -1]);

    expect(minimize(value, 2, () => 1)).toEqual(expect.arrayContaining([
      { fixed: 1, value: 1 }, { fixed: 2, value: 2 },
    ]));
    // with the both-hold way wanted as well it is still two
    expect(minimize(Int8Array.from([0, 1, 1, 1]), 2, () => 1)).toHaveLength(2);
    // and one where the other way cannot happen either
    expect(minimize(Int8Array.from([-1, 1, 1, 1]), 2, () => 1)).toEqual([{ fixed: 0, value: 0 }]);
  });
});

describe("the most a team could score", () => {
  it("is the league's best week with a quarter on top", () => {
    expect(mostAGameFrom([[100, 160, null], [120, 90]])).toBe(200);
  });

  it("is anything at all before anybody has played", () => {
    expect(mostAGameFrom([[], [null]])).toBe(Infinity);
  });
});
