import { describe, expect, it } from "vitest";

import type { Listed } from "./availability.ts";
import {
  gamesToRead, hurtFrom, INACTIVES_BEFORE, withGameDayOuts, type EspnGame, type GameState,
} from "./matchups.ts";

const KICKOFF = Date.parse("2026-12-13T18:00:00Z");
const game = (id: string, where: EspnGame["where"], kickoff?: number): EspnGame =>
  ({ id, where, home: "MIA", away: "NYJ", points: {}, period: 1, clock: 0, ...(kickoff !== undefined ? { kickoff } : {}) }) as EspnGame;

describe("gamesToRead", () => {
  it("reads every game that has kicked off, and each one about to for its inactives", () => {
    const games = [
      game("on", "in", KICKOFF - 3600_000),
      game("soon", "pre", KICKOFF),
      game("later", "pre", KICKOFF + 4 * 3600_000),
      game("blind", "pre"),
    ];
    const now = KICKOFF - INACTIVES_BEFORE + 60_000;

    expect(gamesToRead(games, now).map((g) => g.id)).toEqual(["on", "soon"]);
  });
});

describe("hurtFrom", () => {
  it("takes a player out before kickoff as out, and a questionable one as playing", () => {
    const said = {
      header: { competitions: [{ date: "2026-12-13T18:00Z" }] },
      injuries: [{ injuries: [
        { status: "Out", date: "2026-12-13T16:30Z", athlete: { displayName: "Tyreek Hill" } },
        { status: "Questionable", date: "2026-12-12T20:00Z", athlete: { displayName: "Breece Hall" } },
      ] }],
    };

    expect([...hurtFrom(said)]).toEqual([["tyreekhill", "out"]]);
  });
});

describe("withGameDayOuts", () => {
  const listed = new Map<string, Listed>([["breecehall", { name: "Breece Hall", status: "Questionable", part: "Knee" }]]);
  const states = new Map<string, GameState>([
    ["MIA", { where: "pre", left: 1, hurt: new Map([["tyreekhill", "out"], ["breecehall", "out"]]) }],
    ["DAL", { where: "in", left: 0.5, hurt: new Map([["ceedeelamb", "out"]]) }],
  ]);
  const got = withGameDayOuts(listed, states, (key) => key.toUpperCase());

  it("adds a starter scratched before kickoff, and turns a questionable one out", () => {
    expect(got.get("tyreekhill")).toEqual({ name: "TYREEKHILL", status: "Out", note: "inactive for this game" });
    expect(got.get("breecehall")).toMatchObject({ name: "Breece Hall", status: "Out", part: "Knee" });
  });

  it("leaves a game that is on to the sideline, and the report as it was", () => {
    expect(got.has("ceedeelamb")).toBe(false);
    expect(listed.get("breecehall")?.status).toBe("Questionable");
  });

  it("hands back the same report when nobody was scratched", () => {
    expect(withGameDayOuts(listed, new Map(), String)).toBe(listed);
  });
});
