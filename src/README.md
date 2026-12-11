# How the model is put together

One idea runs through all of it: work out the smallest thing, check it
against what happened, and let everything larger be those small things
in sequence. Nothing above a play is fitted. A drive is plays, a game is
drives, a season is games, and if a drive comes out wrong that points at
a factor rather than at a rule about drives.

## The levels, and what is decided at each

**A play** is a call, a player it goes to, and what he gains. Each is
conditioned on the same state: down, distance, field position, the
clock and the score. `playFactors.ts` says what the factors are and
`fitPlayFactors.ts` counts them against the exact state, widening only
when a thin state is asked about. Nothing is bucketed at the point of
fitting, because a bucket decides in advance what resolution every
question gets, and the two yard line scores six times as often as the
eighteen.

**A drive** is plays until it ends. `driveFromFactors.ts` walks them.
The things that end a drive without the offence choosing to, the fourth
down call, the kick, the punt, the clock, come in from outside because
they decide whether a play happens at all.

**A team's level** is a team and a season, and it does not come from the
plays. Trying to recover it a few dozen plays at a time put two team
games 1.29 points apart where the market puts them 3.82 and where they
really land 9.69 apart. It comes from the market in August, where the
market ranks a side at .28 and a belief starting from nothing manages
.26, and from the belief thereafter, which ranks at .33 by week seven
against the market's .24.

**A player's share** is what he wins against the players he plays with, not
something he owns and carries between teams. `shareCompetition.ts`
divides a position group's work by what each player has shown, a rookie
counting for what his draft round usually brings.

**A player's rates** come from his own plays where he has enough of
them and from what his attributes say where he does not.
`attributePriors.ts` mixes the two, and how much of each is fitted on a
season nobody is being judged on rather than chosen.

**A draft price** is what a room of drafters thought in August, and
`marketPrice.ts` fits what it went on to mean. For a position and an
average draft position it gives the points a game players bought there
have averaged, the 10th through 90th percentiles of where they landed,
and how often one of them finished inside the tier a league starts
every week. A later step can then rank players by how far the model
disagrees with the price rather than by the points it projects.

**A sleeper** is a player whose rest of season is worth far more than his
price says, and `model/sleepers.ts` scores one. It fits the rest of a
season on the curve, the player's share and his form so far, then takes
off what the same fit says about a player at that price and position with
average form, so the number left over is the claim against the board. It
ranks who becomes startable better than points a game so far does and it
ranks who scores the most worse, and `scripts/README.md` has the table.

A fit can be taken over any of seven term sets. The shipped set is the
one above plus the benching chance, which is what `model/expectedSleepers.ts`
makes of a backup's draft capital, his snap trend and the man in front's
scoring against his price. One set adds the in-season level and the role
level. Three take the player's own scoring rate out and leave the fit his
usage and the board. One takes the three benching features raw instead of
the chance they add up to, and it loses.

`backtest/sleeperBench.ts` also hands each position its share of a top
twenty in proportion to the starter-tier hits that position accounted for
in the training seasons, which is how the bench picks its twenty. Over
seven seasons that pair finds 171 players a league starts against the old
167, and returns 113.9 points a roster spot against 109.0.

Three decisions in there are worth knowing before reading the code.

The quantiles are counted off the players rather than taken from a
standard deviation around the mean, because the width of the outcome
moves a long way with the price while its shape barely does. From the
10th to the 90th percentile is two thirds of the median at the top of
the first round and one and a half times the median past pick 96, and
the mean comes out within a tenth of the median nearly everywhere. The
right tail people talk about at cheap prices is a wider distribution,
not a lopsided one, and it is the same story in season totals as in
points a game.

Every curve is monotone in price. A curve that said pick 40 was worth
less than pick 60 would be telling a drafter to reach past the player
he wants, so neighbouring prices that come out in the wrong order are
pooled until nothing rises with price. A neighbour is weighted by how
far off in price he is, because only two or three tight ends a year go
in the first four rounds: weighting them equally instead put the top
tight end at 13.4 points a game where those players really averaged
16.0, and the weighting closed 1.7 of that 2.6.

A drafted player who never played is kept at zero rather than dropped.
He is the pick somebody spent, and dropping him would make every price
look better than it was. There are two or three a season.

**A player's next seasons** are what a keeper or a dynasty league is
buying, and the rest of the model says nothing past this one.
`model/seasonsAhead.ts` says, for each of the next three, his points a
game when he plays and his games out of seventeen, where a man out of
the league plays none. Each is a ridge per position and horizon,
taught on earlier seasons cut at the board's own week, so a November
board is read the way earlier Novembers were. `features/aheadRows.ts`
builds the rows: everything before the cut, and the seasons after it
once they have finished. What carries it is this season and last, the
two pooled and the square of that pool, since how long a good player
lasts rises faster than his rate does. Age and seasons in the league
move it at every horizon, and draft capital in a player's first three
seasons, which is worth little to the pool and two points a season to
the rookies. Where the roster has him, the trend in his snaps, the room
he plays in and the season before last were all measured and lost.
Against an age curve laid over this season it is 1.5, 1.5 and 0.8
points a season closer at t+1, t+2 and t+3, ranks the seasons at .67,
.62 and .60 against .62, .55 and .53, and is one to two and a half
points low where the curve is nine to eleven. Jeremiyah Love, taken
third in 2026 and on reserve by November, comes out at 13.7 a game over
13.1 games in 2027 against the 11.1 the board has him at now. A player
scoring fourteen a game or more is held 13 season points short three
seasons on. Taught on every other season rather than the two or three
the bench can use, that is 11 on the same cuts and 5.5 over all seven,
with a standard error of 6.8, and it is all games: on the held out cuts
it is mostly thirty backs who lasted into 2024 and 2025. Nothing tried
for it shipped. The games run high at the top two and three seasons on,
where the square of the rate bends the games fit up, which is why Puka
Nacua's later seasons climb to the cap of seventeen; the cap does real
work, and reading the games as the chance he plays times his games if
he does is closer, but waits for a bench that can teach it on more than
three seasons.

## Which way things are passed

Think of it as a stack that passes messages in three directions, since
that is what says which parts are missing rather than merely unwired.

**Upward** is plays into drives into games into seasons, and it now
runs the whole way. A drive comes out 5.9 plays against 5.9 with every
ending within a point or two. A game is two sides taking turns against
a shared clock in `gameFromDrives.ts`, so how many drives each gets,
where they start and the score during play all come out rather than
being handed in. `linesFrom` turns a played game into stat lines,
with the passing credited to the player who threw it.

**Sideways** is one thing against another at the same level, and the
parts that pay are wired. The competition for the ball divides each
player's carries and targets separately (`projectedShares.ts`,
`shareCompetition.ts`). The pairing of two sides is in the walk
through `matchupTable.ts`. A quarterback's ground habit is his own
rather than won from anybody.

**Downward** is a level constraining what happens beneath it, and
there is one message so far. The season the board reads is played with
every side's plays lifted by what the line says of its afternoon,
`gameSize.ts`'s size to the power 0.7, in `playedSeason.ts`. The
weekly walk scales a man's points by the same size after the game
instead of handing it in, and `teamState.ts` is read by nothing.

Played whole with the players in it, the simulation ordered the 2025
skill players adp had priced at .55 where adp managed .41, and inside
picks 61 to 120 adp carried nothing at all, -.00 against .36. That is
one season and a roster-based population, and it is the first version
to beat the market on its own.

Team games are another matter. Knowing only the two sides, the walk
orders a side's points at .14 to .21 where the betting line gets .36 to
.42. Handed the line at 0.7 it gets .29 to .37 and picks the winner far
more often, but the margin and the total come out further off in two
seasons of three. At 0.3 it is closer than without the line on every
error, and orders better, in every season. `scripts/README.md` has the
sweep, and the board has not yet been asked which strength it wants.

## Rules the model follows

Everything shrinks toward something, and what it shrinks toward is
fitted rather than picked. A constant in a per player slot is an error
the moment it meets a particular player: `yardSwing` sat at 0.35 for
everybody where players really swing 1.26.

A quantity is asked about at the level it lives at. Team strength is a
team and a season. A share is a roster. A yardage is a play.

A ratio has no reason to average one, so anything that multiplies a
draw is centred on what it averages over the touches it is put on.
The players who get the ball are better than the average of everyone who
ever touched it, and before centring, that alone put two points a
game on the board that nobody scored.

A change is judged against the same code with the change off, run at
the same time, never against a number remembered from before other
things moved. And nothing under a fifth of a point is quoted off one
seed: the season eval moves about .03 of ordering between two seeds
of the same code.

A description of a player comes from his last so many games, crossing
seasons where it has to, so it is right in week six as well as in
August and so a fit from it can never contain the answer.

Each piece is scored on its own before anything is composed, and scored
where it lives: an opening level on the first three weeks, an updating
rule on week seven onward, a matchup on cell means, a share on a season.

## Benches behind the constants

Several numbers in here were measured by a script rather than chosen.
The comments say why each number is what it is; this is where to look
when you want to measure it again.

| The constant or decision | Where it lives | What measured it |
| --- | --- | --- |
| `DEALT_WIDER`, how much wider a player's week runs than the walk deals it | `features/walkWeek.ts` | `scripts/walkBandEval.ts` |
| `SLEEPER_QB_PRIOR`, `SLEEPER_QB_PRIOR_WEEKS`, and the blend weight beside them | `features/sleeperBlend.ts` | the Sleeper blend finding in `scripts/README.md`, measured again by `scripts/qbLineBiasEval.ts` |
| A defence's week paid under a league's own scoring, its extras taken from the 2025 weeks | `app/lib/defenceExtras.ts`, `app/lib/defenceWeekTable.ts` | `scripts/defenceLeagueEval.ts` |
| `DAY_LINK`, how a defence's sacks and takeaways move with the points it allows | `features/defenceWeek.ts`, mirrored in `app/lib/spread.ts` | `scripts/defenceLinkEval.ts` |
| The season level pulling a short season toward what his snap share pays | `features/seasonModel.ts` | `scripts/seasonShrinkEval.ts` |
| The two point and extra point tables | `features/afterTouchdown.ts` | `scripts/twoPointEval.ts` |
| Which board source ships, the fitted one or the walked one | `features/boardSource.ts` | `scripts/sourceCompare.ts` |
| Which parts of a week's setting survive, the roof and the kickoff time | `features/weekSetting.ts` | `scripts/knowableWeekEval.ts` |
| `KEEPS`, how much of each mechanic a player takes into next season | `features/mechanicsProjection.ts` | `scripts/mechanicsCarryEval.ts` |
| The walk's weekly numbers being cached on disk at all | `features/walkWeeklyCache.ts` | written by `scripts/walkWeekCache.ts` |
| The season the board reads the walk out of | `data/kept/played-<season>.json` | written by `scripts/playedSeason.ts` |
| How often a failed throw reached nobody, and what a sack cost | `features/fitUnaimed.ts` | `scripts/walkVolumeEval.ts` |
| `COMPONENT_THROUGH_WEEK`, where the component line hands over to the ridge | `features/componentWeek.ts` | the component week finding in `scripts/README.md` |
| `qbAbsence` in the receivers' and tight ends' fits and not the backs', and the reserve list counting toward it | `features/fitWeeklyByPosition.ts`, `features/weekly.ts` | the quarterback out finding in `scripts/README.md` |
| `SHIPPED_PRIOR_GAMES`, how far a slate row's recent means are pulled toward last season | `features/recentPrior.ts` | `scripts/earlyWeekEval.ts` |
| `ANCHOR_THROUGH_WEEK`, the last week the board's anchor writes the slate instead of the ridge | `scripts/buildSite.ts` | `scripts/earlyWeekEval.ts` |
| `SHIPPED_FIT`, whether the price curve is windowed or a line on log price | `features/marketPrice.ts` | `scripts/marketPriceProbe.ts` |
| The game script effects being pooled over a side's fixtures | `features/gameScript.ts` | `scripts/aggregateGameScript.ts` |
| Fitting every part of a player's season in one model | `features/jointParts.ts` | `scripts/jointProjectionEval.ts` |
| `HOW_FAR`, `NO_LONG_SHAPE` and `FROM_COUNTS`, all off | `features/fitPlayFactors.ts` | `scripts/playLayerEval.ts` |
| `GAME_LOADING` and the QB loading beside it | `sim/season.ts` | `scripts/estimateCorrelation.ts` |
| Sleeper being the source for who is exempt today | `data/nflverse.ts` | `scripts/exemptCheck.ts` |
| `SHIPPED_SHAPE`, which way a play is weighted by how much the game was still in the balance | `model/leverage.ts` | `scripts/leverageUsageProbe.ts` |
| Leverage weighted share not replacing raw share anywhere | `features/leverageUsage.ts` | the leverage finding in `scripts/README.md` |
| The sleeper score taking the price off at all, and the form terms being centred per position | `model/sleepers.ts` | `scripts/sleeperEval.ts` |
| Game script being left out of the week's setting | `scripts/buildSite.ts` | deleted, see `docs/scoreboard.md` |
| `PAID_BASE` and the two weights beside it, and a kicker's week being nearly flat | `features/kickerWeek.ts` | `scripts/kickerWeekEval.ts` |
| `KICKER_GAMES` staying one number for every kicker | `scripts/buildSite.ts` | `scripts/kickerSeasonEval.ts` |
| `OUT_BACK`, how likely a man ruled out is to play each of his side's next four games, and no ramp after a short absence | `app/lib/availability.ts` | `scripts/outSpellEval.ts` |
| `SHIPPED_SHAPE` breaking a drop in snap share at twenty points and a rise at thirty, held two games | `features/inSeasonBoard.ts` | `scripts/inSeasonLevelEval.ts` |
| A rise read by why his snaps went up, a promotion, a fill-in or a depth change off his club's roster, off | `features/riseReason.ts`, `riseBy` in `features/inSeasonLevel.ts` | `scripts/inSeasonLevelEval.ts` |
| The browser engine agreeing with the Node simulator | `app/lib/remainder.test.ts` | `scripts/simAgreement.ts` |
| A card's spread outside the walk's cast being the pooled band | `scripts/buildSite.ts` | `scripts/bandSourceEval.ts` |
| The weekly ridge fitted on past seasons alone, and adding its features up | `features/fitWeeklyByPosition.ts` | `scripts/inSeasonRowsEval.ts`, `scripts/weeklyInteractionEval.ts` |
| `SHIPPED_TERMS` and `AHEAD_LAMBDA`, which terms the seasons ahead read and how hard they are pulled in | `model/seasonsAhead.ts` | `scripts/seasonsAheadEval.ts --ablate` |
| `VALUE_DEFAULTS`, and the team ratings being shown on the site without any projection reading them | `features/valueOverAverage.ts` | `scripts/valueOverAverageEval.ts` |

## What the board says a player does in a game

The board file is the only thing the site reads, and several of its
fields look like the same claim. Only one of them is.

| Field | Written by | Read by | What it means |
| --- | --- | --- | --- |
| `projected` | `features/preseason.ts`, the passers in `scripts/buildSite.ts`, then moved by `features/inSeasonBoard.ts` | the card, the sheet, `scoredHere`, `regressionPpg` | his line in a game. This is the answer. |
| `ppg` | `scripts/buildSite.ts`, from the same line | recomputed by the app in the league in front of it | `projected` scored by the build's own rules |
| `game` | `scripts/buildSite.ts`, `ev` off `ppg` and the spread off the walk's dealt games | the card's spread | the spread of one game of his |
| `sim` | `sim/playerSeason.ts` | `games`, the par band | a mean season total and the games it dealt him. Divided out it is a couple of percent off `ppg`, because a mean product is not a product of means. |
| `walked` | `scripts/buildSite.ts`, from `data/kept/played-<season>.json` | one voice in where the board places him | what the August walk handed him, over the games it dealt him. Not his rate: it throws about a quarter more at the men it likes most than they get. |
| `simulated` | `scripts/buildSite.ts` | the card and the spread for kickers and defences | a kicker's and a defence's line, who have no `projected` |
| `weeks[].of` | `scripts/buildSite.ts` | the card's week chart, `app/lib/spread.ts` | that week over his own average. A week a slate covers takes the slate's own line, and through week 2 the slate takes this, so the two agree by construction. |
| `weeks[].played` | `scripts/buildSite.ts` | the card's week chart, through `app/lib/scoring.ts` | what he actually did that week, in the same categories `projected` uses, so a reader's league scores it by its own rules. Null where the week has not been played. Empty where he dressed and never touched the ball, which the card shows as nothing scored rather than as no game. |
| `blend` | `features/boardOrder.ts` | the file's default sort, then recomputed by the app | a place on the board, not a rate |
| `sleeper` | `features/sleepersNow.ts`, through `scripts/buildSite.ts` | the waiver page's sleepers table and the player card | what he is worth against what he cost, as of the last week everybody finished. Absent until three weeks are played out, since before that the score sorts on noise and loses to the price alone. |
| `ahead` | `model/seasonsAhead.ts`, through `features/aheadBoard.ts` and `scripts/buildSite.ts` | `app/lib/trade.ts`, for a keeper or a dynasty league | his next three seasons, the coming one first: `of` is his points a game when he plays as a multiple of `ppg`, so a league that pays differently rescores it, and `games` is out of seventeen, with a man out of the league at none. Quarterbacks, backs, receivers and tight ends only, and absent where `ppg` is under one or the build had no row for him at its week. |
| `age` | `features/aheadRows.ts` | `app/lib/data.ts` loads it onto the player, and no page shows it yet | his age on the first of September of the board's season, to one decimal |
| `drafted` | `features/aheadRows.ts`, from the players file and the draft picks file | the same: loaded, not yet shown | `{ season, round, overall }`, or null for a player nobody drafted. Absent where the players file does not know him. |

`features/inSeasonBoard.ts` moves `projected` off a player's games, and
a game is not only a week he has a stat row in. A week he was active for
a game his club played, and his club had not ruled him Out or Doubtful,
is one of his games too, and it pays nothing. `features/dressedWeeks.ts`
says which weeks those are, off the roster file, the injury report and
the box scores. Without them the weekly stats never mention a man who
did not touch the ball, so a quarterback's backup kept his August number
however many games his club played without him, and the same zero
seasons now train the role model on what a role that never plays is
worth.

`sleeper` is `{ week, price, score, modelPpg, pricePpg, reasons }`, and
`reasons` is the three biggest terms as `{ term, points }`. One of those
terms is the benching chance, so a card can say the job in front of him
may come free, and `app/lib/sleeperWords.ts` puts it in a reader's words. `score` is
the gap between `modelPpg` and `pricePpg`: the points a game he beats a
player bought at the same price whose form is average for his position.
It says nothing about `projected` and nothing reads it back, so a board
with it and a board without it are the same board everywhere else. It
is null before a week has been played, on a player nobody counted work
for, and for the whole board when the season has no price curve or no
rows in `data/curated/leverage.csv` yet.

`projected` and `ppg` have to agree, and
`features/boardAgreement.ts` fails a refresh that ships a board where
they do not. Whatever writes a projection calls `partsAtLevel` and
then reads the level back off the line, so there is one number and not
two.

## What is still doubled up

Less than there was. Three drive walks, two share models and two
yardage models are down to one of each.

`drive.ts` was the first drive walk and took yards from a pool with no
players in it, and `playerDrive.ts` put the players in. Neither played a
whole game or fed anything that ships, and both are gone, with
`attribution.ts`, which credited the first one's plays to names. The
walk is `driveFromFactors.ts` with `gameFromDrives.ts` on top.

`driveRules.ts` was the second yardage model: a pool of what a play
gained by down, distance and spot, which only the older walks drew from.
The newer walk took the rest of it, the defensive flag that hands over a
first down, the flags that replay a down, the giveaway rate and the
punt, and that part is `driveEndings.ts` now. The pool, its run rate,
its fourth down book and its kick table went with the walks that read
them; the kick comes from `fitEndings.ts` and the fourth down call from
`fitFourthDown.ts` everywhere. Its per team version, switched off since
it was measured, went too. Nothing the walk is handed moved: the
endings come out the same to the last draw, the game bench reads the
same before and after, and a season played on the old code and the new
writes the same kept file byte for byte.

`fitRoles.ts` was the second share model, a season cut into four
situations for the older walks and for the role simulation in
`seasonSim.ts` and `situationalWeek.ts`. The four situations lost real
differences: a back takes 17% of the work on third and seven and 39% on
third and twenty. By the end its only job was the spread on the card of
a man the walk never dealt a game, and over 2023
to 2025 it was no better at that than the pooled residual band the rest
of the uncast already took. `scripts/README.md` has the numbers. So
those men take the pooled band, and the role simulation, the four
situations and the table they were counted into are gone. A share comes
from `fitPlayFactors.ts` and the state it is asked about, and a season's
from `shareCompetition.ts`, which is a different level rather than a
second answer.

What is left beside the walk answers at other levels. The board's level
comes from the season model, with the walk one voice at twenty percent
in where a man is placed, and a week's line from the weekly ridge
blended with Sleeper's. Those are blends that measured better than
either half, not older layers left standing.
