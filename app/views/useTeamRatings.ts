/**
 * The season's team ratings, fetched the first time something on the
 * page asks for them. Null until they arrive, and for a season the
 * build wrote none for.
 */

import { useEffect, useState } from "preact/hooks";

import { loadTeamRatings } from "../lib/data.ts";
import type { TeamRatingsFile } from "../lib/teamRatings.ts";

export function useTeamRatings(season: number | undefined): TeamRatingsFile | null {
  const [file, setFile] = useState<TeamRatingsFile | null>(null);

  useEffect(() => {
    if (!season) {
      setFile(null);

      return;
    }

    let live = true;

    loadTeamRatings(season).then((got) => live && setFile(got));

    return () => {
      live = false;
    };
  }, [season]);

  return file;
}
