import { describe, expect, it } from "vitest";

import type { GameState } from "./matchups.ts";
import type { Matchup, Side } from "./providers.ts";
import type { SlateRow } from "./slate.ts";
import {
  AWARD_SAYS, bestPointsFor, pregameOf, quantileSays, reportFor, turnOf,
  windowSays, type Award, type ReportInput,
} from "./weekReport.ts";

const row = (
  name: string, team: string, blend: number, position = "WR",
): SlateRow => ({
  playerId: name,
  name,
  position,
  team,
  opponent: "NE",
  home: true,
  ours: blend,
  sleeper: blend,
  blend,
  floor: blend * 0.4,
  ceiling: blend * 1.8,
  catches: 0,
  questionable: false,
  ruledOut: false,
  gamesMissedRecent: 0,
  absenceShare: 0,
});

/** one starter a piece at every slot the default lineup takes */
const LINEUP: [string, string, string][] = [
  ["QB", "QB", "BUF"],
  ["RB", "RB", "MIA"],
  ["RB2", "RB", "MIA"],
  ["WR", "WR", "BUF"],
  ["WR2", "WR", "BUF"],
  ["TE", "TE", "MIA"],
  ["FLEX", "WR", "BUF"],
];

const rows = new Map<string, SlateRow>();

/** every player in the fixture, named after the team that starts him */
function lineupFor(owner: string, points: number[], blend = 12) {
  return LINEUP.map(([slot, position, team], at) => {
    const key = owner + "-" + slot;

    rows.set(key, row(key, team, blend, position));

    return { key, slot, points: points[at] ?? 0 };
  });
}

function side(
  owner: string, points: number[], bench: [string, number, string][] = [],
): Side {
  return {
    owner,
    points: points.reduce((sum, n) => sum + n, 0),
    starters: lineupFor(owner, points),
    bench: bench.map(([name, scored, position]) => {
      const key = owner + "-" + name;

      rows.set(key, row(key, "MIA", 12, position));

      return { key, points: scored };
    }),
  };
}

/** everybody's game is over, which is what the awards need */
const OVER: GameState = { where: "post", left: 0 };

const IN_PLAY: GameState = { where: "in", left: 0.5 };

const teams = ["BUF", "MIA"];

const states = (of: Record<string, GameState> = {}) =>
  new Map<string, GameState>([
    ...teams.map((team) => [team, OVER] as [string, GameState]),
    ...Object.entries(of),
  ]);

const flat = (total: number) => Array(7).fill(total / 7) as number[];

/**
 * Three games. Ace beats Bea by a mile, Cy edges Dot, and Eli loses to
 * Fay with more points than she scored.
 */
const GAMES: Matchup[] = [
  { sides: [side("Ace", flat(140)), side("Bea", flat(70))] },
  { sides: [side("Cy", flat(100.5)), side("Dot", flat(100))] },
  {
    sides: [
      side("Eli", flat(120), [["super", 60, "WR"]]),
      side("Fay", flat(121)),
    ],
  },
];

const input = (over?: Partial<ReportInput>): ReportInput => ({
  league: "Dynasty Warriors",
  week: 3,
  games: GAMES,
  rows,
  states: states(),
  slots: null,
  ...over,
});

const awardIn = (report: ReturnType<typeof reportFor>, award: Award) =>
  report.awards.find((given) => given.award === award);

describe("reportFor", () => {
  it("leaves a starter with no line out of player of the week", () => {
    const zeroed = new Map(rows);
    const any = GAMES[0]!.sides[0].starters[0]!;

    zeroed.set(any.key, { ...rows.get(any.key)!, blend: 0, ours: 0, sleeper: 0 });

    const report = reportFor(input({ rows: zeroed }));

    expect(report.player?.key).not.toBe(any.key);
  });

  it("gives the awards out over the finished games", () => {
    const report = reportFor(input());

    expect(awardIn(report, "highest")?.owner).toBe("Ace");
    expect(awardIn(report, "highest")?.figure).toBe("140.00");
    expect(awardIn(report, "lowest")?.owner).toBe("Bea");
    expect(awardIn(report, "blowout")?.owner).toBe("Ace");
    expect(awardIn(report, "blowout")?.figure).toBe("70.00");
    expect(awardIn(report, "closest")?.owner).toBe("Cy");
    expect(awardIn(report, "closest")?.figure).toBe("0.50");
  });

  it("says every award it gives in the league's own words", () => {
    const report = reportFor(input());

    for (const given of report.awards) {
      expect(AWARD_SAYS[given.award]).toBeTruthy();
    }
  });

  it("counts what a side left on its bench", () => {
    const report = reportFor(input());
    const bench = awardIn(report, "bench");

    // Eli sat a 60 point receiver behind starters on 120 / 7 each
    expect(bench?.owner).toBe("Eli");
    expect(bench?.figure).toBe("42.86");
    expect(awardIn(report, "manager")?.owner).not.toBe("Eli");
  });

  it("waits on the awards while a game is still going", () => {
    const report = reportFor(input({ states: states({ MIA: IN_PLAY }) }));

    expect(report.provisional).toBe(true);
    expect(report.finished).toBe(0);
    expect(report.awards).toEqual([]);
    expect(report.games).toBe(3);
  });

  it("counts every game final in a week known to be over, whatever the scoreboard says", () => {
    // a feed that has moved on to this week still has the Dolphins playing
    const report = reportFor(input({ states: states({ MIA: IN_PLAY }), over: true }));

    expect(report.provisional).toBe(false);
    expect(report.finished).toBe(3);
    expect(report.awards.length).toBeGreaterThan(0);
  });

  it("counts the games that are over when one is not", () => {
    const late: Matchup[] = [
      ...GAMES.slice(0, 2),
      { sides: [side("Gus", flat(80)), side("Hal", flat(90))] },
    ];
    // Hal alone has somebody left on the field, so his game waits
    const still = new Map(rows);

    still.set("Hal-QB", row("Hal-QB", "DEN", 12, "QB"));

    const report = reportFor(input({
      games: late,
      rows: still,
      states: states({ DEN: IN_PLAY }),
    }));

    expect(report.provisional).toBe(true);
    expect(report.finished).toBe(2);
    expect(awardIn(report, "highest")?.owner).toBe("Ace");
  });

  it("picks an over and an under performer at each position", () => {
    const richer = new Map(rows);

    richer.set("Ace-QB", row("Ace-QB", "BUF", 8, "QB"));
    richer.set("Bea-QB", row("Bea-QB", "MIA", 30, "QB"));

    const report = reportFor(input({ rows: richer }));
    const qb = report.positions.find((pick) => pick.position === "QB");

    expect(qb?.over?.owner).toBe("Ace");
    expect(qb?.under?.owner).toBe("Bea");
    expect(qb?.over?.quantile).toBeGreaterThan(qb?.under?.quantile ?? 1);
    expect(report.positions.map((pick) => pick.position))
      .toEqual(["QB", "RB", "WR", "TE", "K", "DEF"]);
  });

  it("ranks a big week over a small one in the player's own terms", () => {
    const mixed = new Map(rows);

    // a receiver on a line of 4 who scores 20 beats a back on 20 who
    // scores 21, which raw points would have the other way round
    mixed.set("Ace-WR", row("Ace-WR", "BUF", 4, "WR"));
    mixed.set("Ace-RB", row("Ace-RB", "MIA", 20, "RB"));

    const games: Matchup[] = [
      { sides: [side("Ace", flat(140)), side("Bea", flat(70))] },
    ];
    const report = reportFor(input({ games, rows: mixed }));

    expect(report.best[0]?.name).toBe("Ace-WR");
    expect(report.best.map((note) => note.key))
      .not.toContain(report.worst[0]?.key);
  });

  it("leaves nothing out of the report for an empty week", () => {
    const report = reportFor(input({ games: [] }));

    expect(report.provisional).toBe(false);
    expect(report.awards).toEqual([]);
    expect(report.best).toEqual([]);
    expect(report.positions).toHaveLength(6);
  });
});

describe("reportFor, with the week as it looked pregame", () => {
  const pregame = [
    { odds: [0.8, 0.2] as [number, number], projected: [110, 90] as [number, number] },
    { odds: [0.2, 0.8] as [number, number], projected: [95, 130] as [number, number] },
    { odds: [0.5, 0.5] as [number, number], projected: [130, 118] as [number, number] },
  ];

  it("gives the stolen game to the winner nobody fancied", () => {
    const report = reportFor(input({ pregame }));

    // Cy was a 20% shot and won it
    expect(awardIn(report, "stolen")?.owner).toBe("Cy");
    expect(awardIn(report, "stolen")?.figure).toBe("20%");
    expect(awardIn(report, "stolen")?.fill).toBeCloseTo(0.2);
  });

  it("gives the choke to the favourite who lost", () => {
    const report = reportFor(input({ pregame }));

    expect(awardIn(report, "choke")?.owner).toBe("Dot");
    expect(awardIn(report, "choke")?.won).toBe(false);
  });

  it("measures a team against its own projection", () => {
    const report = reportFor(input({ pregame }));

    expect(awardIn(report, "beater")?.owner).toBe("Ace");
    expect(awardIn(report, "beater")?.figure).toBe("+30.00");
    expect(report.manager?.owner).toBe("Ace");
  });
});

describe("reportFor, on the lineups", () => {
  it("finds the one swap that would have won the game", () => {
    const report = reportFor(input());
    const swap = awardIn(report, "swap");

    // Eli lost by one with a 60 point receiver on his bench
    expect(swap?.owner).toBe("Eli");
    expect(swap?.note).toContain("Eli-super");
    expect(swap?.figure).toBe("41.86");
  });

  it("says who started somebody who scored nothing", () => {
    const games: Matchup[] = [{
      sides: [
        {
          ...side("Ida", [20, 20, 20, 20, 20, 20, 0]),
          points: 120,
        },
        side("Jo", flat(100)),
      ],
    }];
    const report = reportFor(input({ games }));

    expect(report.zeroes).toEqual([{ owner: "Ida", names: ["Ida-FLEX"] }]);
  });

  it("names the best player on anybody's bench at each position", () => {
    const report = reportFor(input());

    expect(report.benched.map((his) => his.name)).toEqual(["Eli-super"]);
    expect(report.benched[0]?.owner).toBe("Eli");
    expect(report.benched[0]?.position).toBe("WR");
  });

  it("sorts every score with the middle of the week", () => {
    const report = reportFor(input());

    expect(report.scores.map((s) => s.owner))
      .toEqual(["Ace", "Fay", "Eli", "Cy", "Dot", "Bea"]);
    expect(report.scores[0]?.won).toBe(true);
    expect(report.median).toBeCloseTo(110.25);
  });

  it("finds a quarterback and his receiver both over their lines", () => {
    const report = reportFor(input());

    // Ace's quarterback and his BUF receivers all beat a line of 12
    expect(report.stack?.owner).toBe("Ace");
    expect(report.stack?.team).toBe("BUF");
    expect(report.stack?.names[0]).toBe("Ace-QB");
  });
});

describe("reportFor, on waiver pickups", () => {
  const added = (owner: string, slot: string, week = 3) =>
    ({ owner, key: `${owner}-${slot}`, week });

  it("names a pickup who started over a bench player's big week", () => {
    // Eli started his new flex receiver over a 60 point receiver
    const report = reportFor(input({ pickups: [added("Eli", "FLEX")] }));

    expect(report.pickups).toHaveLength(1);
    expect(report.pickups[0]?.owner).toBe("Eli");
    expect(report.pickups[0]?.name).toBe("Eli-FLEX");
    expect(report.pickups[0]?.benched).toEqual({ name: "Eli-super", points: 60 });
  });

  it("names a pickup who scored well under his line", () => {
    const games: Matchup[] = [{
      sides: [side("Ida", [20, 20, 20, 20, 20, 20, 1]), side("Jo", flat(100))],
    }];
    const report = reportFor(input({ games, pickups: [added("Ida", "FLEX")] }));

    expect(report.pickups.map((p) => p.name)).toEqual(["Ida-FLEX"]);
    expect(report.pickups[0]?.benched).toBe(null);
  });

  it("leaves out a pickup who did his job, and one from another week", () => {
    const report = reportFor(input({
      pickups: [added("Ace", "WR"), added("Eli", "FLEX", 2)],
    }));

    expect(report.pickups).toEqual([]);
  });
});

describe("reportFor, on the players nobody had", () => {
  const weeks = [
    {
      key: "Free Man", name: "Free Man", position: "WR", team: "BUF",
      points: 31.4, scoredBy: "league" as const,
    },
    {
      key: "Ace-QB", name: "Ace-QB", position: "QB", team: "BUF",
      points: 40, scoredBy: "league" as const,
    },
    {
      key: "Spare Kicker", name: "Spare Kicker", position: "K", team: "MIA",
      points: 9, scoredBy: "league" as const,
    },
  ];

  const free = (
    key: string, position: string, points: number,
  ) => ({
    key, name: key, position, team: "BUF", points, scoredBy: "league" as const,
  });

  it("leaves out everybody somebody in the league had", () => {
    const report = reportFor(input({
      weeks: [...weeks, free("Kept Back", "RB", 25)],
      rostered: new Set(["Kept Back"]),
    }));

    // Ace-QB was on Ace's side that week, rostered or not today, and the
    // default lineup has no kicker
    expect(report.waiverTeam?.starters.map((his) => [his.slot, his.name]))
      .toEqual([["WR", "Free Man"]]);
    expect(report.waiverTeam?.points).toBeCloseTo(31.4);
  });

  it("counts a player added since that week as free in it", () => {
    const report = reportFor(input({
      weeks: [free("Late Add", "RB", 22), free("Kept", "RB", 30)],
      rostered: new Set(["Late Add", "Kept"]),
      pickups: [
        { owner: "Cy", key: "Late Add", week: 4 },
        { owner: "Cy", key: "Kept", week: 3 },
      ],
    }));

    expect(report.waiverTeam?.starters.map((his) => his.name))
      .toEqual(["Late Add"]);
  });

  it("fills the league's slots narrowest first, and lists them in its order", () => {
    const report = reportFor(input({
      slots: ["QB", "RB", "WR", "SUPER_FLEX", "K"],
      weeks: [
        free("QB One", "QB", 30), free("QB Two", "QB", 25),
        free("Back", "RB", 20), free("Wide", "WR", 15), free("Leg", "K", 9),
        free("Nothing", "TE", 0),
      ],
    }));
    const team = report.waiverTeam;

    expect(team?.starters.map((his) => [his.slot, his.name])).toEqual([
      ["QB", "QB One"], ["RB", "Back"], ["WR", "Wide"],
      ["SUPER_FLEX", "QB Two"], ["K", "Leg"],
    ]);
    expect(team?.points).toBeCloseTo(99);
    // everybody but Bea's 70 is over it
    expect([team?.place, team?.sides]).toEqual([6, 6]);
  });

  it("sets it against your side and the side you played", () => {
    const big = [
      free("Q", "QB", 30), free("R1", "RB", 20), free("R2", "RB", 20),
      free("W1", "WR", 20), free("W2", "WR", 20), free("T", "TE", 10),
      free("F", "WR", 10),
    ];
    const team = reportFor(input({ weeks: big, mine: "Dot" })).waiverTeam;

    expect(team?.points).toBeCloseTo(130);
    // only Ace's 140 is over it
    expect(team?.place).toBe(2);
    expect(team?.you?.owner).toBe("Dot");
    expect(team?.you?.points).toBeCloseTo(100);
    expect(team?.you?.against.owner).toBe("Cy");
    expect(team?.you?.against.points).toBeCloseTo(100.5);
    expect(reportFor(input({ weeks: big, mine: "Nobody" })).waiverTeam?.you)
      .toBe(null);
  });

  it("is only set against the games that are over", () => {
    const team = reportFor(input({
      weeks,
      mine: "Ace",
      states: states({ MIA: IN_PLAY }),
    })).waiverTeam;

    // every fixture game has a Miami player still to play
    expect(team).toBe(null);
  });

  it("says nothing about the waiver wire where the provider will not say", () => {
    expect(reportFor(input()).waiverTeam).toBe(null);
  });
});

describe("bestPointsFor", () => {
  it("starts a spare quarterback in a superflex", () => {
    const of = side("Ivy", flat(70), [["spare", 30, "QB"]]);
    const best = bestPointsFor(
      of, ["QB", "RB", "WR", "SUPER_FLEX"], rows, undefined);

    // the 30 point quarterback and three of the 10 point starters
    expect(best).toBeCloseTo(30 + 10 * 3);
  });

  it("takes the lineup it was given over the usual one", () => {
    const of = side("Jem", flat(70));

    expect(bestPointsFor(of, ["QB"], rows, undefined)).toBeCloseTo(10);
  });
});

describe("pregameOf", () => {
  it("prices a game from before kickoff, whatever the sides have scored since", () => {
    const up = side("up", [40, 0, 0, 0, 0, 0, 0]);
    const down = side("down", [0, 0, 0, 0, 0, 0, 0]);
    const [before] = pregameOf([{ sides: [up, down] }], rows, undefined, 2000);

    // both sides start seven players projected 12, so it is a coin flip
    expect(before!.odds[0]).toBeGreaterThan(0.35);
    expect(before!.odds[0]).toBeLessThan(0.65);
    expect(before!.projected[0]).toBeCloseTo(before!.projected[1], 0);
    expect(up.starters[0]!.points).toBe(40);
  });
});

/** Sunday 20 September 2026 at 1 pm Eastern, and the games after it */
const EARLY = Date.parse("2026-09-20T17:00Z");
const LATE = Date.parse("2026-09-20T20:25Z");
const SUNDAY_NIGHT = Date.parse("2026-09-21T00:20Z");
const MONDAY_NIGHT = Date.parse("2026-09-22T00:15Z");

const overAt = (kickoff: number): GameState => ({ ...OVER, kickoff });

/**
 * Gus trails Hal 30 to 55 after the Bills' game on Sunday, and his three
 * Dolphins outscore Hal's by 45 on Monday night to win 100 to 80.
 */
const COMEBACK: Matchup = {
  sides: [
    side("Gus", [10, 25, 25, 5, 5, 20, 10]),
    side("Hal", [15, 10, 10, 15, 15, 5, 10]),
  ],
};

const EVEN_PREGAME = [
  { odds: [0.5, 0.5] as [number, number], projected: [84, 84] as [number, number] },
];

describe("reportFor, on steals and chokes", () => {
  const mondayFinish = states({
    BUF: overAt(EARLY), MIA: overAt(MONDAY_NIGHT),
  });

  it("measures a steal from the chance going into Monday night", () => {
    const report = reportFor(input({
      games: [COMEBACK], states: mondayFinish, pregame: EVEN_PREGAME,
    }));
    const steal = awardIn(report, "stolen");

    expect(steal?.owner).toBe("Gus");
    expect(steal?.fill).toBeLessThan(0.35);
    expect(steal?.note).toMatch(/^\d+% to win going into Monday night, beat Hal/);
  });

  it("gives the choke to the side up big going into the last game", () => {
    const report = reportFor(input({
      games: [COMEBACK], states: mondayFinish, pregame: EVEN_PREGAME,
    }));
    const choke = awardIn(report, "choke");

    expect(choke?.owner).toBe("Hal");
    expect(choke?.fill).toBeGreaterThan(0.65);
    expect(choke?.note).toMatch(/^\d+% to win going into Monday night, lost to Gus$/);
  });

  it("names the late games when that is where the week ended", () => {
    const report = reportFor(input({
      games: [COMEBACK], states: states({
        BUF: overAt(EARLY), MIA: overAt(LATE),
      }),
    }));

    expect(awardIn(report, "choke")?.note).toContain("going into the late games");
  });

  it("uses the pregame chance when every starter played Sunday at 1 pm", () => {
    const pregame = [
      { odds: [0.5, 0.5] as [number, number], projected: [84, 84] as [number, number] },
      { odds: [0.2, 0.8] as [number, number], projected: [84, 84] as [number, number] },
      { odds: [0.5, 0.5] as [number, number], projected: [84, 84] as [number, number] },
    ];
    const report = reportFor(input({
      pregame, states: states({ BUF: overAt(EARLY), MIA: overAt(EARLY) }),
    }));
    const steal = awardIn(report, "stolen");

    expect(steal?.owner).toBe("Cy");
    expect(steal?.figure).toBe("20%");
    expect(steal?.note).toBe("20% to win before kickoff, beat Dot by 0.50");
  });

  it("falls back to the pregame chance when a kickoff is missing", () => {
    const report = reportFor(input({
      games: [COMEBACK], pregame: EVEN_PREGAME,
      states: states({ BUF: OVER, MIA: overAt(MONDAY_NIGHT) }),
    }));

    // an even game going in has nobody to steal it or choke it
    expect(awardIn(report, "stolen")).toBe(undefined);
    expect(awardIn(report, "choke")).toBe(undefined);
  });
});

describe("turnOf", () => {
  it("counts the 4:05 and 4:25 kickoffs as one group", () => {
    const at405 = Date.parse("2026-09-20T20:05Z");
    const split = states({ BUF: overAt(at405), MIA: overAt(LATE) });

    expect(turnOf(COMEBACK, rows, split)).toBe(null);
  });

  it("prices the matchup from where it stood before the last group", () => {
    const split = states({ BUF: overAt(EARLY), MIA: overAt(MONDAY_NIGHT) });
    const turn = turnOf(COMEBACK, rows, split, undefined, 2000);

    expect(turn?.kickoff).toBe(MONDAY_NIGHT);
    expect(turn!.odds[0]).toBeLessThan(0.35);
    expect(turn!.odds[0] + turn!.odds[1]).toBeCloseTo(1);
  });
});

describe("windowSays", () => {
  it("names each window the way a fan would", () => {
    expect(windowSays(EARLY)).toBe("the early games");
    expect(windowSays(LATE)).toBe("the late games");
    expect(windowSays(SUNDAY_NIGHT)).toBe("Sunday night");
    expect(windowSays(MONDAY_NIGHT)).toBe("Monday night");
    expect(windowSays(Date.parse("2026-09-25T00:15Z"))).toBe("Thursday night");
    expect(windowSays(Date.parse("2026-12-19T21:30Z"))).toBe("Saturday's games");
  });
});

describe("quantileSays", () => {
  it("reads the spread as a percentile", () => {
    expect(quantileSays(0.9)).toBe("90th percentile");
    expect(quantileSays(0.21)).toBe("21st percentile");
    expect(quantileSays(0.13)).toBe("13th percentile");
    expect(quantileSays(0.72)).toBe("72nd percentile");
  });

  it("reads a week near the middle as his usual", () => {
    expect(quantileSays(0.5)).toBe("about his usual");
    expect(quantileSays(0.58)).toBe("about his usual");
  });

  it("calls either tail a boom or a bust, the percentile held between the 1st and the 99th", () => {
    expect(quantileSays(0.97)).toBe("97th percentile boom");
    expect(quantileSays(0.9971)).toBe("99th percentile boom");
    expect(quantileSays(0.02)).toBe("2nd percentile bust");
    expect(quantileSays(0.0000004)).toBe("1st percentile bust");
    expect(quantileSays(1)).toBe("99th percentile boom");
  });
});
