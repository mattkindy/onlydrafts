import { describe, expect, it } from "vitest";
import { clinching, mostAGameFrom, needsSays } from "./clinching.ts";
import type { SeedRow } from "./seasonStats.ts";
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

describe("the most a team could score", () => {
  it("is the league's best week with a quarter on top", () => {
    expect(mostAGameFrom([[100, 160, null], [120, 90]])).toBe(200);
  });

  it("is anything at all before anybody has played", () => {
    expect(mostAGameFrom([[], [null]])).toBe(Infinity);
  });
});
