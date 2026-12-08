import { describe, expect, it, vi } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";

import type { PlayoffRules } from "../lib/playoffRules.ts";
import type { League, Matchup } from "../lib/providers.ts";
import type { PlayoffOdds, Strength } from "../lib/seasonStats.ts";
import { seasonChartsText, shareSeasonCharts, type SeasonPicture } from "../lib/shareSeason.ts";
import { nameWidth, pointsScale, SeasonCharts, shortName } from "./OverTime.tsx";

// the picture is laid out from the page, and handing it to the phone is left out
vi.mock("../lib/shareSeason.ts", async (real) => ({
  ...await real<typeof import("../lib/shareSeason.ts")>(),
  shareSeasonCharts: vi.fn(),
}));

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
const strength = new Map<string, Strength>(owners.map((o) => [o, { mean: 100, sd: 20 }]));
const rules: PlayoffRules = { teams: 2, seedBy: "wins", ties: ["pf"], divisions: false };
const today: PlayoffOdds[] = [
  { owner: "ann", playoffs: 0.97, first: 0.8, wins: 3.5 },
  { owner: "bo", playoffs: 0.41, first: 0.1, wins: 2.1 },
  { owner: "cy", playoffs: 0.55, first: 0.1, wins: 2.2 },
  { owner: "dee", playoffs: 0.07, first: 0, wins: 0.9 },
];

const drawn = (
  { order = owners, games = weeks, leagueId = league.leagueId }:
    { order?: string[]; games?: Map<number, Matchup[]>; leagueId?: string } = {},
) => {
  const into = document.createElement("div");

  act(() => render(
    <SeasonCharts
      league={{ ...league, leagueId }} weeks={games} coming={3} lastRegular={4}
      played={[1, 2].map((week) => ({ week, games: games.get(week)! }))}
      strength={strength} weekly={[strength, strength]} rules={rules} divisionOf={new Map()}
      order={order} today={today} underWay={false}
    />, into));

  return into;
};
const readouts = (into: HTMLElement) =>
  Array.from(into.querySelectorAll(".wsay")).map((p) => p.textContent);
const chip = (into: HTMLElement, name: string) =>
  Array.from(into.querySelectorAll<HTMLButtonElement>(".otpick button")).find((b) => b.textContent === name)!;
const tap = (into: HTMLElement, ...names: string[]) => {
  for (const name of names) {
    act(() => chip(into, name).click());
  }
};
/** each followed chip's name and the colour it wears */
const colours = (into: HTMLElement) =>
  Array.from(into.querySelectorAll<HTMLButtonElement>(".otpick button.on"))
    .map((b) => [b.textContent, b.className.match(/follow(\d)/)?.[1]]);
const hint = (into: HTMLElement) => into.querySelector(".overtime > .hint")!.textContent;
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

  it("follows another team beside yours when its name is tapped, each read out in turn", () => {
    const into = drawn();

    tap(into, "ann");

    expect(colours(into)).toEqual([["bo", "1"], ["ann", "2"]]);
    expect(readouts(into)).toEqual([
      "wk 2 bo 33% · 3rd, ann 100% · 1st of 4",
      "wk 2 bo 100.0 · 3rd, ann 117.5 · 1st of 4",
    ]);
    // each named at the end of its line in every chart, and drawn in its colour
    expect(Array.from(into.querySelectorAll(".otchart"))
      .map((c) => Array.from(c.querySelectorAll(".otname")).map((n) => n.textContent)))
      .toEqual([["bo", "ann"], ["bo", "ann"]]);
    expect(into.querySelectorAll(".otline.on.follow2")).toHaveLength(2);
    expect(into.querySelectorAll(".wsay .otsay.follow2")).toHaveLength(2);
  });

  it("drops a team tapped again, and the others keep their colours", () => {
    const into = drawn();

    tap(into, "ann", "bo");

    expect(colours(into)).toEqual([["ann", "2"]]);
    expect(chip(into, "bo").getAttribute("aria-pressed")).toBe("false");
    expect(readouts(into)[0]).toBe("wk 2 ann 100% · 1st of 4");

    // the next team picked takes the colour bo left
    tap(into, "cy");

    expect(colours(into)).toEqual([["ann", "2"], ["cy", "1"]]);
    expect(readouts(into)[0]).toBe("wk 2 cy 67% · 2nd, ann 100% · 1st of 4");
  });

  it("follows four at most, and says so plainly when a fifth is tapped", () => {
    const into = drawn({ order: [...owners, "eve"] });

    expect(hint(into)).toBe("Tap a team, or its line, to follow it, up to 4 at once.");
    tap(into, "ann", "cy", "dee", "eve");

    expect(colours(into).map(([name]) => name)).toEqual(["bo", "ann", "cy", "dee"]);
    expect(chip(into, "eve").getAttribute("aria-pressed")).toBe("false");
    expect(hint(into)).toBe("4 at once is the most. Tap one you follow to drop it.");

    tap(into, "dee", "eve");

    expect(colours(into)).toEqual([["bo", "1"], ["ann", "2"], ["cy", "3"], ["eve", "4"]]);
    expect(hint(into)).toBe("Tap a team, or its line, to follow it, up to 4 at once.");
  });

  it("moves the names apart where two lines end together", () => {
    // bo and cy score the same both weeks, so their lines end on the same figure
    const level = new Map(weeks);

    level.set(1, [game("ann", 120, "bo", 100), game("cy", 100, "dee", 80)]);
    level.set(2, [game("ann", 115, "cy", 100), game("bo", 100, "dee", 90)]);

    const into = drawn({ games: level, leagueId: "over-time-level" });

    tap(into, "cy");

    for (const chart of Array.from(into.querySelectorAll(".otchart"))) {
      const ys = Array.from(chart.querySelectorAll(".otname")).map((n) => Number(n.getAttribute("y")));

      expect(ys).toHaveLength(2);
      expect(Math.abs(ys[0]! - ys[1]!)).toBeGreaterThanOrEqual(11);
      // each tied back to its line's end
      expect(chart.querySelectorAll(".otlead").length).toBeGreaterThan(0);
    }
  });

  it("says when no team is followed", () => {
    const into = drawn();

    tap(into, "bo");

    expect(readouts(into)[0]).toBe("wk 2 no team followed");
    expect(into.querySelector(".otname")).toBeNull();
  });

  it("shares the charts as the page shows them, the chance chart once it is drawn", async () => {
    const into = drawn({ leagueId: "over-time-share" });
    const share = vi.mocked(shareSeasonCharts);
    const button = () => into.querySelector<HTMLButtonElement>(".overtime .sectionhead button.share")!;

    tap(into, "ann");
    share.mockClear();
    act(() => button().click());

    const first = share.mock.calls[0]![0] as SeasonPicture;

    expect(first.subtitle).toBe("the season week by week, through week 2");
    expect(first.charts.map((c) => c.title)).toEqual(["all-play record", "points a week"]);
    expect(first.charts.map((c) => c.says.map((s) => s.parts.map((p) => p.text).join("").trim()).join(" ")))
      .toEqual(readouts(into));
    expect(first.charts[0]!.names.map((n) => n.text)).toEqual(["bo", "ann"]);

    await settle();
    act(() => button().click());

    const second = share.mock.calls[1]![0] as SeasonPicture;

    expect(second.charts.map((c) => c.title)).toEqual(["all-play record", "points a week", "playoff chance"]);
    expect(seasonChartsText(second).join(" "))
      .toContain("What each team's chance would have been after each week, with today's rosters.");
  });

  it("steps back a week with the arrow keys", () => {
    const into = drawn();
    const chart = into.querySelector(".otlines")!;

    act(() => { chart.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); });

    expect(readouts(into)[0]).toBe("wk 1 bo 33% · 3rd of 4");
  });

  it("draws the playoff chances once the weeks are played out, today's figure last", async () => {
    // a league of its own, so no other test's weeks already played out are kept for it
    const into = drawn({ leagueId: "over-time-chances" });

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
