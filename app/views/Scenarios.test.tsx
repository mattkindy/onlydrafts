import { describe, expect, it, vi } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";

import type { Atom, Clinching, TeamPaths } from "../lib/clinching.ts";
import type { PlayoffOdds } from "../lib/seasonStats.ts";
import { cardId, Scenarios } from "./Scenarios.tsx";

const loss = (loser: string, winner: string): Atom =>
  ({ kind: "result", winner, loser, week: 0, about: "loser" });

const PATHS: Record<string, TeamPaths> = {
  me: {
    owner: "me", settled: [],
    open: [{
      goal: "playoffs", win: true, exact: true, games: [["me", "sam"], ["al", "bo"]],
      chains: [[loss("bo", "al")], [{ kind: "ahead", team: "me", of: "bo", lead: 12.78 }]],
    }],
  },
  bo: {
    owner: "bo", settled: [{ goal: "bye", standing: "out" }],
    open: [{
      goal: "playoffs", win: false, exact: true, games: [["al", "bo"]],
      chains: [[{ kind: "margin", winner: "bo", loser: "al", gap: 40.5, more: true }]],
    }],
  },
  al: {
    owner: "al", settled: [],
    open: [{ goal: "playoffs", win: false, exact: false, games: [["al", "bo"]], chains: [[loss("al", "bo")], [loss("me", "sam")]] }],
  },
  sam: { owner: "sam", settled: [{ goal: "playoffs", standing: "out" }], open: [] },
};

const CLINCHES: Clinching = {
  teams: Object.keys(PATHS).map((owner) => ({ owner, playoffs: "open", needs: [] })),
  worked: true,
  pathsFor: (owner) => PATHS[owner] ?? null,
};

const odds = (owner: string, playoffs: number): PlayoffOdds => ({ owner, playoffs, first: 0, wins: 7 });

function drawn(clinches: Clinching | null = CLINCHES) {
  const into = document.createElement("div");

  vi.useFakeTimers();
  act(() => {
    render(
      <Scenarios
        clinches={clinches}
        // al has more at stake than bo, so comes before it
        odds={[odds("me", 0.9), odds("bo", 0.2), odds("al", 0.5), odds("sam", 0)]}
        records={new Map([["me", { wins: 8, losses: 5, ties: 0 }]])}
        order={["me", "al", "bo", "sam"]}
        live={undefined}
        strength={new Map([["me", { mean: 120, sd: 20 }], ["sam", { mean: 100, sd: 20 }], ["al", { mean: 110, sd: 20 }], ["bo", { mean: 110, sd: 20 }]])}
        mine="me" coming={14} league="Test League"
      />,
      into,
    );
  });
  act(() => {
    vi.runAllTimers();
  });
  vi.useRealTimers();

  return into;
}

const texts = (at: Element, sel: string) =>
  Array.from(at.querySelectorAll(sel)).map((el) => el.textContent!.replace(/\s+/g, " ").trim());

describe("the ways to clinch drawn", () => {
  it("puts your card first, then the teams with the most at stake, and the settled ones last", () => {
    const at = drawn();

    expect(texts(at, ".scard:not(.sdone) h3")).toEqual(["meyou", "al", "bo"]);
    expect(texts(at, ".sdone li")).toEqual(["samOut of the playoffs"]);
    expect(at.querySelector(".scard")!.id).toBe(cardId("me"));
  });

  it("says the record, the place and the chance, each with what it is", () => {
    expect(texts(drawn(), ".smeta")[0]).toBe("8-5 · 1st now · 90% to make the playoffs");
  });

  it("lifts the win every way takes, then numbers the ways", () => {
    const at = drawn();
    const mine = at.querySelector(".scard")!;

    expect(texts(mine, ".slead")).toEqual(["Win · Plus any one of these:"]);
    expect(texts(mine, ".sways li")).toEqual([
      "bo loss", "Stay ahead of bo (lead: 12.78) in total points",
    ]);
    expect(texts(mine, ".sgoalhead")[0]).toContain("Clinches a playoff spot with");
  });

  it("says a single way on its own line, and what is settled as a chip", () => {
    const bo = drawn().querySelectorAll(".scard")[2]!;

    expect(texts(bo, ".sway")).toEqual(["Win by 40.51+"]);
    expect(texts(bo, ".schip")).toEqual(["Can't get a bye"]);
  });

  it("lists the games that matter with each side's chance to win and projected points", () => {
    const mine = drawn().querySelector(".scard")!;

    const rows = Array.from(mine.querySelectorAll(".sgame .sgrow")).map((row) =>
      Array.from(row.children).map((cell) => cell.textContent).filter(Boolean).join(" "));

    // twenty points apart with a spread of twenty a side: 76 to 24
    expect(rows).toEqual(["me 76% 120.0", "sam 24% 100.0", "al 50% 110.0", "bo 50% 110.0"]);
  });

  it("says so where the points are not worked out", () => {
    const al = drawn().querySelectorAll(".scard")[1]!;

    expect(texts(al, ".snote")[0]).toContain("not worked out");
  });

  it("says it is working, and says so where too many games are left", () => {
    expect(texts(drawn(null), ".hint")).toEqual(["Working out what each team needs to clinch."]);
    expect(texts(drawn({ teams: [], worked: false }), ".hint"))
      .toEqual(["Too many games are left to work out the ways to clinch yet."]);
  });
});
