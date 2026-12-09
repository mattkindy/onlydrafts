import { describe, expect, it } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";

import type { League, Matchup } from "../lib/providers.ts";
import { seasonOf, type PlayoffOdds } from "../lib/seasonStats.ts";
import { PowerRanks } from "./PowerRanks.tsx";

const game = (a: string, pa: number, b: string, pb: number): Matchup => ({
  sides: [
    { owner: a, points: pa, starters: [], bench: [] },
    { owner: b, points: pb, starters: [], bench: [] },
  ],
});

const owners = ["ann", "bo", "cy", "dee"];
const league = {
  provider: "sleeper", leagueId: "power", season: 2026, name: "l", size: 4, pays: {},
  slots: null, userId: "u", team: "bo", members: {}, myRoster: [], myPicks: [],
  draftSlot: null, snake: true,
  allRosters: owners.map((owner) => ({ owner, picks: [], keys: [] })),
} as League;

// two weeks played of four. After week 1 the order is ann, bo, cy, dee;
// cy wins again in week 2 while bo ties dee, and the two swap
const weeks = new Map<number, Matchup[]>([
  [1, [game("ann", 120, "bo", 100), game("cy", 90, "dee", 80)]],
  [2, [game("ann", 110, "cy", 115), game("bo", 95, "dee", 95)]],
  [3, [game("ann", 0, "dee", 0), game("bo", 0, "cy", 0)]],
  [4, [game("ann", 0, "bo", 0), game("cy", 0, "dee", 0)]],
]);
const played = [1, 2].map((week) => ({ week, games: weeks.get(week)! }));
const odds: PlayoffOdds[] = [
  { owner: "ann", playoffs: 0.81, first: 0.5, wins: 2.6 },
  { owner: "bo", playoffs: 0.33, first: 0.1, wins: 1.4 },
  { owner: "cy", playoffs: 0.74, first: 0.4, wins: 2.9 },
  { owner: "dee", playoffs: 0.12, first: 0, wins: 1.1 },
];

const drawn = ({ whatIf = false } = {}) => {
  const into = document.createElement("div");

  act(() => render(
    <PowerRanks
      league={league} played={played} weeks={weeks} lastRegular={4} positionOf={() => undefined}
      season={seasonOf(played, null, () => undefined)} odds={odds} whatIf={whatIf}
    />, into));

  return into;
};
/** each row of the table as its cells read */
const rows = (into: HTMLElement) =>
  Array.from(into.querySelectorAll(".pwtable button.drow"))
    .map((row) => Array.from(row.children).map((cell) => cell.textContent));
/** the open team's measures, a row each: what it is, its place, how much it counts */
const breakdown = (into: HTMLElement) =>
  Array.from(into.querySelectorAll(".pwwhy .pwpart:not(.pwhead)"))
    .map((row) => Array.from(row.children).map((cell) => cell.textContent));

describe("power rankings", () => {
  it("lists every team in power order with its move, record, luck and playoff chance", () => {
    expect(rows(drawn())).toEqual([
      ["1", "–", "ann", "1-1", "-0.7", "81%"],
      ["2", "▲1", "cy", "2-0", "+0.7", "74%"],
      ["3", "▼1", "bo", "0-1-1", "-0.3", "33%"],
      ["4", "–", "dee", "0-1-1", "+0.3", "12%"],
    ]);
  });

  it("says which way a team moved, and since when, for a screen reader", () => {
    const moves = Array.from(drawn().querySelectorAll(".pwmove")).map((m) => m.getAttribute("aria-label"));

    expect(moves).toEqual([
      "no change since week 1", "up 1 since week 1", "down 1 since week 1", "no change since week 1",
    ]);
  });

  it("opens your team's eight measures to begin with, each with its place and weight", () => {
    const into = drawn();

    expect(into.querySelector(".drow.open .dname")?.textContent).toBe("bo");
    expect(breakdown(into)).toEqual([
      ["record 0-1-1", "tied 3rd", "18%"],
      ["all-play 2-3-1 (42%)", "3rd", "24%"],
      // bo's 100 and 95 are the league's steadiest pair
      ["consistency ±2.5 per game", "1st", "5%"],
      ["points possible 195.0", "3rd", "18%"],
      ["points for 195.0", "3rd", "24%"],
      // only two weeks so far, and it does not count until the fourth
      ["last 2 weeks 97.5 per game", "3rd", "0%"],
      ["coach 100% of points possible", "tied 1st", "5%"],
      // cy (102.5 per game) and ann (115) are left
      ["schedule left 2 opponents score 108.8 per game", "tied 3rd", "5%"],
    ]);
    expect(into.querySelector(".pwwhy")!.textContent).toContain("Weighted average rank 3.0. Lower is better.");
  });

  it("opens another team when it is tapped, and closes it on a second tap", () => {
    const into = drawn();
    const ann = Array.from(into.querySelectorAll<HTMLButtonElement>(".pwtable button.drow"))[0]!;

    act(() => ann.click());
    expect(into.querySelector(".drow.open .dname")?.textContent).toBe("ann");
    expect(into.querySelectorAll(".pwwhy")).toHaveLength(1);

    act(() => ann.click());
    expect(into.querySelectorAll(".pwwhy")).toHaveLength(0);
  });

  it("charts each team's rank by week, 1st at the top, following your team", () => {
    const into = drawn();
    const marks = Array.from(into.querySelectorAll(".otchart text.paxis"))
      .filter((t) => /(st|nd|rd|th)$/.test(t.textContent ?? ""))
      .map((t) => [t.textContent, Number(t.getAttribute("y"))] as const);

    expect(marks.map(([text]) => text)).toEqual(["1st", "3rd", "4th"]);
    expect(marks[0]![1]).toBeLessThan(marks[2]![1]);
    expect(into.querySelector(".otpick button.on")?.textContent).toBe("bo");
    expect(into.querySelector(".otchart .wsay")?.textContent).toBe("wk 2 bo 3rd · down 1 from wk 1");
  });

  it("reads several teams' places without saying the league's size", () => {
    const into = drawn();
    const chip = Array.from(into.querySelectorAll<HTMLButtonElement>(".otpick button"))
      .find((b) => b.textContent === "cy")!;

    act(() => chip.click());
    expect(into.querySelector(".otchart .wsay")?.textContent).toBe("wk 2 bo 3rd, cy 2nd");
  });

  it("says when the playoff chances include a what-if", () => {
    expect(drawn().textContent).not.toContain("what-if");
    expect(drawn({ whatIf: true }).textContent).toContain("Playoff chances include the what-if.");
  });

  it("shows nothing before a week is played", () => {
    const into = document.createElement("div");

    act(() => render(
      <PowerRanks
        league={league} played={[]} weeks={weeks} lastRegular={4} positionOf={() => undefined}
        season={[]} odds={odds} whatIf={false}
      />, into));

    expect(into.innerHTML).toBe("");
  });
});
