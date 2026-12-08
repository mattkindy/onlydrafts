import { describe, expect, it } from "vitest";

import { layoutStandings, standingsText, type StandingsInput } from "./shareStandings.ts";

const team = (
  name: string, record: string, wins: number, division: number, playoffs: number,
  tag: "bye" | "div" | "in" | "out" | null = null, mine = false,
) => ({ name, record, wins, division, playoffs, tag, mine });

const INPUT: StandingsInput = {
  league: "Test League",
  week: 13,
  rule: "3 division winners + 3 wild cards",
  seasons: 5000,
  byDivision: true,
  groups: [
    {
      name: "East",
      teams: [
        team("cy", "5-8", 5.4, 0, 0.004),
        team("ann", "7-6", 7.6, 0.989, 0.999),
        team("bo", "6-7", 6.8, 0.011, 0.85),
      ],
    },
    {
      name: "West",
      teams: [
        team("me", "6-7", 6.2, 0, 0.1, null, true),
        team("di", "11-2", 11.8, 1, 1, "bye"),
        team("ed", "4-9", 4.2, 0, 0, "out"),
      ],
    },
  ],
};

describe("the standings picture", () => {
  const picture = layoutStandings(INPUT);
  const said = standingsText(picture);

  it("says the league, the standings and the week", () => {
    expect(said[0]).toBe("Test League");
    expect(picture.subtitle).toBe("standings, week 13");
    expect(picture.footer).toBe("onlydrafts · 5,000 seasons simulated");
  });

  it("heads each division, with a head over every column", () => {
    expect(picture.groups.map((g) => g.name)).toEqual(["East", "West"]);
    expect(picture.heads).toEqual(["now", "proj W", "div", "playoffs"]);
    expect(picture.rows.every((r) => r.cells.length === picture.heads.length)).toBe(true);
    expect(picture.cols.length).toBe(picture.heads.length);
  });

  it("orders each division as the page does: the division first, then getting in", () => {
    expect(picture.rows.map((r) => r.name)).toEqual(["ann", "bo", "cy", "di", "me", "ed"]);
  });

  it("writes the record, the projected wins and the two chances", () => {
    expect(picture.rows[0]!.cells).toEqual(["7-6", "7.6", "98.9%", "99.9%"]);
    expect(picture.rows[2]!.cells).toEqual(["5-8", "5.4", "0%", "0.4%"]);
  });

  it("carries the clinch tags and says what each one shown means", () => {
    expect(picture.rows.find((r) => r.name === "di")!.tag).toBe("bye");
    expect(picture.rows.find((r) => r.name === "ed")!.tag).toBe("out");

    const notes = picture.notes.map((n) => n.text).join(" ");

    expect(notes).toContain("bye = clinched a bye");
    expect(notes).toContain("out = can't make the playoffs");
    expect(notes).not.toContain("clinched the division");
  });

  it("says what every column is, and who gets in", () => {
    const notes = picture.notes.map((n) => n.text).join(" ");

    expect(notes).toContain("3 division winners + 3 wild cards.");
    expect(notes).toContain("Now: the record today.");
    expect(notes).toContain("Proj W: the wins a team ends the regular season on, on average.");
    expect(notes).toContain("out of 5,000 simulated seasons");
    expect(picture.notes.every((n) => n.text.length <= 82)).toBe(true);
  });

  it("marks your team", () => {
    expect(picture.rows.filter((r) => r.mine).map((r) => r.name)).toEqual(["me"]);
  });

  it("tags a what-if as one", () => {
    expect(layoutStandings({ ...INPUT, whatIf: "1 pick" }).subtitle)
      .toBe("standings, what if 1 pick, week 13");
  });

  it("goes down the picture a row at a time, with room for the footer", () => {
    const ys = [...picture.groups.map((g) => g.y), ...picture.rows.map((r) => r.y),
      ...picture.notes.map((n) => n.y)];
    const sorted = [...ys].sort((a, b) => a - b);

    expect(new Set(ys).size).toBe(ys.length);
    sorted.slice(1).forEach((y, i) => expect(y - sorted[i]!).toBeGreaterThanOrEqual(32));
    expect(picture.height).toBeGreaterThan(sorted.at(-1)! + 60);
  });

  it("drops the division column for a league without divisions", () => {
    const flat = layoutStandings({
      ...INPUT, byDivision: false,
      groups: [{ name: "the league", teams: INPUT.groups.flatMap((g) => g.teams) }],
    });

    expect(flat.heads).toEqual(["now", "proj W", "playoffs"]);
    expect(flat.rows[0]!.cells).toEqual(["11-2", "11.8", "100%"]);
    expect(flat.notes.map((n) => n.text).join(" ")).toContain("Playoffs: the chance of making");
  });
});
