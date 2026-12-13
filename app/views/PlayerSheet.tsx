/**
 * Everything the board says about one player, on top of whatever view
 * you were in, in the order a manager asks it: what he is worth this
 * week and on average, then a tab each for this week, the weeks ahead,
 * the weeks behind him and why the model sees him that way. Figures and
 * small tables rather than sentences, and the long lists open on a tap.
 */

import { Fragment } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { SEASON_WEEKS } from "../lib/availability.ts";
import { loadFinish } from "../lib/data.ts";
import { finishSays, roomOf, type FinishFile } from "../lib/finishOverTime.ts";
import type { Pays, Player } from "../lib/scoring.ts";
import { asRound } from "../lib/picks.ts";
import { claimWords, reasonWords, roleWords } from "../lib/sleeperWords.ts";
import type { SlateRow } from "../lib/slate.ts";
import { skySays, WeatherMark, weatherWords } from "./WeatherMark.tsx";
import { lineOver, movedBy } from "../lib/statLine.ts";
import { readOf } from "../lib/playerRead.ts";
import { workOf } from "../lib/usage.ts";
import {
  atLeast, chanceSays as pct, edgeSays as edge, expectedOf, gamesOf, rankAhead, spanSays,
  weekRowsOf, weeksAheadOf, weekShapeOf,
  type ThisWeek, type WeekAhead, type WeekRow,
} from "../lib/outlook.ts";
import { layoutPlayer, sharePlayer } from "../lib/sharePlayer.ts";
import {
  lineMathOf, type Fix, type LineMath, type OurFactor, type OurPart, type Source,
} from "../lib/lineMath.ts";
import {
  matchupLines, matchupTone, type TeamRatingsFile,
} from "../lib/teamRatings.ts";
import { Opp, OppKey } from "./Opp.tsx";
import { useDrawnFrame } from "./drawnFrame.ts";
import { ShareButton } from "./ShareButton.tsx";
import { useSheet } from "./useSheet.ts";
import { useTeamRatings } from "./useTeamRatings.ts";

export type { ThisWeek } from "../lib/outlook.ts";

/**
 * The rest of the board, for ranking him against the players at his
 * position over the weeks ahead: every player in this league's terms,
 * the week's slate rows by key and the injury report's word by key.
 */
export interface Field {
  players: Player[];
  rows?: Map<string, SlateRow>;
  hurt?: Record<string, string>;
}

interface Props {
  p: Player;
  plus: string[];
  minus: string[];
  teams: number;
  pays?: Pays;
  /** what a catch paid when the board's weekly blends were scored */
  boardPerCatch?: number;
  thisWeek?: ThisWeek;
  /** what the injury report says of him, in the word the season pricing reads */
  status?: string;
  /** the league's last week, the final included; the NFL's last without one */
  lastWeek?: number;
  /** the league's first playoff week, where it has playoffs */
  playoffFrom?: number;
  field?: Field;
  /** the league's name, whose scoring the card's picture says it is in */
  league?: string | undefined;
  /** the board's season, for his projected finish week by week */
  season?: number;
  onClose: () => void;
}

/** how many rows a list shows before it opens on a tap */
const SHOWN = 4;

/** a list's first rows, and a tap to open the rest */
function useOpening<T>(rows: T[]): { shown: T[]; more: number; toggle: () => void; open: boolean } {
  const [open, setOpen] = useState(false);

  return {
    shown: open ? rows : rows.slice(0, SHOWN),
    more: rows.length - SHOWN,
    toggle: () => setOpen((was) => !was),
    open,
  };
}

/**
 * The figures a manager looks for first: this week's line where the
 * slate has one, what he averages, and where the room drafts him.
 */
function KeyTiles(
  { p, teams, now, thisWeek }: {
    p: Player; teams: number; now: WeekRow | undefined; thisWeek?: ThisWeek;
  },
) {
  const weather = thisWeek?.row ? weatherWords(thisWeek.row) : undefined;

  return (
    <div class="tiles key">
      {/* a week of the season with no game for him is his bye */}
      {thisWeek && !now && (
        <div class="tile"><i>wk {thisWeek.week}</i><b>bye</b></div>
      )}
      {/* a week already played says what he scored, against his line */}
      {now && now.got !== null && (
        <div class="tile">
          <i>wk {now.week.w} {now.week.opp}</i>
          <b>{now.got.toFixed(1)}</b>
          <span>scored · proj {now.band.pts.toFixed(1)}</span>
        </div>
      )}
      {now && now.got === null && (
        <div class="tile">
          <i>wk {now.week.w} {now.week.opp}</i>
          <b>{now.band.pts.toFixed(1)}</b>
          <span>
            {now.band.low.toFixed(0)}–{now.band.high.toFixed(0)}
            {weather && <> · {weather}</>}
          </span>
        </div>
      )}
      {p.ppg !== undefined && (
        <div class="tile"><i>per game</i><b>{p.ppg.toFixed(1)}</b></div>
      )}
      <div class="tile">
        <i>adp</i>
        <b>{p.adp ? asRound(p.adp, teams) : "–"}</b>
        {p.adp && p.adpLow && p.adpHigh && (
          <span>{asRound(p.adpHigh, teams)}–{asRound(p.adpLow, teams)}</span>
        )}
      </div>
    </div>
  );
}

/**
 * This week's matchup in a few places out of the league: how the defence
 * he meets has played against his position, and how his own offence has
 * played. It is there to describe the week. His projection does not read
 * it, and the note under it says so.
 */
function Matchup({ ratings, position, team, opponent }: {
  ratings: TeamRatingsFile | null;
  position: string;
  team: string | undefined;
  opponent: string | undefined;
}) {
  const lines = matchupLines(ratings, position, team, opponent);
  // the first line is the part of the defence that colours his fixture;
  // a team defence is coloured by the whole offence, which no line says
  const tone = position === "DEF" ? null : matchupTone(ratings, position, opponent);

  if (lines.length === 0) {
    return null;
  }

  return (
    <>
      <h2>this week's matchup</h2>
      <table class="line mup">
        <tbody>
          {lines.map((line, i) => (
            <tr key={line.what}>
              <th>{line.what}</th>
              <td>
                {i === 0 && tone
                  ? <span class={`foe t${tone.tier}`}>{line.says}</span>
                  : line.says}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="hint">
        Places are from this season's plays with each opponent taken into
        account. They describe the matchup and are not added to the
        projection, which already allows for the opponent.
      </p>
    </>
  );
}

const SOURCE_SAYS: Record<Source, string> = {
  ours: "our model", sleeper: "Sleeper", espn: "ESPN",
};

const sharePct = (n: number) => `${Math.round(n * 100)}%`;

/** what moved our number before the mix, a line under it where anything did */
function oursNote(math: LineMath, row: SlateRow): string | null {
  const said: string[] = [];

  if (math.fromBoard) {
    said.push("from the season board, since the weekly model has not seen him play this season");
  }

  // where our number is broken down, the weather is a line of its own
  if (math.weatherLift !== undefined && row.weather && !math.ours) {
    const how = Math.round(Math.abs(1 - math.weatherLift) * 100);

    said.push(`${how}% ${math.weatherLift < 1 ? "lower" : "higher"} for the weather (${skySays(row.weather)})`);
  }

  return said.length ? said.join("; ") : null;
}

/** the sentence under the sum, which says where its pieces come from */
function sumSays(
  math: LineMath, position: string, sleeperHas: boolean, inLeague: boolean,
): string {
  if (math.kind === "ours") {
    return !sleeperHas
      ? "Sleeper has no line for him, so his line is our number alone."
      : position === "DEF"
        ? "A defence's line is our number alone."
        : "His line is our number alone.";
  }

  const qb = math.parts.find((p) => p.less !== 0);
  const lean = !qb
    ? ""
    : qb.less > 0
      ? ` Sleeper's quarterback numbers have run high this season, so ${qb.less.toFixed(1)} comes off his before the mix.`
      : ` Sleeper's quarterback numbers have run low this season, so ${(-qb.less).toFixed(1)} goes on his before the mix.`;

  return (inLeague ? "Every number is in your league's scoring. " : "") +
    "The shares are the mix that has ranked players best over past seasons." + lean +
    (!math.fixes
      ? ""
      : math.parts.some((p) => p.source === "espn")
        ? " The lines under the mix are what Sleeper and ESPN have underweighted."
        : " The lines under the mix are what Sleeper has underweighted.");
}

/** a line put back on the mix, named as briefly as will do */
function fixSays(fix: Fix, row: SlateRow): string {
  switch (fix) {
    case "spread": {
      const by = Math.abs(row.spread ?? 0);

      return row.spread === undefined || by === 0
        ? "pick'em"
        : row.spread > 0 ? `favoured by ${by}` : `underdog by ${by}`;
    }
    case "wind": return row.wind === 0 ? "under a roof" : `wind ${row.wind ?? "?"} mph`;
    case "practice": return "limited in practice";
    case "questionable": return "questionable";
  }
}

/**
 * This week's line as the sum it is: each projection beside its share and
 * what it puts in, the parts adding up to the line, then his chance of
 * playing where the injury report leaves him in doubt. A bar over the
 * table shows how much of the line each one makes, in the colours the
 * rows under it are keyed by.
 */
function LineSum({ math, row, position, inLeague }: {
  math: LineMath; row: SlateRow; position: string;
  /** a league is connected, so the rows were scored its way */
  inLeague: boolean;
}) {
  if (math.kind === "benched") {
    return (
      <>
        <h2>how his line adds up</h2>
        <p class="hint">
          Sleeper lists him without a projection, which means he is not
          expected to play, so his line is 0 whatever the others say.
        </p>
      </>
    );
  }

  const parts = math.parts;
  const note = oursNote(math, row);

  return (
    <>
      <h2>how {math.line.toFixed(1)} adds up</h2>
      {parts.length > 1 && math.blend > 0 && (
        <div
          class="lsbar" role="img"
          aria-label={parts.map((p) => `${SOURCE_SAYS[p.source]} ${p.adds.toFixed(1)}`).join(", ") +
            `, ${math.blend.toFixed(1)} in all`}
        >
          {parts.filter((p) => p.adds > 0).map((p) => (
            <span
              key={p.source} class={"lseg s-" + p.source} style={{ flexGrow: p.adds }}
              title={`${SOURCE_SAYS[p.source]}: ${p.adds.toFixed(1)}`}
            />
          ))}
        </div>
      )}
      <table class="lsum">
        <thead>
          <tr><th /><th>proj</th><th>share</th><th>adds</th></tr>
        </thead>
        <tbody>
          {parts.map((p) => (
            <Fragment key={p.source}>
              <tr>
                <th><i class={"lsw s-" + p.source} aria-hidden="true" />{SOURCE_SAYS[p.source]}</th>
                <td>
                  {p.points.toFixed(1)}
                  {p.less !== 0 && (
                    <small> {p.less > 0 ? "−" : "+"}{Math.abs(p.less).toFixed(1)}</small>
                  )}
                </td>
                <td>× {sharePct(p.share)}</td>
                <td>{p.adds.toFixed(1)}</td>
              </tr>
              {p.source === "ours" && note && (
                <tr class="lnote"><td colSpan={4}>{note}</td></tr>
              )}
            </Fragment>
          ))}
          {math.fixes?.map((f, i) => (
            <tr key={f.fix} class={"lfix" + (i === 0 ? " first" : "")}>
              <th>{fixSays(f.fix, row)}</th>
              <td colSpan={2} />
              <td>{signed(f.adds)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={3}>{math.chance !== undefined ? "if he plays" : "his line"}</th>
            <td>{math.blend.toFixed(1)}</td>
          </tr>
          {math.chance !== undefined && (
            <tr>
              <th colSpan={2}>chance he plays</th>
              <td>× {sharePct(math.chance)}</td>
              <td>{math.line.toFixed(1)}</td>
            </tr>
          )}
        </tfoot>
      </table>
      <p class="hint">{sumSays(math, position, row.sleeper !== null, inLeague)}</p>
      {math.ours && <OurSum parts={math.ours} row={row} position={position} />}
    </>
  );
}

/** what a line of our own sum is called, in as few words as will do */
function factorSays(factor: OurFactor, row: SlateRow, position: string): string {
  switch (factor) {
    case "average": return `average ${position}`;
    case "form": return "his scoring";
    case "role": return "his usage";
    // points his opponent has allowed his position, which is what the model
    // reads, and not how good its defence is, which the matchup table says
    case "matchup": return `${position} pts ${row.opponent} allows`;
    case "home": return row.home ? "at home" : "away";
    // the points the betting line has his side scoring, from the spread and
    // the over/under, printed as a book prints it: 29, 24.5, 16.25
    case "vegas": return row.teamTotal !== undefined
      ? `Vegas: ${row.team} to score ${Number(row.teamTotal.toFixed(2))}`
      : "betting line";
    case "out": return "teammates out";
    case "qbOut": return "his QB out";
    case "team": return "team pass rate";
    case "health": return "injury report";
    case "weather": return row.weather ? `weather, ${skySays(row.weather)}` : "weather";
  }
}

const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(1);

/**
 * Our number as the sum the weekly model makes of it: the average player
 * at his position, then what each thing about his week adds or takes off,
 * a bar each either side of nothing, scaled to the biggest of them.
 */
function OurSum({ parts, row, position }: {
  parts: OurPart[]; row: SlateRow; position: string;
}) {
  const total = parts.reduce((sum, p) => sum + p.adds, 0);
  const moves = parts.filter((p) => p.factor !== "average");
  const most = Math.max(...moves.map((p) => Math.abs(p.adds)), 0.1);

  return (
    <>
      <h2>inside our {total.toFixed(1)}</h2>
      <table class="osum">
        <tbody>
          {parts.map((p) => (
            <tr key={p.factor} class={p.factor === "average" ? "obase" : undefined}>
              <th>{factorSays(p.factor, row, position)}</th>
              <td class="facbarcell" aria-hidden="true">
                {p.factor !== "average" && (
                  <span class="facbar">
                    <i
                      class={p.adds < 0 ? "dn" : "up"}
                      style={{ width: `${(Math.abs(p.adds) / most) * 50}%` }}
                    />
                  </span>
                )}
              </td>
              <td>{p.factor === "average" ? p.adds.toFixed(1) : signed(p.adds)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><th colSpan={2}>our model</th><td>{total.toFixed(1)}</td></tr>
        </tfoot>
      </table>
      <p class="hint">
        Our model starts from an average {position} and adds what each
        part of his week has been worth over past seasons.
      </p>
    </>
  );
}

/**
 * The weeks he has played, newest first: what he scored against his
 * line, and how much he played, a column each. Points say what happened
 * and the work says whether it is likely to keep happening.
 */
function PlayedWeeks({ rows, position }: { rows: WeekRow[]; position: string }) {
  const newest = [...rows].reverse();
  const list = useOpening(newest);
  const [open, setOpen] = useState<number | null>(null);

  if (!rows.length) {
    return null;
  }

  return (
    <>
      <h2>played</h2>
      <table class="played">
        <thead>
          <tr>
            <th>wk</th><th /><th>pts</th><th>vs proj</th>
            <th>snaps</th><th>car</th><th>tgt</th>
          </tr>
        </thead>
        <tbody>
          {list.shown.map((row) => {
            const { week, band, got } = row;
            const over = (got ?? 0) - band.pts;
            const use = week.use;

            // a week gone by with nothing scored is one he missed
            if (got === null) {
              return (
                <tr key={week.w} class="missed">
                  <td>{week.w}</td>
                  <td class="opp">{week.opp}</td>
                  <td colSpan={5}>did not play</td>
                </tr>
              );
            }

            const toggle = () => setOpen((was) => (was === week.w ? null : week.w));

            return (
              <Fragment key={week.w}>
                <tr
                  class={"opens" + (open === week.w ? " on" : "")} tabIndex={0}
                  aria-expanded={open === week.w} onClick={toggle}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle())}
                >
                  <td>{week.w}</td>
                  <td class="opp">{week.opp}</td>
                  <td class={"pts " + (over >= 0 ? "up" : "down")}>{got.toFixed(1)}</td>
                  <td class="vs">{over >= 0 ? "+" : "−"}{Math.abs(over).toFixed(1)}</td>
                  <td>{use ? `${use[0]}%` : "–"}</td>
                  <td>{use ? use[1] : "–"}</td>
                  <td>{use ? use[2] : "–"}</td>
                </tr>
                {open === week.w && (
                  <tr class="opened">
                    <td colSpan={7}>
                      <PastWeek row={row} position={position} onClose={() => setOpen(null)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {list.more > 0 && (
        <button class="textbtn more" onClick={list.toggle}>
          {list.open ? "fewer" : `all ${rows.length} weeks`}
        </button>
      )}
    </>
  );
}

/**
 * The weeks to come, a line each: the week, the opponent, his 80% and
 * 50% ranges as a bar with his line marked, and the line itself. A week
 * he is ruled out of says so in place of its bar. Where the injury report
 * leaves any week in doubt, a column says his chance of playing each, so
 * the total above can be checked against the rows. The next few show,
 * and the rest of the season opens on a tap.
 */
function ComingWeeks({ weeks, thisWeek, position, ratings }: {
  weeks: WeekAhead[];
  thisWeek?: ThisWeek | undefined;
  position: string;
  ratings: TeamRatingsFile | null;
}) {
  const list = useOpening(weeks);

  if (!weeks.length) {
    return null;
  }

  const doubt = weeks.some((w) => w.chance < 1);
  const max = Math.max(...weeks.map((w) => w.band.high)) || 1;
  const pct = (v: number) => (Math.max(0, v) / max) * 100;
  const cols = doubt ? " plays" : "";

  return (
    <>
      <h2>week by week</h2>
      <div class={"wkhead" + cols} aria-hidden="true">
        <span>wk</span><span /><span>range</span><span>proj</span>
        {doubt && <span>plays</span>}
      </div>
      {list.shown.map(({ w, opp, band, chance }) => (
        <div class={"wk" + cols} key={w}>
          <span>w{w}</span>
          <span class="wkopp">
            <WeekOpp opp={opp} position={position} ratings={ratings} />
            {w === thisWeek?.week && thisWeek.row && (
              <WeatherMark row={thisWeek.row} />
            )}
          </span>
          {chance <= 0
            ? <span class="wkout">out</span>
            : (
              <span class="bar" title={`${band.low.toFixed(0)}–${band.high.toFixed(0)}`}>
                <u style={{ left: pct(band.low) + "%", right: (100 - pct(band.high)) + "%" }} />
                <i style={{ left: pct(band.q1) + "%", right: (100 - pct(band.q3)) + "%" }} />
                <b style={{ left: pct(band.pts) + "%" }} />
              </span>
            )}
          <span class="wkpts">{chance <= 0 ? "–" : band.pts.toFixed(1)}</span>
          {doubt && <span class="wkplay">{Math.round(chance * 100)}%</span>}
        </div>
      ))}
      <div class={"wk" + cols}>
        <span /><span />
        <div class="scale">
          <span>0</span><span>{(max / 2).toFixed(0)}</span><span>{max.toFixed(0)}</span>
        </div>
        <span />
        {doubt && <span />}
      </div>
      {/* the rows add up to the total over them, and this says so, a
          doubtful week counted at his chance of playing it */}
      {list.more <= 0 || list.open
        ? (
          <div class={"wk wksum" + cols}>
            <span /><span />
            <span class="wksaid">
              {doubt ? "added up, each at his chance of playing" : "added up"}
            </span>
            <span class="wkpts">{expectedOf(weeks).toFixed(1)}</span>
            {doubt && <span />}
          </div>
        )
        : null}
      <p class="pkey">
        <span><i class="kseg k-range" />80% range</span>
        <span><i class="kseg k-usual" />50% range</span>
        <span><i class="ktick" />proj</span>
        {ratings && <span>matchup <OppKey /></span>}
      </p>
      {list.more > 0 && (
        <button class="textbtn more" onClick={list.toggle}>
          {list.open ? "fewer" : `rest of the season, ${list.more} more`}
        </button>
      )}
    </>
  );
}

/** the opponent as short as a small label can hold: "NYG" at home, "@DAL" away */
const shortOpp = (opp: string) => opp.replace(/^v\s+/, "").replace(/^@\s+/, "@");

/** a week's opponent as the board writes it, "v NYG" or "@ PHI", coloured */
function WeekOpp({ opp, position, ratings }: {
  opp: string; position: string; ratings: TeamRatingsFile | null;
}) {
  const away = opp.startsWith("@");
  const team = opp.replace(/^[v@]\s*/, "");

  return team
    ? <Opp opponent={team} home={!away} position={position} ratings={ratings} short />
    : <span class="foe">{opp}</span>;
}

/** how many weeks back the form chart looks, and how many ahead the read reads */
const FORM_WEEKS = 5;
const NEXT_WEEKS = 4;

/**
 * How he has done lately, the question behind most taps on a player: for
 * each of his last few weeks, a grey bar of what he was projected beside
 * a bar of what he scored, green over and amber under, each with its
 * number on top. A missed week says so in place.
 */
function RecentForm({ rows, position }: { rows: WeekRow[]; position: string }) {
  const recent = rows.slice(-FORM_WEEKS);
  const [open, setOpen] = useState<number | null>(null);
  const opened = recent.find((r) => r.week.w === open && r.got !== null);

  if (!recent.length) {
    return null;
  }

  const top = Math.max(1, ...recent.flatMap((r) => [r.got ?? 0, r.band.pts]));
  const tall = (v: number) => Math.round((Math.max(0, v) / top) * 96) + "px";

  return (
    <>
      <h2>last {recent.length === 1 ? "week" : `${recent.length} weeks`}</h2>
      <div class="form" style={{ gridTemplateColumns: `repeat(${FORM_WEEKS}, minmax(0, 1fr))` }}>
        {recent.map(({ week, band, got }) => {
          const inner = (
            <>
            <div class="fbars">
              {got === null
                ? <span class="fout">out</span>
                : (
                  <>
                    <span class="fbar proj">
                      <b>{band.pts.toFixed(1)}</b>
                      <u style={{ height: tall(band.pts) }} />
                    </span>
                    <span class={"fbar got " + (got >= band.pts ? "up" : "down")}>
                      <b>{got.toFixed(1)}</b>
                      <u style={{ height: tall(got) }} />
                    </span>
                  </>
                )}
            </div>
            <span class="fwk">wk {week.w}</span>
            <span class="fopp">{shortOpp(week.opp)}</span>
            </>
          );

          // a week he missed has nothing to set against its shape
          return got === null
            ? <div class="fweek" key={week.w}>{inner}</div>
            : (
              <button
                class={"fweek" + (open === week.w ? " on" : "")} key={week.w}
                aria-pressed={open === week.w}
                aria-label={`week ${week.w}: how it could have gone`}
                onClick={() => setOpen((was) => (was === week.w ? null : week.w))}
              >
                {inner}
              </button>
            );
        })}
      </div>
      <p class="pkey">
        <span><i class="kseg k-box" />proj</span>
        <span><i class="kseg k-won" /><i class="kseg k-under" />scored, over or under</span>
        <span class="ktap">Tap a week for details.</span>
      </p>
      {opened && <PastWeek row={opened} position={position} onClose={() => setOpen(null)} />}
    </>
  );
}

/** a label's position along the season bar, and how near two may sit */
const LABEL_ROOM = 14;

/**
 * His season over the simulations: what he is projected and the median
 * season, one bar with his 80% range across it, the 50% range darker
 * and the median marked, and the stat line his projection adds up to.
 * The numbers sit at the edges they belong to, and an inner one too
 * close to its neighbour is left off.
 */
function Season({ p }: { p: Player }) {
  const sim = p.sim;
  const line = p.games !== undefined
    ? lineOver(p.projected ?? p.simulated, p.position, p.games, movedBy(p))
    : [];

  if (!sim && !line.length) {
    return null;
  }

  return (
    <>
      <h2>this season{p.games !== undefined ? ` · ${p.games.toFixed(1)} games` : ""}</h2>
      {sim && <SeasonRange sim={sim} />}
      {line.length > 0 && (
        <div class="statline big">
          {line.map((f) => (
            <span class="s" key={f.label}>
              <i>{f.label}</i>{f.value.toFixed(f.places)}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function SeasonRange({ sim }: { sim: Record<string, number> }) {
  return (
    <>
      <div class="tiles season">
        <div class="tile"><i>proj</i><b>{Math.round(sim["ev"] ?? 0)}</b></div>
        <div class="tile"><i>median</i><b>{Math.round(sim["mid"] ?? 0)}</b></div>
      </div>
      <RangeBar
        low={sim["low"] ?? 0} q1={sim["q1"] ?? 0} mid={sim["mid"] ?? 0}
        q3={sim["q3"] ?? 0} high={sim["high"] ?? 0}
      />
    </>
  );
}

/**
 * A total's 80% range as one bar, the 50% range darker and the median
 * marked, the numbers at the edges they belong to. An inner number too
 * close to its neighbour is left off.
 */
function RangeBar(
  { low, q1, mid, q3, high }: { low: number; q1: number; mid: number; q3: number; high: number },
) {
  const top = Math.max(high, 1);
  const at = (v: number) => (Math.max(0, v) / top) * 100;
  const roomy = (a: number, b: number) => Math.abs(at(a) - at(b)) >= LABEL_ROOM;

  return (
    <>
      <div class="srange" role="img"
        aria-label={`80% range ${Math.round(low)} to ${Math.round(high)}, ` +
          `50% range ${Math.round(q1)} to ${Math.round(q3)}`}>
        <span class="bar">
          <u style={{ left: at(low) + "%", right: (100 - at(high)) + "%" }} />
          <i style={{ left: at(q1) + "%", right: (100 - at(q3)) + "%" }} />
          <b style={{ left: at(mid) + "%" }} />
        </span>
        <span class="ends" aria-hidden="true">
          <span class="lo" style={{ left: at(low) + "%" }}>{Math.round(low)}</span>
          {roomy(q1, low) && roomy(q1, q3) && (
            <span class="in" style={{ left: at(q1) + "%" }}>{Math.round(q1)}</span>
          )}
          {roomy(q3, high) && roomy(q1, q3) && (
            <span class="in" style={{ left: at(q3) + "%" }}>{Math.round(q3)}</span>
          )}
          <span class="hi" style={{ right: (100 - at(high)) + "%" }}>{Math.round(high)}</span>
        </span>
      </div>
      <p class="pkey">
        <span><i class="kseg k-range" />80% range</span>
        <span><i class="kseg k-usual" />50% range</span>
        <span><i class="ktick" />median</span>
      </p>
    </>
  );
}

/** the figure's frame, in the units its viewBox draws in */
const SHAPE_W = 320;
const SHAPE_H = 128;
const SHAPE_AXIS = 16;
const SHAPE_TOP = 4;
const SITS_W = 34;

/**
 * This week as a shape: how often he lands in each run of scores, a bar
 * each, the middle half darker and his line marked. The bars come off his
 * four percentiles, the same the matchup odds read, with his line left out
 * of the shape since it is his average and not his middle week. A man who may not play
 * gets a bar of his own for the week he sits, apart from the rest, and the
 * bars and that one add up to every week. A tap on a bar says how often he
 * lands there and how often he does at least that well.
 */
function WeekShape({ row, position, title = "how his week could go", tiles = true }: {
  row: WeekRow;
  position: string;
  title?: string;
  /** the chance of the scores that matter, which a week gone by can leave off */
  tiles?: boolean;
}) {
  const got = row.got;
  // a mouse reads a bar by resting on it; a finger taps it, and the
  // reading stays until another tap, since a finger lifted is a pointer
  // gone and a reading that vanished with it had to be held down
  const [hover, setHover] = useState<number | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const at = hover ?? pick;
  const byMouse = (e: PointerEvent) => e.pointerType === "mouse";
  const tap = (i: number) => setPick((was) => (was === i ? null : i));
  const shape = weekShapeOf(row, position);
  const { ref: drawn, w: SW, h: SH, style } = useDrawnFrame({ w: SHAPE_W, h: SHAPE_H });

  if (!shape) {
    return <p class="hint">Not expected to play this week.</p>;
  }

  const { band, chance, top, bins, sits, showSits, q1, q3, marks } = shape;
  const tallest = Math.max(...bins.map((b) => b.share), showSits ? sits : 0) || 1;
  const left = showSits ? SITS_W : 0;
  const plot = SW - left;
  const base = SH - SHAPE_AXIS;
  const x = (v: number) => left + (Math.max(0, Math.min(top, v)) / top) * plot;
  const tall = (share: number) => (share / tallest) * (base - SHAPE_TOP);
  const width = plot / bins.length;
  // a bar with a rounded top and a square foot on the baseline
  const barPath = (x0: number, w: number, h: number) => {
    const r = Math.min(4, w / 2, h);
    const y = base - h;

    return `M${x0},${base}V${y + r}Q${x0},${y} ${x0 + r},${y}` +
      `H${x0 + w - r}Q${x0 + w},${y} ${x0 + w},${y + r}V${base}Z`;
  };
  const says = at === null
    ? got !== null
      ? `He scored ${got.toFixed(1)}. He scores that or more in ${pct(atLeast(band, chance, got))} of simulations.`
      : `Scores between ${Math.round(q1)} and ${Math.round(q3)} in 50% of simulations.`
    : at < 0
      ? `Does not play: ${pct(sits)}.`
      : at === bins.length - 1
        ? `${edge(bins[at]!.from)} points or more: ${pct(bins[at]!.share)} of simulations.`
        : `${edge(bins[at]!.from)} to ${edge(bins[at]!.to)} points: ${pct(bins[at]!.share)} of simulations` +
          ` · ${edge(bins[at]!.from)} or more: ${pct(atLeast(band, chance, bins[at]!.from))}.`;

  return (
    <>
      <h2>{title}</h2>
      <svg
        ref={drawn}
        class="wshape" viewBox={`0 0 ${SW} ${SH}`} style={style} role="img"
        aria-label={`Between ${Math.round(q1)} and ${Math.round(q3)} points in 50% of simulations` +
          (showSits ? `, ${pct(sits)} he does not play` : "")}
        onPointerLeave={(e) => byMouse(e) && setHover(null)}
      >
        <line class="wbase" x1={left} x2={SW} y1={base} y2={base} />
        {showSits && (
          <g>
            <path class={"wbar sits" + (at === -1 ? " on" : "")}
              d={barPath(2, SITS_W - 10, tall(sits))} />
            <text class="wlab" x={(SITS_W - 8) / 2 + 1} y={SH - 3} text-anchor="middle">out</text>
          </g>
        )}
        {bins.map((b, i) => (
          <path
            key={b.from}
            class={`wbar ${b.kind}` + (at === i ? " on" : "")}
            d={barPath(x(b.from) + 1, Math.max(1, width - 2), tall(b.share))}
          />
        ))}
        <rect class="wtick" x={x(row.band.pts) - 1.5} y={SHAPE_TOP} width={3} height={base - SHAPE_TOP}
          rx={1.5} />
        {got !== null && (
          <rect class="wgot" x={x(got) - 1.5} y={SHAPE_TOP} width={3} height={base - SHAPE_TOP}
            rx={1.5} />
        )}
        <text class="wlab" x={left} y={SH - 3}>0</text>
        <text class="wlab" x={x(top / 2)} y={SH - 3} text-anchor="middle">{edge(top / 2)}</text>
        <text class="wlab" x={SW} y={SH - 3} text-anchor="end">{edge(top)}+</text>
        {/* the targets a finger finds, the full height of the figure */}
        {showSits && (
          <rect class="whit" x={0} y={0} width={SITS_W - 4} height={base}
            onPointerEnter={(e) => byMouse(e) && setHover(-1)} onClick={() => tap(-1)} />
        )}
        {bins.map((b, i) => (
          <rect key={b.from} class="whit" x={x(b.from)} y={0} width={width} height={base}
            onPointerEnter={(e) => byMouse(e) && setHover(i)} onClick={() => tap(i)} />
        ))}
      </svg>
      <p class="wsays" aria-live="polite">{says}</p>
      <p class="pkey">
        <span><i class="kseg k-range" />80% range</span>
        <span><i class="kseg k-usual" />50% range</span>
        <span><i class="ktick" />proj</span>
        {got !== null && <span><i class="ktick k-ink" />scored</span>}
      </p>
      {tiles && <div class="tiles chance">
        {marks.map((m) => (
          <div class="tile" key={m.at}>
            <i>{m.at}+ pts</i>
            <b>{pct(m.chance)}</b>
          </div>
        ))}
      </div>}
    </>
  );
}

/** a week gone by as the heading of its shape: "wk 12 v SEA, before the game" */
const pastTitle = (row: WeekRow) =>
  `wk ${row.week.w} ${row.week.opp}: how it could have gone`;

/**
 * A week gone by opened up: the shape we drew for it before the game,
 * with what he scored marked on it, and a way to close it again.
 */
function PastWeek({ row, position, onClose }: {
  row: WeekRow; position: string; onClose: () => void;
}) {
  const at = useRef<HTMLDivElement>(null);

  // the week opens under the figure, often past the bottom of a phone,
  // so it is brought up to where the tap was rather than left unseen
  useEffect(() => {
    at.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [row.week.w]);

  return (
    <div class="pastweek" ref={at}>
      <WeekShape key={row.week.w} row={row} position={position} title={pastTitle(row)} tiles={false} />
      <button class="textbtn" onClick={onClose}>close wk {row.week.w}</button>
    </div>
  );
}

/**
 * What the weeks still to come add up to: the weekly lines below added
 * up, and what he averages a game; the playoffs on their own where they
 * are part of it; and where that total ranks at his position.
 */
function AheadSum(
  { weeks, position, rank, playoffFrom }: {
    weeks: WeekAhead[];
    position: string;
    rank: { rank: number; of: number } | null;
    playoffFrom?: number | undefined;
  },
) {
  if (!weeks.length) {
    return <p class="hint">No games left this season.</p>;
  }

  const total = expectedOf(weeks);
  const games = gamesOf(weeks);

  if (games < 0.05) {
    return <p class="hint">Not expected to play again this season.</p>;
  }

  const playoffs = playoffFrom !== undefined ? weeks.filter((w) => w.w >= playoffFrom) : [];
  const apart = playoffs.length > 0 && playoffs.length < weeks.length;

  return (
    <>
      <h2>rest of the season</h2>
      <div class="tiles key">
        <div class="tile">
          <i>{spanSays(weeks)}</i>
          <b>{Math.round(total)}</b>
          <span>{(total / games).toFixed(1)} per game</span>
        </div>
        {apart && (
          <div class="tile">
            <i>playoffs</i>
            <b>{Math.round(expectedOf(playoffs))}</b>
            <span>{spanSays(playoffs)}</span>
          </div>
        )}
        {rank && (
          <div class="tile">
            <i>rank</i>
            <b>{position}{rank.rank}</b>
            <span>of {rank.of}</span>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * Why the model sees him the way it does: what he projects against his
 * draft spot, what taking the job would do, and the factors against his
 * past years, each a line.
 */
function Why({ p, plus, minus }: { p: Player; plus: string[]; minus: string[] }) {
  const said = p.sleeper;
  const why = said ? reasonWords(said) : "";
  const ifTheJobOpens = said ? roleWords(said) : "";

  if (!said && !ifTheJobOpens && !plus.length && !minus.length) {
    return null;
  }

  return (
    <>
      <h2>why</h2>
      {said && (
        <div class="claim">
          <b>{claimWords(said)}</b>
          <span>wk {said.week}{why && ` · ${why}`}</span>
        </div>
      )}
      {ifTheJobOpens && <div class="fact">as the starter: {ifTheJobOpens}</div>}
      {plus.map((f) => <div class="fact p" key={f}>{f}</div>)}
      {minus.map((f) => <div class="fact m" key={f}>{f}</div>)}
    </>
  );
}

/** the season figure's frame, in the units its viewBox draws in */
const PATH_W = 320;
const PATH_H = 150;
const PATH_LEFT = 24;
const PATH_RIGHT = 8;
const PATH_BOTTOM = 18;
const PATH_TOP = 6;

/** a round number at or over the highest point, with a whole number halfway */
function roundTop(v: number): number {
  const step = v > 20 ? 10 : 4;

  return Math.max(step * 2, Math.ceil(v / step) * step);
}

/** the weeks in runs with no gap, so a bye breaks a line rather than bridging it */
function runsOf(rows: WeekRow[]): WeekRow[][] {
  const runs: WeekRow[][] = [];

  for (const r of rows) {
    const run = runs[runs.length - 1];

    if (run && r.week.w === run[run.length - 1]!.week.w + 1) {
      run.push(r);
    } else {
      runs.push([r]);
    }
  }

  return runs;
}

/**
 * His season so far as a line: what he scored each week, joined up, over
 * the ranges we drew for each week before it was played, with his
 * projection dashed through them. A bye or a week he missed breaks the line. A tap
 * on a week says its numbers and opens its shape under the figure.
 */
function SeasonPath({ rows, position }: { rows: WeekRow[]; position: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const { ref: drawn, w: PW, h: PH, style } = useDrawnFrame({ w: PATH_W, h: PATH_H });

  if (rows.length < 2) {
    return null;
  }

  const byMouse = (e: PointerEvent) => e.pointerType === "mouse";
  const first = rows[0]!.week.w;
  const last = rows[rows.length - 1]!.week.w;
  const span = Math.max(1, last - first);
  const plot = PW - PATH_LEFT - PATH_RIGHT;
  const gap = plot / span;
  const top = roundTop(Math.max(...rows.map((r) => Math.max(r.band.high, r.got ?? 0))));
  const base = PH - PATH_BOTTOM;
  const x = (w: number) => PATH_LEFT + (w - first) * gap;
  const y = (v: number) => base - (Math.max(0, Math.min(top, v)) / top) * (base - PATH_TOP);
  const pt = (w: number, v: number) => `${x(w).toFixed(1)},${y(v).toFixed(1)}`;
  // a ribbon between two edges across a run, or a short bar for a lone week
  const ribbon = (run: WeekRow[], lo: (r: WeekRow) => number, hi: (r: WeekRow) => number) =>
    run.length === 1
      ? `M${x(run[0]!.week.w) - 3},${y(hi(run[0]!))}h6V${y(lo(run[0]!))}h-6Z`
      : "M" + run.map((r) => pt(r.week.w, hi(r))).join("L") +
        "L" + [...run].reverse().map((r) => pt(r.week.w, lo(r))).join("L") + "Z";
  const lineOf = (run: WeekRow[], v: (r: WeekRow) => number) =>
    "M" + run.map((r) => pt(r.week.w, v(r))).join("L");
  const runs = runsOf(rows);
  // the scored line breaks at a missed week as well as at a bye
  const scoredRuns = runsOf(rows.filter((r) => r.got !== null));
  const at = hover ?? pick;
  const shown = rows.find((r) => r.week.w === at);
  const scored = rows.filter((r) => r.got !== null);
  const over = scored.filter((r) => r.got! >= r.band.pts).length;
  const labelEvery = span > 13 ? 2 : 1;
  const says = shown
    ? shown.got === null
      ? `Wk ${shown.week.w} ${shown.week.opp}: did not play.`
      : `Wk ${shown.week.w} ${shown.week.opp}: scored ${shown.got.toFixed(1)}, ` +
        `proj ${shown.band.pts.toFixed(1)}, 80% range ${shown.band.low.toFixed(1)} to ${shown.band.high.toFixed(1)}.`
    : `Beat his projection in ${over} out of ${scored.length} ${scored.length === 1 ? "game" : "games"}` +
      ` (${Math.round((100 * over) / scored.length)}%).`;
  const opened = rows.find((r) => r.week.w === pick && r.got !== null);

  return (
    <>
      <h2>week by week</h2>
      <svg
        ref={drawn}
        class="spath" viewBox={`0 0 ${PW} ${PH}`} style={style} role="img"
        aria-label={`What he scored each week against his projection. ${says}`}
        onPointerLeave={(e) => byMouse(e) && setHover(null)}
      >
        {[0, top / 2, top].map((v) => (
          <g key={v}>
            <line class="sgrid" x1={PATH_LEFT} x2={PW - PATH_RIGHT} y1={y(v)} y2={y(v)} />
            <text class="wlab" x={PATH_LEFT - 4} y={y(v) + 3.5} text-anchor="end">{edge(v)}</text>
          </g>
        ))}
        {at !== null && shown && (
          <rect class="spick" x={x(at) - gap / 2} y={PATH_TOP} width={gap} height={base - PATH_TOP} rx={3} />
        )}
        {runs.map((run) => (
          <g key={"r" + run[0]!.week.w}>
            <path class="s80" d={ribbon(run, (r) => r.band.low, (r) => r.band.high)} />
            <path class="s50" d={ribbon(run, (r) => r.band.q1, (r) => r.band.q3)} />
            {run.length > 1 && <path class="sproj" d={lineOf(run, (r) => r.band.pts)} />}
          </g>
        ))}
        {scoredRuns.filter((run) => run.length > 1).map((run) => (
          <path key={"s" + run[0]!.week.w} class="sgot" d={lineOf(run, (r) => r.got!)} />
        ))}
        {rows.map((r) => r.got === null
          ? <text key={r.week.w} class="sout" x={x(r.week.w)} y={base - 3} text-anchor="middle">out</text>
          : (
            <circle key={r.week.w} class={"sdot" + (r.week.w === at ? " on" : "")}
              cx={x(r.week.w)} cy={y(r.got)} r={r.week.w === at ? 4.5 : 3.5} />
          ))}
        {rows.filter((r) => (r.week.w - first) % labelEvery === 0).map((r) => (
          <text key={"x" + r.week.w} class={"wlab" + (r.week.w === at ? " son" : "")}
            x={x(r.week.w)} y={PH - 3} text-anchor="middle">{r.week.w}</text>
        ))}
        {/* a target for each week, the full height of the figure */}
        {rows.map((r) => (
          <rect key={"h" + r.week.w} class="whit" x={x(r.week.w) - gap / 2} y={0}
            width={gap} height={base}
            onPointerEnter={(e) => byMouse(e) && setHover(r.week.w)}
            onClick={() => setPick((was) => (was === r.week.w ? null : r.week.w))} />
        ))}
      </svg>
      <p class="wsays" aria-live="polite">{says}</p>
      <p class="pkey">
        <span><i class="kline" />scored</span>
        <span><i class="kline median" />proj</span>
        <span><i class="kseg k-rib80" />80% range</span>
        <span><i class="kseg k-rib50" />50% range</span>
        <span class="ktap">Tap a week's point for details.</span>
      </p>
      {opened && <PastWeek row={opened} position={position} onClose={() => setPick(null)} />}
    </>
  );
}

/** his projected finish in the weeks the file has one, in this league's room */
function useFinish(season: number | undefined, key: string, pays: Pays) {
  const [file, setFile] = useState<FinishFile | null>(null);

  useEffect(() => {
    if (!season) {
      return;
    }

    let live = true;

    loadFinish(season).then((got) => live && setFile(got));

    return () => {
      live = false;
    };
  }, [season]);

  const line = file?.rooms[roomOf(pays)]?.[key];

  if (!file || !line) {
    return [];
  }

  return file.weeks.flatMap((week, i): FinishPoint[] => {
    const rank = line.rank[i];
    const points = line.points[i];
    const best = line.best?.[i];
    const worst = line.worst?.[i];

    if (rank == null || points == null) {
      return [];
    }

    return [{ week, rank, points, ...(best != null && worst != null ? { best, worst } : {}) }];
  });
}

/** his finish before one week, with the range around it where the file has one */
interface FinishPoint {
  week: number;
  rank: number;
  points: number;
  best?: number;
  worst?: number;
}

/** the finish figure's frame, in the units its viewBox draws in */
const FIN_H = 132;
const FIN_LEFT = 34;

/** the lowest finish the figure reaches down to: a round number past his worst */
function finishFloor(worst: number): number {
  const step = worst > 24 ? 12 : 6;

  return Math.max(12, Math.ceil(worst / step) * step);
}

/**
 * Where his season was projected to finish at his position before each
 * week: his total so far plus what the rest of the season was expected to
 * add, ranked against everybody at his position. The best finish is at
 * the top. A tap on a week says its finish and points.
 */
function FinishPath({ points, position }: {
  points: FinishPoint[];
  position: string;
}) {
  const [pick, setPick] = useState<number | null>(null);
  const { ref: drawn, w: PW, h: FH, style } = useDrawnFrame({ w: PATH_W, h: FIN_H });

  if (points.length < 2) {
    return null;
  }

  const first = points[0]!.week;
  const last = points[points.length - 1]!.week;
  const span = Math.max(1, last - first);
  const plot = PW - FIN_LEFT - PATH_RIGHT;
  const gap = plot / span;
  const floor = finishFloor(Math.max(...points.map((p) => Math.max(p.rank, p.worst ?? 0))));
  const base = FH - PATH_BOTTOM;
  const x = (w: number) => FIN_LEFT + (w - first) * gap;
  const y = (rank: number) => PATH_TOP + ((rank - 1) / (floor - 1)) * (base - PATH_TOP);
  const shown = points.find((p) => p.week === pick) ?? points[points.length - 1]!;
  const start = points[0]!;
  const rangeSays = (p: FinishPoint) => p.best !== undefined && p.worst !== undefined
    ? ` (80% range ${finishSays(position, p.best)}–${finishSays(position, p.worst)})`
    : "";
  const says = `Before week ${shown.week}: ${finishSays(position, shown.rank)}${rangeSays(shown)}, ` +
    `${shown.points} points projected for the season.` +
    (shown === start ? "" : ` Before week ${start.week}: ${finishSays(position, start.rank)}.`);
  const ranged = points.filter((p) => p.best !== undefined && p.worst !== undefined);
  // the best finishes along the top, then back along the worst
  const band = ranged.length >= 2
    ? "M" + [
      ...ranged.map((p) => `${x(p.week).toFixed(1)},${y(p.best!).toFixed(1)}`),
      ...[...ranged].reverse().map((p) => `${x(p.week).toFixed(1)},${y(p.worst!).toFixed(1)}`),
    ].join("L") + "Z"
    : null;
  const labelEvery = span > 13 ? 2 : 1;
  const ticks = [1, Math.round((floor + 1) / 2), floor];

  return (
    <>
      <h2>projected finish</h2>
      <p class="hint">Where his projected season total ranked at his position before each week.</p>
      <svg
        ref={drawn}
        class="spath fpath" viewBox={`0 0 ${PW} ${FH}`} style={style} role="img"
        aria-label={`His projected finish at his position before each week. ${says}`}
      >
        {ticks.map((rank) => (
          <g key={rank}>
            <line class="sgrid" x1={FIN_LEFT} x2={PW - PATH_RIGHT} y1={y(rank)} y2={y(rank)} />
            <text class="wlab" x={FIN_LEFT - 4} y={y(rank) + 3.5} text-anchor="end">
              {finishSays(position, rank)}
            </text>
          </g>
        ))}
        {pick !== null && (
          <rect class="spick" x={x(shown.week) - gap / 2} y={PATH_TOP} width={gap} height={base - PATH_TOP} rx={3} />
        )}
        {band && <path class="s80" d={band} />}
        <path class="sgot" d={"M" + points.map((p) => `${x(p.week).toFixed(1)},${y(p.rank).toFixed(1)}`).join("L")} />
        {points.map((p) => (
          <circle key={p.week} class={"sdot" + (p.week === shown.week ? " on" : "")}
            cx={x(p.week)} cy={y(p.rank)} r={p.week === shown.week ? 4.5 : 3} />
        ))}
        {points.filter((p) => (p.week - first) % labelEvery === 0 || p.week === last).map((p) => (
          <text key={"x" + p.week} class={"wlab" + (p.week === shown.week ? " son" : "")}
            x={x(p.week)} y={FH - 3} text-anchor="middle">{p.week}</text>
        ))}
        {points.map((p) => (
          <rect key={"h" + p.week} class="whit" x={x(p.week) - gap / 2} y={0}
            width={gap} height={base}
            onClick={() => setPick((was) => (was === p.week ? null : p.week))} />
        ))}
      </svg>
      <p class="wsays" aria-live="polite">{says}</p>
      {band && (
        <p class="pkey">
          <span><i class="kline" />proj finish</span>
          <span><i class="kseg k-rib80" />80% range</span>
        </p>
      )}
    </>
  );
}

/** what the season so far adds up to: his points, per game, and the games */
function SoFar({ rows }: { rows: WeekRow[] }) {
  const scored = rows.filter((r) => r.got !== null);

  if (!scored.length) {
    return null;
  }

  const total = scored.reduce((sum, r) => sum + r.got!, 0);
  const line = scored.reduce((sum, r) => sum + r.band.pts, 0);

  return (
    <div class="tiles key">
      <div class="tile"><i>points</i><b>{Math.round(total)}</b><span>{scored.length} games</span></div>
      <div class="tile"><i>per game</i><b>{(total / scored.length).toFixed(1)}</b></div>
      <div class="tile">
        <i>vs proj</i>
        <b>{total >= line ? "+" : "−"}{Math.abs((total - line) / scored.length).toFixed(1)}</b>
        <span>per game</span>
      </div>
    </div>
  );
}

/** whether the why tab has anything to say */
const hasWhy = (p: Player, plus: string[], minus: string[]) =>
  Boolean(p.sleeper || plus.length || minus.length);

type Pane = "week" | "ahead" | "behind" | "why";

const PANE_SAYS: Record<Pane, string> = {
  week: "this week", ahead: "projections", behind: "history", why: "why",
};

/** the sheet's tabs, a row of them under the figures that lead it */
function PaneTabs(
  { panes, on, onPane }: { panes: Pane[]; on: Pane; onPane: (pane: Pane) => void },
) {
  return (
    <div class="ptabs">
      <div class="seg" role="tablist" aria-label="player">
        {panes.map((pane) => (
          <button
            key={pane} role="tab" aria-selected={pane === on}
            class={pane === on ? "on" : ""} onClick={() => onPane(pane)}
          >
            {PANE_SAYS[pane]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PlayerSheet(props: Props) {
  const { p, teams } = props;
  const pays = props.pays ?? {};
  const rows = weekRowsOf(p, pays, props.boardPerCatch, props.thisWeek);
  // a week before the one being played is behind him, scored or missed
  const gone = (r: WeekRow) =>
    r.got !== null || (props.thisWeek !== undefined && r.week.w < props.thisWeek.week);
  const played = rows.filter(gone);
  const through = props.lastWeek ?? SEASON_WEEKS;
  const coming = rows.filter((r) => !gone(r) && r.week.w <= through);
  // the slate's week, played or not: it stays this week until the next
  // slate is out, so a man who played it has a week and not a bye
  const now = props.thisWeek
    ? rows.find((r) => r.week.w === props.thisWeek!.week)
    : undefined;
  // the weeks after this one, or from the first still to come on draft night
  const nextFrom = props.thisWeek ? props.thisWeek.week + 1 : (coming[0]?.week.w ?? 1);
  // the read on him in a few phrases, each said only where it says something
  const read = readOf({
    played: played.map((r) => ({ got: r.got, pts: r.band.pts })),
    next: rows.filter((r) => r.week.w >= nextFrom).slice(0, NEXT_WEEKS).map((r) => r.band.pts),
    ...(p.ppg !== undefined ? { ppg: p.ppg } : {}),
    work: workOf(p),
    ...(p.sleeper ? { claim: p.sleeper.score } : {}),
  });
  // the season is under way once a week is behind him or a slate is out;
  // before that the weeks ahead are his whole season, as August drew it
  const underWay = played.length > 0 || props.thisWeek !== undefined;
  const from = coming[0]?.week.w ?? through + 1;
  const ahead = weeksAheadOf(p, rows, from, through, props.status);
  const total = expectedOf(ahead);
  const rank = useMemo(() => {
    const field = props.field;

    if (!field) {
      return null;
    }

    const totals = field.players
      .filter((q) => q.position === p.position)
      .map((q) => {
        const its = weekRowsOf(q, pays, props.boardPerCatch, props.thisWeek
          ? { week: props.thisWeek.week, row: field.rows?.get(q.key) }
          : undefined);

        return {
          key: q.key,
          position: q.position,
          ev: expectedOf(weeksAheadOf(q, its, from, through, field.hurt?.[q.key])),
        };
      });

    // his own line is the one this card says, whatever the field had for him
    const mine = totals.find((t) => t.key === p.key);

    if (mine) {
      mine.ev = total;
    } else {
      totals.push({ key: p.key, position: p.position, ev: total });
    }

    return rankAhead(totals, p.key);
  }, [props.field, p, from, through, total]);

  const panes: Pane[] = [
    ...(props.thisWeek ? ["week" as const] : []),
    "ahead",
    ...(played.length ? ["behind" as const] : []),
    ...(hasWhy(p, props.plus, props.minus) ? ["why" as const] : []),
  ];
  const [pane, setPane] = useState<Pane>(props.thisWeek ? "week" : "ahead");
  const on = panes.includes(pane) ? pane : panes[0]!;

  const sheet = useSheet(props.onClose);
  const finish = useFinish(props.season, p.key, pays);
  // how hard each opponent is, for the colours on his fixtures
  const ratings = useTeamRatings(props.season);
  const math = lineMathOf(props.thisWeek?.row, props.thisWeek?.mix);

  return (
    <div id="overlay" class="open" onClick={props.onClose}>
      <div
        class="sheet acts" ref={sheet} role="dialog" aria-modal="true"
        aria-label={p.name} onClick={(e) => e.stopPropagation()}
      >
        {/* the close button and the share button side by side in the
            corner, a set gap apart. The share button used to float
            beside the close button, and on a phone the close button,
            which stays put as the sheet scrolls, is drawn further in than
            it is laid out, so the share button sat under its edge */}
        <div class="sheetacts">
          <button class="close" aria-label="close" onClick={props.onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <ShareButton
            label="share" only
            onShare={() => sharePlayer(layoutPlayer({
              name: p.name, position: p.position, team: p.team, league: props.league,
              thisWeek: props.thisWeek ? { week: props.thisWeek.week, row: now } : undefined,
              ppg: p.ppg, ahead: underWay ? ahead : undefined, rank,
              playoffFrom: props.playoffFrom,
            }))}
          />
        </div>
        <h3>{p.name}</h3>
        <div class="psub">
          <div class="sub">{p.position} &middot; {p.team ?? "no team"}</div>
        </div>
        {read.length > 0 && (
          <div class="read" aria-label="the read">
            {read.map((chip) => (
              <span class={"rchip " + chip.tone} key={chip.says}>{chip.says}</span>
            ))}
          </div>
        )}

        <KeyTiles p={p} teams={teams} now={now} thisWeek={props.thisWeek} />
        {panes.length > 1 && <PaneTabs panes={panes} on={on} onPane={setPane} />}

        <div class="ppane" role={panes.length > 1 ? "tabpanel" : undefined}>
          {on === "week" && (
            <>
              {now
                ? <WeekShape row={now} position={p.position} />
                : <p class="hint">No game in week {props.thisWeek?.week}: his bye.</p>}
              {now && math && props.thisWeek?.row && (
                <LineSum
                  math={math} row={props.thisWeek.row} position={p.position}
                  inLeague={props.league !== undefined}
                />
              )}
              {now && now.got === null && (
                <Matchup
                  ratings={ratings} position={p.position}
                  team={props.thisWeek?.row?.team || p.team || undefined}
                  opponent={props.thisWeek?.row?.opponent}
                />
              )}
              <RecentForm rows={played} position={p.position} />
            </>
          )}
          {on === "ahead" && (
            <>
              {underWay
                ? (
                  <AheadSum
                    weeks={ahead} position={p.position} rank={rank}
                    playoffFrom={props.playoffFrom}
                  />
                )
                : <Season p={p} />}
              <ComingWeeks
                weeks={ahead} thisWeek={props.thisWeek} position={p.position} ratings={ratings}
              />
            </>
          )}
          {on === "behind" && (
            <>
              <SoFar rows={played} />
              <SeasonPath rows={played} position={p.position} />
              <FinishPath points={finish} position={p.position} />
              <PlayedWeeks rows={played} position={p.position} />
            </>
          )}
          {on === "why" && <Why p={p} plus={props.plus} minus={props.minus} />}
        </div>
      </div>
    </div>
  );
}
