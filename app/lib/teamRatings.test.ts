import { describe, expect, it } from "vitest";

import {
  defencePlace, defenceSays, defenceTable, matchupLines, matchupTone, offencePlace,
  offenceSays, ordinal, placeTone, tierOf, type ClubRating, type TeamRatingsFile,
} from "./teamRatings.ts";

/** a club whose every rating is the one number, so its places are easy to read */
const club = (off: number, def: number, over: Partial<ClubRating["def"]> = {}): ClubRating => ({
  off: { pass: off, run: off },
  def: { pass: def, run: def, WR: def, TE: def, RB: def, ...over },
});

const file: TeamRatingsFile = {
  season: 2026,
  week: 14,
  teams: {
    NE: club(-0.05, -0.1),
    DET: club(0.12, 0.02, { TE: -0.2 }),
    MIA: club(0.01, 0.08),
    NYJ: club(-0.1, 0.0),
  },
};

describe("a club's place", () => {
  it("puts the defence that gives up the least first", () => {
    expect(defencePlace(file, "NE", "pass")).toEqual({ rank: 1, of: 4 });
    expect(defencePlace(file, "MIA", "pass")).toEqual({ rank: 4, of: 4 });
  });

  it("ranks each part of a defence on its own", () => {
    expect(defencePlace(file, "DET", "WR")).toEqual({ rank: 3, of: 4 });
    expect(defencePlace(file, "DET", "TE")).toEqual({ rank: 1, of: 4 });
  });

  it("puts the offence that adds the most first", () => {
    expect(offencePlace(file, "DET", "pass")).toEqual({ rank: 1, of: 4 });
    expect(offencePlace(file, "NYJ", "run")).toEqual({ rank: 4, of: 4 });
  });

  it("gives two clubs level on a rating the same place", () => {
    const level: TeamRatingsFile = {
      ...file, teams: { ...file.teams, BUF: club(0.12, -0.1) },
    };

    expect(defencePlace(level, "NE", "pass")!.rank).toBe(1);
    expect(defencePlace(level, "BUF", "pass")!.rank).toBe(1);
    expect(defencePlace(level, "NYJ", "pass")!.rank).toBe(3);
  });

  it("says nothing of a club the file does not rate", () => {
    expect(defencePlace(file, "LV", "pass")).toBeNull();
    expect(offencePlace(file, "LV", "run")).toBeNull();
  });
});

describe("a place in words", () => {
  it("writes the ordinal the way it is said", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 32].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "32nd",
    ]);
  });

  it("counts from whichever end is nearer", () => {
    expect(defenceSays({ rank: 4, of: 32 })).toBe("4th toughest of 32");
    expect(defenceSays({ rank: 28, of: 32 })).toBe("5th softest of 32");
    expect(defenceSays({ rank: 16, of: 32 })).toBe("16th toughest of 32");
    expect(defenceSays({ rank: 17, of: 32 })).toBe("16th softest of 32");
    expect(offenceSays({ rank: 2, of: 32 })).toBe("2nd best of 32");
    expect(offenceSays({ rank: 32, of: 32 })).toBe("worst of 32");
    expect(defenceSays({ rank: 1, of: 32 })).toBe("toughest of 32");
  });
});

describe("a player's matchup", () => {
  it("sets a receiver against the defence's work on receivers, then his own passing game", () => {
    expect(matchupLines(file, "WR", "DET", "NE")).toEqual([
      { what: "NE against wide receivers", says: "toughest of 4" },
      { what: "DET passing", says: "best of 4" },
    ]);
  });

  it("gives a back the run defence and the passes to backs", () => {
    expect(matchupLines(file, "RB", "NYJ", "MIA").map((l) => l.what)).toEqual([
      "MIA against the run", "MIA against passes to backs", "NYJ running",
    ]);
  });

  it("reads a tight end against the defence's own work on tight ends", () => {
    expect(matchupLines(file, "TE", "NE", "DET")[0]).toEqual({
      what: "DET against tight ends", says: "toughest of 4",
    });
  });

  it("sets a team defence against the offence it meets", () => {
    expect(matchupLines(file, "DEF", "NE", "NYJ")).toEqual([
      { what: "NYJ passing", says: "worst of 4" },
      { what: "NYJ running", says: "worst of 4" },
    ]);
  });

  it("says nothing for a kicker, a bye or a missing file", () => {
    expect(matchupLines(file, "K", "DET", "NE")).toEqual([]);
    expect(matchupLines(file, "WR", "DET", undefined)).toEqual([]);
    expect(matchupLines(null, "WR", "DET", "NE")).toEqual([]);
  });

  it("leaves out the side the file does not rate", () => {
    expect(matchupLines(file, "QB", "LV", "NE")).toEqual([
      { what: "NE against the pass", says: "toughest of 4" },
    ]);
  });
});

describe("the table of defences", () => {
  it("lists every club by name where no position is asked for", () => {
    expect(defenceTable(file).map((row) => row.team)).toEqual(["DET", "MIA", "NE", "NYJ"]);
  });

  it("puts the toughest first for the position asked for", () => {
    expect(defenceTable(file, "TE").map((row) => row.team)).toEqual(["DET", "NE", "NYJ", "MIA"]);
    expect(defenceTable(file, "TE")[0]!.places).toEqual({ QB: 3, RB: 3, WR: 3, TE: 1 });
  });

  it("falls back to the club's name for a position with no column", () => {
    expect(defenceTable(file, "K").map((row) => row.team)).toEqual(["DET", "MIA", "NE", "NYJ"]);
  });

  it("tints the toughest and softest quarters and leaves the middle plain", () => {
    expect([1, 8, 9, 24, 25, 32].map((rank) => placeTone(rank, 32))).toEqual([
      "tough", "tough", "", "", "soft", "soft",
    ]);
  });
});

describe("the colour of a matchup", () => {
  it("splits a full league into fifths, the toughest first", () => {
    const tiers = Array.from({ length: 32 }, (_, i) => tierOf(i + 1, 32));

    expect([1, 2, 3, 4, 5].map((t) => tiers.filter((x) => x === t).length))
      .toEqual([7, 6, 6, 6, 7]);
    expect(tiers[0]).toBe(1);
    expect(tiers[31]).toBe(5);
  });

  it("keeps the first club toughest and the last softest in a small table", () => {
    expect(tierOf(1, 4)).toBe(1);
    expect(tierOf(4, 4)).toBe(5);
    // a table of one has no ends to be at
    expect(tierOf(1, 1)).toBe(3);
    expect(tierOf(1, 0)).toBe(3);
  });

  it("reads a back against the run and a tight end against tight ends", () => {
    expect(matchupTone(file, "RB", "NE")).toMatchObject({
      tier: 1, says: "NE: toughest of 4 against the run",
    });
    expect(matchupTone(file, "TE", "DET")?.place).toEqual({ rank: 1, of: 4 });
    expect(matchupTone(file, "WR", "MIA")?.tier).toBe(5);
  });

  it("colours a team defence by the offence it meets, the best the hardest", () => {
    expect(matchupTone(file, "DEF", "DET")).toMatchObject({
      tier: 1, says: "DET offence: best of 4",
    });
    expect(matchupTone(file, "DEF", "NYJ")?.tier).toBe(5);
  });

  it("has no colour for a kicker, an unrated club or a missing file", () => {
    expect(matchupTone(file, "K", "NE")).toBeNull();
    expect(matchupTone(file, "WR", "LV")).toBeNull();
    expect(matchupTone(null, "WR", "NE")).toBeNull();
    expect(matchupTone(file, "WR", undefined)).toBeNull();
  });
});
