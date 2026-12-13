/**
 * How each NFL club's offence and defence have played this season, as
 * the page shows it beside a player's matchup.
 *
 * The figures are our team ratings: expected points added per play over
 * the league average, with each opponent's strength taken into account
 * and last season counting for a little (src/features/valueOverAverage.ts
 * has the fit, scripts/buildTeamRatings.ts writes the file). The page
 * turns them into a place out of the clubs rated, since "4th toughest"
 * says more to a reader than "-0.07 a play".
 *
 * They describe a matchup and nothing more. Adding them to the weekly
 * line was tried and made it no better, because Sleeper's and ESPN's
 * numbers already allow for the opponent, so no projection here reads
 * this file.
 */

/** one club's ratings, each per play over the league average */
export interface ClubRating {
  /** what the offence adds, so above zero is the better offence */
  off: { pass: number; run: number };
  /**
   * What the defence gives up, so below zero is the tougher defence:
   * against every pass play, every run, and the passes thrown at
   * receivers, tight ends and backs.
   */
  def: { pass: number; run: number; WR: number; TE: number; RB: number };
}

export interface TeamRatingsFile {
  season: number;
  /** the ratings have read every week before this one, and no later */
  week: number;
  teams: Record<string, ClubRating>;
}

export type OffenceFacet = keyof ClubRating["off"];
export type DefenceFacet = keyof ClubRating["def"];

/** a club's place among those rated, 1 first, and how many there are */
export interface Place {
  rank: number;
  of: number;
}

function placeOf(
  file: TeamRatingsFile, team: string, value: (club: ClubRating) => number,
): Place | null {
  const mine = file.teams[team];

  if (!mine) {
    return null;
  }

  const clubs = Object.values(file.teams);
  const ahead = clubs.filter((club) => value(club) < value(mine)).length;

  return { rank: ahead + 1, of: clubs.length };
}

/** where a defence stands, 1 the toughest, which gives up the least */
export function defencePlace(
  file: TeamRatingsFile, team: string, facet: DefenceFacet,
): Place | null {
  return placeOf(file, team, (club) => club.def[facet]);
}

/** where an offence stands, 1 the best */
export function offencePlace(
  file: TeamRatingsFile, team: string, facet: OffenceFacet,
): Place | null {
  return placeOf(file, team, (club) => -club.off[facet]);
}

export function ordinal(n: number): string {
  const tens = n % 100;

  if (tens >= 11 && tens <= 13) {
    return `${n}th`;
  }

  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/**
 * A place counted from whichever end it is nearer, since "5th weakest"
 * reads sooner than "28th toughest". The top half is counted from the
 * top, and the club in the very middle of an odd count with it. How many
 * clubs there are goes unsaid: it is the league, every time.
 */
function fromNearerEnd(place: Place, top: string, bottom: string): string {
  const fromBottom = place.of - place.rank + 1;
  const [count, end] = place.rank <= fromBottom
    ? [place.rank, top]
    : [fromBottom, bottom];

  // the club at the very end is "the toughest", not "the 1st toughest"
  return `${count === 1 ? "" : ordinal(count) + " "}${end}`;
}

export const defenceSays = (place: Place) => fromNearerEnd(place, "toughest", "weakest");

export const offenceSays = (place: Place) => fromNearerEnd(place, "best", "worst");

/** one line of a player's matchup: what is being ranked, and where it stands */
export interface MatchupLine {
  what: string;
  says: string;
}

/** the part of a defence each position plays against, in the words the page uses */
const AGAINST: Record<string, { facet: DefenceFacet; words: string }[]> = {
  QB: [{ facet: "pass", words: "against the pass" }],
  RB: [
    { facet: "run", words: "against the run" },
    { facet: "RB", words: "against passes to backs" },
  ],
  WR: [{ facet: "WR", words: "against wide receivers" }],
  TE: [{ facet: "TE", words: "against tight ends" }],
};

/** the same, as short as a tip under a pill can say it */
const SHORT_AGAINST: Record<string, string> = {
  QB: "pass D", RB: "run D", WR: "vs WRs", TE: "vs TEs",
};

/** the part of his own offence a position lives on */
const OWN: Record<string, { facet: OffenceFacet; words: string }> = {
  QB: { facet: "pass", words: "passing" },
  RB: { facet: "run", words: "running" },
  WR: { facet: "pass", words: "passing" },
  TE: { facet: "pass", words: "passing" },
};

/**
 * A player's matchup in a few lines: how the defence he meets has played
 * against his position, then how his own offence has played. A team
 * defence gets the offence it meets instead. A kicker gets nothing, and
 * so does anybody whose club or opponent the file does not rate.
 */
export function matchupLines(
  file: TeamRatingsFile | null | undefined,
  position: string,
  team: string | undefined,
  opponent: string | undefined,
): MatchupLine[] {
  if (!file || !team || !opponent) {
    return [];
  }

  const lines: MatchupLine[] = [];

  if (position === "DEF") {
    for (const facet of ["pass", "run"] as const) {
      const place = offencePlace(file, opponent, facet);

      if (place) {
        lines.push({
          what: `${opponent} ${facet === "pass" ? "passing" : "running"}`,
          says: offenceSays(place),
        });
      }
    }

    return lines;
  }

  for (const { facet, words } of AGAINST[position] ?? []) {
    const place = defencePlace(file, opponent, facet);

    if (place) {
      lines.push({ what: `${opponent} ${words}`, says: defenceSays(place) });
    }
  }

  const own = OWN[position];
  const place = own ? offencePlace(file, team, own.facet) : null;

  if (own && place) {
    lines.push({ what: `${team} ${own.words}`, says: offenceSays(place) });
  }

  return lines;
}

/** the columns of the table of defences, one per position a manager starts */
export const DEFENCE_COLUMNS: { position: string; facet: DefenceFacet }[] = [
  { position: "QB", facet: "pass" },
  { position: "RB", facet: "run" },
  { position: "WR", facet: "WR" },
  { position: "TE", facet: "TE" },
];

export interface DefenceRow {
  team: string;
  /** its place against each position, by the position's code */
  places: Record<string, number>;
}

/**
 * Every defence's place against each position, 1 the toughest. Sorted by
 * the position asked for, toughest first, or by club where none is.
 */
export function defenceTable(
  file: TeamRatingsFile, sortBy?: string,
): DefenceRow[] {
  const rows = Object.keys(file.teams).map((team) => ({
    team,
    places: Object.fromEntries(DEFENCE_COLUMNS.map(({ position, facet }) =>
      [position, defencePlace(file, team, facet)!.rank])),
  }));
  const by = DEFENCE_COLUMNS.some((c) => c.position === sortBy) ? sortBy : undefined;

  return rows.sort((a, b) =>
    (by ? a.places[by]! - b.places[by]! : 0) || a.team.localeCompare(b.team));
}

/** a matchup's colour, 1 the toughest fifth of the league to 5 the softest */
export type Tier = 1 | 2 | 3 | 4 | 5;

/**
 * A place's fifth of the table, the first fifth the toughest. Measured
 * from first to last, so the top club is always the darkest red and the
 * bottom one the darkest green, and a full league splits 7, 6, 6, 6, 7.
 * A table of one club has no ends, and sits in the middle.
 */
export function tierOf(rank: number, of: number): Tier {
  if (of <= 1) {
    return 3;
  }

  const along = (Math.min(of, Math.max(1, rank)) - 1) / (of - 1);

  return Math.min(5, 1 + Math.floor(along * 5)) as Tier;
}

/** how hard his week's opponent is, as a colour and the words behind it */
export interface MatchupTone {
  tier: Tier;
  place: Place;
  /** "4th weakest run D", the opponent being on the pill it explains */
  says: string;
}

/**
 * How hard this opponent is for a position, the way Sleeper colours the
 * fixture beside a name: the one part of the defence the position plays
 * against most, a back against the run, a receiver against receivers. A
 * team defence is coloured by the offence it meets, the better the
 * offence the harder its week. A kicker, or a club the file does not
 * rate, gets no colour.
 *
 * It describes the week. No projection reads it, and Sleeper's and
 * ESPN's numbers already allow for the opponent.
 */
export function matchupTone(
  file: TeamRatingsFile | null | undefined,
  position: string,
  opponent: string | undefined,
): MatchupTone | null {
  if (!file || !opponent) {
    return null;
  }

  if (position === "DEF") {
    const place = placeOf(file, opponent, (club) => -(club.off.pass + club.off.run));

    return place
      ? { tier: tierOf(place.rank, place.of), place, says: `${offenceSays(place)} offence` }
      : null;
  }

  const lead = AGAINST[position]?.[0];
  const place = lead ? defencePlace(file, opponent, lead.facet) : null;

  if (!lead || !place) {
    return null;
  }

  return {
    // the toughest defence is first in its table, which is the hard end
    tier: tierOf(place.rank, place.of),
    place,
    says: `${defenceSays(place)} ${SHORT_AGAINST[position]}`,
  };
}

/**
 * Which end of the table a place is at, for a tint behind the number:
 * the toughest quarter, the softest quarter, or neither.
 */
export function placeTone(rank: number, of: number): "tough" | "soft" | "" {
  const quarter = Math.max(1, Math.round(of / 4));

  if (rank <= quarter) {
    return "tough";
  }

  return rank > of - quarter ? "soft" : "";
}
