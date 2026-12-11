/**
 * Each club's team rating at the end of a season, kept so the next
 * season can start from it without that season's plays on disk.
 *
 * A rating going into a week starts from last season's final rating (see
 * src/features/valueOverAverage.ts). The weekly refresh downloads the
 * play file for the season being played and no other, so the finals of
 * the seasons before it are worked out once by
 * scripts/aggregateTeamValue.ts and kept in data/curated.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  emptyValue,
  FACETS,
  type Facet,
  type TeamValue,
} from "../features/valueOverAverage.js";
import { parseCsv } from "./csv.js";

export const TEAM_VALUE_FINALS_PATH = join(
  import.meta.dirname, "..", "..", "data", "curated", "teamValueFinals.csv",
);

/** final ratings by season, then by club */
export type TeamValueFinals = Map<number, Map<string, TeamValue>>;

const SIDES = ["offence", "defence"] as const;

/** six places is far finer than the ratings are known, and keeps the file small */
const kept = (n: number) => Number(n.toFixed(6));

export function finalsToCsv(finals: TeamValueFinals): string {
  const lines: string[] = [];

  for (const season of [...finals.keys()].sort((a, b) => a - b)) {
    const clubs = finals.get(season)!;

    for (const team of [...clubs.keys()].sort()) {
      for (const side of SIDES) {
        for (const facet of FACETS) {
          const measure = clubs.get(team)![side][facet];

          lines.push(
            `${season},${team},${side},${facet},${kept(measure.epa)},${kept(measure.success)}`);
        }
      }
    }
  }

  return ["season,team,side,facet,epa,success", ...lines].join("\n") + "\n";
}

export function parseFinals(text: string): TeamValueFinals {
  const finals: TeamValueFinals = new Map();

  for (const row of parseCsv(text)) {
    const season = Number(row["season"]);
    const team = row["team"] ?? "";
    const side = SIDES.find((s) => s === row["side"]);
    const facet = FACETS.find((f) => f === row["facet"]) as Facet | undefined;

    if (!Number.isFinite(season) || !team || !side || !facet) {
      continue;
    }

    if (!finals.has(season)) {
      finals.set(season, new Map());
    }

    const clubs = finals.get(season)!;

    if (!clubs.has(team)) {
      clubs.set(team, emptyValue());
    }

    clubs.get(team)![side][facet] = {
      epa: Number(row["epa"]),
      success: Number(row["success"]),
    };
  }

  return finals;
}

/** an empty map where the file has not been written */
export async function loadFinals(): Promise<TeamValueFinals> {
  try {
    return parseFinals(await readFile(TEAM_VALUE_FINALS_PATH, "utf8"));
  } catch {
    return new Map();
  }
}
