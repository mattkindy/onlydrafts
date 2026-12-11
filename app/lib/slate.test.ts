import { describe, expect, it } from "vitest";

import type { Listed } from "./availability.ts";
import { lineOf, linesFor, liveDraws, spreadOf } from "./matchups.ts";
import type { Player } from "./scoring.ts";
import {
  asIfHePlays, asIfHeSits, hasGameIn, isSplit, onTheBooks, readSlate,
  slateUnder, withByesZeroed, withOutPlayersZeroed,
} from "./slate.ts";
import { defenceWeeks, spreadOf as spreadOf2 } from "./spread.ts";
import { normalizeName } from "./store.ts";

const built = readSlate({
  season: 2026,
  week: 1,
  perCatch: 0.5,
  players: [{
    name: "Ja'Marr Chase", position: "WR", team: "CIN", opponent: "v TB",
    ours: 17, sleeper: 17, average: 17, floor: 9, ceiling: 28, q1: 12, q3: 22,
    catches: 6,
  }, {
    name: "Joe Burrow", position: "QB", team: "CIN", opponent: "v TB",
    ours: 18, sleeper: null, average: 18, floor: 10, ceiling: 27,
    catches: 0,
  }],
});

describe("isSplit", () => {
  const backup = readSlate({
    season: 2026,
    week: 1,
    perCatch: 0.5,
    players: [{
      name: "Trey Lance", position: "QB", team: "LAC", opponent: "v KC",
      ours: 6.4, sleeper: 0, average: 3.2, floor: 0, ceiling: 9, catches: 0,
    }],
  }).rows[0]!;

  it("flags two numbers three or more points apart", () => {
    expect(isSplit({ ...backup, sleeper: 12 })).toBe(true);
    expect(isSplit({ ...backup, ours: 12, sleeper: 11 })).toBe(false);
  });

  it("leaves a player Sleeper projects nothing for unflagged", () => {
    expect(isSplit(backup)).toBe(false);
  });

  it("leaves a player Sleeper has no row for unflagged", () => {
    expect(isSplit({ ...backup, sleeper: null })).toBe(false);
  });
});

describe("slateUnder", () => {
  it("moves his average by the catch difference times his catches", () => {
    const ppr = slateUnder(built, { rec: 1 });
    const chase = ppr.rows[0]!;

    expect(chase.ours).toBe(20);
    expect(chase.sleeper).toBe(20);
    expect(chase.blend).toBe(20);
    expect(ppr.perCatch).toBe(1);
  });

  it("moves his floor and ceiling in proportion to the average", () => {
    const chase = slateUnder(built, { rec: 1 }).rows[0]!;

    expect(chase.floor).toBeCloseTo(9 * 20 / 17, 1);
    expect(chase.q1).toBeCloseTo(12 * 20 / 17, 1);
    expect(chase.q3).toBeCloseTo(22 * 20 / 17, 1);
    expect(chase.ceiling).toBeCloseTo(28 * 20 / 17, 1);
  });

  it("takes points off for a league paying less than the build did", () => {
    const standard = slateUnder(built, { rec: 0 });

    expect(standard.rows[0]!.blend).toBe(14);
  });

  it("keeps a low floor above nothing in a league paying no catch", () => {
    const low = readSlate({
      season: 2026, week: 1, perCatch: 1,
      players: [{
        name: "T.J. Hockenson", position: "TE", team: "MIN", opponent: "@ CHI",
        ours: 6.8, sleeper: 9.1, average: 7.9, floor: 1.6, ceiling: 15.4,
        catches: 3.74,
      }],
    });
    const standard = slateUnder(low, { rec: 0 }).rows[0]!;

    expect(standard.floor).toBeCloseTo(1.6 - 3.74 * 1.6 / 7.9, 1);
    expect(standard.ceiling).toBeCloseTo(15.4 - 3.74 * 15.4 / 7.9, 1);
    expect(standard.blend).toBeCloseTo(4.2, 1);
  });

  it("leaves a player with no catches, and a missing figure, alone", () => {
    const burrow = slateUnder(built, { rec: 1 }).rows[1]!;

    expect(burrow.ours).toBe(18);
    expect(burrow.sleeper).toBeNull();
    expect(burrow.q1).toBeUndefined();
  });

  it("returns the same slate when the league pays what the build paid", () => {
    expect(slateUnder(built, { rec: 0.5 })).toBe(built);
  });

  describe("a defence", () => {
    const parts = {
      sack: 2.6886, int: 0.8254, fum_rec: 0.6325, def_td: 0.1013,
      safe: 0.0065, blk_kick: 0.0237, pts_allow_0: 0.0038,
      pts_allow_1_6: 0.0787, pts_allow_7_13: 0.195, pts_allow_14_20: 0.2241,
      pts_allow_21_27: 0.2904, pts_allow_28_34: 0.1207, pts_allow_35p: 0.0873,
    };
    const defences = readSlate({
      season: 2026,
      week: 14,
      perCatch: 0.5,
      players: [{
        name: "PIT", key: "pit", position: "DEF", team: "PIT", opponent: "@ BAL",
        ours: 8.1, sleeper: 9.1, average: 9.1, floor: 3, q1: 5.4, q3: 12.1,
        ceiling: 16, catches: 0, parts,
      }, {
        name: "CLE", key: "cle", position: "DEF", team: "CLE", opponent: "v CIN",
        ours: 6, sleeper: 0, average: 6, floor: 2, ceiling: 11, catches: 0,
      }],
    });
    const returns = { rec: 0.5, def_kr_yd: 0.01, def_4_and_stop: 1 };

    it("keeps its parts", () => {
      expect(defences.rows[0]!.parts).toEqual(parts);
    });

    it("is left as shipped where the league pays the standard ladder", () => {
      expect(slateUnder(defences, { rec: 0.5, sack: 1, pts_allow_0: 10 })).toBe(defences);
    });

    it("is paid again where the league pays return yards and fourth-down stops", () => {
      const pit = slateUnder(defences, returns).rows[0]!;
      const moved = pit.blend - 9.1;

      // a hundred return yards and two thirds of a stop a game
      expect(moved).toBeGreaterThan(1.3);
      expect(moved).toBeLessThan(2.3);
      expect(pit.ours).toBeCloseTo(8.1 + moved, 1);
      expect(pit.sleeper).toBeCloseTo(9.1 + moved, 1);
      expect(pit.floor).toBeLessThan(pit.q1!);
      expect(pit.q1).toBeLessThan(pit.blend);
      expect(pit.q3).toBeGreaterThan(pit.blend);
      expect(pit.ceiling).toBeGreaterThan(pit.q3!);
      // return yards move week to week, but a side that scores more kicks
      // off more, so they run against the points-allowed bracket and the
      // range ends up about as wide as the standard one
      const standard = spreadOf2(defenceWeeks(parts, {}, "pit"));

      expect(Math.abs((pit.ceiling - pit.floor) - (standard.high - standard.low)))
        .toBeLessThan(1);
    });

    it("leaves a defence from an older slate, with no parts, as it was", () => {
      const cle = slateUnder(defences, returns).rows[1]!;

      expect(cle).toEqual(defences.rows[1]);
    });
  });

  it("reads a slate written before the build said what a catch paid as half", () => {
    const older = readSlate({ season: 2025, week: 10, players: [] });

    expect(older.perCatch).toBe(0.5);
  });
});

const rowsOf = (slate: ReturnType<typeof readSlate>) =>
  new Map(slate.rows.map((r) => [normalizeName(r.name), r]));

const listedBy = (players: Record<string, Listed>) =>
  new Map(Object.entries(players).map(([name, his]) => [normalizeName(name), his]));

describe("a player the injury report says is not playing", () => {
  const chase = normalizeName("Ja'Marr Chase");

  it("reads zero on every figure", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "Out", part: "hip" },
    }));
    const row = rows.get(chase)!;

    expect(row.ours).toBe(0);
    expect(row.sleeper).toBe(0);
    expect(row.blend).toBe(0);
    expect(row.floor).toBe(0);
    expect(row.q1).toBe(0);
    expect(row.q3).toBe(0);
    expect(row.ceiling).toBe(0);
  });

  it("keeps his name, his side and his fixture, so a page can still draw him", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "IR" },
    }));
    const row = rows.get(chase)!;

    expect(row.name).toBe("Ja'Marr Chase");
    expect(row.team).toBe("CIN");
    expect(row.opponent).toBe("TB");
  });

  it("leaves everybody else where he was", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "Out" },
    }));

    expect(rows.get(normalizeName("Joe Burrow"))!.blend).toBe(18);
  });

  it("does not rule a player out over a namesake at another position", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": {
        name: "Ja'Marr Chase", status: "Out", position: "LB", team: "CLE",
      },
    }));

    expect(rows.get(chase)!.blend).toBeGreaterThan(0);
  });

  it("hands back the same map when nobody is out", () => {
    const rows = rowsOf(built);

    expect(withOutPlayersZeroed(rows, new Map())).toBe(rows);
  });

  /**
   * Kickers and defences are not in a slate at all, and without a row of
   * zeros a kicker on the injury report drew the position's stock week.
   */
  it("writes a zero row for a player the slate never had", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Harrison Butker": {
        name: "Harrison Butker", status: "Out", position: "K", team: "KC",
      },
    }));
    const line = lineOf(normalizeName("Harrison Butker"), rows, undefined, "K");

    expect(line!.blend).toBe(0);
    expect(line!.spread.high).toBe(0);
    expect(line!.stock).toBe(false);
  });

  it("leaves a player out with no position said for him to the board", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Somebody Nobody Knows": { name: "Somebody Nobody Knows", status: "Out" },
    }));

    expect(rows.has(normalizeName("Somebody Nobody Knows"))).toBe(false);
  });

  it("draws a flat zero week rather than his ladder", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "Out" },
    }));
    const live = liveDraws(
      [{ key: chase }], rows, new Map(), 50,
    );

    expect(spreadOf(rows.get(chase)!).high).toBe(0);
    expect(live.toCome(chase).every((week) => week === 0)).toBe(true);
  });

  /** he limped off at halftime, and the half he played still counts */
  it("keeps what he has already scored", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "Out" },
    }));
    const live = liveDraws(
      [{ key: chase, points: 6.4 }],
      rows,
      new Map([["CIN", { where: "in" as const, left: 0.5 }]]),
      50,
    );
    const drawn = live.drawingOf(chase)!;

    expect(drawn.scored).toBe(6.4);
    expect(drawn.week.every((week) => week === 0)).toBe(true);
  });
});

/**
 * About two thirds of questionable players have played, so the rest of
 * his projection is a third of his week that never happens.
 */
describe("a player the injury report is unsure about", () => {
  const chase = normalizeName("Ja'Marr Chase");

  const asked = (status: string) => withOutPlayersZeroed(
    rowsOf(built), listedBy({ "Ja'Marr Chase": { name: "Ja'Marr Chase", status } }),
  ).get(chase)!;

  it("takes a third off a questionable player's three projections", () => {
    const row = asked("Questionable");

    expect(row.ours).toBe(10.9);
    expect(row.sleeper).toBe(10.9);
    expect(row.blend).toBe(10.9);
    expect(row.playChance).toBeCloseTo(0.64);
  });

  it("puts the bottom of his week at zero, since he may not play", () => {
    const row = asked("Questionable");

    expect(row.floor).toBe(0);
    expect(row.q1).toBe(0);
  });

  it("leaves the top of his week where a played week had it", () => {
    const row = asked("Questionable");

    expect(row.q3).toBe(22);
    expect(row.ceiling).toBe(28);
  });

  it("gives his whole week back if he is cleared to play", () => {
    const row = asIfHePlays(asked("Questionable"));

    expect(row.blend).toBe(17);
    expect(row.ours).toBe(17);
    expect(row.floor).toBe(9);
    expect(row.q1).toBe(12);
    expect(row.ceiling).toBe(28);
    expect(row.playChance).toBe(1);
    expect(row.full).toBeUndefined();
  });

  it("reads zero on every figure if he is ruled out", () => {
    const row = asIfHeSits(asked("Questionable"));

    expect(row.blend).toBe(0);
    expect(row.ceiling).toBe(0);
    expect(row.playChance).toBe(0);
  });

  it("leaves a player nobody marked down as he was", () => {
    const burrow = rowsOf(built).get(normalizeName("Joe Burrow"))!;

    expect(asIfHePlays(burrow)).toBe(burrow);
  });

  it("prices a doubtful player at nearly nothing", () => {
    const row = asked("Doubtful");

    expect(row.blend).toBeLessThan(1);
    expect(row.ceiling).toBe(28);
  });

  it("leaves everybody else where he was", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "Questionable" },
    }));

    expect(rows.get(normalizeName("Joe Burrow"))!.blend).toBe(18);
  });

  /** the build's flag is a week old by Sunday, so a live word wins */
  it("takes the league's word over the one the build wrote down", () => {
    const listed = readSlate({
      season: 2026,
      week: 1,
      perCatch: 0.5,
      players: [{
        name: "Ja'Marr Chase", position: "WR", team: "CIN", opponent: "v TB",
        ours: 17, sleeper: 17, average: 17, floor: 9, ceiling: 28,
        q1: 12, q3: 22, catches: 6, questionable: true,
      }],
    });

    const back = withOutPlayersZeroed(rowsOf(listed), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "Out" },
    })).get(chase)!;

    expect(back.blend).toBe(0);
    expect(back.ceiling).toBe(0);
  });

  it("keeps a doubtful player's word on his row through the read", () => {
    const flagged = readSlate({
      season: 2026,
      week: 2,
      perCatch: 0.5,
      players: [{
        name: "Zay Flowers", position: "WR", team: "BAL", opponent: "v CLE",
        ours: 0, sleeper: 0, average: 0, floor: 0, ceiling: 0,
        q1: 0, q3: 0, catches: 4, ruledOut: true, status: "Doubtful",
      }],
    });

    expect(flagged.rows[0]!.ruledOut).toBe(true);
    expect(flagged.rows[0]!.status).toBe("Doubtful");
  });

  /**
   * A designation landing on Saturday can sit in the league's own player
   * file for a day, and the build's word is the only one we have until it
   * catches up.
   */
  it("holds a ruled out player at zero when the league has said nothing", () => {
    const flowers = normalizeName("Zay Flowers");
    const flagged = readSlate({
      season: 2026,
      week: 2,
      perCatch: 0.5,
      players: [{
        name: "Zay Flowers", position: "WR", team: "BAL", opponent: "v CLE",
        ours: 14, sleeper: 13, average: 13.5, floor: 7, ceiling: 24,
        q1: 10, q3: 18, catches: 4, ruledOut: true, status: "Doubtful",
      }],
    });
    const rows = withOutPlayersZeroed(rowsOf(flagged), new Map());
    const row = rows.get(flowers)!;
    const live = liveDraws([{ key: flowers }], rows, new Map(), 50);

    expect(row.blend).toBe(0);
    expect(row.ceiling).toBe(0);
    expect(row.playChance).toBe(0);
    expect(lineOf(flowers, rows)!.blend).toBe(0);
    expect(live.toCome(flowers).every((week) => week === 0)).toBe(true);
  });

  it("marks down a player only the build had listed", () => {
    const listed = readSlate({
      season: 2026,
      week: 1,
      perCatch: 0.5,
      players: [{
        name: "Ja'Marr Chase", position: "WR", team: "CIN", opponent: "v TB",
        ours: 17, sleeper: 17, average: 17, floor: 9, ceiling: 28,
        q1: 12, q3: 22, catches: 6, questionable: true,
      }],
    });

    const back = withOutPlayersZeroed(rowsOf(listed), new Map()).get(chase)!;

    expect(back.blend).toBe(10.9);
    expect(back.playChance).toBeCloseTo(0.64);
  });
});

describe("a player whose team is on bye", () => {
  const schedule = { CIN: ["TB", null, "KC"], KC: ["LAC", "PHI", "CIN"] };
  const books = [
    { key: "jamarrchase", name: "Ja'Marr Chase", position: "WR", team: "CIN" },
    { key: "travis", name: "Travis Kelce", position: "TE", team: "KC" },
  ];

  it("gets a row of zeros in the bye week and nothing in the others", () => {
    const byeWeek = withByesZeroed(
      new Map(), books, (team) => hasGameIn(schedule, team, 2));

    expect(byeWeek.get("jamarrchase")).toMatchObject({ blend: 0, ceiling: 0, bye: true });
    expect(byeWeek.has("travis")).toBe(false);

    const later = withByesZeroed(
      new Map(), books, (team) => hasGameIn(schedule, team, 3));

    expect(later.size).toBe(0);
  });

  it("leaves a player alone when the schedule does not know his team or the week", () => {
    expect(hasGameIn(schedule, "XYZ", 2)).toBeNull();
    expect(hasGameIn(schedule, "CIN", 19)).toBeNull();
    expect(hasGameIn(null, "CIN", 2)).toBeNull();
  });

  it("takes the roster's team over the board's after a trade", () => {
    const got = withByesZeroed(
      new Map(),
      onTheBooks(
        [{ key: "jamarrchase", name: "Ja'Marr Chase", position: "WR", team: "CIN" }],
        [[{ key: "jamarrchase", name: "Ja'Marr Chase", pos: "WR", team: "KC" }]],
      ),
      (team) => hasGameIn(schedule, team, 2),
    );

    expect(got.has("jamarrchase")).toBe(false);
  });

  it("keeps a row the week already has", () => {
    const rows = rowsOf(built);
    const chase = normalizeName("Ja'Marr Chase");
    const got = withByesZeroed(rows, books, () => false);

    expect(got.get(chase)).toBe(rows.get(chase));
  });
});

/**
 * Brock Bowers had no slate row in week 3, and the matchup page started
 * him on his season game: no opponent, and none of Sleeper's word on him.
 */
describe("a player the week has no row for", () => {
  const bowers: Player = {
    name: "Brock Bowers",
    key: "brockbowers",
    position: "TE",
    team: "LV",
    ppg: 14.2,
    game: { ev: 14.2, q1: 8.5, mid: 13.2, q3: 18.9, low: 4.8, high: 25.8 },
    weeks: [
      { w: 2, opp: "@ LAC", of: 0.998 },
      { w: 3, opp: "@ NO", of: 1.008, blend: 13.9, catches: 5.57 },
      { w: 4, opp: "v KC", of: 0.991 },
    ],
  };

  it("takes the board's line for the week over his season game", () => {
    const line = lineOf("brockbowers", new Map(), linesFor([bowers], 3));

    expect(line!.blend).toBe(13.9);
    expect(line!.spread.ev).toBe(13.9);
    expect(line!.opponent).toBe("NO");
    expect(line!.spread.high).toBeCloseTo(25.8 * 13.9 / 14.2, 5);
  });

  it("moves the week's blend to what this league pays a catch", () => {
    const line = lineOf("brockbowers", new Map(), linesFor([bowers], 3, -1));

    expect(line!.blend).toBe(8.3);
  });

  it("takes the week's multiple of his game where Sleeper had nothing", () => {
    const line = lineOf("brockbowers", new Map(), linesFor([bowers], 4));

    expect(line!.blend).toBe(14.1);
    expect(line!.opponent).toBe("KC");
  });

  it("keeps his season game when the lines were built for no week", () => {
    const line = lineOf("brockbowers", new Map(), linesFor([bowers]));

    expect(line!.blend).toBe(14.2);
    expect(line!.opponent).toBeNull();
  });

  it("reads the slate's row first where there is one", () => {
    const rows = new Map(readSlate({
      season: 2026,
      week: 3,
      perCatch: 1,
      players: [{
        name: "Brock Bowers", position: "TE", team: "LV", opponent: "@ NO",
        ours: 14.3, sleeper: 13.4, average: 13.9, floor: 5, ceiling: 25,
        catches: 5.57, lineFrom: "board",
      }],
    }).rows.map((row) => [normalizeName(row.name), row]));
    const line = lineOf("brockbowers", rows, linesFor([bowers], 3));

    expect(line!.blend).toBe(13.9);
    expect(rows.get("brockbowers")!.lineFrom).toBe("board");
  });
});

describe("ESPN's number on a row", () => {
  const withEspn = readSlate({
    season: 2026,
    week: 14,
    perCatch: 0.5,
    players: [{
      name: "Ja'Marr Chase", position: "WR", team: "CIN", opponent: "v TB",
      ours: 17, sleeper: 17, espn: 16, average: 17, floor: 9, ceiling: 28,
      q1: 12, q3: 22, catches: 6,
    }, {
      name: "Joe Burrow", position: "QB", team: "CIN", opponent: "v TB",
      ours: 18, sleeper: null, average: 18, floor: 10, ceiling: 27,
      catches: 0,
    }],
  });
  const chase = normalizeName("Ja'Marr Chase");
  const asked = (status: string) => withOutPlayersZeroed(
    rowsOf(withEspn), listedBy({ "Ja'Marr Chase": { name: "Ja'Marr Chase", status } }),
  ).get(chase)!;

  it("is read where the build wrote one and left off where it did not", () => {
    expect(withEspn.rows[0]!.espn).toBe(16);
    expect(withEspn.rows[1]).not.toHaveProperty("espn");
    expect(built.rows[0]).not.toHaveProperty("espn");
  });

  it("moves with the others to what this league pays a catch", () => {
    const ppr = slateUnder(withEspn, { rec: 1 });

    // three more points at the blend of 17, and ESPN's 16 takes its share
    expect(ppr.rows[0]!.espn).toBe(18.8);
    expect(ppr.rows[1]).not.toHaveProperty("espn");
  });

  it("is zero for a player who is out", () => {
    expect(asked("Out").espn).toBe(0);
    expect(asIfHeSits(asked("Questionable")).espn).toBe(0);
  });

  it("is marked down with the others for a player who may not play", () => {
    const row = asked("Questionable");

    expect(row.espn).toBe(10.2);
    expect(asIfHePlays(row).espn).toBe(16);
  });

  it("stays off a row that never had one, whatever the injury report says", () => {
    const rows = withOutPlayersZeroed(rowsOf(built), listedBy({
      "Ja'Marr Chase": { name: "Ja'Marr Chase", status: "Out" },
    }));

    expect(rows.get(chase)).not.toHaveProperty("espn");
  });
});
