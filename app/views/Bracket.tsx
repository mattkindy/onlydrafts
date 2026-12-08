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

import type { BracketGame, PlayoffOdds } from "../lib/seasonStats.ts";
import { pct } from "./Advice.tsx";

/**
 * What a round is called, counted back from the final, since a league
 * calls its last game the final whether its bracket has two rounds or
 * four. The round a short field's top seeds sit out is the wild card
 * round, which is what most leagues call it.
 */
export function roundName(round: number, rounds: number, byes: boolean): string {
  const fromEnd = rounds - round;

  if (fromEnd === 1) {
    return "final";
  }

  if (fromEnd === 2) {
    return "semifinal";
  }

  if (round === 0 && byes) {
    return "wild card";
  }

  return fromEnd === 3 ? "quarterfinal" : `round ${round + 1}`;
}

/** a share as a cell, with nothing written where it never happens */
const cell = (share: number | undefined) =>
  share === undefined ? "" : share < 0.0005 ? "–" : pct(share);

/** the seed a team lands on most often, and how often */
function usualSeed(seeds: number[] | undefined): { seed: number; share: number } | null {
  if (!seeds?.length) {
    return null;
  }

  const best = seeds.reduce((top, share, k) => share > seeds[top]! ? k : top, 0);

  return seeds[best]! > 0 ? { seed: best + 1, share: seeds[best]! } : null;
}

/** the likeliest games of a round worth a line, so a long tail is not a list */
const SHOWN_GAMES = 3;
const GAME_FLOOR = 0.05;

export function Bracket({ odds, games, rounds, playoffTeams, reseed, mine }: {
  odds: PlayoffOdds[];
  games: BracketGame[][];
  rounds: number;
  playoffTeams: number;
  reseed: boolean;
  mine: string;
}) {
  const byes = 2 ** rounds - playoffTeams;
  // reach[r] is alive at the start of round r, so the columns after the
  // first are the rounds a team plays its way into, and the last the title
  const columns = Array.from({ length: rounds }, (_, r) => r + 1);
  const withThird = odds.some((o) => o.third !== undefined);
  const inIt = odds.filter((o) => o.playoffs >= 0.0005)
    .sort((a, b) => (b.champion ?? 0) - (a.champion ?? 0) || b.playoffs - a.playoffs);
  const out = odds.filter((o) => o.playoffs < 0.0005).map((o) => o.owner);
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

      <h3>most likely matchups</h3>
      {games.map((round, r) => {
        const shown = round.filter((g) => g.share >= GAME_FLOOR).slice(0, SHOWN_GAMES);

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
