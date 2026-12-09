/** How the draft went, for every team and then pick by pick for yours. */

import type { Player } from "../lib/scoring.ts";
import type { League } from "../lib/providers.ts";
import {
  fillLineup, gradesFor, keyForPick, marketCurve,
} from "../lib/draftRating.ts";
import {
  roomFor, sharePicks, shareTeams, type TeamShare, type Took,
} from "../lib/draftShare.ts";
import { draftOutcomes, playersAt, type PickOutcome } from "../lib/draftOutcome.ts";
import { asRound } from "../lib/picks.ts";
import type { Pick } from "./Draft.tsx";
import { useMemo } from "preact/hooks";

/** the same draw as the draft board, so a pick reads here as it read there */
const WEEKS_DRAWN = 6000;

interface Props {
  board: Player[];
  byKey: Map<string, Player>;
  league: League;
  /** every pick that was made, when the provider could say */
  made: Pick[];
}

function pct(share: number): string {
  return `${(100 * share).toFixed(0)}%`;
}

function signed(share: number, places = 1): string {
  const text = (100 * share).toFixed(places);

  return share > 0 ? `+${text}` : text;
}

/** a team's name, with its best three players under it in small print */
function TeamCell({ owner, starters }: { owner: string; starters: { p: Player }[] }) {
  return (
    <td>
      {owner}
      {starters.length > 0 && (
        <span class="sub">{starters.slice(0, 3).map((s) => s.p.name).join(", ")}</span>
      )}
    </td>
  );
}

function TeamRow(
  { team, at, grade, mine, starters }:
  {
    team: TeamShare; at: number; grade: string; mine: boolean;
    starters: { p: Player }[];
  },
) {
  return (
    <tr class={mine ? "on" : ""}>
      <td>{at}</td>
      <TeamCell owner={team.owner} starters={starters} />
      <td>{grade}</td>
      <td class="num">{pct(team.wins)}</td>
      <td class="num">{pct(team.expected)}</td>
    </tr>
  );
}

function NowTeamRow(
  { team, at, grade, mine, sinceDraft, starters }:
  {
    team: TeamShare; at: number; grade: string; mine: boolean;
    sinceDraft: number; starters: { p: Player }[];
  },
) {
  return (
    <tr class={mine ? "on" : ""}>
      <td>{at}</td>
      <TeamCell owner={team.owner} starters={starters} />
      <td>{grade}</td>
      <td class="num">{pct(team.wins)}</td>
      <td class="num">{signed(sinceDraft, 0)}%</td>
    </tr>
  );
}

/** a points total said whole, with its sign when it is a difference */
const pointsSays = (n: number, sign = false) =>
  (sign && Math.round(n) > 0 ? "+" : Math.round(n) < 0 ? "−" : "") + Math.abs(Math.round(n));

/** one pick against its spot: "Zay Flowers (5.03) scored 146, 40 more than the receivers drafted nearest to him" */
function pickSays(t: PickOutcome, size: number): string {
  const by = Math.round(t.scored - t.par);
  const than = by >= 0 ? `${by} more than` : `${-by} fewer than`;

  return `${t.p.name} (${asRound(t.at, size)}) scored ${Math.round(t.scored)}, ` +
    `${than} the ${playersAt(t.p.position)} drafted nearest to him`;
}

/**
 * What each team's picks have scored this season against what players
 * drafted around the same spots scored, graded on the difference per
 * pick, with your own best and worst pick said in full.
 */
function TurnedOut({ outcomes, league }: {
  outcomes: ReturnType<typeof draftOutcomes>;
  league: League;
}) {
  const grades = gradesFor(outcomes.map((t) => ({
    owner: t.owner, perPick: t.over / Math.max(1, t.picks.length),
  })));
  const mine = outcomes.find((t) => t.owner === league.team);

  return (
    <>
      <h2>how the picks turned out</h2>
      <p class="hint">
        Points each team's picks have scored this season, against the players at the
        same position drafted nearest to each pick. Kickers and defences are left out.
      </p>
      <table class="rating outcome">
        <thead>
          <tr>
            <th>#</th><th>team</th><th>grade</th><th class="num">points</th>
            <th class="num">vs similar picks</th>
          </tr>
        </thead>
        <tbody>
          {outcomes.map((t, i) => (
            <tr key={t.owner} class={t.owner === league.team ? "on" : ""}>
              <td>{i + 1}</td>
              <td>
                {t.owner}
                {t.best && (
                  <span class="sub">
                    best: {t.best.p.name} {pointsSays(t.best.scored - t.best.par, true)}
                  </span>
                )}
              </td>
              <td>{grades.get(t.owner) ?? "C"}</td>
              <td class="num">{pointsSays(t.scored)}</td>
              <td class="num">{pointsSays(t.over, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {mine?.best && (
        <p class="hint">
          Your best pick: {pickSays(mine.best, league.size)}.
          {mine.worst && <> Your worst: {pickSays(mine.worst, league.size)}.</>}
        </p>
      )}
    </>
  );
}

export function DraftRating(props: Props) {
  const { league, board, byKey } = props;
  const curve = marketCurve(board);
  /**
   * Built from the picks that were made rather than from the rosters,
   * because a roster read afterwards has the free agents somebody took
   * the moment the draft ended, and those were nobody's pick. The
   * rosters are the fallback for a league whose provider cannot say
   * what happened pick by pick.
   */
  const drafted = new Map<string, Took[]>();
  const kept: Took[] = [];
  /**
   * The picks the board has no player for, so a reader knows a team was
   * rated on fewer picks than it made. Left silent, a side that took a
   * player the board spells differently was rated as if it had skipped
   * the turn.
   */
  const unmatched: Pick[] = [];

  for (const pick of props.made) {
    const p = byKey.get(keyForPick(pick));

    if (!p) {
      unmatched.push(pick);
      continue;
    }

    const one: Took = { at: pick.overall, p, kept: pick.keeper };
    drafted.set(pick.who, [...(drafted.get(pick.who) ?? []), one]);

    if (pick.keeper) {
      kept.push(one);
    }
  }

  const teams = drafted.size > 0
    ? [...drafted.entries()].map(([owner, players]) => ({ owner, took: players }))
    : league.allRosters.map((r) => ({
        owner: r.owner,
        took: r.keys
          .map((m, i) => ({ at: r.picks[i] ?? 999, p: byKey.get(m.key), kept: false }))
          .filter((x): x is Took => Boolean(x.p)),
      }));
  const mine = props.made
    .filter((pick) => pick.mine)
    .map((pick) => ({
      at: pick.overall,
      p: byKey.get(keyForPick(pick)),
      kept: pick.keeper,
    }))
    .filter((x): x is Took => Boolean(x.p));
  /**
   * Drawn once a league, not once a render. Twelve rosters and a
   * replayed draft come to about half a second, which is fine on
   * opening the page and not on every keystroke elsewhere.
   */
  const { rated, picks, nowRated, sinceDraft, outcomes } = useMemo(() => {
    const room = roomFor(board, league.slots, league.size, WEEKS_DRAWN);
    const everyPick = [...drafted.values()].flat();
    const rated = shareTeams(teams, board, league.slots, room);
    const draftedWins = new Map(rated.map((t) => [t.owner, t.wins]));
    /**
     * A player kept off the board today was never assigned a turn, so he
     * is priced as if taken one pick past the last one anybody made.
     */
    const lastPick = Math.max(0, ...everyPick.map((t) => t.at)) + 1;
    const nowTeams = league.allRosters.length > 0 && drafted.size > 0
      ? league.allRosters.map((r) => {
          const at = new Map(
            (drafted.get(r.owner) ?? []).map((t) => [t.p.key, t.at]));

          return {
            owner: r.owner,
            took: r.keys
              .map((m) => byKey.get(m.key))
              .filter((p): p is Player => Boolean(p))
              .map((p) => ({ at: at.get(p.key) ?? lastPick, p, kept: false })),
          };
        })
      : [];
    // by what it wins today, since the slots it drafted from are history
    const nowRated = shareTeams(nowTeams, board, league.slots, room)
      .sort((a, b) => b.wins - a.wins);
    const sinceDraft = new Map(
      nowRated.map((t) => [t.owner, t.wins - (draftedWins.get(t.owner) ?? t.wins)]));

    return {
      rated,
      picks: sharePicks(mine, everyPick, board, league.slots, room),
      nowRated,
      sinceDraft,
      outcomes: drafted.size > 0 ? draftOutcomes(teams, board, league.pays ?? {}) : [],
    };
  }, [board, league, props.made]);
  const grades = gradesFor(rated.map((t) => ({ owner: t.owner, perPick: t.over })));
  const startersOf = new Map(teams.map((t) =>
    [t.owner, fillLineup(t.took.map((x) => x.p), league.slots, curve).starters]));
  const nowGrades = gradesFor(
    nowRated.map((t) => ({ owner: t.owner, perPick: t.wins })));
  const nowStartersOf = new Map(
    (league.allRosters.length > 0 && drafted.size > 0 ? league.allRosters : [])
      .map((r) => [
        r.owner,
        fillLineup(
          r.keys.map((m) => byKey.get(m.key)).filter((p): p is Player => Boolean(p)),
          league.slots, curve,
        ).starters,
      ]));

  if (rated.length === 0) {
    return (
      <div class="empty">
        {league.name} has no rosters yet, so there is nothing to grade.
        Open the league again after the draft.
      </div>
    );
  }

  return (
    <>
      {drafted.size === 0 && <p class="hint">Graded on rosters: this league has no record of each pick.</p>}

      <p class="hint">
        How often the roster each team drafted wins a week against a typical team.
        Expected is what rosters from the same draft slots usually win.
      </p>
      <table class="rating">
        <thead>
          <tr>
            <th>#</th><th>team</th><th>grade</th><th class="num">win %</th>
            <th class="num">expected</th>
          </tr>
        </thead>
        <tbody>
          {rated.map((team, i) => (
            <TeamRow
              key={team.owner}
              team={team}
              at={i + 1}
              grade={grades.get(team.owner) ?? "C"}
              mine={team.owner === league.team}
              starters={startersOf.get(team.owner) ?? []}
            />
          ))}
        </tbody>
      </table>

      {unmatched.length > 0 && (
        <div class="empty">
          <b>{unmatched.length} {unmatched.length === 1 ? "pick" : "picks"}</b>
          {" "}{unmatched.length === 1 ? "is" : "are"} not on our board, so{" "}
          {unmatched.length === 1 ? "that team is" : "those teams are"} graded
          on their other picks:{" "}
          {unmatched.map((pick) =>
            `${pick.name} (${pick.position}, ${pick.who}, ${asRound(pick.overall, league.size)})`)
            .join(", ")}.
        </div>
      )}

      {nowRated.length > 0 && (
        <>
          <h2>rosters today</h2>

          <p class="hint">
            The same for the rosters as they stand today, and how far each win % has
            moved since the draft.
          </p>
          <table class="rating">
            <thead>
              <tr>
                <th>#</th><th>team</th><th>grade</th><th class="num">win %</th>
                <th class="num">since the draft</th>
              </tr>
            </thead>
            <tbody>
              {nowRated.map((team, i) => (
                <NowTeamRow
                  key={team.owner}
                  team={team}
                  at={i + 1}
                  grade={nowGrades.get(team.owner) ?? "C"}
                  mine={team.owner === league.team}
                  sinceDraft={sinceDraft.get(team.owner) ?? 0}
                  starters={nowStartersOf.get(team.owner) ?? []}
                />
              ))}
            </tbody>
          </table>
        </>
      )}

      {outcomes.length > 0 && <TurnedOut outcomes={outcomes} league={league} />}
    </>
  );
}

/**
 * Your own draft, pick by pick. It lives under your roster rather than
 * under the league, since it is about you and the league tab is about
 * everybody else.
 */
export function MyDraftPicks(props: Props) {
  const { league, board, byKey } = props;

  const picks = useMemo(() => {
    const drafted: Took[] = [];
    const mine: Took[] = [];

    for (const pick of props.made) {
      const p = byKey.get(keyForPick(pick));

      if (!p) {
        continue;
      }

      const one: Took = { at: pick.overall, p, kept: pick.keeper };
      drafted.push(one);

      if (pick.mine) {
        mine.push(one);
      }
    }

    const room = roomFor(board, league.slots, league.size, WEEKS_DRAWN);

    return sharePicks(mine, drafted, board, league.slots, room);
  }, [board, league, props.made]);

  if (picks.length === 0) {
    return (
      <div class="empty">
        This league has no record of each pick, so there is nothing to
        replay.
      </div>
    );
  }

  return (
    <>
      <table class="rating">
            <thead>
              <tr>
                <th>pick</th><th>player</th><th>adp</th>
                <th>vs adp</th><th>added</th><th>we would have taken</th>
              </tr>
            </thead>
            <tbody>
              {picks.map((pick) => (
                <tr key={pick.at}>
                  <td>
                    {asRound(pick.at, league.size)}
                    {pick.kept ? <i class="kept"> kept</i> : ""}
                  </td>
                  <td>{pick.p.name} <i>{pick.p.position}</i></td>
                  <td>
                    {pick.p.adp == null
                      ? "none"
                      : asRound(Math.round(pick.p.adp), league.size)}
                  </td>
                  <td>
                    {pick.p.adp == null
                      ? ""
                      : pick.at - pick.p.adp > 0
                      ? `${(pick.at - pick.p.adp).toFixed(0)} late`
                      : `${(pick.p.adp - pick.at).toFixed(0)} early`}
                  </td>
                  <td>{signed(pick.share.added, 2)}</td>
                  <td>
                    {pick.best
                      ? `${pick.best.p.name} ${signed(pick.best.share.added, 2)}`
                      : "same pick"}
                  </td>
                </tr>
              ))}
        </tbody>
      </table>
    </>
  );
}
