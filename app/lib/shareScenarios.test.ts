import { describe, expect, it } from "vitest";

import type { Atom, GoalPaths, Run, TeamPaths } from "./clinching.ts";
import {
  gameLine, layoutScenarios, MOST_WAYS, scenariosText, wrapRuns,
  type ScenarioItem, type ScenariosInput,
} from "./shareScenarios.ts";

const loss = (loser: string, winner: string): Atom =>
  ({ kind: "result", winner, loser, week: 0, about: "loser" });
const ahead = (team: string, of: string, lead: number): Atom => ({ kind: "ahead", team, of, lead });

const BYE: GoalPaths = {
  goal: "bye", win: true, exact: true,
  chains: [[loss("bo", "al")], [ahead("me", "bo", 12.78)]],
  games: [["me", "sam"], ["al", "bo"]],
};
const SPOT: GoalPaths = {
  goal: "playoffs", win: false, exact: true,
  chains: [[{ kind: "margin", winner: "me", loser: "sam", gap: 120.79, more: true }]],
  games: [["me", "sam"]],
};
const PATHS: TeamPaths = { owner: "me", open: [BYE, SPOT], settled: [{ goal: "division", standing: "out" }] };

const INPUT: ScenariosInput = {
  league: "Test League",
  week: 14,
  team: "me",
  mine: "me",
  paths: PATHS,
  worked: true,
  games: [
    { a: "me", b: "sam", odds: 0.62, projected: [118.44, 104.2] },
    { a: "al", b: "bo", odds: 0.3, projected: [100, 120] },
  ],
};

const of = <K extends ScenarioItem["kind"]>(items: ScenarioItem[], kind: K) =>
  items.filter((i): i is Extract<ScenarioItem, { kind: K }> => i.kind === kind);
// the no-break space that holds a dot to the word before it reads as a space
const plain = (lines: string[]) => lines.map((line) => line.replace(/ /g, " "));
const text = (runs: Run[]) => runs.map((r) => r.text).join("");

describe("the ways-to-clinch picture", () => {
  const picture = layoutScenarios(INPUT);

  it("reads like the team's card: settled, each open goal's ways, then the games that matter", () => {
    expect(plain(scenariosText(picture))).toEqual([
      "Test League",
      "how me clinches in week 14",
      "Can't win the division",
      "Clinches a first-round bye with",
      "Win · Plus any one of these:",
      "1. bo loss",
      "2. Stay ahead of bo (lead: 12.78) in total points",
      "Clinches a playoff spot with",
      "Win by 120.80+",
      "games that matter",
      "me 62% 118.4",
      "sam 38% 104.2",
      "al 30% 100.0",
      "bo 70% 120.0",
      "onlydrafts · from the table now and the games left",
    ]);
  });

  it("puts each goal's ways on a card tall enough for its lines", () => {
    const cards = of(picture.items, "card");
    const lines = of(picture.items, "line");

    expect(cards).toHaveLength(2);
    lines.forEach((line) => {
      const card = cards.filter((c) => c.y <= line.y).at(-1)!;

      expect(line.y + 42).toBeLessThanOrEqual(card.y + card.height);
    });
  });

  it("marks the team and your team in the games, and fills each bar by its chance", () => {
    const sides = of(picture.items, "side");

    expect(sides.map((s) => s.team)).toEqual([true, false, false, false]);
    expect(sides.map((s) => s.share)).toEqual([0.62, 1 - 0.62, 0.3, 0.7]);

    const theirs = of(layoutScenarios({ ...INPUT, team: "al" }).items, "side");

    expect(theirs.map((s) => s.mine)).toEqual([true, false, false, false]);
  });

  it("numbers the ways only where there is more than one, and wraps a long one under its number", () => {
    const long: Atom[] = [
      loss("bo", "al"), loss("cy", "di"), loss("ed", "flo"),
      ahead("me", "bo", 1.5), ahead("me", "cy", 22.25), ahead("me", "ed", 70),
    ];
    const wrapped = layoutScenarios({
      ...INPUT, paths: { ...PATHS, open: [{ ...SPOT, chains: [long, [loss("gus", "hal")]] }] },
    });
    const lines = of(wrapped.items, "line");

    expect(text(lines[0]!.runs)).toBe("Any one of these:");
    expect(lines[1]!.n).toBe("1");
    expect(lines[2]!.n).toBeNull();
    expect(lines.filter((l) => l.n).map((l) => l.n)).toEqual(["1", "2"]);
    lines.forEach((l) => expect(text(l.runs).startsWith("·")).toBe(false));
    expect(plain(lines.map((l) => text(l.runs))).join(" ")).toContain(
      "bo loss · cy loss · ed loss · Stay ahead of bo (lead: 1.50), cy (lead: 22.25) and ed (lead: 70.00) in total points",
    );
    expect(of(picture.items, "line").find((l) => text(l.runs).startsWith("Win by"))!.n).toBeNull();
  });

  it("counts the ways it leaves off, without a bare count of a count", () => {
    const many = Array.from({ length: MOST_WAYS + 3 }, (_, k) => [loss(`t${k}`, "x")]);
    const said = scenariosText(layoutScenarios({
      ...INPUT, paths: { ...PATHS, open: [{ ...SPOT, chains: many }] },
    }));

    expect(said.filter((s) => / loss$/.test(s))).toHaveLength(MOST_WAYS);
    expect(said).toContain("Plus 3 more ways on the stats tab");
  });

  it("says where a settled team stands, and leaves the games off", () => {
    const done = layoutScenarios({
      ...INPUT,
      paths: {
        owner: "me", open: [],
        settled: [{ goal: "bye", standing: "clinched" }, { goal: "playoffs", standing: "clinched" }],
      },
    });

    expect(done.subtitle).toBe("where me stands in week 14");
    expect(scenariosText(done)).toContain("Clinched a first-round bye");
    expect(scenariosText(done)).not.toContain("Clinched a playoff spot");
    expect(of(done.items, "side")).toHaveLength(0);
    expect(scenariosText(layoutScenarios({
      ...INPUT, paths: { owner: "me", open: [], settled: [{ goal: "playoffs", standing: "out" }] },
    }))).toContain("Out of the playoffs");
  });

  it("says so where the points are not worked out, or too many games are left", () => {
    expect(scenariosText(layoutScenarios({
      ...INPUT, paths: { ...PATHS, open: [{ ...SPOT, exact: false }] },
    }))).toContain("Where it comes down to total points, the points it takes are not worked out.");
    expect(scenariosText(layoutScenarios({ ...INPUT, paths: null, worked: false })))
      .toContain("Too many games are left to work out the ways to clinch.");
  });

  it("goes down the picture without two things in the same place", () => {
    const ys = picture.items.filter((i) => i.kind !== "card").map((i) => i.y);

    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(new Set(ys).size).toBe(ys.length);
    expect(picture.height).toBeGreaterThan(ys.at(-1)! + 60);
  });
});

describe("breaking a way into lines", () => {
  it("breaks at spaces only, keeps each word's tone and holds the dot to the word before it", () => {
    const lines = wrapRuns([
      { text: "Win", tone: "win" }, { text: " · " },
      { text: "Outscore " }, { text: "Kaifeng", tone: "team" }, { text: " by 3.02+ this week" },
    ], 12);

    expect(lines.map(text)).toEqual(["Win ·", "Outscore", "Kaifeng by", "3.02+ this", "week"]);
    expect(lines[0]![0]).toEqual({ text: "Win", tone: "win" });
    expect(lines[2]![0]).toEqual({ text: "Kaifeng", tone: "team" });
  });
});

describe("a game's chance and projected points", () => {
  const live = [{
    a: "bo", b: "me", odds: 0.7, projected: [120, 100] as [number, number],
    started: true, points: [40, 30] as [number, number],
  }];

  it("takes the matchup tab's, turned round to the order asked for", () => {
    const turned = gameLine("me", "bo", live, undefined)!;

    expect(turned).toMatchObject({ a: "me", b: "bo", projected: [100, 120] });
    expect(turned.odds).toBeCloseTo(0.3, 9);
    expect(gameLine("bo", "me", live, undefined)!.odds).toBe(0.7);
  });

  it("works it out from each side's projected scoring where the game is not live", () => {
    const strength = new Map([["me", { mean: 110, sd: 20 }], ["al", { mean: 110, sd: 25 }], ["cy", { mean: 90, sd: 20 }]]);

    expect(gameLine("me", "al", undefined, strength)!.odds).toBeCloseTo(0.5, 6);
    expect(gameLine("me", "cy", undefined, strength)!.odds).toBeCloseTo(0.76, 2);
    expect(gameLine("me", "cy", undefined, strength)!.projected).toEqual([110, 90]);
    expect(gameLine("me", "zed", undefined, strength)).toBeNull();
  });
});
