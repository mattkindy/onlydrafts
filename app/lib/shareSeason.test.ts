import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readoutSays, type Readout } from "./following.ts";
import type { ByWeek } from "./seasonOverTime.ts";
import {
  layoutSeasonCharts, seasonChartsText, SERIES, type SeasonChartInput,
} from "./shareSeason.ts";

// three weeks: ann on top all season, me and bo level at the end
const lines: ByWeek = new Map([
  ["ann", [1, 1, 1]],
  ["me", [0.5, 0.4, 0.5]],
  ["bo", [0, 0.3, 0.5]],
  ["cy", [0.5, 0.3, 0]],
]);

const readout: Readout = {
  week: "wk 3",
  readings: [
    { owner: "me", slot: 0, value: "50%", place: "2nd" },
    { owner: "ann", slot: 1, value: "100%", place: "1st" },
  ],
  of: 4,
  more: null,
};

const chart = (over: Partial<SeasonChartInput> = {}): SeasonChartInput => ({
  title: "all-play record",
  hint: "Share of games won if every team played all the others each week, over the season so far.",
  up: "games won",
  across: "week",
  ticks: ["1", "2", "3"],
  lines,
  lo: 0,
  hi: 1,
  marks: [{ at: 0, text: "0%" }, { at: 0.5, text: "50%" }, { at: 1, text: "100%" }],
  at: 2,
  readout,
  ...over,
});

const picture = (over: Partial<SeasonChartInput> = {}, followed: (string | null)[] = ["me", "ann"]) =>
  layoutSeasonCharts({ league: "Test League", week: 3, followed, charts: [chart(over), chart({ title: "playoff chance" })] });

describe("the season charts as a picture", () => {
  it("says the league and how far into the season it is", () => {
    const said = seasonChartsText(picture());

    expect(said.slice(0, 2)).toEqual(["Test League", "the season week by week, through week 3"]);
    expect(said.at(-1)).toBe("onlydrafts");
  });

  it("heads each chart as the page does, with what it shows and its axes", () => {
    const [first] = picture().charts;
    const said = seasonChartsText(picture());

    expect(first!.title).toBe("all-play record");
    expect(first!.hints.map((h) => h.text).join(" ")).toBe(chart().hint);
    expect(said).toContain("games won");
    expect(first!.grid.map((g) => g.text)).toEqual(["0%", "50%", "100%"]);
    expect(first!.ticks.map((t) => t.text)).toEqual(["1", "2", "3"]);
    expect(first!.ticks.find((t) => t.on)?.text).toBe("3");
  });

  it("reads the week out under each chart in the page's words", () => {
    const [first] = picture().charts;

    expect(first!.says.map((s) => s.parts.map((p) => p.text).join("").trim()))
      .toEqual(["wk 3 me 50% · 2nd, ann 100% · 1st of 4"]);
    expect(readoutSays(readout)).toBe("wk 3 me 50% · 2nd, ann 100% · 1st of 4");
    // each team's name follows a dot in its colour
    expect(first!.says[0]!.parts.filter((p) => p.dot !== null).map((p) => [p.dot, p.text]))
      .toEqual([[0, "me "], [1, "ann "]]);
  });

  it("wraps a long read-out between teams, never inside one", () => {
    const long: Readout = {
      week: "after wk 13",
      readings: ["VABeachWarriors7", "AlwaysBrave7", "jakercasado", "BradSticks"]
        .map((owner, slot) => ({ owner, slot, value: "44%", place: "10th" })),
      of: 12,
      more: null,
    };
    const says = layoutSeasonCharts({
      league: "l", week: 13, followed: long.readings.map((r) => r.owner), charts: [chart({ readout: long })],
    }).charts[0]!.says;

    expect(says.length).toBeGreaterThan(1);

    for (const line of says) {
      expect(line.parts.map((p) => p.text).join("").trim().length).toBeLessThanOrEqual(64);
    }

    // every team's name, figure and place on the same line
    for (const line of says) {
      const names = line.parts.filter((p) => p.dot !== null).length;

      expect(line.parts.filter((p) => p.weight === "bold" && p.text === "44%")).toHaveLength(names);
    }
  });

  it("says plainly when no team is followed", () => {
    const none = picture({ readout: { ...readout, readings: [] } }, []);

    expect(none.charts[0]!.says[0]!.parts.map((p) => p.text).join("").trim()).toBe("wk 3 no team followed");
    expect(none.charts[0]!.names).toEqual([]);
    expect(none.charts[0]!.field).toHaveLength(4);
  });

  it("draws the teams followed in their colours over the rest in grey, the first on top", () => {
    const [first] = picture().charts;

    expect(first!.field).toHaveLength(2);
    expect(first!.followed.map((f) => f.slot)).toEqual([1, 0]);
    expect(first!.followed.every((f) => f.line.length === 3)).toBe(true);
  });

  it("keeps a team's colour when the one before it is dropped", () => {
    const [first] = picture({}, [null, "ann"]).charts;

    expect(first!.followed.map((f) => f.slot)).toEqual([1]);
    expect(first!.names.map((n) => [n.slot, n.text])).toEqual([[1, "ann"]]);
  });

  it("names each followed team at the end of its line", () => {
    const [first] = picture().charts;

    expect(first!.names.map((n) => n.text)).toEqual(["me", "ann"]);

    for (const name of first!.names) {
      expect(name.x).toBeGreaterThan(name.from.x);
      expect(name.x).toBeLessThan(1080 - 150);
    }
  });

  it("moves names apart where two lines end together, and keeps them in the chart", () => {
    // me and bo both end on half
    const [first] = picture({}, ["me", "bo"]).charts;
    const [a, b] = first!.names;

    expect(a!.from.y).toBe(b!.from.y);
    expect(Math.abs(a!.y - b!.y)).toBeGreaterThanOrEqual(28);

    // ann ends at the very top, and her name stays inside the plot
    const top = picture({}, ["ann"]).charts[0]!;

    expect(top.names[0]!.y).toBeGreaterThanOrEqual(top.box.top);
  });

  it("goes down the picture a chart at a time, with room for the footer", () => {
    const layout = picture();
    const [first, second] = layout.charts;

    expect(second!.y).toBeGreaterThan(first!.says.at(-1)!.y + 30);
    expect(first!.box.bottom).toBeLessThan(first!.across.y);
    expect(layout.height).toBeGreaterThan(second!.says.at(-1)!.y + 80);
  });

  it("paints the followed teams in the dark theme's colours from the stylesheet", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "style.css"), "utf8");
    const dark = [1, 2, 3, 4].map((n) => css.match(new RegExp(`--series-${n}: (#[0-9A-Fa-f]{6})`))?.[1]);

    expect(SERIES).toEqual(dark);
  });
});
