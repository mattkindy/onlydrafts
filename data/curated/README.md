# Curated data

Files here are compiled by hand or aggregated from the raw downloads.
The aggregated ones are reproducible: run the script named in the
header comment and they come back identical.

The hand-compiled ones are not, and they carry the risk that goes with
that. `coaches.csv` and `coordinators.csv` were written from knowledge
rather than pulled from a source, because nflverse publishes head
coaches in `games.csv` and nothing else. A wrong name in either file
does not fail loudly; it produces a coaching change that never
happened, or hides one that did, and every measurement downstream
inherits it silently.

So before leaning on a finding that turns on a particular staff, check
that staff. The ones this repo has leaned on so far are the 2026
offensive coordinators, used for draft advice, and the 2022 to 2025
staffs, used for the measurements of what a coordinator carries with
him.

`sleeperWeekly.csv` comes from someone else's live API rather than from
the raw downloads, so `scripts/fetchSleeperProjections.ts` reproduces it
only as long as Sleeper keeps serving those weeks. Sleeper projects
about 350 men a week at the four positions, which is fewer than play, so
anything scored against it has to say what share of the slate it covered.

Every week of the season is fetched, including the ones nobody has
played, because the player card shows a line for each week ahead.
Sleeper revises a week as it nears, and each run overwrites the row with
what Sleeper says now. A run rewrites every week it fetched, so a player
Sleeper has stopped projecting leaves this file and shows up in
`sleeperQuiet.csv` instead. A stored row for a week already played is
Sleeper's last word before kickoff and nothing here remembers what it
said a month out. Anything measuring how good Sleeper is weeks in
advance has to be collected as the season runs; it cannot be read back
out of this file.

`espnWeekly.csv` is ESPN's projected stat line for every player and week,
written by `scripts/fetchEspnProjections.ts` from ESPN's fantasy read API,
which needs no login and serves past seasons. It is keyed by gsis id
through the espn_id column of nflverse's players file. Like the Sleeper
file it holds ESPN's last word for a week already played. The site build
reads it for the third part of the weekly line, and
`scripts/thirdSourceEval.ts` and `scripts/residualScan.ts` read it for
research. The weekly refresh pulls the coming week and every week after
it on each run, and the week just played once more for ESPN's last word.

`espnFetched.csv` says when each week of `espnWeekly.csv` was last pulled,
and whether the week had been played by then (`final`). ESPN only keeps
its latest word, so a row for a week still to be played goes out of date.
The build reads a week's rows only if they are final or were pulled
within the last 24 hours. A run that cannot reach ESPN leaves both files
alone, and the build then goes on ours and Sleeper's for that week.

`teamValueFinals.csv` is how every club's offence and defence stood at
the end of each finished season from 2021, in expected points added per
play over the league average, with the plays behind each number. The
team ratings on the site start a season from last season's row, so the
weekly refresh needs only the current season's plays.
`scripts/aggregateTeamValue.ts` writes it from the play files of every
season from 2021. Run it once per year, after the Super Bowl. Without a
row for last season, every club starts the new season at the average.

`sleeperStatus.csv` is every player's injury status on Sleeper at the
time of the last refresh, for players on a club who have one. The same
script writes it, and every row is for the one week the site was being
built for then, the earliest week with a game still to be scored. A club
whose game that week was played on an earlier day is left out, since
what Sleeper says the morning after a Thursday game is about injuries in
that game. The next refresh replaces the file, and a refresh where
nobody's status moved leaves it as it was, so `fetchedAt` is when this
set of statuses was first seen.

The nflverse injury file fills in its `report_status` column (Out,
Doubtful, Questionable) only from a club's final report, usually on
Friday. Earlier in the week it has practice participation and nothing
else, and a player who has not practised can be missing from it
altogether. Until the final report lists a player, the weekly model and
the live walk use Sleeper's status for him instead: Out, Doubtful, IR,
PUP and Sus count as out, and Questionable as questionable. Once the
final report lists him, its status is used and Sleeper's is ignored.

The file is only read for the season and week in its rows, so a
backtest of any other week reads the nflverse report alone. A backtest
of the week it was taken for does read it, and that is fair: it is what
somebody setting a lineup could see before kickoff. Sleeper does not
serve its old statuses, so nothing can rebuild a past week's file.

`adp/` has the draft boards for the season being played, taken before it
started. Sleeper and Fantasy Football Calculator both serve only the
drafts of the last few days, so a board pulled in October describes a
different room from the one the league drafted in, and the weekly build
has no copy of its own. `scripts/pullSleeperAdp.ts` and
`scripts/pullAdp.ts` write here and will not replace a board without
`--force`. The loaders read this folder first and fall back to
`data/raw`, which is where an older season's board still comes from:
the mocks site serves a past season's preseason board on request.

For 2026, the Sleeper board was pulled on 22 August, eighteen days before
the first game on 9 September. The two Fantasy Football Calculator
boards cover drafts from 7 to 14 September, so most of those drafts
happened after kickoff. They are the only 2026 copies there are, since
the site serves only the last week. Pull the next season's boards in the
week before it starts.
