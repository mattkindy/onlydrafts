import { describe, expect, it } from "vitest";

import type { Result } from "./clinching.ts";
import {
  layoutScenarios, MOST_SURE, scenariosText, type ScenarioItem, type ScenariosInput,
} from "./shareScenarios.ts";

const beat = (winner: string, loser: string, week = 0): Result => ({ winner, loser, week });

const INPUT: ScenariosInput = {
  league: "Test League",
  week: 13,
  team: "me",
  mine: "me",
  clinch: { playoffs: "open" },
  scenarios: {
    sure: [[beat("me", "sam")], [beat("me", "sam"), beat("al", "bo")]],
    onPoints: [[beat("al", "bo")]],
    pointsWith: ["bo", "al"],
  },
  worked: true,
  pf: new Map([["me", 1000], ["bo", 1017], ["al", 961]]),
  ties: { won: 0.05, lost: 0.26, by: [{ by: "pf", share: 1 }], against: [] },
};

const of = <K extends ScenarioItem["kind"]>(items: ScenarioItem[], kind: K) =>
  items.filter((i): i is Extract<ScenarioItem, { kind: K }> => i.kind === kind);

describe("the ways-in picture", () => {
  const picture = layoutScenarios(INPUT);
  const said = scenariosText(picture);

  it("says whose ways in they are, and the week", () => {
    expect(said[0]).toBe("Test League");
    expect(picture.subtitle).toBe("how me gets in, week 13");
  });

  it("lists the ways that do it whatever the points, then the ones that need points", () => {
    expect(said).toEqual([
      "Test League",
      "how me gets in, week 13",
      "in if any one of these happens",
      "me beats sam",
      "me beats sam",
      "and al beats bo",
      "in if these happen and me is ahead on points",
      "al beats bo",
      "If it comes down to points for, me trails bo by 17 and leads al by 39.",
      "me won a tiebreak for a spot in 5% of simulated seasons and lost one in 26%,",
      "mostly on points for.",
      "onlydrafts · from the table now and the games left",
    ]);
  });

  it("numbers each way and puts it on a card tall enough for its results", () => {
    const cards = of(picture.items, "card");
    const results = of(picture.items, "result");

    expect(results.map((r) => r.n)).toEqual(["1", "2", null, "1"]);
    expect(cards.map((c) => c.height)).toEqual([68, 112, 68]);
    results.forEach((r) => {
      const card = cards.filter((c) => c.y <= r.y).at(-1)!;

      expect(r.y + 44).toBeLessThanOrEqual(card.y + card.height);
    });
  });

  it("marks the team's own wins, the way the page outlines them", () => {
    expect(of(picture.items, "result").map((r) => r.own)).toEqual(["win", "win", null, null]);
  });

  it("marks your team where the picture is about somebody else's", () => {
    const theirs = layoutScenarios({ ...INPUT, team: "al", mine: "me" });

    expect(of(theirs.items, "result").map((r) => r.mine)).toEqual(["winner", "winner", null, null]);
    expect(of(picture.items, "result").every((r) => r.mine === null)).toBe(true);
  });

  it("says the week of each result where more than one week is left", () => {
    const later = layoutScenarios({
      ...INPUT,
      scenarios: { sure: [[beat("me", "sam"), beat("al", "bo", 1)]], onPoints: [], pointsWith: [] },
    });

    expect(of(later.items, "result").map((r) => r.week)).toEqual(["wk 13", "wk 14"]);
    expect(of(picture.items, "result").every((r) => r.week === null)).toBe(true);
  });

  it("counts the ways it leaves off, so the count adds up", () => {
    const many = Array.from({ length: MOST_SURE + 3 }, (_, k) => [beat("me", `t${k}`)]);
    const long = layoutScenarios({
      ...INPUT, scenarios: { sure: many, onPoints: [], pointsWith: [] },
    });

    expect(of(long.items, "card").length).toBe(MOST_SURE);
    expect(scenariosText(long)).toContain(`${MOST_SURE} of the ${MOST_SURE + 3} ways shown.`);
  });

  it("says a settled team is in or out, and what else it has clinched", () => {
    const won = layoutScenarios({
      ...INPUT, scenarios: null, clinch: { playoffs: "clinched", bye: "clinched" },
    });
    const gone = layoutScenarios({ ...INPUT, scenarios: null, clinch: { playoffs: "out" } });

    expect(won.subtitle).toBe("me is in, week 13");
    expect(scenariosText(won)).toContain("In the playoffs no matter what.");
    expect(scenariosText(won)).toContain("Has clinched a bye.");
    expect(gone.subtitle).toBe("me is out, week 13");
    expect(scenariosText(gone)).toContain("Out of the playoffs no matter what.");
  });

  it("says so where there is no way in, or too many games left to list them", () => {
    expect(scenariosText(layoutScenarios({
      ...INPUT, scenarios: { sure: [], onPoints: [], pointsWith: [] },
    }))).toContain("No way in.");
    expect(scenariosText(layoutScenarios({ ...INPUT, scenarios: null, worked: false })))
      .toContain("Too many games are left to list every way in.");
  });

  it("leaves the tiebreak line off where it is not given, as under a what-if", () => {
    expect(scenariosText(layoutScenarios({ ...INPUT, ties: undefined })).join(" "))
      .not.toContain("tiebreak");
  });

  it("goes down the picture without two things in the same place", () => {
    const ys = picture.items.filter((i) => i.kind !== "card").map((i) => i.y);

    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(new Set(ys).size).toBe(ys.length);
    expect(picture.height).toBeGreaterThan(ys.at(-1)! + 60);
  });
});
