import { describe, expect, it } from "vitest";

import type { GameState } from "./matchups.ts";
import type { Matchup, Side } from "./providers.ts";
import type { SlateRow } from "./slate.ts";
import { winPath, windowsOf } from "./winPath.ts";

const HOUR = 3600 * 1000;
/** Thursday night, then Sunday at 1, 4:05, 4:25 and Monday night, Eastern */
const THU = Date.parse("2026-12-11T01:15:00Z");
const EARLY = Date.parse("2026-12-13T18:00:00Z");
const LATE = Date.parse("2026-12-13T21:05:00Z");
const LATER = Date.parse("2026-12-13T21:25:00Z");
const MON = Date.parse("2026-12-15T01:15:00Z");
const KICKOFF: Record<string, number> = { BUF: THU, MIA: EARLY, NE: LATE, NYJ: LATER, DAL: MON };

const row = (key: string, team: string): SlateRow => ({
  playerId: key, name: key, position: "WR", team, opponent: "v X", home: true,
  ours: 12, sleeper: 12, blend: 12, floor: 5, ceiling: 21,
  catches: 0, questionable: false, ruledOut: false, gamesMissedRecent: 0, absenceShare: 0,
});

const rows = new Map<string, SlateRow>();

/** a side of five starters, one on each team, scoring what it is given */
function side(owner: string, points: number[]): Side {
  const teams = Object.keys(KICKOFF);
  const starters = teams.map((team, i) => {
    const key = `${owner}-${team}`;

    rows.set(key, row(key, team));

    return { key, slot: "WR", points: points[i] ?? 0 };
  });

  return { owner, points: starters.reduce((sum, s) => sum + s.points, 0), starters, bench: [] };
}

const states = (where: (team: string) => GameState["where"]) => new Map<string, GameState>(
  Object.entries(KICKOFF).map(([team, kickoff]) =>
    [team, { where: where(team), left: where(team) === "post" ? 0 : 1, kickoff }]));

const over = states(() => "post");

describe("windowsOf", () => {
  it("puts kickoffs within two hours of a window's first in that window", () => {
    expect(windowsOf(Object.values(KICKOFF))).toEqual([THU, EARLY, LATE, MON]);
  });
});

describe("winPath", () => {
  // Ann's Thursday man scores 40 and the rest little, Monday night saves her; Bo is steady
  const game: Matchup = { sides: [side("Ann", [40, 5, 5, 5, 9]), side("Bo", [12, 12, 12, 12, 12])] };

  it("prices the game going into each window, then says how it ended", () => {
    const path = winPath({ game, at: 0, rows, states: over, clock: MON + 6 * HOUR, draws: 2000 })!;

    expect(path.map((p) => p.label)).toEqual([
      "before kickoff", "after Thursday night", "after the early games", "after the late games", "final",
    ]);
    expect(path.map((p) => p.short)).toEqual(["start", "Thu", "1pm", "4pm", "final"]);
    expect(path.at(-1)!.odds).toBe(1);
  });

  it("starts even between two even sides, and moves with what each window scored", () => {
    const path = winPath({ game, at: 0, rows, states: over, clock: MON + 6 * HOUR, draws: 4000 })!;

    expect(path[0]!.odds).toBeGreaterThan(0.4);
    expect(path[0]!.odds).toBeLessThan(0.6);
    // up 28 after Thursday, then giving it back a week at a time
    expect(path[1]!.odds).toBeGreaterThan(path[0]!.odds);
    expect(path[2]!.odds).toBeLessThan(path[1]!.odds);
  });

  it("reads the same week from the other side", () => {
    const mine = winPath({ game, at: 0, rows, states: over, clock: MON + 6 * HOUR, draws: 2000 })!;
    const theirs = winPath({ game, at: 1, rows, states: over, clock: MON + 6 * HOUR, draws: 2000 })!;

    expect(theirs.at(-1)!.odds).toBe(0);
    expect(theirs[1]!.odds).toBeCloseTo(1 - mine[1]!.odds, 1);
  });

  it("stops at the windows that have started and ends on the chance now", () => {
    const sunday = states((team) => (team === "BUF" ? "post" : team === "MIA" ? "in" : "pre"));
    const path = winPath({ game, at: 0, rows, states: sunday, clock: EARLY + HOUR, now: 0.61 })!;

    expect(path.map((p) => p.label)).toEqual(["before kickoff", "after Thursday night", "now"]);
    expect(path.at(-1)!.odds).toBe(0.61);
  });

  it("has nothing to say when a kickoff is missing", () => {
    const blind = new Map([...over].map(([team, s]) => [team, { where: s.where, left: s.left }]));

    expect(winPath({ game, at: 0, rows, states: blind })).toBe(null);
  });
});
