/**
 * The playoffs as the seasons played out see them: how far each team
 * goes, where it is likely to be seeded, and the games most likely to
 * come up in each round.
 *
 * The playoff chances above say who gets in. Once the race is down to a
 * few weeks the question a league argues over is the bracket: who you are
 * likely to meet, whether you sit out the first round, and what your
 * chance is of finishing in the money. All of it comes from the same
 * seasons, so the numbers here and the list above always agree.
 */

import {
  bracketField, likelyGames, roundName, shareCell as cell, usualSeed,
} from "../lib/bracket.ts";
import type { BracketGame, PlayoffOdds } from "../lib/seasonStats.ts";
import { pct } from "./Advice.tsx";
import { ShareButton } from "./ShareButton.tsx";

export { roundName };

export function Bracket({ odds, games, rounds, playoffTeams, reseed, mine, onShareGames }: {
  odds: PlayoffOdds[];
  games: BracketGame[][];
  rounds: number;
  playoffTeams: number;
  reseed: boolean;
  mine: string;
  /** turns the likeliest games into a picture for the league chat */
  onShareGames?: (() => void) | undefined;
}) {
  const byes = 2 ** rounds - playoffTeams;
  // reach[r] is alive at the start of round r, so the columns after the
  // first are the rounds a team plays its way into, and the last the title
  const columns = Array.from({ length: rounds }, (_, r) => r + 1);
  const withThird = odds.some((o) => o.third !== undefined);
  const { inIt, out } = bracketField(odds);
  const me = odds.find((o) => o.owner === mine);
  const named = (r: number) => r === rounds ? "title" : roundName(r, rounds, byes > 0);

  return (
    <div class="brk rhythm">
      <p class="hint">
        {playoffTeams} teams{byes > 0 ? `, the top ${byes} sitting out the first round` : ""},{" "}
        {reseed ? "reseeded after each round" : "on a fixed bracket"}.
      </p>

      {me && me.playoffs >= 0.0005 && me.reach && (
        <p class="brkme">
          <b>You</b>{" "}
          {[
            `in ${pct(me.playoffs)}`,
            ...columns.map((r) => `${named(r)} ${pct(me.reach![r] ?? 0)}`),
          ].join(" → ")}
          {withThird && (
            <>
              {" · "}top 3 {pct((me.champion ?? 0) + (me.second ?? 0) + (me.third ?? 0))}
            </>
          )}
        </p>
      )}

      <div class="scroll">
        <table class="rating stats brkodds">
          <thead>
            <tr>
              <th>team</th>
              <th title="the seed the team lands on most often">seed</th>
              <th title="how often the team makes the playoffs">in</th>
              {columns.map((r) => (
                <th key={r} title={r === rounds
                  ? "how often the team wins the final"
                  : `how often the team plays in the ${named(r)}`}
                >
                  {r === rounds ? "title" : named(r).replace("final", "fin.")}
                </th>
              ))}
              {withThird && (
                <th title="how often the team finishes first, second or third">top 3</th>
              )}
            </tr>
          </thead>
          <tbody>
            {inIt.map((o) => {
              const usual = usualSeed(o.seeds);

              return (
                <tr key={o.owner} class={o.owner === mine ? "on" : ""}>
                  <td>{o.owner}</td>
                  <td>
                    {usual ? usual.seed : "–"}
                    {usual && <small>{pct(usual.share)}</small>}
                  </td>
                  <td>{cell(o.playoffs)}</td>
                  {columns.map((r) => <td key={r}>{cell(o.reach?.[r])}</td>)}
                  {withThird && (
                    <td>{cell((o.champion ?? 0) + (o.second ?? 0) + (o.third ?? 0))}</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {out.length > 0 && <p class="hint">Out in every season: {out.join(", ")}.</p>}

      <div class="brkhead">
        <h3>most likely matchups</h3>
        {onShareGames && <ShareButton label="share" onShare={onShareGames} />}
      </div>
      {games.map((round, r) => {
        const shown = likelyGames(round);

        return shown.length > 0 && (
          <div class="brkround" key={r}>
            <i>{roundName(r, rounds, byes > 0)}</i>
            {shown.map((g) => {
              const favourite = g.aWins >= 0.5 ? g.a : g.b;
              const edge = Math.max(g.aWins, 1 - g.aWins);

              return (
                <div
                  key={g.a + g.b}
                  class={"brkgame" + (g.a === mine || g.b === mine ? " on" : "")}
                >
                  <span>{g.a} v {g.b}</span>
                  <small>
                    {pct(g.share)} of seasons · {favourite} {pct(edge)}
                  </small>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
