import { describe, expect, it } from "vitest";
import { layoutPlayoffs, layoutSeasonTable, layoutWhatIf, whatIfTag } from "./shareStats.ts";

describe("the playoff picture", () => {
  const picture = layoutPlayoffs({
    league: "Test League",
    week: 9,
    playoffTeams: 2,
    teams: [
      { name: "low", record: "1-7", wins: 3, odds: 0.004, mine: false },
      { name: "top", record: "7-1", wins: 11, odds: 0.996, mine: false },
      { name: "me", record: "4-4", wins: 7, odds: 0.5, mine: true },
    ],
  });

  it("lists the teams by their chance, best first", () => {
    expect(picture.rows.map((r) => r.name)).toEqual(["top", "me", "low"]);
  });

  it("keeps the tenths at the ends, where a whole number would say it is settled", () => {
    expect(picture.rows.map((r) => r.odds)).toEqual(["99.6%", "50%", "0.4%"]);
  });

  it("draws the line under the last playoff place", () => {
    expect(picture.cut).toBe(picture.rows[2]!.y);
    expect(picture.subtitle).toBe("playoff chances, week 9");
  });

  it("draws no bye or title where the bracket was not played out", () => {
    expect(picture.hasTitle).toBe(false);
    expect(picture.rows[0]!.title).toBeNull();
  });
});

describe("the playoff picture with the bracket played out", () => {
  const picture = layoutPlayoffs({
    league: "Test League",
    week: 9,
    playoffTeams: 2,
    whatIf: "2 picks",
    teams: [
      { name: "top", record: "7-1", wins: 11, odds: 0.99, bye: 0.8, champion: 0.4, division: 0.9, mine: false },
      { name: "me", record: "4-4", wins: 7, odds: 0.5, bye: 0.1, champion: 0.08, division: 0.1, mine: true },
    ],
  });

  it("carries the bye, the title and the division, as the page does", () => {
    expect(picture.hasBye && picture.hasTitle).toBe(true);
    expect(picture.rows.map((r) => [r.bye, r.title, r.division]))
      .toEqual([["80%", "40%", "90%"], ["10%", "8%", "10%"]]);
  });

  it("says a what-if is one", () => {
    expect(picture.subtitle).toBe("what if 2 picks, week 9");
  });
});

describe("the what-if picture", () => {
  const TIE = "\u0000tie";
  const input = {
    league: "Test League",
    week: 13,
    whatIf: "2 picks",
    picks: new Map([["1:al|me", TIE], ["0:me|sam", "me"]]),
    tie: TIE,
    trades: [["me", "al"]],
    mine: "me",
    nudge: 0.1,
    seasons: 5000,
    teams: [
      { name: "sam", before: 1, after: 0.999, wins: 9 },
      { name: "me", before: 0.1, after: 0.41, wins: 7 },
      { name: "al", before: 0.3, after: 0.12, wins: 6 },
      { name: "bo", before: 0.12, after: 0.12, wins: 6.5 },
    ],
  };
  const picture = layoutWhatIf(input);

  it("tags the what-if in the subtitle", () => {
    expect(picture.subtitle).toBe("playoff chances, what if 2 picks, week 13");
    expect(picture.footer).toBe("onlydrafts · 5,000 seasons simulated each way");
  });

  it("says what the what-if is: each pick by its week, each trade, and your scoring", () => {
    expect(picture.says.map((s) => s.text)).toEqual([
      "wk 13: me beats sam",
      "wk 14: al and me tie",
      "trade: me ⇄ al",
      "me scores 10% over projection",
    ]);
  });

  it("lists every team by its chance with the what-if, against as it stands, and the move", () => {
    expect(picture.rows.map((r) => [r.name, r.before, r.after, r.change, r.way])).toEqual([
      ["sam", "100%", "99.9%", "0", "flat"],
      ["me", "10%", "41%", "+31", "up"],
      ["bo", "12%", "12%", "0", "flat"],
      ["al", "30%", "12%", "−18", "down"],
    ]);
    expect(picture.key.text).toContain("10% to 22% is +12");
  });

  it("marks your team, and puts the rows under the heads and the key under the rows", () => {
    expect(picture.rows.filter((r) => r.mine).map((r) => r.name)).toEqual(["me"]);
    expect(picture.heads).toBeGreaterThan(picture.says.at(-1)!.y);
    expect(picture.rows[0]!.y).toBeGreaterThan(picture.heads + 24);
    expect(picture.key.y).toBeGreaterThanOrEqual(picture.rows.at(-1)!.y + 68);
    expect(picture.height).toBeGreaterThan(picture.key.y + 60);
  });

  it("says nothing moved for a team with no figure as it stands", () => {
    const fresh = layoutWhatIf({ ...input, teams: [{ name: "new", before: undefined, after: 0.5, wins: 7 }] });

    expect(fresh.rows[0]!.before).toBe("–");
    expect(fresh.rows[0]!.change).toBe("0");
  });
});

describe("what a what-if is called on a picture", () => {
  it("counts the trades and the picks and says how you are scoring", () => {
    expect(whatIfTag({ trades: 1, picks: 2, nudge: 0.05 })).toBe("1 trade, 2 picks, you +5%");
    expect(whatIfTag({ trades: 2, picks: 1, nudge: -0.1 })).toBe("2 trades, 1 pick, you -10%");
    expect(whatIfTag({ trades: 0, picks: 0, nudge: 0 })).toBe("");
  });
});

describe("the season table picture", () => {
  it("writes each team's row in the column order of its headings", () => {
    const picture = layoutSeasonTable({
      league: "Test League",
      week: 8,
      teams: [{
        name: "me", record: "4-4", pf: 1006.62, pa: 1030.2, allPlay: 0.61,
        luck: -0.94, efficiency: 0.912, mine: true,
      }],
    });

    expect(picture.heads.length).toBe(picture.rows[0]!.cells.length);
    expect(picture.rows[0]!.cells).toEqual(
      ["me", "4-4", "1006.6", "1030.2", "61%", "-0.9", "91%"]);
  });
});
