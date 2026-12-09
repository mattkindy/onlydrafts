/**
 * Who to add, who that costs you, and what the pair is worth.
 *
 * Adds are everybody no team in the league has, priced by what putting him
 * on your roster does to how often you win a week. Drops are your own players,
 * priced by what taking one off costs. For the handful of adds worth
 * thinking about, the page also says who would go: nobody if there is a
 * spot open, otherwise the cheapest player to drop with the newcomer there.
 *
 * The same rows read two ways. Rest of season draws a year of weeks against
 * a typical opponent; this week uses the week's own projections, the lineup
 * you would set, and the team you play. A bench player costs nothing this week
 * and something over a season, and only the pair of them says so.
 */

import type { ComponentChildren } from "preact";
import { useMemo, useState } from "preact/hooks";

import { keep, normalizeName, stored } from "../lib/store.ts";
import { searchMatches } from "../lib/teamNames.ts";
import type { Player } from "../lib/scoring.ts";
import { claimWords, reasonWords } from "../lib/sleeperWords.ts";
import type { League, Matchup } from "../lib/providers.ts";
import { linesFor, myGameIn, type Lines } from "../lib/matchups.ts";
import {
  catchShiftOf, hurtWord, type Slate, type SlateRow,
} from "../lib/slate.ts";
import { WeatherMark } from "./WeatherMark.tsx";
import type { Listed } from "../lib/availability.ts";
import {
  RARELY_STARTS, WORTH_ADDING, worthMaking, type Add, type Drop, type Net,
} from "../lib/waivers.ts";
import type { Schedule } from "../lib/waiversSeason.ts";
import { workWords } from "../lib/usage.ts";
import { groupsFor, type WaiverGroups } from "../lib/waiverGroups.ts";
import { whyWords } from "../lib/waiverWhy.ts";
import {
  weekPricesFor, type WeekAdd, type WeekDrop, type WeekPrices,
} from "../lib/waiversWeek.ts";
import { nameOf, WORTH_A_MOVE } from "./Advice.tsx";
import { injuryBadge, matchesFilter } from "./Draft.tsx";
import { Reading } from "./Reading.tsx";
import { PRICED, useWaiverPrices } from "./waiverPrices.ts";
import { useScoreboard, type WeekPoll } from "./scoreboard.ts";
import { WeekRanks } from "./WeekRanks.tsx";
import { GoLink } from "./GoLink.tsx";
import { playersLink, PROVIDER_NAME } from "../lib/deepLinks.ts";

/** which of the three questions the reader is asking */
type Span = "week" | "season" | "ranks";

/** what each of them is called, and the line under the controls */
const SPANS: [Span, string][] = [
  ["week", "this week"],
  ["season", "rest of season"],
  ["ranks", "rankings"],
];

interface Props {
  players: Player[];
  league: League;
  posFilter: string;
  /** where the page keeps the filter, when it wants the buttons drawn here */
  onPosFilter?: (where: string) => void;
  /** the week's projections, by the key a lineup uses for a player */
  rows: Map<string, SlateRow>;
  /** this week's games in your league, for the one you are in */
  games: Matchup[];
  /** who each side plays each week, which the drawn weeks need */
  schedule: Schedule | null;
  season: number | null;
  week: number | null;
  /** the week as it was built, which the rankings table lists off */
  slate: Slate | null;
  /** what the board paid a catch, so its week lines move to this league's */
  boardPerCatch?: number | undefined;
  /** the page's scoreboard poll, which the league's points are read on too */
  scoreboard?: WeekPoll | null;
  /** the players on your team, so the rankings can mark them */
  roster: Set<string> | null;
  /** who the injury report has listed, for the rankings table's badges */
  listed: Map<string, Listed>;
  /** why the games could not be read, when they could not */
  gamesStatus?: string;
  onMore: (p: Player) => void;
}

function signed(share: number, places = 0): string {
  const text = (100 * share).toFixed(places);

  return share > 0 ? `+${text}` : text;
}

function pct(share: number): string {
  return `${(100 * share).toFixed(0)}%`;
}

/** points a week, which unlike a win chance is not a percentage */
function points(n: number): string {
  const text = n.toFixed(1);

  return n > 0 ? `+${text}` : text;
}

/** what the drop column says when there is a roster spot going spare */
const OPEN_SPOT = "nobody, spot open";

/** a lineup slot by the name a reader would use for it */
const slotName = (slot: string) => slot === "FLEX" ? "FLEX" : slot;

/**
 * How often you win a week either side of the move, and the gap between
 * them. The gap on its own does not say whether you are winning to start
 * with, and the pair on its own leaves the reader subtracting, so they
 * are one reading rather than two columns.
 */
function Swing(
  { before, after, by }: { before: number; after: number; by: number },
) {
  return (
    <span class="swing">
      {pct(before)} → {pct(after)}{" "}
      <b class={by > 0 ? "up" : ""}>{signed(by)}</b>
    </span>
  );
}

/** the four figures a row shows, whichever question is being asked */
interface Figures {
  /** points the move is worth, a week over the season or in this one */
  points: number;
  /** the slot that changes hands, and who it changes hands with */
  slot: string;
  /** how often he outscores the player he replaces, when there is one */
  outscores?: number | null;
  before: number;
  after: number;
  delta: number;
}

/**
 * Who takes the slot a drop hands over, across the drawn season.
 *
 * This column used to be headed "when he starts", with another player's
 * name under it, and two players in one phrase with no "he" attached to
 * either is a sentence nobody can read. Both the heading and the value
 * now name whoever inherits the slot.
 */
function seasonSlot(row: Drop): string {
  if (row.starts < RARELY_STARTS) {
    return "nobody, he rarely starts";
  }

  const slot = row.slot ? slotName(row.slot) : "the lineup";

  return `${row.heir?.name ?? "a free agent"} at ${slot}`;
}

const seasonDrop = (row: Drop): Figures => ({
  points: -row.takes,
  slot: seasonSlot(row),
  before: row.before,
  after: row.after,
  delta: -row.costs,
});

const weekDrop = (
  his: WeekDrop, nameFor: (key: string) => string,
): Figures => ({
  points: -his.takes,
  slot: his.slot
    ? `${his.heir ? nameFor(his.heir) : "nobody"} at ${slotName(his.slot)}`
    : "he is not starting",
  before: his.before,
  after: his.after,
  delta: -his.costs,
});

const seasonAdd = (row: Add): Figures => ({
  points: row.brings,
  slot: row.displaced?.name ?? "an open starting spot",
  before: row.before,
  after: row.after,
  delta: row.added,
});

const weekAdd = (his: WeekAdd, nameFor: (key: string) => string): Figures => ({
  points: his.brings,
  slot: his.displaced
    ? `${nameFor(his.displaced)} at ${slotName(his.slot ?? "")}`
    : his.slot ? "an open starting spot" : "would not start",
  outscores: his.outscores,
  before: his.before,
  after: his.after,
  delta: his.added,
});

/** how often he is in the lineup over a season, and where he is this week */
function Starting(
  { starts, at }: { starts: number; at: { slot: string | null } | null },
) {
  return (
    <span class="starting">
      {pct(starts)}
      {at && <i>{at.slot ? "in at " + slotName(at.slot) : "benched"}</i>}
    </span>
  );
}

/** the figures, or a word saying why there are none to show */
function Figured(
  { figures, absent, slotLabel }: {
    figures: Figures | null;
    absent: string;
    /** what the slot column is called, since the two tables differ */
    slotLabel: string;
  },
) {
  if (!figures) {
    return (
      <>
        <td data-label="win %">{absent}</td>
        <td></td>
        <td></td>
      </>
    );
  }

  return (
    <>
      <td data-label="win %">
        <Swing
          before={figures.before} after={figures.after} by={figures.delta}
        />
      </td>
      <td data-label="pts">{points(figures.points)}</td>
      <td data-label={slotLabel}>
        {figures.slot}
        {figures.outscores != null && (
          <i class="outscores"> outscores him {pct(figures.outscores)}</i>
        )}
      </td>
    </>
  );
}

/** what the add costs you, as the second half of the card's headline */
function addCost(paid: { drop: string } | null): string {
  if (!paid) {
    return "";
  }

  return paid.drop === OPEN_SPOT ? ", no drop needed" : ", drop " + paid.drop;
}

/** who a spot for an add costs, and how often you win either side of the pair */
interface Paid {
  drop: string;
  net: number;
  before: number;
  after: number;
}

function AddRow(
  { row, at, figures, absent, paid, span, sky, hurt, thisWeek, onMore }: {
    row: Add;
    /** where he is in this week's lineup, when the week is loaded */
    at: { slot: string | null } | null;
    figures: Figures | null;
    absent: string;
    /** who a spot for him costs and what the pair is worth, when priced */
    paid: Paid | null;
    span: Span;
    /** his row on this week's slate, which is where the forecast is */
    sky?: SlateRow;
    /** what the injury report says of him, so a man on a list says so */
    hurt?: { status: string; part?: string } | undefined;
    /** the week being played, so a bye still to come can be named */
    thisWeek?: number | null | undefined;
    onMore: () => void;
  },
) {
  const byeAhead = row.p.bye != null && thisWeek != null && row.p.bye >= thisWeek
    ? row.p.bye
    : null;

  const badge = injuryBadge(hurt);

  return (
    <tr onClick={onMore} class={paid ? "paired" : ""}>
      {/* the move as you would say it, which a phone leads the card with
          and a wide screen has in its own columns already */}
      <td data-label="move" class="move">
        Add {row.p.name} ({row.p.position}){addCost(paid)}
      </td>
      {/* a phone's big number is the whole move, drop included, where a
          wide screen shows the add and the pair in columns of their own */}
      <td data-label="move win %" class="net">
        {paid && <Swing before={paid.before} after={paid.after} by={paid.net} />}
      </td>
      <td data-label="player">
        <span class="who link">{row.p.name}</span>
        {badge && (
          <span class={"badge " + badge.badgeHow} title={badge.badgeTitle}>
            {badge.badge}
          </span>
        )}
        {sky && <WeatherMark row={sky} />}
        {/* his work beside his points, which is how a role reads apart
            from a fluke */}
        {workWords(row.p) && <i class="work">{workWords(row.p)}</i>}
        {/* the week he cannot help you, which matters more than any reason */}
        {byeAhead !== null && <i class="work">bye week {byeAhead}</i>}
      </td>
      <td data-label="pos">{row.p.position}</td>
      {/* a season of him says nothing about one week, and the week's own
          figures are already the three cells after it */}
      {span === "season" && (
        <>
          <td data-label="ppg">{(row.p.ppg ?? 0).toFixed(1)}</td>
          <td data-label="starts"><Starting starts={row.starts} at={at} /></td>
        </>
      )}
      <Figured figures={figures} absent={absent} slotLabel="instead of" />
      <td data-label="drop">
        {paid ? <>{paid.drop} <b>{signed(paid.net)}</b></> : ""}
      </td>
      {span === "season" && (
        <td data-label="why" class="reason">{whyWords(row.why)}</td>
      )}
    </tr>
  );
}

function DropRow(
  { row, at, figures, absent, slotLabel, span, onMore }: {
    row: Drop;
    at: { slot: string | null } | null;
    figures: Figures | null;
    absent: string;
    slotLabel: string;
    span: Span;
    onMore: () => void;
  },
) {
  return (
    <tr onClick={onMore}>
      <td data-label="move" class="move">
        Drop {row.p.name} ({row.p.position})
      </td>
      <td data-label="player"><span class="who link">{row.p.name}</span></td>
      <td data-label="pos">{row.p.position}</td>
      {span === "season" && (
        <>
          <td data-label="ppg">{(row.p.ppg ?? 0).toFixed(1)}</td>
          <td data-label="starts"><Starting starts={row.starts} at={at} /></td>
        </>
      )}
      <Figured figures={figures} absent={absent} slotLabel={slotLabel} />
    </tr>
  );
}

/**
 * Why this week has nothing to say yet, in the words a reader needs,
 * and whether it is something still arriving or something that will not.
 */
function missingWeek(
  week: number | null, rows: Map<string, SlateRow>,
  states: unknown, ours: unknown, gamesStatus = "",
): { says: string; reading: boolean } | null {
  if (week === null) {
    return {
      says: "No week has been built yet, so only rest of season figures are shown.",
      reading: false,
    };
  }

  if (!rows.size) {
    return { says: "loading this week's projections...", reading: true };
  }

  if (!states) {
    return { says: "loading the scoreboard...", reading: true };
  }

  // a league whose games could not be read looks the same as one with no
  // game for you this week, and the reader can only fix the first
  if (!ours && gamesStatus) {
    return { says: gamesStatus, reading: false };
  }

  if (!ours) {
    return {
      says: "You have no game this week, so there is nothing to compare " +
        "moves against.",
      reading: false,
    };
  }

  return null;
}

/**
 * Why a name typed into the search is not on the wire, since "no matches"
 * reads as the page not knowing him when he is on somebody's team.
 */
export function notOnTheWire(
  query: string, league: League, players: Player[], posFilter: string,
): string {
  const named = (name: string) => searchMatches({ name }, query);
  const held = league.allRosters
    .flatMap((r) => r.keys.map((m) => ({ m, owner: r.owner })))
    .filter(({ m }) => named(m.name));
  const mine = new Set(league.myRoster.map((m) => m.key));

  if (held.length > 0) {
    return held
      .slice(0, 3)
      .map(({ m, owner }) => mine.has(m.key)
        ? `${m.name} is on your roster.`
        : `${m.name} is on ${owner}'s roster.`)
      .join(" ");
  }

  const known = players.find((p) => searchMatches(p, query));

  if (known && !matchesFilter(known, posFilter)) {
    return `${known.name} is a ${known.position}; switch the filter to see him.`;
  }

  return known
    ? `${known.name} is not on the wire.`
    : `Nobody called "${query}" is on the board.`;
}

/** the move the page leads with: who to add, who goes, and the win % either side */
export interface BestMove {
  add: string;
  /** nobody when there is a spot open for him */
  drop: string | null;
  before: number;
  after: number;
  /**
   * Why, in the model's own terms: who he starts over, whose bye he
   * covers, whose missed games he fills. A reader could not tell a kicker
   * a third of a point better from one who covers a bye, and the card is
   * the one place everybody reads.
   */
  why?: string;
  /** what the move adds to your lineup a week, in points */
  points?: number;
  /** how often the player who goes was in your lineup */
  dropStarts?: number;
  /** a word on how sure the model can be, where it cannot be very */
  lean?: string;
}

/**
 * What the model's misses are for a position whose players it can barely
 * tell apart, measured: a kicker's rest of season misses by about a point
 * and a half a game either way (`kickerSeasonEval.ts --rest`).
 */
const LEANS: Record<string, string> = {
  K: "Kicker projections miss by about a point and a half per game either way, " +
    "so this is a lean, not a lock.",
};

/** the best add with a drop worked out over the season, if one clears the bar */
export function seasonBest(
  worth: { row: Add; paid: Net }[], drops: Drop[] = [],
): BestMove | null {
  const top = worth[0];

  if (!top) {
    return null;
  }

  const gone = drops.find((d) => d.p.key === top.paid.drop?.key);
  const why = whyWords(top.row.why);

  return {
    add: top.row.p.name,
    drop: top.paid.drop?.name ?? null,
    before: top.paid.before,
    after: top.paid.after,
    points: top.paid.points,
    ...(why ? { why } : {}),
    ...(LEANS[top.row.p.position] ? { lean: LEANS[top.row.p.position]! } : {}),
    ...(gone ? { dropStarts: gone.starts } : {}),
  };
}

/** and the same for this week's game, off the week's own price for each pair */
export function weekBest(
  priced: { row: Add }[], week: WeekPrices | null, nameFor: (key: string) => string,
): BestMove | null {
  const top = priced
    .map(({ row }) => ({ row, net: week?.nets.get(row.p.key) }))
    .filter((one) => one.net && one.net.net >= WORTH_ADDING)
    .sort((a, b) => b.net!.net - a.net!.net)[0];

  if (!top) {
    return null;
  }

  return {
    add: top.row.p.name,
    drop: top.net!.drop ? nameFor(top.net!.drop) : null,
    before: top.net!.before,
    after: top.net!.after,
  };
}

/** the positions a reader filters by, the way the draft board lists them */
const POSITIONS = ["ALL", "QB", "RB", "WR", "TE", "FLEX", "K", "DEF"];

/** how far down the sleeper list one screen goes */
const SLEEPERS_SHOWN = 8;

/**
 * The free agents the draft board underpriced, biggest claim first.
 *
 * The rest of this page prices a move by what it does to how often you
 * win, which says nothing about whether a player is about to be worth
 * more than he cost. This asks that instead: who is taking a starter's
 * work on a late round price.
 */
/** the last week a free agent is measured against where he was drafted */
const SLEEPERS_UNTIL = 5;

function Sleepers(
  { rows, onMore }: { rows: Add[]; onMore: (p: Player) => void },
) {
  const ranked = rows
    .filter((row) => (row.p.sleeper?.score ?? 0) > 0)
    .sort((a, b) => b.p.sleeper!.score - a.p.sleeper!.score)
    .slice(0, SLEEPERS_SHOWN);

  if (ranked.length === 0) {
    return null;
  }

  return (
    <>
      <h2>sleepers</h2>
      <table class="line pairs sleepers">
        <thead>
          <tr>
            <th>player</th>
            <th>pos</th>
            <th>vs draft spot</th>
            <th>why</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((row) => {
            const said = row.p.sleeper!;

            return (
              <tr key={row.p.key} onClick={() => onMore(row.p)}>
                <td data-label="player">
                  <span class="who link">{row.p.name}</span>
                </td>
                <td data-label="pos">{row.p.position}</td>
                <td data-label="vs draft spot">{claimWords(said)}</td>
                <td data-label="why">{reasonWords(said)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** what each group is called on the page, and the line under it */
const GROUPS: [keyof WaiverGroups, string, string][] = [
  ["claim", "worth a claim", "the best season adds who play this week"],
  ["stash", "stash", "season value, but no game this week"],
  ["stream", "stream this week",
    "a free agent to start this week over your own QB, TE, DEF or K"],
  ["rising", "rising roles", "snap share up sharply in his last games"],
  ["fluke", "fluke watch", "big points on a part-time role"],
];

/**
 * The page's controls and what they choose. On a phone the controls lead
 * the page; on a wide screen they sit beside the results and stay in view
 * as the results scroll, the way a filter does in any list.
 */
function Page({ controls, children }: { controls: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="wcols rhythm">
      <div class="wside rhythm">{controls}</div>
      <div class="wmain rhythm">{children}</div>
    </div>
  );
}

/**
 * The wire sorted into the questions a manager asks of it, above the
 * table that prices every add. A group with nobody in it is left out.
 */
function Groups(
  { groups, onMore }: { groups: WaiverGroups; onMore: (p: Player) => void },
) {
  const shown = GROUPS.filter(([which]) => groups[which].length > 0);

  if (shown.length === 0) {
    return null;
  }

  return (
    <div class="groups">
      {shown.map(([which, title, under]) => (
        <section class="group" key={which}>
          <h3>{title}</h3>
          <p class="hint">{under}</p>
          <ul>
            {groups[which].map(({ p, why }) => (
              <li key={p.key} onClick={() => onMore(p)}>
                <span class="who link">{p.name}</span>{" "}
                <span class="pos">{p.position}</span>
                <i>{why}</i>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function Waivers(props: Props) {
  const { players, league, posFilter, rows, games } = props;
  const [query, setQuery] = useState("");
  /** the drop list is reference, opened when you are deciding who goes */
  const [showDrops, setShowDrops] = useState(false);
  // the page opens on whichever span you last read it in, except that
  // before any week has been built there is nothing for the week to say,
  // so it opens on the season instead of on a table of blanks
  const [span, setSpanState] = useState<Span>(() => {
    const last = stored<Span>("span", "week");

    return props.week === null && last !== "ranks" ? "season" : last;
  });
  const setSpan = (which: Span) => {
    setSpanState(which);
    keep("span", which);
  };
  const { states, trouble } = useScoreboard(
    props.season ?? undefined, props.week ?? undefined, props.scoreboard);

  const { drops, listed, priced, wire, working } = useWaiverPrices(
    players, league, props.schedule, posFilter, props.listed, props.week);

  const groups = useMemo(
    () => groupsFor(
      wire, props.week, rows, props.listed, league.pays ?? {},
      league.myRoster.flatMap((m) => {
        const p = players.find((q) => q.key === m.key);

        return p ? [p] : [];
      }),
    ),
    [wire, props.week, rows, props.listed, league.pays, league.myRoster, players],
  );

  const shift = catchShiftOf(league.pays, props.boardPerCatch);
  const lines: Lines = useMemo(
    () => linesFor(players, props.week, shift), [players, props.week, shift]);
  const ours = useMemo(
    () => myGameIn(games, league.team, league.userId), [games, league]);
  const nameFor = (key: string) => nameOf(key, rows, lines);

  /**
   * This week's own answer, for the whole roster and for the adds that have
   * a drop worked out. The players further down the list are priced over the
   * season only, since the week has to name the slot each one would take.
   */
  const week: WeekPrices | null = useMemo(() => {
    if (!ours || !states || !rows.size) {
      return null;
    }

    return weekPricesFor(
      {
        side: ours.side,
        against: ours.against,
        slots: league.slots ?? null,
        rows,
        states,
        lines,
      },
      priced.map(({ row, paid }) => ({ p: row.p, drop: paid.drop })),
    );
  }, [ours, states, rows, lines, league, priced]);

  /**
   * Only the top of the list has a drop worked out, and paying for a player
   * can only take value off him, so anybody adding less than the bar
   * cannot clear it once he is paid for either.
   */
  const worth = priced.filter(({ paid }) => worthMaking(paid));
  const rest = listed.slice(PRICED).filter((row) => row.added >= WORTH_ADDING);
  const wanted = normalizeName(query.trim());
  const matching = (row: { p: Player }) => searchMatches(row.p, query);
  const paidFor = new Map(priced.map(({ row, paid }) => [row.p.key, paid]));

  /**
   * The adds worth showing, in the order the span asks for. This week
   * leads with what a move does to your win probability and drops
   * everybody under a point, since a list led by five tight ends
   * worth zero is a list nobody reads.
   */
  const adds = useMemo(() => {
    // a name typed in is somebody the reader wants to see, so a search
    // looks through the whole wire, not only the rows over the bar: a
    // back on bye adds nothing this week and was unfindable
    const every = (wanted
      ? wire.filter(matching)
      : [...worth.map(({ row }) => row), ...rest])
      .map((row) => ({ row, paid: paidFor.get(row.p.key) ?? null }));

    if (span === "season") {
      return every;
    }

    return every
      .map((one) => ({
        ...one, by: week?.adds.get(one.row.p.key)?.added ?? 0,
      }))
      .filter((one) => wanted || one.by >= WORTH_ADDING)
      .sort((a, b) => b.by - a.by);
  }, [wire, worth, rest, wanted, span, week]);

  /**
   * How many of the listed players the span on screen leaves out. This
   * week only prices the top of the list, so the rest are left out too.
   */
  const shownThisWeek = [...worth.map(({ row }) => row), ...rest]
    .filter((row) => (week?.adds.get(row.p.key)?.added ?? 0) >= WORTH_ADDING)
    .length;
  const hidden = wanted ? 0 : span === "week"
    ? listed.length - shownThisWeek
    : listed.length - worth.length - rest.length;
  const best = span === "week"
    ? weekBest(priced, week, nameFor)
    : seasonBest(worth, drops);

  const yours = drops.filter(matching);
  const missing = missingWeek(
    props.week, rows, states, ours, props.gamesStatus);
  const dropSlot = "who takes his slot";

  /**
   * A row with no week figures says which of the two reasons it is: the
   * week itself has not loaded, or it has and nobody has a line on him.
   */
  const absent = week ? "no projection" : "no week yet";

  /** what an add's row shows, in whichever span is on screen */
  const addSeen = (row: Add, paid: Net | null) => {
    const his = week?.adds.get(row.p.key) ?? null;
    const net = week?.nets.get(row.p.key);

    if (span === "season") {
      return {
        at: his,
        absent,
        figures: seasonAdd(row),
        paid: paid
          ? { ...paid, drop: paid.drop?.name ?? OPEN_SPOT }
          : null,
      };
    }

    return {
      at: his,
      absent: row.p.bye != null && row.p.bye === props.week ? "on bye" : absent,
      figures: his ? weekAdd(his, nameFor) : null,
      paid: net
        ? { ...net, drop: net.drop ? nameFor(net.drop) : OPEN_SPOT }
        : null,
    };
  };

  const dropSeen = (row: Drop) => {
    const his = week?.drops.get(row.p.key) ?? null;

    if (span === "season") {
      return { at: his, absent, figures: seasonDrop(row) };
    }

    return { at: his, absent, figures: his ? weekDrop(his, nameFor) : null };
  };

  /**
   * The controls stay put whatever the page is doing underneath, so the
   * span you picked does not vanish while the season is being priced.
   */
  const controls = (
    <div class="controls">
      <span class="seg" role="tablist">
        {SPANS.map(([which, said]) => (
          <button
            key={which}
            role="tab"
            aria-selected={span === which}
            class={span === which ? "on" : ""}
            onClick={() => setSpan(which)}
          >
            {said}
          </button>
        ))}
      </span>

      {span !== "ranks" && props.onPosFilter && (
        <span class="chips">
          {POSITIONS.map((where) => (
            <button
              key={where}
              class={where === posFilter ? "on" : ""}
              onClick={() => props.onPosFilter!(where)}
            >
              {where.toLowerCase()}
            </button>
          ))}
        </span>
      )}

      {span !== "ranks" && (
        <>
          <input
            class="find"
            type="search"
            placeholder="find a name"
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <span class="says">
            {span === "season"
              ? "the rest of the season, simulated against an average opponent"
              : week
                ? "your best lineup against " + week.opponent +
                  ", and your win % with and without each move"
                : "this week's game, once the week has loaded"}
          </span>
        </>
      )}
    </div>
  );

  if (span === "ranks") {
    return (
      <Page controls={controls}>
        <WeekRanks
          slate={props.slate}
          rows={rows}
          roster={props.roster}
          listed={props.listed}
        />
      </Page>
    );
  }

  if (working) {
    return (
      <Page controls={controls}>
        <Reading>working out what each free agent adds to your team</Reading>
      </Page>
    );
  }

  if (!drops.length) {
    return (
      <Page controls={controls}>
        <div class="empty">
          <b>Your roster is empty.</b> Once your league gives you a team,
          this page shows what each free agent would add.
        </div>
      </Page>
    );
  }

  return (
    <Page controls={controls}>

      {span === "week" && missing && (missing.reading
        ? <Reading>{missing.says}</Reading>
        : <p class="hint">{missing.says}</p>)}
      {span === "week" && trouble && <p class="hint">{trouble}</p>}

      {/* the answer first: the one move the rest of the page argues for.
          It used to be a grey line under the drop table, the last thing on
          a page five phone screens long. */}
      {!wanted && (best && best.after - best.before >= WORTH_A_MOVE
        ? (
          <section class="bestmove">
            <span class="over">
              best move {span === "week" ? "this week" : "for the season"}
            </span>
            <span class="what">
              add <b>{best.add}</b>
              {best.drop ? <>, drop <b>{best.drop}</b></> : " to your open spot"}
            </span>
            <span class="swing">
              win % {pct(best.before)} <span aria-hidden="true">→</span>{" "}
              <b class={best.after > best.before ? "up" : ""}>{pct(best.after)}</b>
              {best.points !== undefined && (
                <> &middot; {points(best.points)} points per week</>
              )}
            </span>
            {best.why && <span class="reason">{best.why}</span>}
            {best.lean && <span class="reason">{best.lean}</span>}
            {best.drop && best.dropStarts !== undefined && (
              <span class="reason">
                {best.dropStarts < RARELY_STARTS
                  ? `${best.drop} is in your lineup ${pct(best.dropStarts)} of weeks, so he costs little.`
                  : `${best.drop} is in your lineup ${pct(best.dropStarts)} of weeks.`}
              </span>
            )}
            <GoLink href={playersLink(league)}>
              make the move in {PROVIDER_NAME[league.provider]}
            </GoLink>
          </section>
        )
        : null)}

      {!wanted && <Groups groups={groups} onMore={props.onMore} />}

      <h2>every free agent</h2>
      <p class="hint">
        The whole list the groups above are picked from: each free agent on
        his own, what he does to your win chance and your points per week, who
        he would replace in your lineup, and who you would drop for him.
      </p>
      <table class="line pairs">
        <thead>
          <tr>
            <th>player</th>
            <th>pos</th>
            {span === "season" && <th>ppg</th>}
            {span === "season" && <th>starts</th>}
            <th>win %</th>
            <th>{span === "week" ? "pts" : "pts per week"}</th>
            <th>instead of</th>
            <th>drop</th>
            {span === "season" && <th>why</th>}
          </tr>
        </thead>
        <tbody>
          {adds.map(({ row, paid }) => (
            <AddRow
              key={row.p.key}
              row={row}
              span={span}
              sky={span === "week" ? props.rows.get(row.p.key) : undefined}
              hurt={hurtWord(props.listed.get(row.p.key), props.rows.get(row.p.key))}
              thisWeek={props.week}
              {...addSeen(row, paid)}
              onMore={() => props.onMore(row.p)}
            />
          ))}
        </tbody>
      </table>

      {adds.length === 0 && (
        <p class="hint">
          {wanted
            ? notOnTheWire(query.trim(), league, players, posFilter)
            : span === "week"
              ? "No add moves your win % this week."
              : "No matches."}
        </p>
      )}

      {/* the rest are not worth a row each, but a reader looking for one
          of them can still find him by name */}
      {hidden > 0 && (
        <p class="hint">
          {hidden} more add less than 1% to your win chance
          {span === "week" ? " this week" : ""}. Search a name to see any of them.
        </p>
      )}

      {/* a claim against a player's draft spot says less every week the
          draft recedes, and by midseason the room has priced what it
          knows, so the section goes once the early weeks are past */}
      {(props.week === null || props.week <= SLEEPERS_UNTIL) && (
        <Sleepers rows={wire.filter(matching)} onMore={props.onMore} />
      )}

      <button
        class="fold"
        aria-expanded={showDrops}
        onClick={() => setShowDrops((on) => !on)}
      >
        <h2>value of your players</h2>
        <svg
          class={"chev" + (showDrops ? " open" : "")}
          viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"
        >
          <path
            d="M4 6l4 4 4-4" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
          />
        </svg>
      </button>
      {showDrops && <table class="line pairs">
        <thead>
          <tr>
            <th>player</th>
            <th>pos</th>
            {span === "season" && <th>ppg</th>}
            {span === "season" && <th>starts</th>}
            <th>win %</th>
            <th>{span === "week" ? "pts" : "pts per week"}</th>
            <th>{dropSlot}</th>
          </tr>
        </thead>
        <tbody>
          {yours.map((row) => (
            <DropRow
              key={row.p.key}
              row={row}
              slotLabel={dropSlot}
              span={span}
              {...dropSeen(row)}
              onMore={() => props.onMore(row.p)}
            />
          ))}
        </tbody>
      </table>}

    </Page>
  );
}
