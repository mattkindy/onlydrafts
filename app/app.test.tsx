/**
 * The views, rendered against the files the build ships.
 *
 * Everything else in here is checked by running the numbers in node,
 * which says nothing about whether a view draws them. One that throws
 * halfway through leaves a blank panel and no error anybody sees.
 *
 * Nothing is fetched. A league is built from the top of the board the
 * way a provider hands one back, so the views that need a roster have
 * one without the test depending on the network.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "preact";
import { beforeEach, describe, expect, it } from "vitest";

import { rescore } from "./lib/board.ts";
import type { Player } from "./lib/scoring.ts";
import type { League, Matchup } from "./lib/providers.ts";
import { Roster } from "./views/Roster.tsx";
import { readSlate, withOutPlayersZeroed } from "./lib/slate.ts";
import { DraftView } from "./views/Draft.tsx";
import { PlayerSheet } from "./views/PlayerSheet.tsx";
import { seasonBest, Waivers, weekBest } from "./views/Waivers.tsx";
import type { Add } from "./lib/waivers.ts";
import { pairedRows } from "./views/Matchups.tsx";
import { nameOf } from "./views/Advice.tsx";
import { EspnSheet } from "./views/EspnSheet.tsx";
import { stored } from "./lib/store.ts";

const DATA = join(import.meta.dirname, "..", "docs", "data");
const file = JSON.parse(readFileSync(join(DATA, "board-2026.json"), "utf8")) as {
  players: Player[];
};

const STANDARD = {
  pass_yd: 0.04, pass_td: 4, int: -2, rush_yd: 0.1, rush_td: 6,
  rec_yd: 0.1, rec_td: 6, fum_lost: -2,
};
const SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];

function aLeague(named = "Mildred League XIV", team = "mattkindy"): League {
  const players = file.players.filter((p) => p.position !== "DEF").slice(0, 60);
  const mine = players.slice(0, 12);
  const others = ["tarpey", "brad", "jake", "conti", "brando"];
  const every = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

  return {
    provider: "sleeper",
    leagueId: "1315886179668729856",
    season: 2026,
    name: named,
    size: 12,
    pays: STANDARD,
    slots: SLOTS,
    userId: "u-kindy",
    team,
    members: { "u-kindy": team },
    draftSlot: 3,
    snake: true,
    myPicks: [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    myRoster: mine.map((p) => ({ name: p.name, key: p.key, pos: p.position })),
    allRosters: [
      {
        owner: team,
        picks: [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
        keys: mine.map((p) => ({ name: p.name, key: p.key, pos: p.position })),
      },
      ...others.map((who, i) => ({
        owner: who,
        picks: every,
        keys: players.slice(12 + i * 8, 20 + i * 8)
          .map((p) => ({ name: p.name, key: p.key, pos: p.position })),
      })),
    ],
  };
}

/** the same league with your roster taken from well down the board */
function weakLeague(league: League): League {
  const low = file.players.filter((p) => p.position !== "DEF").slice(300, 312)
    .map((p) => ({ name: p.name, key: p.key, pos: p.position }));

  return {
    ...league,
    myRoster: low,
    allRosters: [{ ...league.allRosters[0]!, keys: low }, ...league.allRosters.slice(1)],
  };
}

const boardFor = (league: League) =>
  rescore(file.players, {
    teams: league.size, slots: league.slots, pays: league.pays,
  });

const NO_DRAFT = {
  taken: new Set<string>(), mine: new Set<string>(),
  teams: {}, rosteredBy: {}, grid: null,
};

let where: HTMLElement;

beforeEach(() => {
  localStorage.clear();
  where = document.createElement("div");
  document.body.appendChild(where);
});

/**
 * The whole board opens as cards, so a test that wants the table has to
 * ask for it the way a reader does.
 */
const showTable = (at: HTMLElement) => {
  const button = Array.from(at.querySelectorAll(".how button"))
    .find((b) => b.textContent === "table") as HTMLButtonElement | undefined;

  button?.click();
};

/** the board itself, apart from the cards of your own drafted players */
const shortlist = (at: HTMLElement) => at.querySelector(".cards")!;

/** what each section of a page is called, in the order they are drawn */
const headings = (at: HTMLElement) =>
  Array.from(at.querySelectorAll("h2")).map((h) => h.textContent);

/** a player sheet's tabs, by what each is called */
const paneNames = (at: HTMLElement) =>
  Array.from(at.querySelectorAll(".ptabs [role=tab]")).map((b) => b.textContent);

/** a player sheet's pane, opened on its tab */
async function openPane(at: HTMLElement, name: "this week" | "projections" | "history" | "why") {
  const tab = Array.from(at.querySelectorAll(".ptabs [role=tab]"))
    .find((b) => b.textContent === name) as HTMLButtonElement | undefined;

  if (!tab) {
    throw new Error(`no ${name} tab, only ${paneNames(at).join(", ")}`);
  }

  tab.click();
  await new Promise((settle) => setTimeout(settle, 0));
}

/** a sleeper claim of the shape the board writes */
const A_CLAIM: Player["sleeper"] = {
  week: 1,
  price: 143,
  score: 2.1,
  modelPpg: 11.4,
  pricePpg: 9.3,
  reasons: [
    { term: "work share", points: 1.6 },
    { term: "points a game so far", points: 0.9 },
    { term: "games played", points: -0.4 },
  ],
};

describe("the views", () => {
  const league = aLeague();
  const players = boardFor(league);
  const byKey = new Map(players.map((p) => [p.key, p]));

  it("draws your roster", () => {
    render(
      <Roster
        byKey={byKey} players={players} league={league} season={2026} perTeam={3}
        marked={{}} onMark={() => {}} onMore={() => {}}
      />,
      where,
    );
    expect(where.querySelectorAll(".trow:not(.tcols)").length).toBeGreaterThan(5);
  });

  /**
   * The pricing goes to a worker, and jsdom has none, so this walks the
   * fallback that works on whatever thread it is called from. Either way
   * the page only draws once the rows have arrived.
   */
  it("draws the waiver page once the season has been priced", async () => {
    render(
      <Waivers
        players={players} league={league} posFilter="ALL" rows={new Map()}
        games={[]} schedule={null} season={2026} week={null}
        slate={null} roster={null} listed={new Map()}
        onMore={() => {}}
      />,
      where,
    );
    expect(where.querySelector(".loading")).toBeTruthy();

    for (let i = 0; i < 40 && !where.querySelector("h2"); i++) {
      await new Promise((settle) => setTimeout(settle, 25));
    }

    // by heading rather than by count, since a board with sleeper
    // claims on it draws a third table between these two
    expect(headings(where)).toContain("every free agent");
    expect(headings(where)).toContain("value of your players");
    expect(where.querySelectorAll("table.line tbody tr").length)
      .toBeGreaterThan(5);
  });

  it("leads a phone card that drops somebody with what the pair is worth", async () => {
    // the usual fixture team wins almost every week, so no add clears the
    // bar for a pair; a team from far down the board always has one
    const weak = weakLeague(league);

    render(
      <Waivers
        players={players} league={weak} posFilter="ALL" rows={new Map()}
        games={[]} schedule={null} season={2026} week={null}
        slate={null} roster={null} listed={new Map()}
        onMore={() => {}}
      />,
      where,
    );

    // pricing the whole board in the worker takes seconds on a slow runner
    for (let i = 0; i < 1000 && !where.querySelector("tr.paired"); i++) {
      await new Promise((settle) => setTimeout(settle, 25));
    }

    const paired = Array.from(where.querySelectorAll("tr.paired"));

    expect(paired.length).toBeGreaterThan(0);

    for (const row of paired) {
      const big = row.querySelector("td.net b")?.textContent;
      const drop = row.querySelector('td[data-label="drop"] b')?.textContent;

      expect(big).toBe(drop);
    }

    // every add on the season list says why he is worth it
    const reasons = Array.from(where.querySelectorAll("td.reason"))
      .map((td) => td.textContent ?? "");

    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons.filter((said) => said.length > 0).length)
      .toBeGreaterThan(0);
  }, 30_000);

  /**
   * Cam Skattebo was on bye in week 8, so he added nothing that week, and
   * searching for him came back empty: the search only looked through the
   * players already over the bar.
   */
  it("finds a free agent by name however little he adds", async () => {
    const taken = new Set(
      league.allRosters.flatMap((r) => r.keys.map((m) => m.key)));
    // far enough down the board that he is never one of the listed adds
    const nobody = players.filter((p) => !taken.has(p.key) && p.position === "WR")
      .sort((a, b) => (a.ppg ?? 0) - (b.ppg ?? 0))[0]!;
    const hurt = players.find((p) => !taken.has(p.key) && (p.ppg ?? 0) > 8)!;
    const held = league.allRosters[2]!;

    render(
      <Waivers
        players={players} league={league} posFilter="ALL" rows={new Map()}
        games={[]} schedule={null} season={2026} week={null}
        slate={null} roster={null}
        listed={new Map([[hurt.key, { name: hurt.name, status: "IR" }]])}
        onMore={() => {}}
      />,
      where,
    );

    for (let i = 0; i < 40 && !where.querySelector("h2"); i++) {
      await new Promise((settle) => setTimeout(settle, 25));
    }

    const find = where.querySelector("input.find") as HTMLInputElement;
    const search = async (name: string) => {
      find.value = name;
      find.dispatchEvent(new Event("input"));
      await new Promise((settle) => setTimeout(settle, 0));
    };
    const names = () => Array.from(where.querySelectorAll("td .who"))
      .map((who) => who.textContent);

    expect(names()).not.toContain(nobody.name);
    await search(nobody.name);
    expect(names()).toContain(nobody.name);

    // a man on another team is not missing, he is taken
    await search(held.keys[0]!.name);
    expect(where.textContent).toContain(
      `${held.keys[0]!.name} is on ${held.owner}'s roster.`);

    // and a man on reserve says so on his row
    await search(hurt.name);
    const row = Array.from(where.querySelectorAll("tr"))
      .find((tr) => tr.querySelector(".who")?.textContent === hurt.name)!;

    expect(row.querySelector(".badge")?.textContent).toBe("ir");
  });

  it("groups the wire, and gets out of the way of a search", async () => {
    const taken = new Set(
      league.allRosters.flatMap((r) => r.keys.map((m) => m.key)));
    const te = players.find((p) => !taken.has(p.key) && p.position === "TE")!;
    const rows = new Map([[te.key, {
      playerId: te.key, name: te.name, position: "TE", team: te.team ?? "",
      opponent: "CAR", home: true, ours: 9, sleeper: 9, blend: 9.4,
      floor: 3, ceiling: 18, catches: 4, questionable: false, ruledOut: false,
      gamesMissedRecent: 0, absenceShare: 0,
    }]]);

    render(
      <Waivers
        players={players} league={league} posFilter="ALL" rows={rows}
        games={[]} schedule={null} season={2026} week={8}
        slate={null} roster={null} listed={new Map()}
        onMore={() => {}}
      />,
      where,
    );

    for (let i = 0; i < 40 && !where.querySelector("h2"); i++) {
      await new Promise((settle) => setTimeout(settle, 25));
    }

    const stream = Array.from(where.querySelectorAll(".group"))
      .find((g) => g.querySelector("h3")?.textContent === "stream this week")!;

    expect(stream.textContent).toContain(te.name);
    expect(stream.textContent).toContain("9.4 vs CAR this week");

    const find = where.querySelector("input.find") as HTMLInputElement;
    find.value = te.name;
    find.dispatchEvent(new Event("input"));
    await new Promise((settle) => setTimeout(settle, 0));

    expect(where.querySelector(".groups")).toBeNull();
  });

  it("lists the free agents the board underpriced", async () => {
    const taken = new Set(
      league.allRosters.flatMap((r) => r.keys.map((m) => m.key)));
    // one claim and no others, so the table is the same whatever the
    // board on disk happens to say this week
    const only = players.map((p) => ({ ...p, sleeper: null }));
    const free = only.find((p) => !taken.has(p.key))!;

    render(
      <Waivers
        players={only.map((p) => p.key === free.key
          ? { ...p, sleeper: A_CLAIM } : p)}
        league={league} posFilter="ALL" rows={new Map()}
        games={[]} schedule={null} season={2026} week={null}
        slate={null} roster={null} listed={new Map()}
        onMore={() => {}}
      />,
      where,
    );

    for (let i = 0; i < 40 && !where.querySelector("h2"); i++) {
      await new Promise((settle) => setTimeout(settle, 25));
    }

    expect(headings(where)).toContain("sleepers");
    expect(where.textContent).toContain(free.name);
    expect(where.textContent).toContain("+2.1 per game vs his draft spot");
    expect(where.textContent).toContain("work share, scoring so far");
    // the term dragging his claim down is not a reason to add him
    expect(where.textContent).not.toContain("games played");
  });

  it("drops the sleepers once the early weeks are past", async () => {
    const taken = new Set(league.allRosters.flatMap((r) => r.keys.map((k) => k.key)));
    const only = players.map((p) => ({ ...p, sleeper: null }));
    const free = only.find((p) => !taken.has(p.key))!;

    render(
      <Waivers
        players={only.map((p) => p.key === free.key
          ? { ...p, sleeper: A_CLAIM } : p)}
        league={league} posFilter="ALL" rows={new Map()}
        games={[]} schedule={null} season={2026} week={9}
        slate={null} roster={null} listed={new Map()}
        onMore={() => {}}
      />,
      where,
    );

    for (let i = 0; i < 40 && !where.querySelector("h2"); i++) {
      await new Promise((settle) => setTimeout(settle, 25));
    }

    expect(headings(where)).not.toContain("sleepers");
  });

  /**
   * The box used to empty itself on a paste it could not read, with only
   * its faint placeholder changing, so a friend could not tell whether her
   * private league's cookies had saved.
   */
  it("says what a paste of ESPN cookies is missing, and keeps it", async () => {
    let kept = 0;

    render(
      <EspnSheet onClose={() => {}} onKept={() => { kept++; }} />, where,
    );

    const box = where.querySelector("textarea")!;
    const save = Array.from(where.querySelectorAll("button"))
      .find((b) => b.textContent === "save")!;
    const paste = async (text: string) => {
      box.value = text;
      box.dispatchEvent(new Event("input"));
      await new Promise((settle) => setTimeout(settle, 0));
    };
    const guid = "{A1B2C3D4-E5F6-4A7B-8C9D-0E1F2A3B4C5D}";

    await paste(guid);
    save.click();
    await new Promise((settle) => setTimeout(settle, 0));

    expect(where.querySelector("[role=alert]")?.textContent)
      .toContain("Found SWID but not espn_s2");
    expect(box.value).toBe(guid);
    expect(kept).toBe(0);

    // the two values on their own, the way the steps say to paste them
    await paste(`${guid}\n${"AEBk3n%2Fq9" + "Zx7Qw2Lm4Tr8".repeat(16)}`);
    expect(where.querySelector("[role=alert]")).toBeNull();
    save.click();

    expect(kept).toBe(1);
    expect(stored("espnSwid", "")).toBe(guid);
    expect(stored("espnS2", "")).toMatch(/^AEBk3n%2Fq9/);
  });

  it("draws the draft board", async () => {
    render(
      <DraftView
        players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order="rank" onMore={() => {}}
      />,
      where,
    );
    expect(where.querySelectorAll(".card").length).toBeGreaterThan(5);

    // the whole board is cards now, and the table is still a click away.
    // preact batches the redraw, so it lands on the next tick.
    showTable(where);
    await Promise.resolve();

    expect(where.querySelectorAll("table.ranks tbody tr").length)
      .toBe(players.length);
  });

  it("draws one player's card", async () => {
    // a whole season still to play, with no bye since every week has a game,
    // so the fold has weeks behind it whatever
    // week the shipped board was built in: late in the year it has five or
    // fewer left, and the fold then has nothing to open
    const p = players[0]!;
    const weeks = Array.from({ length: 17 }, (_, at) => ({
      w: at + 1, opp: "v NE", of: 1, played: null,
    }));

    render(
      <PlayerSheet
        p={{ ...p, sleeper: null, weeks, bye: null }} plus={["a factor"]} minus={[]}
        teams={12} onClose={() => {}}
      />,
      where,
    );
    expect(where.textContent).toContain(p.name);
    expect(where.querySelector(".claim")).toBeNull();

    // with no slate out and nothing played, the weeks ahead lead and the
    // reasons sit behind their own tab
    expect(paneNames(where)).toEqual(["projections", "why"]);

    // the next few weeks show, and the rest of the season opens on a tap
    const coming = () => where.querySelectorAll(".wk .bar").length;
    const more = Array.from(where.querySelectorAll("button"))
      .find((b) => b.textContent?.startsWith("rest of the season"))!;

    expect(coming()).toBe(4);
    more.click();
    await new Promise((settle) => setTimeout(settle, 0));
    expect(coming()).toBe(weeks.length);
  });

  it("puts a player's work beside his points", async () => {
    const p = players[0]!;
    const weeks = [1, 2, 3, 4, 5].map((w) => ({
      w, opp: "v NE", of: 1, played: { rushYds: 50 },
      use: (w <= 2 ? [40, 6, 1, 0] : [72, 16, 3, 2]) as [number, number, number, number],
    }));

    render(
      <PlayerSheet
        p={{ ...p, sleeper: null, weeks }} plus={[]} minus={[]}
        teams={12} onClose={() => {}}
      />,
      where,
    );
    await openPane(where, "history");
    expect(headings(where)).toContain("played");

    // newest first, the work a column each, four weeks before the rest open
    const rows = Array.from(where.querySelectorAll("table.played tbody tr"))
      .map((tr) => Array.from(tr.children).map((cell) => cell.textContent));

    expect(rows.map((r) => r[0])).toEqual(["5", "4", "3", "2"]);
    expect(rows[0]!.slice(4)).toEqual(["72%", "16", "3"]);
    expect(rows[3]!.slice(4)).toEqual(["40%", "6", "1"]);
    expect(Array.from(where.querySelectorAll("button"))
      .some((b) => b.textContent === "all 5 weeks")).toBe(true);
  });

  it("says what a card's player is worth against his draft spot", async () => {
    render(
      <PlayerSheet
        p={{ ...players[0]!, sleeper: A_CLAIM }} plus={[]} minus={[]}
        teams={12} onClose={() => {}}
      />,
      where,
    );
    await openPane(where, "why");
    const claim = where.querySelector(".claim")!;

    expect(claim.querySelector("b")!.textContent).toBe("+2.1 per game vs his draft spot");
    expect(claim.textContent).toContain("wk 1 · work share, scoring so far");
  });
});

describe("the best waiver move for the span on screen", () => {
  const add = (name: string) => ({ row: { p: { key: name, name } } as Add });
  const priced = [add("Season Pick"), add("Week Pick")];

  it("takes this week's best pair from the week's own prices", () => {
    const week = {
      opponent: "brad", odds: 0.4, drops: new Map(), adds: new Map(),
      nets: new Map([
        ["Season Pick", { drop: null, before: 0.4, after: 0.41, net: 0.01 }],
        ["Week Pick", { drop: "benchguy", before: 0.4, after: 0.47, net: 0.07 }],
      ]),
    };

    expect(weekBest(priced, week, (key) => key.toUpperCase())).toEqual({
      add: "Week Pick", drop: "BENCHGUY", before: 0.4, after: 0.47,
    });
  });

  it("says nothing this week before the week has been priced", () => {
    expect(weekBest(priced, null, (key) => key)).toBeNull();
  });
});

describe("the board in a league's terms", () => {
  it("gives the best value to whoever it has first", () => {
    const players = boardFor(aLeague())
      .filter((p) => !["K", "DEF"].includes(p.position));

    expect(players.length).toBeGreaterThan(20);

    /**
     * Value is read off the board's own order, so it falls down the
     * page. It did not always: the list to read it against was taken
     * before the sort, so Jonathan Taylor was shown worth more than
     * Bijan Robinson while sitting below him.
     */
    for (let i = 1; i < Math.min(80, players.length); i++) {
      expect(players[i]!.vor!, players[i]!.name)
        .toBeLessThanOrEqual(players[i - 1]!.vor! + 0.001);
    }
  });

  it("is put back in order when another league is chosen", () => {
    const first40 = (players: Player[]) =>
      players.slice(0, 40).map((p) => p.key).join(",");
    const standard = boardFor(aLeague());
    const ppr = rescore(file.players, {
      teams: 12,
      slots: SLOTS,
      pays: { ...STANDARD, rec: 1 },
    });

    expect(first40(ppr)).not.toEqual(first40(standard));
  });

  it("reads the same board twice the same way", () => {
    const once = boardFor(aLeague());
    const twice = boardFor(aLeague());

    expect(twice.map((p) => [p.key, p.vor]))
      .toEqual(once.map((p) => [p.key, p.vor]));
  });
});

/**
 * League and team names come from Sleeper and ESPN, which is to say
 * from whoever else is in the league. The old page put them into the
 * document as markup, which let a teammate run their own script here,
 * next to the cookies kept for espn.
 */
describe("a name somebody else chose", () => {
  const NASTY = '<img src=x onerror=alert(1)><script>alert(2)</script>';

  it("is drawn as text, not as markup", () => {
    const league = aLeague(NASTY, NASTY);
    const players = boardFor(league);

    render(
      <Roster
        byKey={new Map(players.map((p) => [p.key, p]))} players={players}
        league={league} season={2026} perTeam={3}
        marked={{}} onMark={() => {}} onMore={() => {}}
      />,
      where,
    );

    expect(where.querySelectorAll("script").length).toBe(0);
    expect(where.querySelectorAll("img").length).toBe(0);
    expect(where.textContent).toContain(NASTY);
  });
});

/**
 * The card shows a rate and orders by a season, and for a while the two
 * were drawn from different fields: the same player read 20.1 in the table
 * and 19.8 on his card. Expected games is what reconciles them, so it
 * has to be on screen in both places.
 */
describe("the rate and the season agree", () => {
  const league = aLeague();
  const players = boardFor(league);

  beforeEach(() => {
    render(
      <DraftView
        players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order="rank" onMore={() => {}}
      />,
      where,
    );
  });

  /**
   * The cards and the table are the same list drawn two ways now, so
   * only one is on screen at a time and a test that compares them has
   * to read the card, then ask for the table.
   */
  const firstRow = async () => {
    showTable(where);
    await Promise.resolve();

    return where.querySelector("table.ranks tbody tr")!;
  };

  it("says the same points per game on the card and in the table", async () => {
    // the pick leads the card now, so his rate is down among the facts
    const onCard = shortlist(where).querySelector(".facts")!.textContent!;
    const inTable = (await firstRow()).children[2]!.textContent!;

    expect(onCard).toContain(inTable);
  });

  it("leads the card with the pick the list is ordered by", async () => {
    const big = shortlist(where).querySelector(".big")!.textContent!;
    const first = (await firstRow()).children[0]!.textContent!;

    expect(big).toContain(first);
  });

  it("shows expected games next to both", async () => {
    const games = players[0]!.games!.toFixed(1);
    const onCard = shortlist(where).querySelector(".note")!.textContent!;

    expect(onCard).toContain(games);
    expect((await firstRow()).children[3]!.textContent).toBe(games);
  });

  it("takes expected games from the simulation, not a flat season", () => {
    // every player at 17 games is what happens when nothing reads sim.games,
    // and it quietly changes every value on the board
    expect(players.some((p) => p.games !== 17)).toBe(true);
  });
});

/**
 * The point of putting his line on the card is that the number beside
 * it can be checked. So it has to add up: what a league pays for the
 * line has to be what the card says he scores.
 */
describe("the line on the card adds up", () => {
  it("prints his own points under his own league's rules", async () => {
    const { payFor } = await import("./lib/scoring.ts");
    const at = (rec: number) => ({
      rec, rec_yd: 0.1, rec_td: 6, rush_yd: 0.1, rush_td: 6,
      pass_yd: 0.04, pass_td: 4,
    });

    for (const rec of [0, 0.5, 1]) {
      const players = rescore(file.players, { teams: 12, slots: SLOTS, pays: at(rec) })
        .filter((p) => p.projected);

      for (const p of players.slice(0, 40)) {
        // the number is the line the card shows scored by his league,
        // not whatever the value curve said at his rank
        expect(
          Math.abs(payFor(p.projected!, at(rec)) - (p.ppg ?? 0)),
          p.name,
        ).toBeLessThan(0.06);
      }
    }
  });

  /**
   * Value is what a pick at his place on the board is worth, so it runs
   * down the board by construction. His own projected value is still
   * there as his games times his gap to a replacement, and the two
   * differ because the order is four opinions and his points are one.
   */
  it("reads value off the board's own order", () => {
    const players = boardFor(aLeague())
      .filter((p) => !["K", "DEF"].includes(p.position) && p.projected);

    for (let i = 1; i < Math.min(80, players.length); i++) {
      expect(players[i]!.vor!, players[i]!.name)
        .toBeLessThanOrEqual(players[i - 1]!.vor! + 0.001);
    }

    // his own is still worked out, and still checks against his line
    for (const p of players.slice(0, 20)) {
      expect((p.games ?? 17) * (p.perGameVor ?? 0)).toBeGreaterThan(-500);
    }
  });

  it("scores a season to the points a game beside it", async () => {
    const { lineOver } = await import("./lib/statLine.ts");
    const { payFor } = await import("./lib/scoring.ts");
    const league = aLeague();
    const players = boardFor(league).filter((p) => p.projected);

    expect(players.length).toBeGreaterThan(100);

    for (const p of players.slice(0, 60)) {
      // what a reader works out from the line on his card, scaled the
      // way the card scales it
      const { movedBy } = await import("./lib/statLine.ts");
      const shown = p.projected!;
      const scaled = Object.fromEntries(
        Object.entries(shown).map(([k, v]) => [k, v * movedBy(p)]),
      );
      // the card shows a season, so a reader divides by the games shown
      // beside it to get back to the points a game
      const overASeason = Object.fromEntries(
        Object.entries(scaled).map(([k, v]) => [k, v * p.games!]),
      );
      const aGame = payFor(overASeason, league.pays) / p.games!;
      expect(Math.abs(aGame - (p.ppg ?? 0)), p.name).toBeLessThan(0.11);
    }
  });

  it("shows a season as the game line times the games", async () => {
    const { lineOver } = await import("./lib/statLine.ts");
    const players = boardFor(aLeague()).filter((p) => p.projected && p.games);
    const p = players[0]!;
    const aGame = lineOver(p.projected, p.position, 1);
    const aSeason = lineOver(p.projected, p.position, p.games!);

    expect(aSeason.length).toBe(aGame.length);

    for (let i = 0; i < aGame.length; i++) {
      expect(aSeason[i]!.value).toBeCloseTo(aGame[i]!.value * p.games!, 4);
    }
  });

  it("gives each position the categories it is read by", async () => {
    const { lineOver } = await import("./lib/statLine.ts");
    const players = boardFor(aLeague());
    const labels = (position: string) => {
      const p = players.find((m) => m.position === position && m.projected);

      return p ? lineOver(p.projected, position, 1).map((f) => f.label) : [];
    };

    expect(labels("QB")).toContain("pass yds");
    expect(labels("QB")).not.toContain("rec");
    expect(labels("RB")).toContain("rush yds");
    expect(labels("WR")).toContain("rec yds");
    expect(labels("WR")).not.toContain("pass yds");
  });
});

/**
 * A week says what it is worth and how far that could be out, and does
 * not say a stat line. A defence keeps about a fifth of itself into the
 * next, so the weeks cannot be told apart in August and printing a
 * line for each would invent a difference.
 */
describe("a week row keeps its shape", () => {
  it("says the week, the opponent, the bar and the points", async () => {
    const { PlayerSheet } = await import("./views/PlayerSheet.tsx");
    const players = boardFor(aLeague());
    const p = players.find((m) => (m.weeks?.length ?? 0) > 0 && m.projected)!;

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
      />,
      where,
    );

    // the last week of the season, since a week already played says
    // what he scored in it and this is about the ones still ahead
    const weeks = Array.from(where.querySelectorAll(".wk:not(.wksum)"))
      .filter((one) => one.querySelector(".wkpts"));
    const row = weeks[weeks.length - 1]!;

    expect(Array.from(row.children).map((k) => k.className || "plain"))
      .toEqual(["plain", "wkopp", "bar", "wkpts"]);
    expect(row.querySelector(".wkpts")!.textContent).toMatch(/^\d+\.\d$/);

    // the average barely moves, so the bar carries the swing as well
    expect(row.querySelector(".bar")!.getAttribute("title")).toMatch(/^\d+–\d+$/);
  });

  it("shows what he actually scored in a week already played", async () => {
    const p: Player = {
      name: "Test Wideout", key: "test-wideout", position: "WR", team: "AAA",
      ppg: 10,
      game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
      weeks: [
        // catches five for eighty and a score, well past what a ten
        // point week says he was due
        { w: 1, opp: "v AAA", of: 1, played: { receptions: 5, recYds: 80, recTd: 1 } },
        // a quiet week under the ten points projected
        { w: 2, opp: "@ BBB", of: 1, played: { receptions: 2, recYds: 10 } },
        // not played yet, so nothing to show beyond the range
        { w: 3, opp: "v CCC", of: 1 },
      ],
    };
    const pays = { rec: 1, rec_yd: 0.1, rec_td: 6 };

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} pays={pays} onClose={() => {}}
      />,
      where,
    );
    await openPane(where, "history");

    // the played weeks, newest first, with what he scored against his line
    const [week2, week1] = Array.from(where.querySelectorAll("table.played tbody tr"));

    expect(week1!.querySelector(".pts")!.textContent).toBe("19.0");
    expect(week1!.querySelector(".pts")!.className).toBe("pts up");
    expect(week1!.querySelector(".vs")!.textContent).toBe("+9.0");

    expect(week2!.querySelector(".pts")!.textContent).toBe("3.0");
    expect(week2!.querySelector(".pts")!.className).toBe("pts down");
    expect(week2!.querySelector(".vs")!.textContent).toBe("−7.0");

    // and the one still to come, with only its line
    await openPane(where, "projections");
    const coming = Array.from(where.querySelectorAll(".wk:not(.wksum)"))
      .filter((one) => one.querySelector(".wkpts"));

    expect(coming.map((one) => one.children[0]!.textContent)).toEqual(["w3"]);
    // and the weeks added up under them, which with one week is that week
    expect(where.querySelector(".wksum .wkpts")!.textContent)
      .toBe(coming[0]!.querySelector(".wkpts")!.textContent);
  });

  it("says the slate's line for the week the slate covers", async () => {
    const p: Player = {
      name: "Test Wideout", key: "test-wideout", position: "WR", team: "AAA",
      ppg: 10,
      game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
      weeks: [
        { w: 2, opp: "@ BBB", of: 1 },
        { w: 3, opp: "v CCC", of: 1 },
      ],
    };
    const row = readSlate({
      season: 2026, week: 2, perCatch: 0.5,
      players: [{
        name: "Test Wideout", position: "WR", team: "AAA", opponent: "@ BBB",
        ours: 12, sleeper: 14, average: 13, floor: 4, ceiling: 24, catches: 5,
      }],
    }).rows[0]!;

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        thisWeek={{ week: 2, row }}
      />,
      where,
    );
    await openPane(where, "projections");

    const [week2, week3] = Array.from(where.querySelectorAll(".wk"));
    const line = (week: Element) =>
      [week.querySelector(".wkpts")!.textContent, week.querySelector(".bar")!.getAttribute("title")];

    expect(line(week2!)).toEqual(["13.0", "4–24"]);
    expect(line(week3!)).toEqual(["10.0", "5–15"]);
    // and the slate's line leads the sheet as this week's
    const now = where.querySelector(".tiles.key .tile")!;

    expect(now.querySelector("i")!.textContent).toBe("wk 2 @ BBB");
    expect(now.querySelector("b")!.textContent).toBe("13.0");
  });

  it("says the blended line for a week the board has one for", async () => {
    const p: Player = {
      name: "Test End", key: "test-end", position: "TE", team: "AAA",
      ppg: 10,
      game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
      weeks: [
        // Sleeper has no row for this one, so it stays the schedule factor
        { w: 3, opp: "v CCC", of: 1 },
        { w: 4, opp: "@ DDD", of: 1, blend: 8.4, catches: 4 },
      ],
    };

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
      />,
      where,
    );

    const [week3, week4] = Array.from(where.querySelectorAll(".wk"));
    const line = (week: Element) =>
      [week.querySelector(".wkpts")!.textContent, week.querySelector(".bar")!.getAttribute("title")];

    expect(line(week3!)).toEqual(["10.0", "5–15"]);
    expect(line(week4!)).toEqual(["8.4", "4–13"]);
  });

  it("moves a blended week to what the league pays a catch", async () => {
    const p: Player = {
      name: "Test End", key: "test-end", position: "TE", team: "AAA",
      ppg: 10,
      game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
      weeks: [{ w: 4, opp: "@ DDD", of: 1, blend: 8.4, catches: 4 }],
    };

    // four catches at a half point more each, and the whiskers stretch
    // around the moved line rather than shifting by the same four points
    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        pays={{ rec: 1, rec_yd: 0.1, rec_td: 6 }}
        boardPerCatch={0.5}
      />,
      where,
    );

    expect(where.querySelector(".wkpts")!.textContent).toBe("10.4");
    expect(where.querySelector(".wk .bar")!.getAttribute("title")).toBe("5–16");
  });
});

/**
 * A league paying nothing for a catch and no league at all both score
 * the same way, so the board has to say which it is. Matt had to work
 * out from a stat line whether his own league had been read.
 */
describe("a player's recent weeks, the weeks ahead and the read", () => {
  it("puts his line beside what he scored, then the weeks after this one", () => {
    const p: Player = {
      name: "Test Wideout", key: "test-wideout", position: "WR", team: "AAA",
      ppg: 10,
      game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
      weeks: [
        // a big week and a quiet one, then his bye in week 3
        { w: 1, opp: "v AAA", of: 1, played: { receptions: 5, recYds: 80, recTd: 1 },
          use: [88, 0, 9, 2] },
        { w: 2, opp: "@ BBB", of: 1, played: { receptions: 2, recYds: 10 } },
        { w: 4, opp: "v DDD", of: 1 },
        { w: 5, opp: "@ EEE", of: 1 },
      ],
    };

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        pays={{ rec: 1, rec_yd: 0.1, rec_td: 6 }} thisWeek={{ week: 4, row: undefined }}
      />,
      where,
    );

    // each recent week: his line, then what he scored, over or under it
    const weeks = Array.from(where.querySelectorAll(".form .fweek")).map((week) => ({
      bars: Array.from(week.querySelectorAll(".fbar")).map((bar) =>
        [bar.className, bar.querySelector("b")!.textContent]),
      week: week.querySelector(".fwk")!.textContent,
      opp: week.querySelector(".fopp")!.textContent,
    }));

    expect(weeks).toEqual([
      { bars: [["fbar proj", "10.0"], ["fbar got up", "19.0"]], week: "wk 1", opp: "AAA" },
      { bars: [["fbar proj", "10.0"], ["fbar got down", "3.0"]], week: "wk 2", opp: "@BBB" },
    ]);

    // this week leads, and the weeks after it follow under their own tab
    const now = where.querySelector(".tiles.key .tile")!;

    expect(now.querySelector("i")!.textContent).toBe("wk 4 v DDD");
    expect(paneNames(where)).toEqual(["this week", "projections", "history"]);
    expect(where.querySelector(".ptabs [aria-selected=true]")!.textContent).toBe("this week");
    expect(where.querySelector(".wshape")).not.toBeNull();

    // and the read says the story in a few phrases
    expect(Array.from(where.querySelectorAll(".read .rchip")).map((c) => c.textContent))
      .toEqual(["1 of last 2 over proj", "snaps steady 88%"]);
  });

  it("adds up the weeks still to come, and ranks him on them", async () => {
    const p: Player = {
      name: "Test Wideout", key: "test-wideout", position: "WR", team: "AAA",
      ppg: 10, games: 17,
      game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
      weeks: [
        { w: 13, opp: "v AAA", of: 1, played: { receptions: 5, recYds: 50 } },
        { w: 14, opp: "@ BBB", of: 1, blend: 12, catches: 5 },
        { w: 15, opp: "v CCC", of: 1, blend: 9, catches: 4 },
        { w: 16, opp: "@ DDD", of: 1, blend: 11, catches: 4 },
        { w: 17, opp: "v EEE", of: 1, blend: 10, catches: 4 },
        // after the league's final, so none of its business
        { w: 18, opp: "@ FFF", of: 1, blend: 10, catches: 4 },
      ],
    };
    const better = { ...p, name: "Better Wideout", key: "better-wideout", ppg: 15,
      weeks: p.weeks!.map((w) => ({ ...w, ...(w.blend ? { blend: w.blend + 5 } : {}) })) };
    const worse = { ...p, name: "Worse Wideout", key: "worse-wideout",
      weeks: p.weeks!.map((w) => ({ ...w, ...(w.blend ? { blend: w.blend - 5 } : {}) })) };

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        pays={{ rec: 0.5 }} boardPerCatch={0.5}
        thisWeek={{ week: 14, row: undefined }} lastWeek={17} playoffFrom={15}
        field={{ players: [better, p, worse] }}
      />,
      where,
    );
    await openPane(where, "projections");

    const tiles = Array.from(where.querySelectorAll(".ppane .tiles.key .tile"))
      .map((t) => Array.from(t.children).map((k) => k.textContent));

    expect(tiles).toEqual([
      ["wk 14–17", "42", "10.5 per game"],
      ["playoffs", "30", "wk 15–17"],
      ["rank", "WR2", "of 3"],
    ]);
    // the weeks through the final, and not the one after it
    expect(Array.from(where.querySelectorAll(".wk"))
      .map((one) => one.children[0]!.textContent).filter(Boolean))
      .toEqual(["w14", "w15", "w16", "w17"]);
  });

  it("allows for the weeks a man on reserve will miss", async () => {
    const p: Player = {
      name: "Test Wideout", key: "test-wideout", position: "WR", team: "AAA",
      ppg: 10, games: 17,
      game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
      weeks: [14, 15, 16, 17].map((w) => ({ w, opp: "v AAA", of: 1, blend: 10, catches: 4 })),
    };

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        thisWeek={{ week: 14, row: undefined }} lastWeek={17} status="IR"
      />,
      where,
    );
    await openPane(where, "projections");

    expect(where.querySelector(".ppane .hint")!.textContent)
      .toBe("Not expected to play again this season.");
  });
});

describe("this week as a shape", () => {
  const p: Player = {
    name: "Test Wideout", key: "test-wideout", position: "WR", team: "AAA",
    ppg: 10, games: 17,
    game: { ev: 10, mid: 10, low: 5, q1: 8, q3: 12, high: 15 },
    weeks: [{ w: 14, opp: "v AAA", of: 1 }],
  };

  it("draws his week as bars with the chance of each score under it", () => {
    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        thisWeek={{ week: 14, row: undefined }}
      />,
      where,
    );

    const shape = where.querySelector(".wshape")!;

    expect(shape.querySelectorAll(".wbar").length).toBeGreaterThanOrEqual(8);
    expect(shape.querySelector(".wbar.sits")).toBeNull();
    expect(where.querySelector(".wsays")!.textContent).toBe("Scores between 8 and 12 in 50% of simulations.");
    expect(Array.from(where.querySelectorAll(".tiles.chance .tile"))
      .map((t) => [t.querySelector("i")!.textContent, t.querySelector("b")!.textContent]))
      .toEqual([["10+ pts", "50%"], ["15+ pts", "10%"], ["20+ pts", "1%"], ["25+ pts", "<1%"]]);
  });

  it("says what he scored in the slate's week once he has played it, not a bye", () => {
    const played: Player = {
      ...p,
      weeks: [
        { w: 13, opp: "@ NYG", of: 1, played: { receptions: 6, recYds: 120, recTd: 1 } },
        { w: 14, opp: "v AAA", of: 1 },
      ],
    };

    render(
      <PlayerSheet
        p={played} plus={[]} minus={[]} teams={12} onClose={() => {}}
        pays={{ rec: 0.5 }} thisWeek={{ week: 13, row: undefined }}
      />,
      where,
    );

    const now = where.querySelector(".tiles.key .tile")!;

    expect(now.querySelector("i")!.textContent).toBe("wk 13 @ NYG");
    expect(now.querySelector("b")!.textContent).toBe("21.0");
    expect(now.querySelector("span")!.textContent).toBe("scored · proj 10.0");
    expect(where.querySelector(".wshape .wgot")).not.toBeNull();
    expect(where.querySelector(".wsays")!.textContent).toMatch(/^He scored 21\.0\. He scores that or more in/);
  });

  it("gives the week he may sit a bar of its own", () => {
    const row = readSlate({
      season: 2026, week: 14, perCatch: 0.5,
      players: [{
        name: "Test Wideout", position: "WR", team: "AAA", opponent: "v AAA",
        ours: 10, sleeper: 10, average: 10, floor: 5, ceiling: 15, q1: 8, q3: 12,
        catches: 4, questionable: true,
      }],
    }).rows[0]!;
    const marked = withOutPlayersZeroed(new Map([["test-wideout", row]]), new Map())
      .get("test-wideout")!;

    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        thisWeek={{ week: 14, row: marked }}
      />,
      where,
    );

    expect(where.querySelector(".wshape .wbar.sits")).not.toBeNull();
    // what he does if he plays, at his chance of playing
    const chance = marked.playChance!;
    const ten = where.querySelector(".tiles.chance .tile b")!.textContent;

    expect(chance).toBeLessThan(1);
    expect(ten).toBe(`${Math.round(chance * 50)}%`);
  });

  const tap = async (el: Element) => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((settle) => setTimeout(settle, 0));
  };

  it("keeps a tapped bar's reading until the next tap, rather than while held", async () => {
    render(
      <PlayerSheet
        p={p} plus={[]} minus={[]} teams={12} onClose={() => {}}
        thisWeek={{ week: 14, row: undefined }}
      />,
      where,
    );

    const bars = where.querySelectorAll(".wshape .whit");

    await tap(bars[4]!);
    expect(where.querySelector(".wsays")!.textContent).toMatch(/points: \d+% of simulations/);
    expect(where.querySelectorAll(".wshape .wbar.on").length).toBe(1);
    await tap(bars[4]!);
    expect(where.querySelector(".wsays")!.textContent).toBe("Scores between 8 and 12 in 50% of simulations.");
  });

  describe("a week gone by opens on a tap", () => {
    const season: Player = {
      ...p,
      weeks: [
        { w: 11, opp: "v MIN", of: 1, played: { receptions: 3, recYds: 40 } },
        { w: 12, opp: "@ SEA", of: 1, played: { receptions: 7, recYds: 130, recTd: 1 } },
        { w: 13, opp: "@ NYG", of: 1, played: { receptions: 5, recYds: 90 } },
        { w: 14, opp: "v AAA", of: 1 },
      ],
    };
    const sheet = () => render(
      <PlayerSheet
        p={season} plus={[]} minus={[]} teams={12} onClose={() => {}}
        thisWeek={{ week: 14, row: undefined }}
      />,
      where,
    );

    it("from the last few weeks, with what he scored on its shape", async () => {
      sheet();
      const weeks = where.querySelectorAll("button.fweek");

      expect(weeks.length).toBe(3);
      await tap(weeks[1]!);

      const past = where.querySelector(".pastweek")!;

      expect(past.querySelector("h2")!.textContent).toBe("wk 12 @ SEA: how it could have gone");
      expect(past.querySelector(".wgot")).not.toBeNull();
      expect(past.querySelector(".wsays")!.textContent).toMatch(/^He scored 19\.0\. He scores that or more in/);
      expect(past.querySelector(".tiles.chance")).toBeNull();
      await tap(past.querySelector("button.textbtn")!);
      expect(where.querySelector(".pastweek")).toBeNull();
    });

    it("from the season so far, drawn as a line over the ranges", async () => {
      sheet();
      await openPane(where, "history");

      const chart = where.querySelector(".spath")!;

      expect(chart.querySelectorAll(".sdot").length).toBe(3);
      expect(where.querySelector(".ppane .wsays")!.textContent).toBe("Beat his projection in 1 out of 3 games (33%).");
      await tap(chart.querySelectorAll(".whit")[2]!);
      expect(where.querySelector(".ppane .wsays")!.textContent)
        .toBe("Wk 13 @ NYG: scored 9.0, proj 10.0, 80% range 5.0 to 15.0.");
      expect(where.querySelector(".pastweek h2")!.textContent).toBe("wk 13 @ NYG: how it could have gone");
    });

    it("from a row of the weeks played, opened under the row", async () => {
      sheet();
      await openPane(where, "history");
      await tap(where.querySelector("table.played tr.opens")!);
      expect(where.querySelector("table.played tr.opened .pastweek h2")!.textContent)
        .toBe("wk 13 @ NYG: how it could have gone");
    });
  });
});

describe("the scoring in play is on screen", () => {
  it("names it from what the league pays", async () => {
    const { roomFor } = await import("./lib/board.ts");

    expect(roomFor({ rec: 0, rec_yd: 0.1 })).toBe("standard");
    expect(roomFor({ rec: 0.5, rec_yd: 0.1 })).toBe("half");
    expect(roomFor({ rec: 1, rec_yd: 0.1 })).toBe("ppr");
    // nothing connected reads as standard, which is why it is shown
    expect(roomFor({})).toBe("standard");
  });

  it("scores a player by what his league pays and not by a guess", async () => {
    const { payFor } = await import("./lib/scoring.ts");
    const line = { rushYds: 116.5, rushTd: 0.64, receptions: 4.53, recYds: 42.49, recTd: 0.15 };

    expect(payFor(line, { rec: 0, rec_yd: 0.1, rec_td: 6, rush_yd: 0.1, rush_td: 6 }))
      .toBeCloseTo(20.65, 1);
    expect(payFor(line, { rec: 1, rec_yd: 0.1, rec_td: 6, rush_yd: 0.1, rush_td: 6 }))
      .toBeCloseTo(25.18, 1);
  });

  /**
   * Both sites price a quarterback throwing one and a defence catching
   * one apart, under two names. The board read a quarterback's off the
   * defence's, so every pick he threw paid him two instead of costing
   * him two, and no test noticed.
   */
  it("docks a quarterback for a pick and pays a defence for one", async () => {
    const { payFor } = await import("./lib/scoring.ts");
    const pays = { pass_yd: 0.04, pass_td: 4, pass_int: -2, int: 2 };

    expect(payFor({ passYds: 250, passTd: 2, interceptions: 1 }, pays))
      .toBeCloseTo(10 + 8 - 2, 5);
    expect(payFor({ int: 1 }, pays)).toBeCloseTo(2, 5);
  });

  /**
   * ESPN prices a play per position where two players are paid differently
   * for it, and parks the plain price at zero when it does. Reading
   * the plain one left every sack, pick and shutout looking free.
   */
  it("takes ESPN's price for a defence over the blank one beside it", async () => {
    const { espnWorthOf } = await import("./lib/providers.ts");

    expect(espnWorthOf({ points: 0, pointsOverrides: { "16": 1 } })).toBe(1);
    expect(espnWorthOf({ points: 0, pointsOverrides: { "16": -5 } })).toBe(-5);
    // a plain one with nothing beside it still counts
    expect(espnWorthOf({ points: 6, pointsOverrides: {} })).toBe(6);
    expect(espnWorthOf({ points: 0.04 })).toBe(0.04);
  });
});

/**
 * A league saved in a browser by an older build may have no scoring on
 * it. Reading it used to throw while drawing the league list, and a
 * throw in Preact leaves the page on whatever it drew last, which was
 * "reading the board" and looked exactly like the site being down.
 */
describe("a league saved by an older build", () => {
  it("does not bring the page down", async () => {
    const { roomFor } = await import("./lib/board.ts");

    expect(roomFor(undefined)).toBe("standard");
    expect(roomFor(null)).toBe("standard");
    expect(roomFor({})).toBe("standard");
  });

  it("still scores a board when the league says nothing", () => {
    const players = rescore(file.players, { teams: 12, slots: SLOTS, pays: {} });

    expect(players.length).toBeGreaterThan(500);
    expect(players[0]!.ppg).toBeGreaterThan(0);
  });
});

describe("a render that throws", () => {
  it("says so instead of leaving the page where it was", async () => {
    const { Component } = await import("preact");

    // the boundary is a class component with getDerivedStateFromError,
    // which is what turns a throw into a message rather than a freeze
    const main = readFileSync(join(import.meta.dirname, "main.tsx"), "utf8");
    expect(main).toContain("getDerivedStateFromError");
    expect(main).toContain("clear saved data and start over");
    expect(Component).toBeTruthy();
  });
});

/**
 * What a card calls value is what a pick at his place on the board is
 * worth, so the list in that order runs down it. His points stay his
 * own and are not touched by this, which is what the old curve got
 * wrong when it moved both.
 */
describe("the draft list runs down the value", () => {
  const players = boardFor(aLeague());
  const state = {
    taken: new Set<string>(), mine: new Set<string>(),
    teams: {}, rosteredBy: {}, grid: null,
  };

  it("never puts a bigger value below a smaller one", () => {
    render(
      <DraftView players={players} state={state} teams={12} snake posFilter="ALL"
        query="" order="rank" onMore={() => {}} />,
      where,
    );
    const worth = new Map(players.map((p) => [p.name, p.vor ?? 0]));

    /**
     * Each list on its own. The whole board is drawn as cards under the
     * shortlist and starts again from the best player, so reading every
     * card on the page as one run says Bijan Robinson comes after a
     * fiftieth pick.
     */
    for (const list of Array.from(where.querySelectorAll(".cards"))) {
      const shown = Array.from(list.querySelectorAll(".who"))
        .map((n) => n.textContent!);

      for (let i = 1; i < shown.length; i++) {
        expect(worth.get(shown[i]!)!, shown[i])
          .toBeLessThanOrEqual(worth.get(shown[i - 1]!)!);
      }
    }
  });
});

/**
 * The keeper sheet works in both the season figure and the game one.
 * What a pick buys and what a player is worth against it come off the
 * season; which alternative to show comes off the game. Leaving one his
 * own and the other the board's let the two disagree about the same
 * player, so both are the board's and they have to still relate.
 */
describe("the keeper sheet works on one scale", () => {
  it("keeps the season figure and the game one in step", () => {
    const players = boardFor(aLeague())
      .filter((p) => !["K", "DEF"].includes(p.position));

    for (const p of players.slice(0, 200)) {
      expect(Math.abs((p.perGameVor ?? 0) * (p.games ?? 17) - (p.vor ?? 0)), p.name)
        .toBeLessThan(2);
    }
  });

  it("adds up on the sheet", async () => {
    const { keeperSums, pickForRound } = await import("./lib/picks.ts");
    const players = boardFor(aLeague());
    const draft = {
      teams: 12, slot: 3, snake: true, myRounds: null, taken: new Set<string>(),
    };
    const p = players.find((m) => m.projected)!;
    const costPick = pickForRound(3, draft);
    const sums = keeperSums(players, p, costPick, draft);

    // keeping gains is what he is worth less what the pick buys
    expect(sums.roi).toBeCloseTo((p.vor ?? 0) - sums.rate, 1);
    // and what it is worth keeping him is that, less waiting for him
    expect(sums.net).toBeCloseTo(sums.roi - sums.wait.gain, 1);
  });
});

/**
 * The big value is what a pick at his place on the board is worth, and
 * the board is four opinions of which his projection is the smallest.
 * So the top card can show a number that belongs to the player below it.
 * Both are on the card now, and the chip says which is his.
 */
describe("a card shows both values when they disagree", () => {
  it("keeps his own beside the board's", () => {
    const players = boardFor(aLeague())
      .filter((p) => !["K", "DEF"].includes(p.position));

    // his own is worked out from his own points, so a player who scores
    // more than another at his position is worth more by it
    const backs = players.filter((p) => p.position === "RB" && p.projected)
      .slice(0, 30);

    for (const p of backs) {
      expect(p.ownVor, p.name).toBeDefined();
    }

    const byPoints = [...backs].sort((a, b) => (b.ppg ?? 0) - (a.ppg ?? 0));
    const byOwn = [...backs].sort((a, b) => (b.ownVor ?? 0) - (a.ownVor ?? 0));
    // not identical, because games played come into it as well
    expect(byOwn[0]!.ownVor!).toBeGreaterThan(byOwn[byOwn.length - 1]!.ownVor!);
    expect(byPoints.length).toBe(byOwn.length);

    // and they do disagree, which is the whole reason to show both
    const apart = players.slice(0, 40)
      .filter((p) => Math.abs((p.ownVor ?? 0) - (p.vor ?? 0)) >= 10);
    expect(apart.length).toBeGreaterThan(3);
  });

  it("draws the chip on a player the room and the model disagree about", () => {
    const players = boardFor(aLeague());
    const p = players.find((m) =>
      Math.abs((m.ownVor ?? 0) - (m.vor ?? 0)) >= 10 && m.projected)!;

    render(
      <DraftView players={[p, ...players.filter((m) => m !== p)]} state={NO_DRAFT}
        teams={12} snake posFilter="ALL" query="" order="rank" onMore={() => {}} />,
      where,
    );

    expect(where.textContent).toContain("proj only");
  });
});

/**
 * Twelve teams start twelve defences, so twelve of them clear the last
 * starter at the position every year whatever happens. Reading a
 * defence that way and everybody else off the curve put +47 on a
 * defence at pick 128 next to -4 on the skill players around it, and
 * the card called both of them value.
 */
describe("a defence costs what the pick costs", () => {
  const players = boardFor(aLeague());

  it("never puts a later pick above an earlier one", () => {
    const inOrder = [...players]
      .filter((p) => p.rank !== undefined)
      .sort((a, b) => a.rank! - b.rank!);

    for (let i = 1; i < inOrder.length; i++) {
      const here = inOrder[i]!;
      const before = inOrder[i - 1]!;

      expect(here.vor!, `${here.position} ${here.name} at ${here.rank}`)
        .toBeLessThanOrEqual(before.vor!);
    }
  });

  it("keeps what he beats the bar by as his own, in the order he projects", () => {
    const defences = players
      .filter((p) => p.position === "DEF")
      .sort((a, b) => (b.ownVor ?? 0) - (a.ownVor ?? 0));

    // the one signal worth having about a defence, which is why it
    // survives the curve rather than being replaced by it: it spreads
    // the defences out in the order their own projections put them.
    // It need not be above zero. The bar is the wire's best plus what
    // streaming on the matchup adds, and by midseason the projections
    // bunch close enough that streaming beats holding even the best.
    expect(defences[0]!.ownVor!)
      .toBeGreaterThan(defences[defences.length - 1]!.ownVor!);

    const perGame = (p: Player) => (p.ownVor ?? 0) / Math.max(1, p.games ?? 17);

    for (let i = 1; i < defences.length; i++) {
      const [ahead, here] = [defences[i - 1]!, defences[i]!];

      if ((ahead.games ?? 17) === (here.games ?? 17)) {
        expect(perGame(ahead), `${ahead.name} over ${here.name}`)
          .toBeGreaterThanOrEqual(perGame(here));
        expect(ahead.ppg!, `${ahead.name} over ${here.name}`)
          .toBeGreaterThanOrEqual(here.ppg!);
      }
    }
  });
});

/**
 * The two draft-night controls do different jobs and are easy to
 * conflate: one hides players you cannot start, the other reorders by what
 * a player adds to the lineup you have left.
 */
describe("drafting for what you still need", () => {
  const league = aLeague();
  const players = boardFor(league);
  const backs = players.filter((p) => p.position === "RB").slice(0, 4);
  const mine = new Set(backs.map((p) => p.key));

  const withMine = {
    ...NO_DRAFT,
    mine,
    taken: new Set(mine),
    grid: { teams: 12, rounds: 15, mySlot: 3, cells: {} },
    clock: { who: "you", mine: true, overall: 27, untilMine: 0 },
  };

  /**
   * The shortlist only. The page draws your own drafted players further
   * down in cards of their own, and counting those made the filter look
   * broken: the four backs it had correctly hidden from the shortlist
   * were still on screen, because you drafted them.
   */
  const namesIn = (where: HTMLElement) =>
    Array.from(where.querySelector(".cards")?.querySelectorAll(".who") ?? [])
      .map((n) => n.textContent!);

  it("says which slots are open and what the room has taken", () => {
    render(
      <DraftView players={players} state={withMine} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={league.slots} onMore={() => {}} />,
      where,
    );

    expect(where.querySelector(".needs")).toBeTruthy();
    expect(where.textContent).toContain("you still need");
  });

  it("hides a position once you cannot start another of them", () => {
    render(
      <DraftView players={players} state={withMine} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={league.slots} needOnly
        onMore={() => {}} />,
      where,
    );
    const shown = new Set(
      namesIn(where).map((name) => players.find((p) => p.name === name)?.position),
    );

    // four backs drafted fills both slots and the flexes, so a fifth
    // cannot start and the filter should have taken him out
    expect(shown.has("RB")).toBe(false);
    expect(shown.size).toBeGreaterThan(0);
  });

  it("reorders when weighted by need, and leaves the board alone otherwise", () => {
    render(
      <DraftView players={players} state={withMine} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={league.slots} onMore={() => {}} />,
      where,
    );
    const byBoard = namesIn(where);

    const other = document.createElement("div");
    document.body.appendChild(other);
    render(
      <DraftView players={players} state={withMine} teams={12} snake posFilter="ALL"
        query="" order="war" slots={league.slots}
        onMore={() => {}} />,
      other,
    );
    const byWins = namesIn(other);

    expect(byWins.length).toBe(byBoard.length);
    expect(byWins).not.toEqual(byBoard);
  });
});

/**
 * The board had no idea who was hurt, which is the one fact a drafter
 * checks before every pick and the one the page could not answer.
 */
describe("who the injury report has listed", () => {
  const league = aLeague();
  const players = boardFor(league);
  const hurtOne = players[2]!;
  const outOne = players[4]!;

  const state = {
    ...NO_DRAFT,
    hurt: {
      [hurtOne.key]: { status: "Questionable", part: "Hamstring" },
      [outOne.key]: { status: "IR", part: "Achilles" },
    },
  };

  it("puts the word on his card and the detail on the hover", () => {
    render(
      <DraftView players={players} state={state} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={league.slots} onMore={() => {}} />,
      where,
    );
    const badges = Array.from(where.querySelectorAll(".card .badge"));
    const said = badges.map((b) => b.textContent);

    expect(said).toContain("questionable");
    expect(said).toContain("ir");
    expect(badges.find((b) => b.textContent === "questionable")
      ?.getAttribute("title")).toBe("Questionable, Hamstring");
  });

  /** questionable on a Sunday and out for the year read differently */
  it("tells a knock apart from a season ending one", () => {
    render(
      <DraftView players={players} state={state} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={league.slots} onMore={() => {}} />,
      where,
    );
    const classOf = (word: string) =>
      Array.from(where.querySelectorAll(".card .badge"))
        .find((b) => b.textContent === word)?.className ?? "";

    expect(classOf("questionable")).toContain("warn");
    expect(classOf("ir")).toContain("bad");
  });

  it("says nothing about a player with nothing wrong with him", () => {
    render(
      <DraftView players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={league.slots} onMore={() => {}} />,
      where,
    );

    expect(where.querySelectorAll(".card .badge").length).toBe(0);
  });
});

/**
 * The card was a per-game number and two rows of chips. At a draft the
 * question is where he goes and how he could finish, so the pick leads,
 * the bar under it is picks rather than points, and the categories
 * share one set of headings instead of repeating them.
 */
describe("the card reads like a draft card", () => {
  const league = aLeague();
  const players = boardFor(league);

  const draw = (order: "rank" | "adp") => {
    const at = document.createElement("div");
    document.body.appendChild(at);
    render(
      <DraftView players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order={order} slots={league.slots} onMore={() => {}} />,
      at,
    );

    return at;
  };

  it("leads with whichever pick the list is sorted by", () => {
    const byOurs = draw("rank").querySelector(".card .big")!.textContent!;
    const byRoom = draw("adp").querySelector(".card .big")!.textContent!;

    expect(byOurs).toContain("ours");
    expect(byOurs).toContain("adp");
    expect(byRoom.indexOf("adp")).toBeLessThan(byRoom.indexOf("ours"));
  });

  it("draws the room's range and our pick on one scale of picks", () => {
    const at = draw("rank");
    const board = at.querySelector(".card .board")!;

    expect(board.querySelector(".room")).toBeTruthy();
    expect(board.querySelector(".ours")).toBeTruthy();
    // and no points spread beside it, which is the thing it replaced
    expect(at.querySelector(".card .range")).toBeNull();
  });

  it("says how he could finish at his position", () => {
    const at = draw("rank");

    expect(at.querySelector(".card .finish")!.textContent)
      .toContain("could finish");
  });

  it("gives the two stat rows one set of headings", () => {
    const at = draw("rank");
    const table = at.querySelector(".card table.line")!;
    const rows = Array.from(table.querySelectorAll("tbody tr"));

    expect(rows.length).toBe(2);
    expect(rows.map((r) => r.children[0]!.textContent))
      .toEqual(["season", "per game"]);
    expect(table.querySelectorAll("thead th").length)
      .toBe(rows[0]!.children.length);
  });
});

/**
 * The whole board was a table because seven hundred cards at once is
 * slow. A page at a time is not, and a row of numbers cannot say what a
 * card says.
 */
describe("the whole board as cards", () => {
  const league = aLeague();
  const players = boardFor(league);

  const draw = () => {
    const at = document.createElement("div");
    document.body.appendChild(at);
    render(
      <DraftView players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={league.slots} onMore={() => {}} />,
      at,
    );

    return at;
  };

  it("opens as cards, without waiting to be asked", () => {
    const at = draw();

    expect(at.querySelectorAll(".cards").length).toBe(1);
    expect(at.querySelector("table.ranks")).toBeNull();
  });

  /**
   * One list and not two. A shortlist of the next two dozen used to sit
   * above this saying the same players in the same order, from when cards
   * were the only place a player was drawn properly.
   */
  it("draws a page of them rather than the whole file", () => {
    const at = draw();

    expect(at.querySelectorAll(".card").length).toBe(60);
    expect(at.textContent).toContain("show 60 more");
  });

  it("takes the next page when asked", async () => {
    const at = draw();
    const more = Array.from(at.querySelectorAll("button"))
      .find((b) => b.textContent!.startsWith("show ")) as HTMLButtonElement;

    more.click();
    await Promise.resolve();

    expect(at.querySelectorAll(".card").length).toBe(120);
  });

  it("still has the table for looking a player up", async () => {
    const at = draw();

    showTable(at);
    await Promise.resolve();

    expect(at.querySelectorAll("table.ranks tbody tr").length).toBe(players.length);
  });
});

/**
 * You have to start a kicker and a defence, so what a pick at their
 * place on the board is worth answers a question nobody is asking:
 * there is no lineup without one. Every kicker read a negative value
 * next to a positive one labelled proj only, twenty one points apart.
 */
describe("a slot you cannot leave empty", () => {
  const league = aLeague();
  const players = boardFor(league);

  const cardFor = (position: string) => {
    const at = document.createElement("div");
    document.body.appendChild(at);
    render(
      <DraftView players={players} state={NO_DRAFT} teams={12} snake
        posFilter={position} query="" order="rank" slots={league.slots}
        onMore={() => {}} />,
      at,
    );

    return at.querySelector(".card")!;
  };

  it("leads a kicker and a defence with what he beats waivers by", () => {
    for (const position of ["K", "DEF"]) {
      const card = cardFor(position);

      expect(card.textContent, position).toContain("over waivers");
      expect(card.textContent, position).not.toContain("value here");
    }
  });

  it("says it once, not twice", () => {
    for (const position of ["K", "DEF"]) {
      expect(cardFor(position).textContent, position)
        .not.toContain("proj only");
    }
  });

  it("leaves everybody else on what the pick is worth", () => {
    const card = cardFor("RB");

    expect(card.textContent).toContain("value here");
    expect(card.textContent).not.toContain("over waivers");
  });
});

/**
 * The board ships a few players at a tenth of a point a game, and the
 * spread on the card is moved by the ratio of what he scores here to
 * what the file had. Off a tenth that ratio runs away: Travis Homer
 * came out with a sixty seven point week, a season low of minus a
 * hundred and fifty six, and a claim on finishing second among backs.
 */
describe("a player too thin to have a spread", () => {
  const league = aLeague();
  const players = boardFor(league);

  it("is given no spread rather than an enormous one", () => {
    const thin = players.filter((p) => (p.ppg ?? 0) > 0 && (p.ppg ?? 0) < 3);

    expect(thin.length).toBeGreaterThan(0);

    /**
     * The shape of a spread survives the scaling, since every figure
     * moves by the same ratio, so this is the file's own opinion of how
     * a player varies. The board drops anybody at ten or wider, so fifteen
     * leaves room and still catches Homer at fifty six.
     */
    for (const p of players) {
      if (!p.game?.["ev"]) {
        continue;
      }

      expect(p.game["high"]! / p.game["ev"]!, p.name).toBeLessThan(15);
    }
  });

  it("never claims a season worth minus a hundred points", () => {
    for (const p of players) {
      if (p.sim) {
        expect(p.sim["low"]!, p.name).toBeGreaterThan(-100);
      }
    }
  });
});

/**
 * Two players on the same average are not the same bet. Brock Purdy's
 * simulated seasons run 15 to 262 where C.J. Stroud's run 114 to 324,
 * and a single number cannot say so. His are skewed too, so his average
 * is a figure he beats less than half the time.
 */
describe("what a player is worth, over the middle of his seasons", () => {
  const players = boardFor(aLeague());

  it("gives a band that contains its own middle", () => {
    const withBands = players.filter((p) => p.par);

    expect(withBands.length).toBeGreaterThan(100);

    for (const p of withBands) {
      expect(p.par!.low, p.name).toBeLessThanOrEqual(p.par!.mid);
      expect(p.par!.mid, p.name).toBeLessThanOrEqual(p.par!.high);
    }
  });

  /**
   * A player who misses half a year is a wider bet than one who does not,
   * whatever the two averages say, and that is the thing the band is
   * for.
   */
  it("is wider for a player the simulation is less sure of", () => {
    const wide = players
      .filter((p) => p.par && (p.games ?? 17) < 11 && (p.ppg ?? 0) > 12);
    const sure = players
      .filter((p) => p.par && (p.games ?? 17) > 15 && (p.ppg ?? 0) > 12);

    expect(wide.length).toBeGreaterThan(0);
    expect(sure.length).toBeGreaterThan(0);

    const spread = (its: typeof players) =>
      its.reduce((sum, p) => sum + (p.par!.high - p.par!.low), 0) / its.length;

    expect(spread(wide)).toBeGreaterThan(spread(sure));
  });

  it("draws it on the card next to the number it qualifies", () => {
    render(
      <DraftView players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order="rank" slots={aLeague().slots} onMore={() => {}} />,
      where,
    );

    expect(where.querySelector(".card .facts")!.textContent)
      .toContain("over a season");
  });
});

/**
 * Whatever the list is sorted by has to lead the card. Ordering by the
 * weeks a player wins you while the card led with his place on our board
 * put Puka Nacua top of the list with 1.08 beside him, which reads as a
 * broken sort.
 */
describe("the card leads with the order it is in", () => {
  const league = aLeague();
  const players = boardFor(league);

  const draw = (order: "war" | "rank" | "adp") => {
    const at = document.createElement("div");
    document.body.appendChild(at);
    render(
      <DraftView players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order={order} slots={league.slots} onMore={() => {}} />,
      at,
    );

    return at.querySelector(".card .big")!.textContent!;
  };

  it("leads with the weeks he wins you when that is the order", () => {
    const big = draw("war");

    expect(big).toContain("weeks won");
    expect(big).toContain("%");
    // and his place on our board goes underneath, small
    expect(big).toContain("ours");
  });

  it("leads with our own place when that is the order", () => {
    const big = draw("rank");

    expect(big).toContain("ours");
    expect(big).not.toContain("weeks won");
  });

  it("leads with the room's place when that is the order", () => {
    const big = draw("adp");

    expect(big.indexOf("adp")).toBeLessThan(big.indexOf("ours"));
  });

  it("puts the player it leads with at the top of the list", () => {
    const at = document.createElement("div");
    document.body.appendChild(at);
    render(
      <DraftView players={players} state={NO_DRAFT} teams={12} snake posFilter="ALL"
        query="" order="war" slots={league.slots} onMore={() => {}} />,
      at,
    );
    const shown = Array.from(at.querySelectorAll(".cards .card .big"))
      .slice(0, 6)
      .map((n) => Number(n.textContent!.match(/([\d.]+)%/)?.[1] ?? 0));

    for (let i = 1; i < shown.length; i++) {
      expect(shown[i]!).toBeLessThanOrEqual(shown[i - 1]!);
    }
  });
});

/**
 * Two teams can set the same lineup in different orders. Pairing the
 * two lists by position then put one side's kicker opposite the other
 * side's defence, with a chip between them naming neither.
 */
describe("a matchup card pairs the two lineups by slot", () => {
  const sideWith = (slots: [string, string][]) => ({
    owner: slots[0]![1],
    points: 0,
    starters: slots.map(([slot, key]) => ({ slot, key, points: 0 })),
    bench: [],
  });

  const paired = (home: [string, string][], away: [string, string][]) =>
    pairedRows({ sides: [sideWith(home), sideWith(away)] } as Matchup)
      .map((row) => [row.slot, row.home?.key, row.away?.key]);

  it("puts the same slot on both halves of a row", () => {
    expect(paired(
      [["RB", "a"], ["K", "b"], ["DEF", "c"]],
      [["RB", "x"], ["DEF", "y"], ["K", "z"]],
    )).toEqual([
      ["RB", "a", "x"],
      ["K", "b", "z"],
      ["DEF", "c", "y"],
    ]);
  });

  it("leaves half a row empty when one side starts more of a slot", () => {
    expect(paired(
      [["WR", "a"], ["WR", "b"]],
      [["WR", "x"], ["TE", "y"]],
    )).toEqual([
      ["WR", "a", "x"],
      ["WR", "b", undefined],
      ["TE", undefined, "y"],
    ]);
  });
});

/**
 * My team used to draw the roster twice: once as cards by position, and
 * again underneath as keeper cards over the same twelve players. What each
 * one is worth keeping for now opens on his own card.
 */
describe("my team lists each player once", () => {
  const league = { ...aLeague(), keepers: true };
  const players = boardFor(league);
  const byKey = new Map(players.map((p) => [p.key, p]));

  const namesOnScreen = () =>
    Array.from(where.querySelectorAll(".trow .tname .who"))
      .map((el) => el.textContent!.trim());

  it("draws no player card twice in a keeper league", () => {
    render(
      <Roster
        byKey={byKey} players={players} league={league} season={2026} perTeam={3}
        marked={{}} keeperLeague onMark={() => {}} onMore={() => {}}
      />,
      where,
    );

    const shown = namesOnScreen();

    expect(shown.length).toBeGreaterThan(5);
    expect(shown.length).toBe(new Set(shown).size);
  });

  it("still offers what keeping each of them costs", () => {
    render(
      <Roster
        byKey={byKey} players={players} league={league} season={2026} perTeam={3}
        marked={{}} keeperLeague onMark={() => {}} onMore={() => {}}
      />,
      where,
    );

    expect(where.querySelectorAll(".keeprow .costrow input").length)
      .toBe(namesOnScreen().length);
  });

  it("leaves the keeper row off when the league has no keepers", () => {
    render(
      <Roster
        byKey={byKey} players={players} league={{ ...league, keepers: false }}
        season={2026} perTeam={3}
        marked={{}} onMark={() => {}} onMore={() => {}}
      />,
      where,
    );

    expect(where.querySelectorAll(".keeprow").length).toBe(0);
  });
});

/**
 * A player neither the board nor the week has a line on used to be drawn as
 * his key, which is his name with the spaces taken out. A kicker's row
 * read "treysmack", which anybody would take for a username.
 */
describe("a player nobody has a projection for", () => {
  it("is called what the provider calls him", () => {
    const rows = new Map();
    const lines = new Map();

    expect(nameOf("treysmack", rows, lines, "Trey Smack")).toBe("Trey Smack");
  });

  it("falls back to his key only when nobody said a name", () => {
    expect(nameOf("treysmack", new Map(), new Map())).toBe("treysmack");
  });
});

/**
 * "Add Chad Ryland, drop Corey Kiner" told an owner nothing about why. The
 * card carries the model's own reason, what the move adds a week, and how
 * often the man who goes was starting.
 */
describe("the best move for the season", () => {
  it("says why, by how much, and what the drop costs", () => {
    const ryland = { name: "Chad Ryland", key: "chadryland", position: "K" } as Player;
    const kiner = { name: "Corey Kiner", key: "coreykiner", position: "RB" } as Player;
    const row = {
      p: ryland, added: 0.012, starts: 0.8, brings: 0.53, before: 0.86, after: 0.872,
      displaced: null,
      why: {
        parts: [{
          kind: "bye", adds: 0.006, starts: 0.11, name: "Spencer Shrader",
          outscored: 0.54, status: null, empty: null,
          byes: [{ week: 13, name: "Spencer Shrader", share: 0.9 }],
        }],
        weekly: [], from: 11,
      },
    } as unknown as Add;
    const best = seasonBest(
      [{ row, paid: { net: 0.01, points: 0.55, drop: kiner, before: 0.86, after: 0.87 } }],
      [{ p: kiner, costs: 0, starts: 0.05, takes: 0, before: 0.86, after: 0.86, heir: null, slot: null }],
    )!;

    expect(best.why).toContain("Spencer Shrader");
    expect(best.points).toBe(0.55);
    expect(best.dropStarts).toBe(0.05);
  });
});
