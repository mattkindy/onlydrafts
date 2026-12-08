/**
 * The playoffs as the seasons played out see them, drawn as a bracket.
 *
 * The playoff chances above say who gets in. Once the race is down to a
 * few weeks the question a league argues over is the bracket: who you are
 * likely to meet, whether you sit out the first round, and what your
 * chance is of finishing in the money.
 *
 * The bracket is today's seeds played forward with every favourite
 * winning, which is one path through it and is labelled as one. Tapping
 * a team lights its path and puts its odds across every season under
 * the bracket: how far it gets, and who it is likeliest to meet. Every
 * team's odds and each round's likeliest games are in a fold below, so
 * the page opens on the picture and not on a table.
 */

import { useState } from "preact/hooks";
import {
  bracketAhead, bracketField, likelyGames, placeBracket, roundName, shareCell as cell,
  usualSeed, GAME_FLOOR, type AheadGame, type PlacedGame,
} from "../lib/bracket.ts";
import type { BracketGame, PlayoffOdds } from "../lib/seasonStats.ts";
import { pct, pctPair } from "./Advice.tsx";
import { ShareButton } from "./ShareButton.tsx";
import { ordinal } from "./Standings.tsx";

export { roundName };

/** the likeliest opponents a round gets a line for, so the list stays short */
const SHOWN_OPPONENTS = 2;

/**
 * How often a game comes up, said so it reads on its own, in whole
 * percents so it fits beside the round's name on a phone. It never says
 * 100% for a game that sometimes does not happen, nor 0% for one that does.
 */
export function comesUp(share: number): string {
  if (share >= 0.9995) {
    return "every season";
  }

  if (share < 0.005) {
    return share < 0.0005 ? "almost never" : "<1% of seasons";
  }

  return `${Math.min(99, Math.round(100 * share))}% of seasons`;
}

/** a round's name short enough to share a card's top line with how often the game comes up */
const shortRound = (name: string) =>
  name.replace("quarterfinal", "quarters").replace("semifinal", "semis");

/** one game: the round, how often it comes up, and both sides' chances */
function GameCard({ g, rounds, byes, picked, onPick }: {
  g: AheadGame;
  rounds: number;
  byes: boolean;
  picked: string;
  onPick: (owner: string) => void;
}) {
  const [highSays, lowSays] = g.highWins === null ? ["–", "–"] : pctPair(g.highWins);
  const sides = [
    { team: g.high, says: highSays },
    ...(g.low ? [{ team: g.low, says: lowSays }] : []),
  ];

  return (
    <div class={"bkgame" + (sides.some((s) => s.team.owner === picked) ? " on" : "")}>
      <div class="bkcap">
        <span>{shortRound(roundName(g.round, rounds, byes))}</span>
        <span>{comesUp(g.share)}</span>
      </div>
      {sides.map(({ team, says }) => (
        <button
          type="button"
          key={team.owner}
          class={"bkteam" + (team.owner === picked ? " on" : "") +
            (team.owner === g.winner.owner ? " won" : "")}
          aria-pressed={team.owner === picked}
          onClick={() => onPick(team.owner)}
        >
          <i>{team.seed}</i>
          <span>{team.owner}</span>
          <b>{says}</b>
        </button>
      ))}
    </div>
  );
}

/**
 * The lines from the games that fed a game down into it: a stub from
 * each, a bar across, and one line down. The picked team's way through
 * is drawn in the accent.
 */
function Joins({ p, picked }: { p: PlacedGame; picked: string }) {
  const lit = p.feeds.map((f) => f.game.winner.owner === picked);

  return (
    <div class="bkjoin" aria-hidden="true">
      {p.feeds.flatMap((f, k) => [
        <i key={`v${k}`} class={"bkv top" + (lit[k] ? " on" : "")} style={{ left: `${100 * f.at}%` }} />,
        <i
          key={`h${k}`}
          class={"bkh" + (lit[k] ? " on" : "")}
          style={{ left: `${100 * Math.min(f.at, 0.5)}%`, width: `${100 * Math.abs(f.at - 0.5)}%` }}
        />,
      ])}
      {p.feeds.length > 0 && <i class={"bkv low" + (lit.some(Boolean) ? " on" : "")} style={{ left: "50%" }} />}
    </div>
  );
}

/** the picked team's odds across every season: how far it gets and who it meets */
function PathOf({ o, games, rounds, byes, named }: {
  o: PlayoffOdds;
  games: BracketGame[][];
  rounds: number;
  byes: boolean;
  named: (r: number) => string;
}) {
  const usual = usualSeed(o.seeds);
  const steps = [
    { label: "makes it", share: o.playoffs },
    // a bye only where the team ever gets one, so a long shot's row is not a dash
    ...(byes && (o.bye ?? 0) >= 0.0005 ? [{ label: "bye", share: o.bye! }] : []),
    ...Array.from({ length: rounds }, (_, k) => ({
      label: k + 1 === rounds ? "title" : shortRound(named(k + 1)),
      share: o.reach?.[k + 1] ?? 0,
    })),
  ];
  const lines = games.flatMap((round, r) => {
    const met = round
      .filter((g) => (g.a === o.owner || g.b === o.owner) && g.share >= GAME_FLOOR)
      .slice(0, SHOWN_OPPONENTS)
      .map((g) => ({
        r,
        against: g.a === o.owner ? g.b : g.a,
        share: g.share,
        wins: g.a === o.owner ? g.aWins : 1 - g.aWins,
      }));
    const rested = r === 0 && byes && (o.bye ?? 0) >= GAME_FLOOR
      ? [{ r, against: "bye", share: o.bye!, wins: null }]
      : [];

    return [...rested, ...met];
  });

  return (
    <section class="bkpath" aria-label={`${o.owner} in the playoffs`}>
      <div class="bkpathhead">
        <b>{o.owner}</b>
        {usual && <span>usually the {ordinal(usual.seed)} seed ({pct(usual.share)} of seasons)</span>}
      </div>
      <ol class="bksteps">
        {steps.map((s) => (
          <li key={s.label}>
            <i>{s.label}</i>
            <b>{cell(s.share) || "–"}</b>
          </li>
        ))}
      </ol>
      {lines.length > 0 && (
        <table class="rating stats bkmeets">
          <thead>
            <tr>
              <th>round</th>
              <th>likeliest against</th>
              <th title="the share of every season played out that this game comes up in">comes up</th>
              <th title="how often it wins this game when it comes up">wins</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, k) => (
              <tr key={k}>
                <td>{k === 0 || lines[k - 1]!.r !== l.r ? roundName(l.r, rounds, byes) : ""}</td>
                <td>{l.against === "bye" ? <i>sits it out</i> : l.against}</td>
                <td>{pct(l.share)}</td>
                <td>{l.wins === null ? "" : pct(l.wins)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function Bracket({ odds, games, rounds, playoffTeams, reseed, mine, seeds, final, onShareGames }: {
  odds: PlayoffOdds[];
  games: BracketGame[][];
  rounds: number;
  playoffTeams: number;
  reseed: boolean;
  mine: string;
  /** the table's seeds as it stands, the top seed first, where it is known */
  seeds?: string[] | undefined;
  /** whether the regular season is over, so the seeds are the real ones */
  final?: boolean | undefined;
  /** turns the likeliest games into a picture for the league chat */
  onShareGames?: (() => void) | undefined;
}) {
  const byeCount = Math.max(0, 2 ** rounds - playoffTeams);
  const byes = byeCount > 0;
  const columns = Array.from({ length: rounds }, (_, r) => r + 1);
  const withThird = odds.some((o) => o.third !== undefined);
  const { inIt, out } = bracketField(odds);
  const named = (r: number) => r === rounds ? "title" : roundName(r, rounds, byes);
  const ahead = seeds?.length ? bracketAhead(seeds, games, rounds, reseed) : null;
  const placed = ahead ? placeBracket(ahead) : null;
  const champion = ahead?.winner ?? null;
  const seeded = new Set(seeds ?? []);
  const others = inIt.filter((o) => !seeded.has(o.owner));
  const startsOn = inIt.some((o) => o.owner === mine) ? mine : inIt[0]?.owner ?? "";
  const [picked, setPicked] = useState(startsOn);
  const pickedOdds = odds.find((o) => o.owner === picked);
  const championOdds = champion && odds.find((o) => o.owner === champion.owner);

  return (
    <div class="brk rhythm">
      <p class="hint">
        {final ? "The seeds are set" : "If the season ended today"}, with every favourite
        winning. {playoffTeams} teams{byes ? `, the top ${byeCount} sitting out the first round` : ""},{" "}
        {reseed ? "reseeded after each round" : "on a fixed bracket"}. Tap a team for its odds.
      </p>

      {placed && ahead && (
        <div class="bkscroll">
          <div class="bkgrid" style={{ gridTemplateColumns: `repeat(${placed.width}, minmax(var(--bkmin), 1fr))` }}>
            {placed.rows.flatMap((row, r) => row.flatMap((p) => [
              ...(r > 0
                ? [
                  <div
                    key={`j${r}-${p.col}`}
                    style={{ gridColumn: `${p.col + 1} / span ${p.span}`, gridRow: 2 * r }}
                  >
                    <Joins p={p} picked={picked} />
                  </div>,
                ]
                : []),
              <div
                key={`g${r}-${p.col}`}
                class="bkcell"
                style={{ gridColumn: `${p.col + 1} / span ${p.span}`, gridRow: 2 * r + 1 }}
              >
                <GameCard g={p.game} rounds={rounds} byes={byes} picked={picked} onPick={setPicked} />
              </div>,
            ]))}
            {champion && (
              <>
                <div style={{ gridColumn: `1 / span ${placed.width}`, gridRow: 2 * rounds }}>
                  <div class="bkjoin short" aria-hidden="true">
                    <i class={"bkv full" + (champion.owner === picked ? " on" : "")} style={{ left: "50%" }} />
                  </div>
                </div>
                <div class="bkcell" style={{ gridColumn: `1 / span ${placed.width}`, gridRow: 2 * rounds + 1 }}>
                  <button
                    type="button"
                    class={"bkchamp" + (champion.owner === picked ? " on" : "")}
                    aria-pressed={champion.owner === picked}
                    onClick={() => setPicked(champion.owner)}
                  >
                    <i>champion</i>
                    <span>{champion.owner}</span>
                    {championOdds?.champion !== undefined && (
                      <small>wins the title in {pct(championOdds.champion)} of seasons</small>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {others.length > 0 && (
        <p class="bkothers">
          <span>Also with a chance to make it:</span>
          {others.map((o) => (
            <button
              type="button"
              key={o.owner}
              class={"bkother" + (o.owner === picked ? " on" : "")}
              aria-pressed={o.owner === picked}
              onClick={() => setPicked(o.owner)}
            >
              {o.owner} <small>{pct(o.playoffs)}</small>
            </button>
          ))}
        </p>
      )}

      {pickedOdds && (
        <PathOf o={pickedOdds} games={games} rounds={rounds} byes={byes} named={named} />
      )}

      <details class="brkmore" open={!placed}>
        <summary>Every team's odds, and each round's likeliest games</summary>
        <div class="scroll">
          <table class="rating stats brkodds">
            <thead>
              <tr>
                <th>team</th>
                <th title="the seed the team lands on most often">usual seed</th>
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
                  <tr
                    key={o.owner}
                    class={(o.owner === mine ? "mine" : "") + (o.owner === picked ? " on" : "")}
                    onClick={() => setPicked(o.owner)}
                  >
                    <td>{o.owner}</td>
                    <td>{usual ? ordinal(usual.seed) : "–"}</td>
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
        <p class="hint">
          Usual seed is the one a team lands on most often. A team with a bye counts as
          playing in the round after it.
          {out.length > 0 && ` Out in every season: ${out.join(", ")}.`}
        </p>

        <div class="brkhead">
          <h3>likeliest games</h3>
          {onShareGames && <ShareButton label="share" onShare={onShareGames} />}
        </div>
        {games.map((round, r) => {
          const shown = likelyGames(round);

          return shown.length > 0 && (
            <div class="brkround" key={r}>
              <i>{roundName(r, rounds, byes)}</i>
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
      </details>
    </div>
  );
}
