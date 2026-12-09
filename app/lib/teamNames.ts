/**
 * What people call each NFL club, so a search for "raiders" or "oakland"
 * finds the Las Vegas defence, which the board names by its code alone.
 * Old homes are kept because a search by the name a reader grew up with
 * should not come back empty.
 */

import { normalizeName } from "./store.ts";

export const TEAM_NAMES: Record<string, string[]> = {
  ARI: ["Arizona Cardinals", "Cardinals", "Phoenix", "St. Louis Cardinals"],
  ATL: ["Atlanta Falcons", "Falcons"],
  BAL: ["Baltimore Ravens", "Ravens"],
  BUF: ["Buffalo Bills", "Bills"],
  CAR: ["Carolina Panthers", "Panthers"],
  CHI: ["Chicago Bears", "Bears"],
  CIN: ["Cincinnati Bengals", "Bengals"],
  CLE: ["Cleveland Browns", "Browns"],
  DAL: ["Dallas Cowboys", "Cowboys"],
  DEN: ["Denver Broncos", "Broncos"],
  DET: ["Detroit Lions", "Lions"],
  GB: ["Green Bay Packers", "Packers"],
  HOU: ["Houston Texans", "Texans"],
  IND: ["Indianapolis Colts", "Colts", "Baltimore Colts"],
  JAX: ["Jacksonville Jaguars", "Jaguars", "Jags"],
  KC: ["Kansas City Chiefs", "Chiefs"],
  LAC: ["Los Angeles Chargers", "Chargers", "San Diego Chargers"],
  LA: ["Los Angeles Rams", "Rams", "St. Louis Rams"],
  LAR: ["Los Angeles Rams", "Rams", "St. Louis Rams"],
  LV: ["Las Vegas Raiders", "Raiders", "Oakland Raiders", "Los Angeles Raiders"],
  MIA: ["Miami Dolphins", "Dolphins"],
  MIN: ["Minnesota Vikings", "Vikings"],
  NE: ["New England Patriots", "Patriots", "Pats"],
  NO: ["New Orleans Saints", "Saints"],
  NYG: ["New York Giants", "Giants"],
  NYJ: ["New York Jets", "Jets"],
  PHI: ["Philadelphia Eagles", "Eagles"],
  PIT: ["Pittsburgh Steelers", "Steelers"],
  SEA: ["Seattle Seahawks", "Seahawks"],
  SF: ["San Francisco 49ers", "49ers", "Niners"],
  TB: ["Tampa Bay Buccaneers", "Buccaneers", "Bucs"],
  TEN: ["Tennessee Titans", "Titans", "Houston Oilers", "Tennessee Oilers"],
  WAS: ["Washington Commanders", "Commanders", "Washington Football Team", "Redskins"],
};

/**
 * Whether a search matches a player: his name, and for a defence, which
 * the board names by its club's code, any name the club goes by.
 */
export function searchMatches(
  p: { name: string; position?: string | undefined; team?: string | null | undefined },
  query: string,
): boolean {
  const wanted = normalizeName(query.trim());

  if (!wanted) {
    return true;
  }

  if (normalizeName(p.name).includes(wanted)) {
    return true;
  }

  if (p.position !== "DEF") {
    return false;
  }

  const code = (p.team ?? p.name).toUpperCase();

  return [code, ...(TEAM_NAMES[code] ?? [])].some((n) => normalizeName(n).includes(wanted));
}
