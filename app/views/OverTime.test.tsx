import { describe, expect, it } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";

import type { PlayoffRules } from "../lib/playoffRules.ts";
import type { League, Matchup } from "../lib/providers.ts";
import type { PlayoffOdds, Strength } from "../lib/seasonStats.ts";
import { nameWidth, pointsScale, SeasonCharts, shortName } from "./OverTime.tsx";

const game = (a: string, pa: number, b: string, pb: number): Matchup => ({
  sides: [
    { owner: a, points: pa, starters: [], bench: [] },
    { owner: b, points: pb, starters: [], bench: [] },
  ],
});

const owners = ["ann", "bo", "cy", "dee"];
const league = {
  provider: "sleeper", leagueId: "over-time", season: 2026, name: "l", size: 4, pays: {},
  slots: null, userId: "u", team: "bo", members: {}, myRoster: [], myPicks: [],
  draftSlot: null, snake: true,
  allRosters: owners.map((owner) => ({ owner, picks: [], keys: [] })),
} as League;

// two weeks played of four: ann tops the league both weeks, dee trails it
const weeks = new Map<number, Matchup[]>([
  [1, [game("ann", 120, "bo", 100), game("cy", 110, "dee", 80)]],
  [2, [game("ann", 115, "cy", 105), game("bo", 100, "dee", 90)]],
  [3, [game("ann", 0, "dee", 0), game("bo", 0, "cy", 0)]],
  [4, [game("ann", 0, "bo", 0), game("cy", 0, "dee", 0)]],
]);
const played = [1, 2].map((week) => ({ week, games: weeks.get(week)! }));
const strength = new Map<string, Strength>(owners.map((o) => [o, { mean: 100, sd: 20 }]));
const rules: PlayoffRules = { teams: 2, seedBy: "wins", ties: ["pf"], divisions: false };
const today: PlayoffOdds[] = [
  { owner: "ann", playoffs: 0.97, first: 0.8, wins: 3.5 },
  { owner: "bo", playoffs: 0.41, first: 0.1, wins: 2.1 },
  { owner: "cy", playoffs: 0.55, first: 0.1, wins: 2.2 },
  { owner: "dee", playoffs: 0.07, first: 0, wins: 0.9 },
];

const drawn = () => {
  const into = document.createElement("div");

  act(() => render(
    <SeasonCharts
      league={league} weeks={weeks} played={played} coming={3} lastRegular={4}
      strength={strength} weekly={[strength, strength]} rules={rules} divisionOf={new Map()}
      order={owners} today={today} underWay={false}
    />, into));

  return into;
};
const readouts = (into: HTMLElement) =>
  Array.from(into.querySelectorAll(".wsay")).map((p) => p.textContent);
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 30)));

describe("every team, week by week", () => {
  it("follows your team to begin with, named first among the teams", () => {
    const into = drawn();
    const chips = Array.from(into.querySelectorAll<HTMLButtonElement>(".otpick button"));

    expect(chips.map((b) => b.textContent)).toEqual(["bo", "ann", "cy", "dee"]);
    expect(chips[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(into.querySelector(".otname")?.textContent).toBe("bo");
    // bo beat only dee each week, so a third of the league; its two weeks average 100
    expect(readouts(into)).toEqual([
      "wk 2 bo 33% · 3rd of 4",
      "wk 2 bo 100.0 · 3rd of 4 · scored 100.0",
    ]);
  });

  it("says what each chart shows, and that the chances use today's rosters", () => {
    const into = drawn();

    expect(Array.from(into.querySelectorAll(".ottitle")).map((h) => h.textContent))
      .toEqual(["all-play record", "points a week", "playoff chance"]);
    expect(into.textContent).toContain("Each team's average over its last 2 weeks.");
    expect(into.textContent).toContain("with today's rosters");
  });

  it("follows another team in every chart when its name is tapped", () => {
    const into = drawn();

    act(() => Array.from(into.querySelectorAll<HTMLButtonElement>(".otpick button"))
      .find((b) => b.textContent === "ann")!.click());

    expect(readouts(into)).toEqual([
      "wk 2 ann 100% · 1st of 4",
      "wk 2 ann 117.5 · 1st of 4 · scored 115.0",
    ]);
  });

  it("steps back a week with the arrow keys", () => {
    const into = drawn();
    const chart = into.querySelector(".otlines")!;

    act(() => { chart.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); });

    expect(readouts(into)[0]).toBe("wk 1 bo 33% · 3rd of 4");
  });

  it("draws the playoff chances once the weeks are played out, today's figure last", async () => {
    const into = drawn();

    expect(into.querySelector(".otwait")).not.toBeNull();
    await settle();

    expect(into.querySelector(".otwait")).toBeNull();
    expect(readouts(into)[2]).toBe("after wk 2 bo 41% · 3rd of 4");
  });
});

describe("the name at the end of a line", () => {
  it("is cut short only where it would run off the chart", () => {
    expect(shortName("mattkindy")).toBe("mattkindy");
    expect(shortName("VABeachWarriors7")).toMatch(/^VABeach.*…$/);
    expect(nameWidth(shortName("VABeachWarriors7"))).toBeLessThanOrEqual(66);
  });
});

describe("the points axis", () => {
  it("fills the plot with the lines and marks round numbers inside it", () => {
    expect(pointsScale([68, 131]).marks).toEqual([80, 100, 120]);
    expect(pointsScale([68, 131]).lo).toBeLessThan(68);
    expect(pointsScale([68, 131]).hi).toBeGreaterThan(131);
    expect(pointsScale([]).marks).toEqual([]);
  });
});
