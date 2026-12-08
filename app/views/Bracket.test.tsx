import { describe, expect, it } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";

import type { BracketGame, PlayoffOdds } from "../lib/seasonStats.ts";
import { Bracket, comesUp } from "./Bracket.tsx";

const SEEDS = ["ann", "bo", "cy", "me", "ed", "flo"];

/** a team's odds with the bracket played out, three rounds, a bye for the top two */
function team(
  owner: string, playoffs: number, reach: number[], champion: number, seeds: number[], bye = 0,
): PlayoffOdds {
  return {
    owner, playoffs, first: 0, wins: 8, champion, reach, seeds, bye,
    second: Math.max(0, reach[2]! - champion), third: 0.05,
  };
}

const ODDS: PlayoffOdds[] = [
  team("ann", 1, [1, 1, 0.6, 0.35], 0.35, [0.8, 0.2], 1),
  team("bo", 1, [1, 1, 0.5, 0.3], 0.3, [0.2, 0.8], 1),
  team("cy", 0.9, [0.9, 0.6, 0.3, 0.2], 0.2, [0, 0, 0.9]),
  team("me", 0.6, [0.6, 0.3, 0.1, 0.05], 0.05, [0, 0, 0, 0.6]),
  team("ed", 0.5, [0.5, 0.2, 0.05, 0.02], 0.02, [0, 0, 0, 0, 0.5]),
  team("flo", 0.4, [0.4, 0.1, 0.02, 0.01], 0.01, [0, 0, 0, 0, 0, 0.4]),
  team("gus", 0.2, [0.2, 0.05, 0.01, 0.005], 0.005, [0, 0, 0, 0, 0, 0.2]),
  { owner: "zed", playoffs: 0, first: 0, wins: 3, champion: 0, reach: [0, 0, 0, 0], seeds: [] },
];

const game = (round: number, a: string, b: string, share: number, aWins: number): BracketGame =>
  ({ round, a, b, share, aWins });

const GAMES: BracketGame[][] = [
  [game(0, "cy", "flo", 0.3, 0.7), game(0, "me", "ed", 0.25, 0.55), game(0, "cy", "gus", 0.1, 0.8)],
  [game(1, "ann", "me", 0.2, 0.7), game(1, "bo", "cy", 0.3, 0.52), game(1, "ann", "ed", 0.1, 0.75)],
  [game(2, "ann", "bo", 0.25, 0.53)],
];

function drawn() {
  const into = document.createElement("div");

  render(
    <Bracket
      odds={ODDS} games={GAMES} rounds={3} playoffTeams={6} reseed mine="me" seeds={SEEDS}
    />,
    into,
  );

  return into;
}

const texts = (at: Element, sel: string) =>
  Array.from(at.querySelectorAll(sel)).map((el) => el.textContent!.replace(/\s+/g, " ").trim());

/** a table's rows, a cell's text apart from the next */
const rowsOf = (at: Element, sel: string) =>
  Array.from(at.querySelectorAll(`${sel} tbody tr`)).map((tr) =>
    Array.from(tr.children).map((td) => td.textContent).join(" ").trim());

describe("how often a game comes up", () => {
  it("says it in whole percents, never 100% for a game that can miss nor 0% for one that can happen", () => {
    expect([1, 0.9996, 0.996, 0.974, 0.12, 0.004, 0.0001].map(comesUp)).toEqual([
      "every season", "every season", "99% of seasons", "97% of seasons", "12% of seasons",
      "<1% of seasons", "almost never",
    ]);
  });
});

describe("the bracket drawn", () => {
  it("draws the wild card games, the semifinals and the final, then a champion", () => {
    const at = drawn();

    expect(texts(at, ".bkcap span:first-child"))
      .toEqual(["wild card", "wild card", "semis", "semis", "final"]);
    // the top seed's semifinal is fed by the 4 against the 5, as reseeding sends it
    expect(texts(at, ".bkgame")[0]).toContain("me");
    expect(texts(at, ".bkchamp")[0]).toBe("championannwins the title in 35% of seasons");
  });

  it("gives each game's sides chances that add up, and how often the game comes up", () => {
    const at = drawn();
    const first = at.querySelector(".bkgame")!;

    expect(texts(first, ".bkteam b")).toEqual(["55%", "45%"]);
    expect(texts(first, ".bkcap span:last-child")).toEqual(["25% of seasons"]);
  });

  it("opens on your team and its odds, and lights its way through", () => {
    const at = drawn();

    expect(at.querySelector(".bkpathhead b")!.textContent).toBe("me");
    expect(texts(at, ".bksteps li")).toEqual(
      ["makes it60%", "semis30%", "final10%", "title5%"]);
    expect(at.querySelectorAll(".bkteam.on").length).toBe(2);
    expect(rowsOf(at, ".bkmeets")[0]).toBe("wild card ed 25% 55%");
  });

  it("switches to a team tapped in the bracket", async () => {
    const at = drawn();
    const bo = Array.from(at.querySelectorAll<HTMLButtonElement>(".bkteam"))
      .find((b) => b.textContent!.includes("bo"))!;

    await act(() => bo.click());

    expect(at.querySelector(".bkpathhead b")!.textContent).toBe("bo");
    expect(rowsOf(at, ".bkmeets")[0]).toBe("wild card sits it out 100%");
    expect(at.querySelectorAll(".bkv.on").length).toBeGreaterThan(0);
  });

  it("offers the teams today's seeds leave out, and keeps the odds table in a fold", async () => {
    const at = drawn();
    const gus = at.querySelector<HTMLButtonElement>(".bkother")!;

    expect(gus.textContent).toBe("gus 20%");
    await act(() => gus.click());
    expect(at.querySelector(".bkpathhead b")!.textContent).toBe("gus");
    expect(at.querySelector<HTMLDetailsElement>(".brkmore")!.open).toBe(false);
    expect(texts(at, ".brkodds tbody td:first-child")).not.toContain("zed");
  });
});
