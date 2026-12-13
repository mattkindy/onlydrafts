/**
 * The weekly ridge's columns gathered into the few things a person would
 * name when saying why a player's number is what it is: how he has been
 * scoring, how much he is used, who he plays, where, what the betting
 * line says about his team's game, and who is missing around him.
 *
 * The parts come from `weeklyParts`, measured from the average player at
 * his position, so the factors here add up to the ridge's line too.
 */

/** each factor a slate row can carry, in the order a page lists them */
export const FACTORS = [
  "average",
  "form",
  "role",
  "matchup",
  "home",
  "vegas",
  "out",
  "qbOut",
  "team",
  "health",
] as const;

export type Factor = (typeof FACTORS)[number];

const FACTOR_OF: Record<string, Factor> = {
  average: "average",
  // what he has scored: lately, this season, last season
  last4: "form",
  seasonPpg: "form",
  prevPpg: "form",
  rushYdsRecent: "form",
  recYdsRecent: "form",
  receptionsRecent: "form",
  gamesBehind: "form",
  gamesBehindLast4: "form",
  ocChangedPrev: "form",
  // how much he is on the field and given the ball
  snapRecent: "role",
  targetsRecent: "role",
  carriesRecent: "role",
  airYardsRecent: "role",
  targetsExpected: "role",
  carriesExpected: "role",
  targetShare: "role",
  backfieldShare: "role",
  depthStarter: "role",
  depthReserve: "role",
  depthKnown: "role",
  // the side across from him, by what it has given up to his position
  oppIndex: "matchup",
  home: "home",
  // the betting line: his team's implied points and the spread
  impliedTotal: "vegas",
  spread: "vegas",
  snapSpread: "vegas",
  // the share of his group's work held by teammates who are out
  absence: "out",
  qbAbsence: "qbOut",
  // his club's way of playing and its staff
  passTend: "team",
  passShift: "team",
  ocChanged: "team",
  hcChanged: "team",
  // his own report and recent absences
  questionable: "health",
  limitedPractice: "health",
  gamesMissed: "health",
};

/**
 * The parts gathered by factor and rounded to hundredths, leaving off a
 * factor that comes to nothing. A column this file does not know falls
 * under `role` rather than going missing, so the sum still holds.
 */
export function weeklyFactors(
  parts: Map<string, number>,
): Partial<Record<Factor, number>> {
  const sums = new Map<Factor, number>();

  for (const [name, points] of parts) {
    const factor = FACTOR_OF[name] ?? "role";

    sums.set(factor, (sums.get(factor) ?? 0) + points);
  }

  const out: Partial<Record<Factor, number>> = {};

  for (const factor of FACTORS) {
    const points = Number((sums.get(factor) ?? 0).toFixed(2));

    if (points !== 0) {
      out[factor] = points;
    }
  }

  return out;
}
