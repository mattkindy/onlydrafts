/**
 * One week, ranked, so you can look a player up.
 *
 * The table is everybody the model has a number for, not only your own
 * players. Your own are marked and there is a switch to hide the rest.
 *
 * Compare mode is for the question people actually ask, which is not
 * "how many points" but "which of these two". The bands it reports come
 * from the pair bench and are printed with the answer, so a two point
 * gap is not read as if it settled anything.
 */

import { Fragment } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import {
  hurtWord, isSplit, onRoster, splitBy, splitNote, verdict, SPLIT_AT,
  STARTER_OUT_AT, type Slate, type SlateRow,
} from "../lib/slate.ts";
import type { Listed } from "../lib/availability.ts";
import { mixSays } from "../lib/mixNote.ts";
import { normalizeName } from "../lib/store.ts";
import { DEFENCE_COLUMNS, defenceTable, placeTone } from "../lib/teamRatings.ts";
import { searchMatches } from "../lib/teamNames.ts";
import { injuryBadge } from "./Draft.tsx";
import { WeatherMark } from "./WeatherMark.tsx";
import { Reading } from "./Reading.tsx";
import { useTeamRatings } from "./useTeamRatings.ts";

const POSITIONS = ["ALL", "QB", "RB", "WR", "TE"];

interface Props {
  slate: Slate | null;
  /**
   * The same week with the injury report's rulings applied. The slate says who
   * the table lists; this says what each of them is worth.
   */
  rows: Map<string, SlateRow>;
  /** the players on your team, or nothing when no league is connected */
  roster: Set<string> | null;
  listed: Map<string, Listed>;
}

/** what the injury report and his side's injuries say about one player */
function Chips({ row, his }: { row: SlateRow; his: Listed | undefined }) {
  const badge = injuryBadge(hurtWord(his, row));
  const chance = row.playChance;
  // the word alone does not say why his number moved, so the chance rides
  // along with it
  const marked = chance !== undefined && chance > 0 && chance < 1;
  const odds = marked ? ` · ${Math.round(chance! * 100)}% to play` : "";
  const why = marked
    ? `. About ${Math.round(chance! * 100)}% of players with this status ` +
      "end up playing, and his projection is lowered to match"
    : "";

  return (
    <>
      <WeatherMark row={row} />
      {badge && (
        <span class={"badge " + badge.badgeHow} title={badge.badgeTitle + why}>
          {badge.badge + odds}
        </span>
      )}
      {row.questionable && !badge && (
        <span class="badge warn" title={"listed questionable this week" + why}>
          {"questionable" + odds}
        </span>
      )}
      {row.gamesMissedRecent > 0 && (
        <span
          class="badge even"
          title={`he has missed ${row.gamesMissedRecent} of the last few games`}
        >
          missed {row.gamesMissedRecent} {row.gamesMissedRecent === 1 ? "game" : "games"}
        </span>
      )}
      {row.absenceShare >= STARTER_OUT_AT && (
        <span
          class="badge even"
          title={`about ${Math.round(row.absenceShare * 100)}% of his team's ` +
            "usual touches are out this week, so more may go to him"}
        >
          starter out
        </span>
      )}
    </>
  );
}

/** floor to ceiling, with what he is projected for marked inside it */
function Spread({ row, max }: { row: SlateRow; max: number }) {
  const pct = (v: number) => Math.max(0, Math.min(100, (v / max) * 100));

  return (
    <span
      class="fc"
      title={`${row.floor.toFixed(1)} in a bad week, ` +
        `${row.ceiling.toFixed(1)} in a good one`}
    >
      <u style={{ left: pct(row.floor) + "%", right: (100 - pct(row.ceiling)) + "%" }} />
      <b style={{ left: pct(row.blend) + "%" }} />
    </span>
  );
}

function Compare({ pair }: { pair: [SlateRow, SlateRow] }) {
  const [a, b] = pair;
  const call = verdict(a, b);
  const at = useRef<HTMLDivElement>(null);

  // the comparison opens above the table, out of sight of the row just
  // tapped, so the page goes to it
  useEffect(() => {
    at.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [a.playerId, b.playerId]);

  return (
    <div class="clock" ref={at}>
      <div class="big">{call.says}</div>
      <div class="sub">
        {call.start
          ? `${call.start.name} ahead by ${call.gap.toFixed(1)} points`
          : `${call.gap.toFixed(1)} points apart`}
      </div>
      {/* each name on a line of its own above his numbers, since seven
          columns beside a name wrapped it to three lines on a phone */}
      <table class="line cmp">
        <thead>
          <tr>
            <th>opp</th>
            <th>blend</th>
            <th>ours</th>
            <th>sleeper</th>
            <th>espn</th>
            <th>floor</th>
            <th>ceiling</th>
          </tr>
        </thead>
        <tbody>
          {pair.map((row) => (
            <Fragment key={row.playerId}>
              <tr class="cname">
                <th colSpan={7} scope="rowgroup">{row.name}</th>
              </tr>
              <tr>
                <td>{row.home ? "" : "@"}{row.opponent}</td>
                <td><b>{row.blend.toFixed(1)}</b></td>
                <td>{row.ours.toFixed(1)}</td>
                <td>{row.sleeper === null ? "-" : row.sleeper.toFixed(1)}</td>
                <td>{row.espn === undefined ? "-" : row.espn.toFixed(1)}</td>
                <td>{row.floor.toFixed(1)}</td>
                <td>{row.ceiling.toFixed(1)}</td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Every defence's place against each position, folded away under the
 * week's ranks for a reader weighing a matchup. It follows the position
 * the table above is filtered to, toughest first. The numbers carry the
 * places and the tint only picks out the two ends.
 */
function Defences({ season, sortBy }: { season: number; sortBy: string }) {
  const file = useTeamRatings(season);

  if (!file) {
    return null;
  }

  const rows = defenceTable(file, sortBy);

  return (
    <details class="dfold">
      <summary>how each defence has played</summary>
      <p class="hint">
        Each defence's place against a position going into week {file.week},
        out of {rows.length}. 1 is the toughest. Against quarterbacks it is
        every pass play and against backs it is the run. Places allow for the
        offences each defence has faced. They describe a matchup and are not
        added to the projections, which already allow for the opponent.
      </p>
      <p class="pkey">
        <span><i class="kseg k-tough" />toughest quarter</span>
        <span><i class="kseg k-soft" />softest quarter</span>
      </p>
      <div class="scroll">
        <table class="dvs">
          <thead>
            <tr>
              <th>defence</th>
              {DEFENCE_COLUMNS.map((column) => (
                <th class="n" key={column.position}>vs {column.position}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.team}>
                <th>{row.team}</th>
                {DEFENCE_COLUMNS.map((column) => {
                  const rank = row.places[column.position]!;

                  return (
                    <td class={("n " + placeTone(rank, rows.length)).trim()} key={column.position}>
                      {rank}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** how the blend column is made, for a reader adding up the numbers beside it */
function BlendNote({ slate }: { slate: Slate }) {
  const says = mixSays(slate.mix);

  if (says.length === 0) {
    return null;
  }

  return (
    <details class="dfold">
      <summary>how the blend is made</summary>
      <p class="hint">{says.join(" ")}</p>
    </details>
  );
}

export function WeekRanks({ slate, rows: priced, roster, listed }: Props) {
  const [posFilter, setPosFilter] = useState("ALL");
  const [query, setQuery] = useState("");
  const [mineOnly, setMineOnly] = useState(false);
  const [picks, setPicks] = useState<SlateRow[]>([]);

  const rows = useMemo(() => {
    // the slate decides who is listed, and the priced map what he is worth,
    // so a player ruled out sinks to the bottom rather than leaving the table
    const all = (slate?.rows ?? [])
      .map((row) => priced.get(normalizeName(row.name)) ?? row);
    const wanted = query.trim();

    return all
      .filter((row) => posFilter === "ALL" || row.position === posFilter)
      .filter((row) => !mineOnly || onRoster(roster, row))
      .filter((row) => searchMatches(row, wanted))
      .sort((a, b) => b.blend - a.blend);
  }, [slate, priced, posFilter, mineOnly, query, roster]);

  const max = Math.max(1, ...rows.map((row) => row.ceiling));

  /**
   * Two players, and only two players at the same position. Picking somebody
   * else's position starts the comparison over on him rather than
   * refusing the click, since a refusal with no explanation reads as a
   * broken button.
   */
  const pick = (row: SlateRow) => {
    setPicks((held) => {
      if (held.some((h) => h.playerId === row.playerId)) {
        return held.filter((h) => h.playerId !== row.playerId);
      }

      const first = held[0];

      if (!first || first.position !== row.position) {
        return [row];
      }

      return [first, row];
    });
  };

  const pair: [SlateRow, SlateRow] | null =
    picks.length === 2 ? [picks[0]!, picks[1]!] : null;

  return (
    <>
      <div class="controls">
        <span class="chips">
          {POSITIONS.map((where) => (
            <button
              key={where}
              class={where === posFilter ? "on" : ""}
              onClick={() => setPosFilter(where)}
            >
              {where.toLowerCase()}
            </button>
          ))}
          {roster && (
            <button
              class={mineOnly ? "on" : ""}
              onClick={() => setMineOnly((on) => !on)}
            >
              my roster
            </button>
          )}
        </span>

        <input
          class="find"
          type="search"
          placeholder="find a name"
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />

        {picks.length > 0 && (
          <button class="quiet" onClick={() => setPicks([])}>
            clear comparison
          </button>
        )}
      </div>

      {!slate && <Reading>loading the week...</Reading>}

      {pair && <Compare pair={pair} />}

      {picks.length === 1 && (
        <p class="hint">
          Pick another {picks[0]!.position} to compare with {picks[0]!.name}.
        </p>
      )}

      {slate && (
        <>
          <p class="pkey">
            <span><i class="kseg k-split" />{SPLIT_AT}+ pts off Sleeper</span>
            <span>tap two to compare</span>
          </p>

          {/* over the table, since the table runs to every player in the week */}
          <div class="folds">
            <BlendNote slate={slate} />
            <Defences season={slate.season} sortBy={posFilter} />
          </div>

          <div class="scroll">
            <table class="ranks">
              <thead>
                <tr>
                  <th>player</th>
                  <th>team</th>
                  <th>opp</th>
                  {/* the number the table is sorted by comes first, since
                      a phone shows one number before the table scrolls */}
                  <th class="n">blend</th>
                  <th class="n">ours</th>
                  <th class="n">sleeper</th>
                  <th class="n">espn</th>
                  <th>floor to ceiling</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const chosen = picks.some((h) => h.playerId === row.playerId);

                  return (
                    <tr
                      key={row.playerId}
                      class={[
                        onRoster(roster, row) ? "mine" : "",
                        isSplit(row) ? "split" : "",
                        chosen ? "picked" : "",
                      ].filter(Boolean).join(" ")}
                      title={isSplit(row) ? splitNote(row) : undefined}
                      onClick={() => pick(row)}
                    >
                      <td>
                        <span class="who">{row.name}</span>{" "}
                        <span class="pos">{row.position}</span>
                        <Chips
                          row={row}
                          his={listed.get(normalizeName(row.name))}
                        />
                      </td>
                      <td>{row.team}</td>
                      <td>{row.home ? "" : "@"}{row.opponent}</td>
                      <td class="n"><b>{row.blend.toFixed(1)}</b></td>
                      <td class="n">{row.ours.toFixed(1)}</td>
                      <td class="n">
                        {row.sleeper === null ? "-" : row.sleeper.toFixed(1)}
                        {isSplit(row) && (
                          <span class={"chip " + (splitBy(row) > 0 ? "up" : "down")}>
                            {splitBy(row) > 0 ? "+" : ""}
                            {splitBy(row).toFixed(1)}
                          </span>
                        )}
                      </td>
                      <td class="n">
                        {row.espn === undefined ? "-" : row.espn.toFixed(1)}
                      </td>
                      <td><Spread row={row} max={max} /></td>
                      <td class="mark">{chosen ? "•" : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rows.length === 0 && (
            <div class="empty">Nobody here matches that.</div>
          )}
        </>
      )}
    </>
  );
}
