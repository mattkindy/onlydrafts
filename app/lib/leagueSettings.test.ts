import { describe, expect, it } from "vitest";

import { keeperRuleOf, readSettings, settingsSaid, withSettings } from "./leagueSettings.ts";
import type { League } from "./providers.ts";

const league = (over: Partial<League>): League =>
  ({ provider: "espn", leagueId: "1", size: 10, allRosters: [], ...over }) as League;

describe("league settings set by hand", () => {
  it("keeps only what still makes sense", () => {
    expect(readSettings({ lastRegularWeek: 3, tradeDeadline: 40, kind: "casual" })).toEqual({});
    expect(readSettings({ lastRegularWeek: 14, tradeDeadline: null, kind: "dynasty" }))
      .toEqual({ lastRegularWeek: 14, tradeDeadline: null, kind: "dynasty" });
    expect(readSettings("nonsense")).toEqual({});
  });

  it("lays what you set over what the provider sent", () => {
    const lg = withSettings(
      league({ lastRegularWeek: 14, keepers: false }),
      { tradeDeadline: 11, kind: "dynasty" },
    );

    expect(lg.tradeDeadline).toBe(11);
    expect(lg.lastRegularWeek).toBe(14);
    expect(lg.dynasty).toBe(true);
    expect(lg.keepers).toBe(true);
  });

  it("keeps a team's keepers where the provider says none", () => {
    expect(readSettings({ keepersPerTeam: 0 })).toEqual({});
    expect(readSettings({ keepersPerTeam: 2 })).toEqual({ keepersPerTeam: 2 });
    expect(withSettings(league({ keepersPerTeam: null }), { keepersPerTeam: 2 }).keepersPerTeam).toBe(2);

    const said = settingsSaid(league({ keepersPerTeam: 4 }), {}).keepersPerTeam;

    expect(said).toMatchObject({ value: 4, known: true, yours: false });
    expect(settingsSaid(league({}), {}).keepersPerTeam.known).toBe(false);
  });

  it("leaves the league alone where nothing is set", () => {
    const lg = league({ tradeDeadline: 12 });

    expect(withSettings(lg, {})).toEqual(lg);
  });

  it("tells a deadline the provider never said from one it said is none", () => {
    expect(settingsSaid(league({}), {}).tradeDeadline.known).toBe(false);
    expect(settingsSaid(league({ tradeDeadline: null }), {}).tradeDeadline.known).toBe(true);

    const mine = settingsSaid(league({ tradeDeadline: 12 }), { tradeDeadline: 10 }).tradeDeadline;

    expect(mine).toEqual({ value: 10, provider: 12, known: true, yours: true });
  });
});

describe("the keeper rules", () => {
  const sleeperLeague = league({
    tradeDeadline: 11,
    keepersPerTeam: 3,
    allRosters: [{ owner: "a", picks: Array.from({ length: 14 }, (_, k) => k + 1), keys: [] }],
    myPicks: [],
  });

  it("start from the usual, frozen at the trade deadline", () => {
    expect(keeperRuleOf(sleeperLeague, {})).toEqual({
      pickupRound: 10, pickupStep: 1, keptAgain: "earlierOfAdp", timesKept: 2,
      most: 3, fitLineup: true, freezeWeek: 11,
    });
  });

  it("take what you set over the usual", () => {
    const rule = keeperRuleOf(sleeperLeague, { keepersPerTeam: 2, keeperRule: { pickupRound: 8, freezeWeek: null } });

    expect(rule).toMatchObject({ pickupRound: 8, freezeWeek: null, most: 2, pickupStep: 1 });
  });

  it("keep only the parts of a saved rule that make sense", () => {
    expect(readSettings({ keeperRule: { pickupRound: 0, pickupStep: 1, keptAgain: "never", fitLineup: false, freezeWeek: null } }))
      .toEqual({ keeperRule: { pickupStep: 1, fitLineup: false, freezeWeek: null } });
    expect(readSettings({ keeperRule: { pickupRound: "x" } })).toEqual({});
  });
});
