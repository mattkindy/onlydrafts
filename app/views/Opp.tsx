/**
 * Whom he plays, coloured by how hard they are for his position: red
 * the toughest fifth of the league, green the softest, the middle fifth
 * left plain. A tap says where the opponent ranks and against what, so
 * the colour is never the only thing carrying it.
 */

import { matchupTone, type TeamRatingsFile } from "../lib/teamRatings.ts";
import { Tip } from "./Tip.tsx";

export function Opp(
  { opponent, home, position, ratings, short }: {
    opponent: string;
    home: boolean;
    position: string;
    ratings: TeamRatingsFile | null | undefined;
    /** "NYG" and "@PHI", for a narrow column, rather than "v NYG" and "@ PHI" */
    short?: boolean;
  },
) {
  const said = short ? (home ? opponent : "@" + opponent) : `${home ? "v" : "@"} ${opponent}`;
  const tone = matchupTone(ratings, position, opponent);

  if (!tone) {
    return <span class="foe">{said}</span>;
  }

  return (
    <Tip
      label={`${said}, ${tone.says}`}
      tone={`foe t${tone.tier}`}
      says={
        <>
          <b>{tone.says}.</b> Red is a hard matchup and green an easy one.
          It is already in his projection.
        </>
      }
    >
      {said}
    </Tip>
  );
}

/** what the five colours mean, under a list that uses them */
export function OppKey() {
  return (
    <span class="foekey" aria-hidden="true">
      <span>hard</span>
      {[1, 2, 3, 4, 5].map((t) => <i class={`t${t}`} key={t} />)}
      <span>easy</span>
    </span>
  );
}
