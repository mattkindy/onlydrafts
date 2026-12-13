# What is in here

Two kinds of file sit in this directory, and the difference matters
before you delete anything.

The one-off evals and checks have been deleted. Each was written to
answer a single question, and what each one found is written down in
`docs/scoreboard.md` and in the findings below. Where a finding
mentions a script that is no longer here, it says so.

**Entry points**, the ones a person runs on purpose:

- `week.ts` is the weekly refresh. `npm run week` runs it, and it calls
  six of the scripts below in order: `fetchData.ts`,
  `fetchSleeperProjections.ts`, `aggregateTouches.ts`,
  `aggregateLeverage.ts`, `fetchWeather.ts` and `buildSite.ts`.
- `fetchData.ts` downloads the nflverse files into `data/raw/`.
- `fetchSleeperProjections.ts` pulls Sleeper's weekly projections, every
  week of the season and not only the one coming up.
- `fetchWeather.ts` pulls an Open-Meteo forecast for every outdoor
  fixture left in the season into `data/curated/weatherWeekly.csv`. A
  fixture more than sixteen days out gets the ground's own average
  instead, which is dry and mild and moves nobody's line.
- `fetchWeatherArchive.ts` pulls the hour by hour history for every
  ground into `data/raw/weatherArchive/`, which only `weatherEval.ts`
  reads. It is cached, so the second run costs nothing.
- `pullAdp.ts` and `pullSleeperAdp.ts` pull draft position snapshots
  into `data/curated/adp/`, which is committed so the weekly Action
  builds from the same boards a local build does. Run them in the week
  before a season starts. They keep a board that is already there unless
  given `--force`.
- `aggregate*.ts` count the raw play-by-play into the tables in
  `data/curated/`. Each writes the file named in its header comment and
  reproduces it exactly on a rerun.
- `buildSite.ts` writes the prediction JSON and the page into `docs/`.
  `buildSimTables.ts` writes the tables the live pages play a game out
  with, and `buildSite.ts` calls it.
- `serve.ts` is a local server for the weekly tools, on port 3210.
- `start.ts` prints the start or sit comparison for named players at
  the terminal.
- `seasonOutlook.ts` prints the projected season for all 32 teams.
- `playedSeason.ts` plays a whole season over every core and writes
  `data/kept/played-<season>.json`, which the board reads the walk's
  opinion of a player out of. Rerun it when the play layer changes.
- `defenceWeekTable.ts` writes `app/lib/defenceWeekTable.ts`, a season of
  real defence weeks the app takes a league's extras from (return yards,
  fourth-down stops and the like). Rerun it on a new season's Sleeper
  stats when one is over.
- `backfillDefenceParts.ts` added each defence's parts to the slates
  written before the build shipped them. It only adds `parts`.

**The benches that are still run.** These are not part of any build.
`boardShareEval.ts`, `walkWeeklyEval.ts` and `scorePredictionEval.ts`
are the three the scoreboard is scored on. The rest each back a
constant or a decision that is still in the model, and `src/README.md`
says which: `walkBandEval.ts`, `twoPointEval.ts`, `sourceCompare.ts`,
`knowableWeekEval.ts`, `mechanicsCarryEval.ts`, `walkWeekCache.ts`,
`jointProjectionEval.ts`, `playLayerEval.ts`, `estimateCorrelation.ts`,
`exemptCheck.ts`, `leverageUsageProbe.ts`, `marketPriceProbe.ts`,
`sleeperEval.ts`, `inheritanceProbe.ts`, `seasonShrinkEval.ts`,
`inSeasonLevelEval.ts`,
`kickerSeasonEval.ts`, `kickerWeekEval.ts`, `walkVolumeEval.ts`,
`injuryStatusEval.ts`, `outSpellEval.ts`, `weatherEval.ts`, `simAgreement.ts`,
`bandSourceEval.ts`, `inSeasonRowsEval.ts`, `weeklyInteractionEval.ts`,
`blowoutProbe.ts`, `seasonsAheadEval.ts`, `qbLineBiasEval.ts`,
`defenceLeagueEval.ts`, `defenceLinkEval.ts`, `surpriseEval.ts`,
`walkGapEval.ts`, `depthWeekEval.ts` and `signalScan.ts`.
`inSeasonScorecard.ts` scores the slates the site shipped this season
against the box scores, and is worth running again as weeks come in.

The findings follow, in the order they were written.

# Where the walk's kicking excess comes from

A kicker on the board takes 2.27 field goal attempts a game where his
side really takes about 2.0. The player evals that printed everything
below, under `DRIVE_CHECK=on`, have been deleted.

## What is not wrong

The fourth down model chooses correctly wherever the ball is:

```
inside 20  kick 70%  really 69%
21-30      kick 79%  really 73%
31-40      kick 47%  really 54%
41-50      kick  1%  really  3%
past 50    kick  0%  really  0%
```

Three plays or fewer ends 32.5% of drives against 33.7%, and the spread
of drive lengths matches. So drives do not fail too slowly, and the
staff does not kick when it should punt.

## What is wrong

A throw goes to a player drawn from his share, and the walk then tries to
draw one of his own plays. It gives up when he has fewer than 25 in
three seasons and falls back to a pooled draw.

That fallback takes **20.5%** of every throw. In life the players with
fewer than 25 targets over the same seasons take **4.9%** of them, so
the walk sends a fifth of its passing to the back of the roster.

The fallback gains badly as well. It draws from a cut averaging 5.22
with 44.2% of it going nowhere, where a targeted throw averages 7.33
and misses about 35% of the time. A fifth of throws come back worth
4.62, and the passing runs 10% short of the pool it samples.

Being short there is what hides the second one. `storePlays` keeps only
the plays a player was credited with:

```ts
const kept = rows.filter((r) => r.player);
```

A sack and a ball thrown away belong to no receiver, so neither is in
any pool. That is 10.2% of throws losing 4.40 yards, and what they cost
depends on where the ball is: 3.12 inside the ten against 4.72 past
midfield, because a side near the goal throws it away more than it gets
sacked and has less field to lose.

## Why fixing one alone makes it worse

Putting the sacks back at their true rate:

```
                    as it is   with sacks   really
drives a side          10.26        11.31     10.7
plays a drive           6.24         5.77     5.98
seconds a drive          177          161      171
punt                   31.0%        36.9%    35.7%
field goal             19.4%        19.3%    15.7%
touchdown              21.7%        17.3%    21.9%
kicks a side a game     2.33         2.51     1.97
```

Field position and punts come right. Touchdowns fall four points
because the passing was already 10% short and the sacks take it 6%
below life instead of 10% above. Fewer touchdowns means more drives
reach a fourth down, and drives get shorter so more of them fit in a
game, so the kicking gets worse rather than better.

## Where the flatness comes from

The shares handed to the walk give a side's five busiest players 59.9% of
its throws where a side gives them 74.2%. The walk's own leaning and
script multipliers push that back up to 71.8%, so the flatness is in
the projected shares and not in the walk.

Those shares divide a position's work by `Math.pow(standing, sharpness)`
and sharpness is 1. It was swept over 2024 and 1 came out best, .761
against .724 at .5 and .733 at 3. That sweep scored **ordering players**,
which is what the board reads. Picking who catches a particular ball is
a different job and wants a sharper number. The two uses pull opposite
ways on one model.

## What was tried, and what it cost

Sharpening only the walk's own targeting, leaving the projection alone:

```
sharpness   five busiest take   throws to players it cannot sample
   1              63.8%                  19.9%
   1.3            72.2%                  16.2%
   1.6            78.4%                  16.2%
   2              85.2%                    -
really            74.2%                   4.9%
```

It concentrates the throwing and does nothing for the yardage, because
the sampled path already gains 7.63 against a targeted throw's 7.33.
Sharpening to 1.3 and putting the sacks back together still gives
touchdowns 17.2% against a real 21.9%.

## Why it keeps failing

Touchdowns are hypersensitive to yards a play. Five percent off the
yardage costs a fifth of the touchdowns:

```
                 yards a play   touchdown
as it is             5.69         21.7%
with sacks           5.16         17.3%
really               5.41         21.9%
```

So every fix has to land the yardage almost exactly or it trades the
kicking error for a bigger scoring one. Nothing here can be moved on
its own.

## The retune, and what it settles

Three knobs, swept together over one week of 2024: how sharply the walk
picks who gets the ball, how many of the missing sacks come back, and a
scale on the clock. Eighteen combinations, scored on the squared
relative miss across yards a play, drives a side, and the three drive
endings that matter.

```
sharp wasted clock |  yds  drives   TD%   FG%  punt% |  error
  1.8      1  1.06 | 5.18  10.87  18.0  18.0   36.5 | 0.0557
  1.4      1  1.06 | 5.16  10.72  17.5  17.8   36.4 | 0.0608
  1.8    0.6     1 | 5.46  10.82  20.0  19.1   32.1 | 0.0648
    1      0     1 | 5.59  10.26  21.7  19.4   31.0 | 0.0758   <- as it ships
  1.8      0     1 | 5.72  10.18  22.3  20.9   28.7 | 0.1541
the target           5.41  10.70  21.9  15.7   35.7
```

Nothing reaches both. Every setting that brings the kicking down takes
the touchdowns with it, and every setting that keeps the touchdowns
leaves the kicking where it is. The best field goal rate anywhere in
the sweep is 17.8% against a real 15.7%, and it costs four points of
touchdown.

The lowest total error is not the one to ship. It buys 1.6 points of
field goal rate with 4 points of touchdown, and every player's points
on the board come off the touchdowns. What ships is close to the best
available on the thing that matters, and the kicking is what it costs.

So the parameters are not the problem. Something the walk does not
represent is, and the likeliest is the red zone: it reaches scoring
range and settles for three where a side goes and gets seven. No knob
here touches that.

## The structure

Conversion is right at every depth. Of drives reaching a spot, the
share that score a touchdown matches:

```
reached the 10   scores 68.3%   really 68.9%
reached the 20          56.5%          57.3%
reached the 30          48.2%          49.1%
reached the 40          42.5%          42.4%
reached the 50          37.2%          37.2%
```

So the red zone is not it. What is wrong is how many drives get there.
Reaching midfield is exact, 58.6% against 58.7%, and the walk creeps
ahead from there: +0.7 points at the 40, +2.6 at the 30, +3.1 at the
20, +3.6 at the 10. Drives that should stall around the forty reach the
twenty five and kick.

Yards a play, by where the ball is, says why:

```
              as it ships   with the sacks back   really
inside 10        1.82              1.58            1.80
11-20            3.95              3.38            4.09
21-30            5.23              4.67            5.13
31-50            6.29              5.65            5.80
51-70            6.80              6.08            5.99
past 70          6.74              5.96            6.03
```

As it ships, the walk is right near the goal and gains 12 to 14% too
much in the open field. Put the sacks back and the open field comes
exactly right while the goal line falls 12 to 17% short.

Both readings are the same error. Work out what a targeted play has to
gain for each band to come out right once the sacks are in it:

```
band        walk   needs    off by
inside 10   1.82   2.43    -25.2%
11-20       3.95   5.04    -21.6%
21-30       5.23   6.16    -15.1%
31-50       6.29   6.90     -8.9%
51-70       6.80   7.23     -6.0%
past 70     6.74   7.20     -6.4%
```

A targeted play is short everywhere, and worst near the goal. The
missing sacks were covering for it, and covering unevenly: they cost
4.72 yards in the open field and 3.12 near the goal, which is almost
exactly the shape of the shortfall. Two errors, opposite signs, and
they cancel band by band. That is why every aggregate looked fine, why
no parameter fixes it, and why putting the sacks in alone breaks the
scoring.

So the thing to fix is the sampled draw. It widens over the state in
three passes and the last one ignores where the ball is:

```ts
(i) => plays.down[i] === state.down && ... yardline within 20,
(i) => Math.abs(plays.yardline[i] - state.yardline) <= 25,
() => true,
```

A player drawn on the eight gets a play he made at midfield, capped at the
goal line. Getting that conditioning right, and then putting the sacks
back, is the fix. Everything else in here follows from it.

## The order to do it in

1. The target shares, so a fifth of throws stop going to players nobody
   throws to. Sharpening the walk alone gets part of it; the rest is
   that `among` carries 27 players where a side dresses about 11.
2. The pooled draw those fall back to, which gains 4.62 where a
   targeted throw gains 7.33.
3. The sacks and the balls thrown away, drawn from where the ball is.
4. Refit the clock, which will have moved.

Each one changes what the next is measured against, and the yardage has
to come out within a percent or two at the end of it, so they want
doing together with the box score evals beside them.

## Step three, done on its own

The sacks and the balls thrown away are in the walk now, out of turn,
because what they were breaking was the line and not the drive. Two
things were wrong and only one of them is football.

`linesFrom` credited the passer with an attempt for every snap a flag
wiped out, 4.5 a team game, which is why the walk threw 40.7 times a
game where sides throw 33.7. That one is bookkeeping and costs nothing
to put right.

The other is that every pass play named a receiver, so the walk had no
sack and no ball thrown away and a receiver was credited with all of
it. How it is asked decides what it costs. Asked before the throw, the
way the sweep above asked it, a sack is an extra failed pass play and
the drives pay for it. Asked after the throw has already failed, it
takes its share of the failures the pools already produce: 26.9% of
failed pass plays had nobody on them, 59.4% of those were sacks, and a
sack cost 7.09 yards. Then the only new thing is the yards a sack
loses where the incompletion it replaces lost none.

```
                      before   asked before   asked after   2023   2025
drives a side          11.26         12.08         11.43     11.02  10.45
snaps a drive           5.54          5.22          5.47       5.88   6.04
punt                   34%           41%           40%        38%    34%
touchdown              23%           19%           20%        20%    23%
kicks a side a game     1.93           -            1.95       -     1.97
```

The three walk columns are 2025's world, the first two at two passes
through the season and the third at forty. Sides punted 38% of the
time in 2023 and 34% in 2025, and the walk learns its drives off the
four seasons before the one it plays, so which year it is being read
against moves the answer as much as the change does. Asked after the
throw it lands on 2023's endings and four points of punting above
2025's. The drives are still half a drive long either way, which is the
same half a drive the order above is about.

The volume, a team game, walk over what the season had:

```
              2023          2024          2025
          before after   before after   before after
passAtt     1.21  1.01     1.24  1.04     1.26  1.05
targets     1.13  1.02     1.15  1.04     1.17  1.05
receptions  1.02  1.03     1.03  1.04     1.06  1.06
carries     0.98  0.98     0.98  0.98     0.99  0.99
passYds     1.01  1.02     1.05  1.06     1.10  1.11
```

Per player the attempts come right where they were worst. A top twelve
quarterback threw 1.17, 1.20 and 1.20 times what he really threw and
now throws 1.00 in all three seasons; the next twelve go from 1.32,
1.37 and 1.35 to 1.14, 1.14 and 1.11. A top twelve receiver's targets
go from 1.31, 1.15 and 1.20 to 1.18, 1.03 and 1.08. The catches and
the yards barely move, which is the point: none of this was scoring.

What is left is the flatness, which is step one. A receiver's targets a
game over his own comes out at a median 1.07, 0.96 and 1.03 against
1.18, 1.06 and 1.12 before, but over the 24 men the walk throws at most
it is 1.26, 1.34 and 1.37 against 1.39, 1.51 and 1.53. The walk still
picks its own favourites and overfeeds them, and relabelling the sacks
does not touch that. Puka Nacua's 2026 goes from 256 targets to 218
over the same fifteen games it deals him.

## What it cost, and which half cost it

Three arms, each with its own forty pass played season and both benches
read off it: the walk before any of this, the walk with both halves,
and the walk with the sacks left in the state pools. Per season, 2023,
2024 and 2025.

```
                                before        both halves    sacks left in
board, season                .7519 .761 .723 .771   .7530 .762 .723 .773   .7529 .761 .724 .773
board, first 24              .7147 .667 .734 .744   .6989 .666 .687 .744   .6989 .666 .687 .744
the walk's column, season    .7143 .730 .671 .742   .7117 .729 .662 .745   .7122 .727 .665 .744
the walk's column, first 24  .6266 .619 .525 .735   .5059 .572 .381 .565   .4993 .566 .382 .549
weekly, 2025, two seeds      .365                   .358                   .3635
```

The rivals read the same in all three, .7141 and .6083 for where adp
had him and .6468 and .6589 for the walk at nothing, so the arms are
comparable.

The two halves are separable and the pools are not what costs the
first 24. The volume comes out the same either way, to two decimals on
every line, so the whole of it is the flag attempts and the sack draw.
And the first 24 reads .6989 with the sacks in the pools and .6989 with
them out, with the walk's own column a shade worse for keeping them.
Leaving them in buys nothing and charges a fallback throw for the sack
twice, so both halves ship.

What the first 24 costs is the sack itself. The board's fall is one
season, 2024, from .734 to .687, with 2023 and 2025 unmoved; the walk's
own column falls in all three. The walk keeps twenty percent of a seat
on the board, which is why the board only feels a fifth of it. A sack
now takes seven yards off a drive where the incompletion it replaces
took none, and the men the first 24 is ordered on are bunched tightly
enough that a small change in points reorders them. That is the price
of having sacks at all, and the plays say sides take 2.3 of them a
game.

Nothing was tuned to make this look better. The volume is what the fix
was for and the volume came right.

# Where the weekly points line has room left

`boxScoreWeekEval.ts` scored every way of guessing one player's week over
2024 and 2025, weeks 1 to 17, by position and split at week 4.
Everything is full PPR, because Sleeper's points column is PPR. The
script has been deleted and its row is in `docs/scoreboard.md`.

Two rows are the reason the bench exists. "Oracle: usage known" gets the
player's actual targets, carries and pass attempts and has to guess his
rates from his own history. "Oracle: rates known" gets the rates and has
to guess the usage. Together they say which half of a usage model has the
points in it.

Points per player per week, mae and bias:

```
  candidate                          QB wk1-4       RB wk1-4       WR wk1-4       TE wk1-4      QB wk5-17      RB wk5-17      WR wk5-17      TE wk5-17
  ours (shipped ridge)             6.45/+0.26     4.45/-0.17     4.75/+0.41     3.49/+0.37     6.29/-0.13     4.28/+0.24     4.29/+0.00     3.56/-0.26
  sleeper                          6.80/+3.65     4.09/-0.28     4.44/-0.04     3.40/+0.00     6.67/+2.69     4.26/-0.20     4.37/-0.16     3.66/-0.82
  blend 0.5                        6.33/+1.54     4.22/-0.25     4.64/+0.19     3.51/+0.26     6.22/+0.79     4.31/-0.00     4.38/-0.09     3.64/-0.56
  naive trailing 4                 6.92/+0.22     4.26/-0.48     4.83/-0.14     3.54/-0.14     6.53/-0.36     4.46/-0.02     4.45/-0.05     3.77/-0.22
  (a) component                    6.25/+0.52     4.18/-0.19     4.48/+0.11     3.36/+0.24     6.39/-0.06     4.33/-0.08     4.35/+0.07     3.61/-0.30
  (a) component, vegas lift        6.30/+0.77     4.20/-0.10     4.49/+0.21     3.38/+0.31     6.37/+0.26     4.33/+0.06     4.37/+0.21     3.62/-0.22
  (a) component, blend 0.5         6.30/+1.68     4.12/-0.27     4.54/+0.03     3.45/+0.17     6.31/+0.89     4.32/-0.15     4.39/-0.04     3.68/-0.57
  component wk1-4, blend 0.5       6.30/+1.68     4.12/-0.27     4.54/+0.03     3.45/+0.17     6.22/+0.79     4.31/-0.00     4.38/-0.09     3.64/-0.56
  same, QB debias 3                6.02/+0.18     4.12/-0.27     4.54/+0.03     3.45/+0.17     6.19/-0.71     4.31/-0.00     4.38/-0.09     3.64/-0.56
  same, fitted debias              6.02/+0.21     4.17/-0.16     4.55/+0.10     3.52/+0.48     6.20/-0.67     4.34/+0.11     4.40/-0.02     3.68/-0.24
  (c) early from prior season      6.50/+0.71     4.47/-0.00     4.74/+0.48     3.51/+0.50     6.29/-0.13     4.28/+0.24     4.29/+0.00     3.56/-0.26
  oracle: usage known              4.88/+0.61     2.75/+0.01     2.91/+0.19     1.89/+0.17     5.25/+0.01     2.94/-0.03     2.99/+0.07     2.31/-0.13
  oracle: rates known              4.27/+0.43     3.14/-0.20     3.41/+0.02     2.61/+0.06     4.12/+0.16     3.12/-0.17     3.28/+0.12     2.85/-0.03
```

The game simulator has only played the odd weeks, so its candidates are
reported again over that subset, where every line is worse than on the
full set because those weeks are a harder draw:

```
  candidate                          QB wk1-4       RB wk1-4       WR wk1-4       TE wk1-4      QB wk5-17      RB wk5-17      WR wk5-17      TE wk5-17
  ours (shipped ridge)             5.91/-0.00     4.98/+0.07     5.22/+0.20     4.16/+0.09     6.53/-1.13     4.45/+0.38     4.93/-0.06     4.42/-0.89
  blend 0.5                        5.89/+1.87     4.46/-0.01     4.93/-0.10     3.86/-0.10     6.48/+0.53     4.44/+0.16     4.87/-0.08     4.40/-1.10
  (a) component                    5.52/+0.70     4.66/-0.07     4.97/-0.19     4.10/-0.12     6.79/-0.85     4.63/+0.12     5.06/+0.18     4.52/-0.81
  (b) walk usage                   5.73/-0.50     4.64/-0.73     4.94/-0.29     3.86/-0.43     6.96/-1.53     4.52/-0.71     5.12/-0.17     4.46/-1.16
  (b) walk usage, half             5.58/+0.10     4.58/-0.40     4.86/-0.24     3.89/-0.28     6.83/-1.19     4.46/-0.30     4.96/+0.00     4.41/-0.98
  (b) walk points                  5.68/+0.13     4.75/-0.67     5.05/-1.21     3.61/-0.91     7.34/-0.74     4.53/-0.67     5.21/-0.86     4.49/-1.78
```

Targets and carries, mae per player per week, over every week:

```
  candidate                         QB tgt/car      RB tgt/car      WR tgt/car      TE tgt/car
  (a) component                      0.02/1.86       1.22/3.32       1.89/0.21       1.56/0.07
  (b) walk usage                     0.03/2.13       1.29/3.61       2.20/0.22       1.89/0.08
  (b) walk usage, half               0.03/1.84       1.25/3.44       2.07/0.23       1.85/0.08
```

Matchup Brier over the same random lineups, under a normal approximation
rather than the app's copula draws, so read the numbers against each
other and not against the shipped calibration bench:

```
  sleeper                                    0.2085
  component wk1-4, blend 0.5                 0.2112
  same, QB debias 3                          0.2112
  same, fitted debias                        0.2113
  (a) component, blend 0.5                   0.2125
  blend 0.5                                  0.2129
  ours (shipped ridge)                       0.2241
  (a) component                              0.2253
```

## Reading it

Most of what is left to win is usage, not efficiency, and it is not close
at running back and receiver. Handing the model a back's actual carries
and targets takes his error from 4.33 to 2.94, a third of it, where
handing it his actual yards per carry and touchdown rate takes it to
3.12. At receiver the same split is 4.35 down to 2.99 against 3.28. The
one position that goes the other way is quarterback, where knowing the
rates is worth more than knowing the attempts (4.12 against 5.25), which
fits a position whose points come from yards per attempt and touchdowns
rather than from how often he throws. So a better weekly line at the
skill positions means predicting touches, and the component model's own
usage error says where that work is: it misses a back's carries by 3.3 a
game and a receiver's targets by 1.9.

Sleeper gives a quarterback about three points a week more than he
scores, and half of that goes straight into the blend. Taking a flat three off his
quarterback number before the blend wins 0.31 of error in weeks 1 to 4
and 0.03 from week 5, and it takes the bias from +1.68 to +0.18 early.
Fitting a bias per position instead, on the other test season, comes to
3.38 for 2024 and 2.48 for 2025 at quarterback and under 0.7 everywhere
else, and it lands on the same quarterback error while giving back a
little at back and tight end. So the flat three ships and the fit does
not. The component line in weeks 1 to 4 with that de-bias is what the
site now writes: 6.02/4.12/4.54/3.45 against the shipped blend's
6.33/4.22/4.64/3.51, and the same numbers from week 5 on.

The site is built at half a point a catch and Sleeper publishes full
PPR, and until September 2026 the two were blended as they came, so
every receiver in the slate was three points or so too high for a half
PPR league and more for a standard one. Sleeper's three formats differ
only in what a catch pays, so his full PPR number less half a point a
catch is exactly his half PPR number, and the fetch now keeps his
catches so the build can do that sum. The slate ships those catches
too, along with what a catch paid, and the app moves every point figure
by the difference for the league it is showing. The board never had
this problem because it ships the parts of a game and scores them on
the way in.

The component model already beats the shipped ridge across the early
weeks, by 0.20 at quarterback, 0.27 at back, 0.27 at receiver and 0.13 at
tight end, and it loses by about a tenth from week 5 on. That is the
split to ship: the ridge has four weeks of in-season form to fit and
nothing before that, and a player's previous season put through per-touch
rates is a better guess in September than his season line is. Three
things that looked worth trying are not. Scaling a player's touches by his
side's implied total costs a tenth of a point everywhere, so Vegas is
already in the ridge and adding it again double counts. The game
simulator's touches are worse than his trailing four games at predicting
his own touches, at every position, and its points are biased a point
and a half low at quarterback and tight end, so it belongs nowhere near
the usage input until that bias is fixed. And splitting the residual
model into 10 or 20 buckets instead of 5 moves the Brier by 0.0004: it
does widen the top of the band, a back projected for 22 going from a
21.6-point eighty to 24.9, but nothing downstream notices.

## Playing out the rest of a game that is under way

The live pages price what a player still has to come by taking his whole
week line and multiplying it by the fraction of the game left, and then
the copula posterior pulls that toward what he has already done. Neither
of them knows the score, the clock or who has the ball. The game engine
does, now that `playGame` takes a starting state, so the third way to
answer the question is to play the rest of the game out snap by snap and
add up what each player gets.

`scripts/aggregateCheckpoints.ts` stops every played game at six snaps
and writes them to `data/curated/checkpoints-<season>.csv`: the end of
each of the first three quarters, the middle of the second quarter, the
first third down of the second quarter, and the first snap inside the
twenty in the third. Each one gives the state the engine takes over
from, what each player had scored by then, and what the rest of the game
gave him, all in PPR. 2024 gives 1595 of them over 272 games and
2025 gives 1602.

`liveRemainderEval.ts`, since deleted and with its row in
`docs/scoreboard.md`, scored the three ways against that, by position
and by checkpoint, for weeks 3, 6, 9, 12 and 15 of 2024 and
2025. It also scored the two sides' remaining points on their own, which
is the check on whether the engine is right about the game at all before
anybody argues about a receiver, and it pairs random lineups off the
week's pool to get a Brier score and an implied against realised spread,
each player's draws being what he has plus what the variant says is left.
The sim ships if it wins on error at every position at half time and at
the end of the third quarter and stays level with them on the Brier
score and the spread.

Week 9 of 2024 and 2025, 174 checkpoints, 60 runs a checkpoint. Each
cell is the mean absolute error in points and then the bias, so a
negative number means the variant said less than the player scored.

```
                  time scaled    copula posterior  remainder sim
endQ1    QB       5.44 / -0.92   6.24 / -2.51      6.53 / -2.91
         RB       4.60 /  0.36   4.67 /  0.50      4.64 / -0.42
         WR       4.71 / -0.87   5.21 / -2.24      5.19 / -1.79
         TE       4.78 / -1.11   5.68 / -1.88      4.88 / -1.89
thirdQ2  QB       5.47 / -1.01   6.39 / -2.51      6.58 / -2.86
         RB       4.67 /  0.20   4.80 /  0.23      4.79 / -0.61
         WR       4.64 / -0.80   5.21 / -2.00      5.00 / -1.73
         TE       4.79 / -0.96   5.61 / -1.57      4.68 / -1.32
midQ2    QB       5.45 / -1.36   6.93 / -2.67      6.54 / -2.58
         RB       4.46 / -0.03   4.63 / -0.19      4.53 / -0.45
         WR       4.37 / -0.76   5.21 / -1.64      4.45 / -1.32
         TE       4.43 / -1.07   5.25 / -1.52      4.63 / -1.38
half     QB       5.04 / -0.00   6.03 / -0.11      5.23 / -1.28
         RB       3.74 /  0.29   3.79 /  0.28      3.58 / -0.36
         WR       3.80 /  0.16   4.55 /  0.16      3.82 / -0.41
         TE       3.85 / -0.46   4.37 / -0.12      3.72 / -0.84
redQ3    QB       4.75 / -0.84   5.53 / -1.29      4.93 / -1.23
         RB       3.56 / -0.11   3.71 / -0.24      3.48 / -0.27
         WR       3.46 / -0.18   4.14 / -0.30      3.48 / -0.55
         TE       3.62 / -0.46   4.08 / -0.29      3.77 / -0.65
endQ3    QB       4.09 / -0.67   4.48 / -0.90      3.57 / -0.98
         RB       2.80 / -0.30   2.78 / -0.48      2.76 / -0.32
         WR       2.85 / -0.38   3.13 / -0.48      2.71 / -0.52
         TE       2.58 / -0.29   2.83 / -0.07      2.53 / -0.48
```

The two sides' remaining points, which is the sim answering for the game
rather than for anybody's fantasy team:

```
endQ1    MAE 6.15  bias -1.96
thirdQ2  MAE 6.31  bias -2.11
midQ2    MAE 6.28  bias -1.80
half     MAE 5.92  bias -0.54
redQ3    MAE 5.45  bias -0.59
endQ3    MAE 4.34  bias -0.53
```

And the paired lineups, about 150 pairs a checkpoint. The two spread
columns are the width the draws implied against the width that came
out, first for one side's total and then for the margin between two:

```
                  brier    side          margin
endQ1    time     0.2207   14.1 vs 16.8  19.3 vs 24.4
         copula   0.2306   11.4 vs 20.5  16.1 vs 26.0
         sim      0.2334   14.7 vs 20.3  20.6 vs 25.7
thirdQ2  time     0.2029   13.7 vs 15.7  18.6 vs 21.5
         copula   0.2021   10.8 vs 19.6  15.2 vs 22.8
         sim      0.2345   14.3 vs 19.9  20.2 vs 23.9
midQ2    time     0.2056   11.2 vs 16.3  15.3 vs 23.4
         copula   0.2475    8.0 vs 20.4  11.3 vs 26.7
         sim      0.2041   13.3 vs 18.2  18.6 vs 24.2
half     time     0.1429    9.4 vs 13.7  12.8 vs 19.7
         copula   0.1594    6.3 vs 15.6   8.8 vs 22.3
         sim      0.1501   12.0 vs 13.9  17.0 vs 20.0
redQ3    time     0.1367    7.7 vs 12.9  10.5 vs 18.4
         copula   0.1629    4.7 vs 14.9   6.6 vs 20.9
         sim      0.1329   11.1 vs 13.3  15.8 vs 18.6
endQ3    time     0.0968    4.7 vs 10.5   6.4 vs 14.7
         copula   0.1204    2.3 vs 11.6   3.2 vs 16.2
         sim      0.0980    8.8 vs 10.7  12.3 vs 14.4
```

## Reading the remainder

The sim clears the bar. It beats the copula posterior at all four
positions at half time (6.03 to 5.23 at quarterback, 3.79 to 3.58 at
back, 4.55 to 3.82 at receiver, 4.37 to 3.72 at tight end) and at all
four again at the end of the third quarter, where the quarterback gap is
4.48 to 3.57. It also beats it on the Brier score at both (0.1594 to
0.1501, and 0.1204 to 0.0980), so the matchup odds do not pay for the
per-player win.

The spread is where the copula is worst and the sim helps most. At half
time the copula's draws imply a side scores within 6.3 points of its
projection when sides actually land 15.6 away, and it implies an 8.8
point margin where the played one is 22.3. That is draws far too tight,
which is what makes a live matchup page too sure of the favourite. The
sim implies 12.0 against 13.9 and 17.0 against 20.0. It is still narrow,
but it is close enough to argue about rather than out by a factor of
two.

Early in a game the sim is the worst of the three, and the reason is
plain in the bias column: it is short 2.9 points on a quarterback at the
end of the first quarter and short 1.96 on a whole side's remaining
points. A game with three quarters left is nearly a whole game, so the
engine's own low scoring has three quarters to accumulate, where the
week line scaled by the clock inherits a projection that was fitted to
be unbiased. By half time the remaining bias is down to half a point a
side and the ordering flips. So the shipped answer should be the clock
scaling early and the sim from half time on, and the engine's scoring
bias is the thing to fix before it is trusted before half.

Two cautions. This is one week of each season, so a position cell is 59
to 159 players and a Brier cell about 150 pairs; the half time and third
quarter wins are consistent across all four positions, which is harder
to get by luck than any single one of them, but the size of each win is
not settled. And the time scaled variant uses the component line rebuilt
in process rather than the shipped slate, since only two slates were
ever written to `docs/data`.

The per-player rate reconciliation and the pass-catcher fallback both have
numbers now, in the next section. `matchupCalibration.ts`, now deleted,
was left alone: a lineup there needs all
seven players drawn, the walk has only played the odd weeks, and a Brier
over the subset of lineups where every slot has simulator runs cannot be
read against the 0.2112 the shipped bench reports.

## Reconciling the rates, and the fallback with the sacks

Two more walks, each played over the same odd weeks of 2024 and 2025 and
each written to its own file.

`VARIANT=component-rates` keeps the trailing shares and adds the per-player
rates. Every player gets one multiplier per call, his shrunk yards per
target over what his position averages, likewise per carry, likewise for
his touchdowns, and a quarterback gets the same per attempt he throws.
The pooled draw's level term is replaced by it outright, since both say
how good a player is at this. His own sampled plays get the smaller
correction of his history against what those plays already say. The
touchdown multiplier moves a drawn gain onto the goal line, or off it,
inside the twenty.

`VARIANT=component-full` adds the two the top of this file asks for
together: the sacks and the throwaways go into the depth pools the
pooled draw samples, and a player too thin to sample borrows the plays of
the busy players on his own side before he falls back to the crowd.

Targets and carries, mae per player per week:

```
  candidate                         QB tgt/car      RB tgt/car      WR tgt/car      TE tgt/car
  (a) component                      0.02/1.86       1.22/3.32       1.89/0.21       1.56/0.07
  sim, component shares              0.03/1.95       1.29/3.61       2.09/0.22       1.85/0.09
  sim, component-rates               0.03/1.93       1.29/3.58       2.12/0.22       1.86/0.09
  sim, component-full                0.03/1.95       1.29/3.59       2.10/0.22       1.86/0.09
```

Points, over the weeks the walk has played:

```
  candidate                          QB wk1-4       RB wk1-4       WR wk1-4       TE wk1-4      QB wk5-17      RB wk5-17      WR wk5-17      TE wk5-17
  (a) component                    5.52/+0.70     4.66/-0.07     4.97/-0.19     4.10/-0.12     6.79/-0.85     4.63/+0.12     5.06/+0.18     4.52/-0.81
  sleeper                          6.55/+3.74     4.27/-0.07     4.86/-0.36     3.63/-0.36     6.85/+2.27     4.44/-0.04     4.89/-0.09     4.42/-1.30
  sim, component shares            5.65/+0.16     4.70/-1.06     5.26/-0.45     3.78/-0.37     6.89/-1.31     4.70/-1.18     5.16/-0.39     4.72/-1.13
  sim, component-rates             5.59/+0.11     4.67/-1.03     5.26/-0.44     3.87/-0.32     6.87/-1.30     4.71/-1.13     5.21/-0.46     4.70/-1.12
  sim, component-full              5.69/+0.16     4.70/-1.03     5.28/-0.45     3.85/-0.37     6.88/-1.28     4.70/-1.12     5.18/-0.44     4.76/-1.14
  sim, component-rates: points     6.69/+1.45     4.65/-1.15     5.40/-1.20     3.92/-0.86     7.99/+0.36     4.78/-1.07     5.46/-0.88     4.83/-1.68
  sim, component-full: points      7.02/+1.40     4.81/-1.08     5.48/-1.19     3.88/-0.95     8.03/-0.11     4.81/-1.11     5.37/-1.02     4.87/-1.80
```

The run spread:

```
                component walk              component-rates            component-full
            run sd  week sd  cov  1.2   run sd  week sd  cov  1.2   run sd  week sd  cov  1.2
  QB          7.45     8.90 67.2 77.1     7.41     9.86 63.3 71.3     7.33     9.89 60.8 72.0
  RB          5.59     6.42 75.5 84.3     5.57     6.55 74.8 83.1     5.50     6.61 74.1 82.6
  WR          6.05     7.12 77.6 83.2     6.15     7.32 76.6 82.7     6.10     7.27 77.2 82.9
  TE          4.94     6.28 79.1 83.9     4.94     6.41 76.4 81.5     4.91     6.48 75.2 80.4
```

## Reading it

Neither one works. The gate was to beat `(a) component` at every
position in both splits, and no position is won in either split by
either walk: the touches still miss a back's carries by 3.58 against the
component line's 3.32 and a receiver's targets by 2.12 against 1.89, and
the points lose everywhere except tight end early, which the trailing
shares already won.

The rates were meant to take the low bias off back and tight end, and
they do not. A back's bias goes from -1.06 to -1.03 in weeks 1 to 4 and
from -1.18 to -1.13 from week 5, which is a twentieth of a point where
the gap to the component line is a point. So the bias is not in the
per-touch rates. Sharper shares hand a busy player more work and the work
itself is short; reconciling what he makes of a touch against his own
history does not lengthen it, because his history is measured over the
same short plays. The shortfall the top of this file works out, a
targeted play needing 15 to 25% more near the goal, is the thing to fix,
and it lives in how the sampled draw is conditioned rather than in any
per-player number.

Where the rates do bite is the walk's own points, and they bite the
wrong way: a quarterback's error goes from 5.90 to 6.69 early and from
7.28 to 7.99 from week 5. His passing yards are his receivers' catches,
so a throw is now multiplied twice, once for the receiver and once for
the passer, and the two compound. One multiplier per throw is what that
says, and the passer is the one to keep.

Putting the sacks in the depth pools and giving a thin player the busy
players' plays moves almost nothing, 2.10 receiver targets against 2.12 and
a bias inside a hundredth. The fallback was already much smaller than
the 20.5% at the top of this file: restricting `among` to the players with
trailing usage had taken most of it out, so there was little left for
the stand-in pool to catch, and the sacks on the pooled path arrive
where the sampled path already had them.

The runs get worse as a fit. `week sd` rises at every position on both
walks, a back's from 6.42 to 6.61 and a quarterback's from 8.90 to 9.89,
and coverage falls with it. So the reconciliation moves players further from
where their weeks land.

`DEALT_WIDER` stays at 1.2. The case for refitting it to about 1.05 was
read off the component walk, where the raw runs covered 75 to 79% on
their own. On these two they cover 61 to 77%, and with the 1.2 stretch
they come to 80.4% at tight end and 82.9% at receiver, which is close
enough to the target that the stretch is doing work again. Since neither
walk should ship, nothing downstream changes.

## The point a game the engine had no way to score

The engine scores a side's own drives and nothing else. Over 2022 to
2025 a side scored 22.39 points a game and its own drives produced
21.40, so a point a game comes from somewhere the walk cannot reach.
That is measured off `drives.csv` against the final scores, 2174 team
games.

The play by play says where it comes from, per side per game:

```
  pick six          0.064
  fumble return     0.033
  punt return       0.015
  kickoff return    0.011
  safety            0.026
```

which is 0.92 points a side a game. The rest is blocked kicks and
defensive conversions.

As rates on the thing that produces them: an interception comes back
for a touchdown 8.7% of the time and a lost fumble 6.4%, so 7.7% of
the takeaways the walk knows, since it does not tell the two apart. A
punt goes back 0.39% of the time and a kickoff after a score 0.25%. Of
the 60 safeties, 49 came on a drive that started at or inside the ten,
and 2019 drives started there, so 2.4% of those.

`gameFromDrives.ts` now draws all five. Either touchdown leaves the
side it was scored on receiving, so the ball does not change hands,
and a safety hands over the way a drive that ended any other way does.
`NO_RETURNS` turns the lot off, for telling this apart from what the
offence does.

The remainder bench has not been run since, so the only numbers for it
are still the ones above: MAE 6.15 and bias -1.96 on a side's remaining
points at the end of the first quarter. Three quarters of a game is
0.74 of the point a game, so that much of the -1.96 is what this
change can account for and the rest is the offence.

Why no bench saw it. `boxScoreEval.ts` scored a side's points against
the sum of its own drives' points, so a return was not in its truth and
never could be. `liveRemainderEval.ts` scored against the scoreboard,
which has every point on it, and that is the bench where the missing
point a game shows up as bias. Both scripts have been deleted and their
rows are in `docs/scoreboard.md`.

## Getting the sim into a static site

The site has no server, so the browser cannot ask the fitted model
anything. `scripts/buildSimTables.ts` asks it instead, on a grid, and
writes the answers to `docs/data/sim-<season>.json` as base64 bytes:
each side's run rate by down, distance, field position, score and
clock; who the ball goes to; each player's catch rate and sixteen gain
quantiles; and the league's kicks, punts, fourth downs, turnovers,
penalties and seconds a snap. A season is 201 KB on disk and 85 KB
gzipped. `app/lib/remainder.ts` is the same drive and game loop reading
those bytes, and it runs in a worker at 2000 replays of a half in about
180 ms, against 8 seconds for 60 replays in Node.

`scripts/buildSimTables.ts` reads the roster of one week, and a side on
its bye has none that week, so the four teams on bye are built from the
nearest week they played.

A season nobody has played yet has no games to fit anything on, so the
play behaviour, the team tendencies and the league rules all come from
last season and only the casts are this season's: who is on the roster
now, ordered by the carries and targets he saw last year, with the
quarterback being whoever threw most. The sides are the same franchises
either way, so a team's run rate is reused unchanged. The live page
also falls back to last season's file when this season has none, and a
player who has moved or arrived since is absent from it, which puts him
back on the copula rather than on nothing.

`scripts/simAgreement.ts` asks both engines about the same checkpoints.
Over 20 checkpoints of 2025 week 10 at 60 runs each, the browser engine
is 0.73 points a player away from Node with no bias, and 1.47 points a
side away, of which 0.65 is scoring sides high.

That side bias was 0.88 until the fourth down table learned the score
and the clock. The fitted model keys the choice on the score band and
the time band as well as the spot, and the table was sampled once at
nil apiece with twenty minutes left, so a side behind in the fourth got
the kicker where the staff would have gone for it. The remaining 0.65
is worth another look: with the per-player bias at -0.05, whatever is
still generous is not reaching anybody's fantasy line, which points at
the kicks rather than the gains.

## A defence gets a week of its own

The board projected a defence by dividing last season's box score by
seventeen, so every week said the same thing whatever the fixture. That
orders defences within a week no better than chance.

`defenceWeekEval.ts`, since deleted and with its row in
`docs/scoreboard.md`, scored each candidate against the actual
paid week over all 1088 defence weeks of 2024 and 2025 that Sleeper has
a projection for. Which defence to start is a question about the order
inside one week, so the number to read is the mean Spearman within a
week, with the mean absolute error and the bias beside it.

```
every week            MAE   bias   rank corr
  ours (the board)    4.32   0.54    0.065
  sleeper (pts_std)   4.08   0.79    0.314
  sleeper's parts     3.91   0.23    0.319
  rival               3.85  -0.12    0.341
  rival + sleeper     3.86   0.06    0.350
  what ships          3.84   0.06    0.357
  perfect             0.00   0.00    1.000
  constant            4.09  -0.00    0.000

weeks 1 to 4          MAE   bias   rank corr
  ours (the board)    4.02   0.45    0.167
  sleeper's parts     3.91   0.32    0.249
  rival               3.90  -0.13    0.198
  what ships          3.91   0.32    0.249

weeks 5 on            MAE   bias   rank corr
  ours (the board)    4.42   0.57    0.035
  sleeper's parts     3.91   0.20    0.339
  rival               3.84  -0.12    0.382
  what ships          3.82  -0.02    0.388
```

Nothing beats a flat constant by much on the error, which is how noisy
a defence week is. The ordering is where the difference is: the board
reads 0.035 from week 5 on, and the new line reads 0.388.

The rival is a four weight fit: the defence's own last six paid weeks,
the sacks the other side gives up a game, and what the betting line
expects that side to score. The opponent's giveaways were in it and
came out, because the weight would not settle (-0.58 fitting on 2025,
+0.59 fitting on 2024) and dropping it cost nothing. Fitted on one
season and scored on the other, both ways round.

So `src/features/defenceWeek.ts` ships the fit, on 2024 and 2025
together, and hands the week back as parts: a rate per event and a
chance of each points-allowed bracket, which a league pays under its
own ladder the way it pays the board. The points allowed come off the
line (-2.61 + 1.146 x the implied total, spread 8.9) and the counting
rates are the defence's own shrunk toward the league, then scaled so
the parts pay what the fit said.

Sleeper ranks the early weeks better, 0.249 against 0.202, because the
rival has no weeks of its own to read yet. So the slate's blend takes
Sleeper's number through week 4 and ours from week 5.

Sleeper's own `pts_std` runs 0.56 above its parts paid under our
ladder, because it pays a kick or punt return touchdown that a defence
ladder does not. Repaying its parts is both closer to our truth and
better ordered, so that is what the slate compares against.

One correctness fix came out of this. A defence's fumble recoveries
were read from `def_fumbles`, which is a defender losing one of his
own, about a tenth of a game. The recovery is `fumble_recovery_opp`, at
about 0.47 a game, so every actual defence week was a point and a half
light and the board's line with it. That is fixed in the board and in
this bench. `defenceForecastEval.ts` and `defenceMatchupEval.ts` still
read the old column, and both have since been deleted.

# What a part played game says about the rest of it

`partialGameProbe.ts` backs `RATE_SHARE` in `app/lib/copula.ts`. It cuts
every player game in `touches.csv` at a fifth, a third and half the game
clock, writes the pace before the cut as a normal off the player's own
season the way the live draws do, and regresses the points after the cut
on it, centred inside a player season so how good he is cannot stand in
for how his afternoon started.

The slope is slightly negative at every cut, from -0.024 at a tenth
played to -0.065 at half, and the correlation with it, -0.04 to -0.12
over 21885 player games in 2021 to 2025. A game with one play worth more
than half the early points is no different. So a pace over the first
half of a game says nothing about the rest of it that the player's own
week does not already say, and the weight the live draws used, the
fraction played itself, was a factor of four to ten too strong at the
cuts this path covers.

No positive rate share fits a negative slope, so `RATE_SHARE` is 0.1,
which is the most the measurement allows rather than a number read off
it. Leaving it at zero would delete the pace, and with it the
quarterback who is hot at half time lifting his receivers, which this
probe does not measure.

The width was checked the same way, on how often the middle 80% of a
predicted remainder contains what happened. The old draws covered 0.77
at a tenth played and 0.44 at half, because scaling a whole week down by
the fraction left understates how much the plays in a quarter vary. The
shipped width grows with what is left instead, and covers 0.79 and 0.71.

# How the season outlook rates a team

`seasonOutlook.ts` prints a projected regular season for all 32 teams:
expected wins, a 10th to 90th percentile win range, division and playoff
odds, and the record so far. Run it with `npx tsx
scripts/seasonOutlook.ts`, and add `--markdown` for tables you can paste
into a document. It reads `games.csv`, so refresh that first with `npx
tsx scripts/fetchData.ts --seasons 2026 --force`.

A rating is how many points a team would beat an average opponent by on
a neutral field. Two fits produce one, and both are least squares on the
same rows: one row per game, plus one for the home team and minus one
for the away team, with a ridge penalty pulling each rating toward a
prior.

The first fit reads scoring margins, capped at 21 points so a blowout
counts as a comfortable win rather than as proof, over last season
including the playoffs and this season to date. A game this season
counts two and a half times what a game last season does. Its prior is
zero, which is what shrinks a 4-13 team back toward the league.

The second fit reads the closing spread of every game this season with a
line posted. A spread is the market's own estimate of the gap between
two teams plus home field, so fitting ratings to it takes the market's
view directly. Its prior is the margin rating and its penalty is light,
so a team the market has priced follows the market and a team it has not
stays where its margins put it. That prior does the work early in a
season: one week of lines is 16 numbers for 32 ratings, which leaves a
whole ridge of equally good answers, and the penalty picks the one
closest to what the games say.

The printed rating is two thirds the line fit and one third the margin
fit. Home field comes from the average home margin over the three
completed seasons before the one being projected, about 2.2 points, and
a neutral site game gets none of it.

From there each remaining game is a coin weighted by the rating gap plus
home field, read off a normal with a standard deviation of 13.5 points
on the margin. The season runs 20000 times, the games already played are
added to every run, and wins, division titles and playoff berths are
counted. Seeds are fixed, so two runs of the same data agree.

Seeding uses win percentage, then head to head where two teams played,
then division record inside a division and conference record across two,
then a coin flip. Strength of victory, strength of schedule, common
games and net points are left out, and a three-way tie is settled by
those same pairwise comparisons rather than by the reduction the league
applies, so a division race that finishes level is a rough count rather
than an exact one.

# What weighting a touch by leverage is worth

`aggregateLeverage.ts` counts every target and every carry twice, once as
itself and once multiplied by how much the game was still in the balance,
into `data/curated/leverage.csv`. That is 55712 player weeks over 2015 to
2025 and 7.2 megabytes. Each row also keeps receptions, air yards, first
and second down work, and looks inside the twenty and inside the ten,
with the side's total for each of them beside it.

`src/model/leverage.ts` has two ways to put a number between zero and one
on the state a play was run from. `doubt` is 4p(1-p) on the win
probability the side with the ball had. `margin` tapers on the score
instead, from nine points in the fourth quarter down to nothing at
seventeen, with both thresholds scaled back through the rest of the game
by the square root of the time left, so nine points with a quarter to go
is eighteen at kickoff. Nine and seventeen are the thresholds the fourth
quarter probe behind `app/lib/remainder.ts` found, so `margin` stretches
that finding over the whole game rather than guessing again.

`leverageUsageProbe.ts` asks whether a player's share through week w
orders his points a game over weeks w+1 to w+4 better than his raw share
does. Weeks 4 to 13 of 2015 to 2025, in PPR, a player counting once he
has 20 targets and carries behind him and played two of the next four.
Weeks won is how many of the 110 season weeks the weighted share ordered
better in, and seasons is the same count over the eleven seasons, which
is the harder test because the ten weeks of one season share most of
their players.

```
position  measure       raw    leverage   within a week   weeks won  seasons  agree   pairs
RB        carry share   0.572  0.578     0.558 / 0.564     71/110     8/11  0.992    7307
RB        target share  0.475  0.493     0.458 / 0.475     82/110     9/11  0.976    7307
RB        work share    0.616  0.615     0.604 / 0.603     50/110     5/11  0.989    7307
TE        carry share   0.098  0.108     0.100 / 0.111     50/109     7/11  0.975    3283
TE        target share  0.525  0.529     0.452 / 0.458     66/109     7/11  0.985    3283
TE        work share    0.525  0.541     0.447 / 0.472     72/109     7/11  0.977    3283
WR        carry share   0.064  0.066     0.063 / 0.064     65/110     5/11  0.988    9319
WR        target share  0.583  0.581     0.553 / 0.554     57/110     5/11  0.985    9319
WR        work share    0.583  0.588     0.551 / 0.559     74/110     9/11  0.982    9319
```

The same again over only the players under 15% of their side's work,
which is where the idea should matter most:

```
position  measure       raw    leverage   within a week   weeks won  seasons  agree   pairs
RB        carry share   0.216  0.238     0.168 / 0.190     72/110     8/11  0.950    3153
RB        target share  0.183  0.194     0.154 / 0.173     61/110     5/11  0.949    3153
RB        work share    0.299  0.311     0.252 / 0.272     66/110     6/11  0.931    3153
TE        carry share   0.094  0.103     0.096 / 0.107     49/107     7/11  0.974    3221
TE        target share  0.511  0.514     0.438 / 0.443     64/107     7/11  0.984    3221
TE        work share    0.510  0.527     0.428 / 0.455     71/107     7/11  0.975    3221
WR        carry share   0.034  0.033     0.036 / 0.034     54/110     4/11  0.986    8073
WR        target share  0.510  0.508     0.464 / 0.469     61/110     5/11  0.979    8073
WR        work share    0.508  0.515     0.465 / 0.477     72/110     9/11  0.973    8073
```

`margin` is the shipped shape. It ordered better in 587 of the 987 season
weeks the first table counts where `doubt` managed 555, and the pooled
numbers differ by a few thousandths in both directions.

Read straight, the weighting does not beat raw share by enough to replace
it. The agree column says why: the two order the same players at .93 to
.99, so there was never much room for either to move. The cell it does
help is a back's target share, .475 raw against .493 weighted, 82 weeks
of 110 and 9 seasons of 11. A back catches passes when his side is
behind, which is where the score distorts usage most, so that is where
the idea had the most to find. A rotational back's carry share is the
other one, .216 against .238 over the 3153 weeks under 15% of a side's
work, 8 seasons of 11.

Everything else is inside the noise or the wrong way round. A back's work
share, his targets and carries together, which is the best single number
he has at .616, goes to .615 and wins 5 seasons of 11. A receiver's
target share goes .583 to .581 and also wins 5 of 11.

Nothing in the model reads the file, and on these numbers nothing should
read it in place of raw share. It still answers the question it was built
for, which is which backup is being worked into a role rather than
mopping up, and there it adds two hundredths of ordering on a rotational
back's carries.

The last block of the probe checks the trend `src/features/leverageUsage.ts`
reports, which is the last three weeks of share against everything before
them, pulled toward the position's mean by how many chances are behind
it. Against how a player's points a game actually moved, from the weeks
before the probe week to the four after it, the trend ranks .091 for a
back, .045 for a receiver on targets and .041 for a tight end. Positive
at every position, and small.
# What a draft price is worth

`marketPriceProbe.ts` prints all of this in about fourteen seconds. It
covers 1892 priced players over 2015 to 2025, PPR points a game, and
every season is scored against a curve fitted only on the seasons before
it.

The price is a good ordering and the hit rate is close to calibrated.
Points a game order at .70 Spearman against a curve that never saw the
season, and bucketing players by the chance the curve gave them lines up
with how often they finished inside the starter tier: 14.3% said against
15.6% really over 409 players, 36.9% against 36.6% over 254, 52.7%
against 52.8% over 235. The top bucket is the one that is off, 68.2%
said against 72.5% really, so an early pick hits slightly more often
than the curve admits.

## The two fits cannot be separated

Fitting points a game as a straight line on log price with one slope and
a position offset, against a windowed fit that pools neighbouring prices
until nothing rises with price, gives the same 3.78 points of error.
Each orders players better in four of the eight scored seasons, and no
season separates them by more than .02 of ordering. The windowed one
ships because the quantiles and the hit rate come off the same window,
so one thing is fitted rather than two.

## How wide the outcome runs at a cheap price

The outcome at a given price is close to symmetric. Measured as the mean
minus the median over the middle eight tenths, every position and price
band comes out inside ±0.08, and the season total says the same thing as
the rate. The cheapest back band is the most skewed on the board at 0.08
for points a game and 0.19 for the total, which is small.

What does move, and moves a lot, is the width. From the 10th to the 90th
percentile as a multiple of the median:

```
RB 1-12   0.67     RB 49-96  0.92     RB 97-160  1.44
WR 1-12   0.60     WR 49-96  0.82     WR 161+    1.35
QB 13-24  0.39     QB 49-96  0.46     QB 97-160  0.64
```

A cheap pick is the same shape of bet as an early one spread over twice
the range, and a quarterback is half the bet a back is at any price. A
ranking step should read the quantile width rather than reach for a skew
correction.

## What a wide pick spread says about a player

At a fixed price, cutting players into thirds by how wide their pick ran
across the sampled drafts, the right tail does not move: 11.4% of the
tightest third beat the 90th percentile for their price against 9.6% of
the widest, which is 1.0 standard errors and the wrong way round.

The hit rate does move, and also the wrong way round. 40.3% of the
tightest third finished inside the starter tier against 33.3% of the
widest, 2.5 standard errors apart. A room that cannot agree where a
player goes is telling you he is less likely to start, not that he has
more upside. How many drafts took him points the same way and does not
clear two standard errors, at 1.5.

The thirds are level on price, which is what makes them comparable: each
one averages .46 to .49 of the way through its own price window, where
half is dead level. The measure is a within-window rank, so a tenth
rounder whose pick moves four rounds is being compared against other
tenth rounders rather than against first rounders.

Nothing here is fed forward yet. The next thing to try is shading the hit
rate by the spread rather than shading the mean or the tail.

## What the numbers rest on

Two to three drafted players a season never appear in a stat line, and
they are kept at zero points a game rather than dropped. Nought to two
board names a season match nobody on any roster and are left out, so the
name join is close to complete. Every board from 2015 to 2025 has the
pick spread and the draft count on it. Boards pulled before September
2026 do not, because `pullAdp.ts` was dropping both fields on the way to
disk; it keeps them now, so the 2026 board has to be pulled again before
the disagreement measure can say anything about this season.

# Whether a sleeper score beats who is hot

`sleeperEval.ts` prints all of this in about twenty seconds. At weeks 4, 6
and 8 of each season it takes the players priced past pick 100 or not
drafted at all, has every method pick its top twenty, and scores those
twenty on what they went on to average and on how many of them finished
inside the tier a league starts. That is 11529 player cuts over eight
seasons, 9110 of them cheap enough to be picked from, all in PPR.

`src/model/sleepers.ts` is the model. One ridge fit predicts points a
game over the rest of the season from the price curve's median and width,
the player's work share, the leverage lift on that share, his shrunk
trend, his points a game so far, his games played and how far his pick
moved across the sampled drafts. Its score is that number less the same
fit's number for a player at the same price and position whose form is
average for that position, so the price level comes out of it. The
reasons come back with the score: each one is a term's weight times how
far the player is from an average player at his position, and they add up
to the score exactly.

Every method is scored under two readings of what happened after the cut,
because the first one pays a ranking for durability nobody could see in
week 6.

The first reading is the one this bench has always used. Points a game
divides by the games the player's club played rather than by the ones he
played, and the starter tier is taken on total points, so a back who tore
something in November falls out of the tier.

The second reading divides by the games he played and takes the tier on
that rate, among the candidates who played at least four games after the
cut. Four is the floor because the rest of a season runs ten to fourteen
weeks from these cuts: two big afternoons off a bench would otherwise
land a player inside a tier, and six would throw away most of the players
the reading exists to keep. 6776 of the 9110 cheap candidates clear it.
Moving the floor to two or to six leaves every ordering below unchanged.

The two readings agree about most players. 412 cheap candidates are
inside the tier both ways, 146 only on the total, and 99 only on the
rate.

Either way the tier is read against every player at the position, not
only the cheap ones, which is why the oracle stops at 0.698 and not at 1:
a player can be the best of the cheap ones and still miss the top 24
receivers.

The bench covers 2019 to 2025 rather than 2016 to 2025. A price curve
wants three earlier boards and the first board on disk is 2015, so 2018
is the earliest season that has one, and 2018 is then the earliest season
with cuts, so there is nothing before it for a fit to read.

```
                         club games, on the total  games played, on the rate
method                       ppg  p@10   p@20  h@20    ppg  p@10   p@20  h@20   picks
the price itself            8.55  0.238  0.250  105  10.07  0.229  0.236   99     420
points a game so far       11.17  0.410  0.343  144  13.43  0.410  0.329  138     420
raw work share              8.24  0.319  0.288  121   9.68  0.267  0.231   97     420
the in-season level        11.69  0.400  0.343  144  14.02  0.371  0.314  132     420
the role level             11.14  0.310  0.269  113  13.61  0.295  0.243  102     420
the model                  10.02  0.438  0.398  167  11.65  0.405  0.364  153     420
the model over the curve    8.26  0.338  0.260  109   9.77  0.310  0.236   99     420
the model's own line       11.58  0.414  0.350  147  13.73  0.438  0.345  145     420
the model plus in-season   10.52  0.452  0.417  175  12.17  0.414  0.374  157     420
plus in-season, own line   11.83  0.405  0.348  146  14.03  0.419  0.340  143     420
usage, no points            9.00  0.386  0.343  144  10.46  0.343  0.310  130     420
usage plus role            10.11  0.381  0.369  155  11.88  0.319  0.331  139     420
usage, split trend          9.04  0.376  0.345  145  10.47  0.338  0.310  130     420
usage, own line            10.96  0.338  0.321  135  12.74  0.376  0.312  131     420
oracle: the rest known     15.45  0.852  0.698  293  16.23  0.762  0.626  263     420
oracle: the rate known     13.99  0.686  0.562  236  17.14  0.790  0.586  246     420
```

The four in-season rows are written up further down and the four usage
rows after them. The script also prints every method at each cut on its
own under both readings, the spread across seasons, where by position its
picks went, and how close each line comes to the rest of the season over
the same candidates.

What the 2018 to 2024 fit weighs, in points a game for each standard
deviation of a term:

```
  intercept               5.33     work share             0.60
  price median            0.14     leverage lift         -0.09
  price width             0.06     trend                  0.34
  price hit rate          0.81     points a game so far   2.22
  off the board          -0.73     games played           0.58
  is RB / WR / TE   -0.89 / -0.63 / -0.96
                                   pick spread            0.13
```

## Reading it

The score does not beat who is hot at finding the players who go on to
score the most. Its twenty average 10.02 points a game over the rest of
the season where points a game so far gets 11.17, and it wins one season
of the seven.

Where it does win is how many of its picks turn into somebody a league
starts. 0.398 of its top twenty finish inside the starter tier against
0.343, and 0.438 of its top ten against 0.410, and it beats points a game
so far on precision at twenty in five seasons of seven. Those are two
different questions and the score wins the second one. A league that
needs a startable flex every week cares about that one, and a league
chasing points at any position cares about the first.

Some of that lead was the outcome and most of it was not. Taking the tier
on the rate over the games each player played, the score reads 0.364
against 0.329, so the gap narrows from 5.5 points of precision to 3.5 and
the score still wins, four seasons of seven rather than five. The same
happens to every method that ranks on who is scoring: points a game so
far loses 6 of its 144 hits when a player is no longer punished for
missing December, and the score loses 14 of its 167. So the score was
being paid a little for picking players who stayed healthy, and it keeps
the win without that.

The plain projection wins the points. "The model's own line" is the same
fit with nothing taken off, and it averages 11.58 a pick against points a
game so far's 11.17, five seasons of seven. Only the two in-season lines
beat it, at 11.69 and 11.83. So taking the price off costs a point and a
half a pick and buys five points of precision.
The players the board is highest on among the cheap are the ones already
scoring, and subtracting the price pushes them down in favour of players
whose share and trend say more than their box score does.

Taking the price curve's median off instead is the wrong subtraction.
That reads 8.26 a pick and 0.260 at twenty, which is the board's own order
and nothing more, and it loses to every other method in every season. The
curve's median is a whole season's points a game over the games a player
played and the target is a rest of season rate over the games his club
played. The gap between those two grows as the price falls, so the
subtraction puts an error that moves with the price into the ranking.

Points a game so far is most of the fit, at 2.22 of a point for each
deviation where nothing else clears 0.81. The work share is worth 0.60
and the trend 0.34, both positive, which is the first time either has
been read forward. The leverage lift comes out at -0.09, so weighting a
touch by how open the game still was adds nothing here, which is what the
leverage probe said about everybody outside the rotational cohort.

The pick spread comes out at +0.13 rather than negative. The disagreement
finding above is about the hit rate at a fixed price and this is points a
game with four to eight weeks of form already in the fit, so the two are
not measuring the same thing, and 0.13 of a point is small either way. A
wide spread on a player who has since taken a job is a room that was late
rather than a room that was right.

Centring the form terms on every position at once instead of on the
player's own makes the score prefer cheap quarterbacks, since a
quarterback outscores the average skill player at any price. That reads
11.17 a pick and 0.395 at twenty, and it gets there by handing a
quarterback a claim against the board he has not earned, so the per
position centre is what ships even though it scores worse on the points.

## Whether the in-season update helps

It does. The update is the rest of season level from
`src/features/inSeasonLevel.ts`: a preseason anchor moved by what a
player's usage says his role pays and by his points a game so far. On
this bench the anchor is the price curve's median at his price, and both
the role level and the update weights are fitted on seasons before the
one being scored. The candidates, the cuts and the definition of a hit
are the ones above, untouched.

Three ways of adding it, all in the table above. The update on its own
reads 11.69 a pick and 0.343 at twenty, so it beats the price on both and
draws level with points a game so far. The role level on its own, which
is what the usage pays with the player's own scoring rate left out, reads
11.14 and 0.269. Adding the two to the model as terms is the one that
pays: 10.52 a pick against 10.02, 175 hits against 167, 0.417 against
0.398. Every cut goes the same way, 60 hits against 56 after week 4, 57
against 55 after week 6 and 58 against 56 after week 8.

The weights say where it comes from. Points a game so far falls from 2.22
to 1.25 and the work share from 0.60 to 0.37 when the two new terms
arrive at 1.15 and 0.28. The update is made of usage and points a game so
far, so the terms take their weight off what they are made of, and the
1.15 is the part of a player's level that neither of those two says on
its own.

On the question the update was built for it beats points a game so far
over these candidates and it beats the fit's own line, which is the
measure that matters here since that line is what the ranking comes off:

```
rest of season over the cheap candidates, MAE then correlation
                               week 4      week 6      week 8
the price median            5.51 0.331   5.73 0.302   5.94 0.269
points a game so far        2.83 0.632   2.70 0.643   2.65 0.647
the in-season level         2.53 0.674   2.47 0.676   2.42 0.682
the role level              2.59 0.657   2.51 0.655   2.44 0.662
the model's own line        2.25 0.669   2.24 0.673   2.29 0.678
plus in-season, own line    2.19 0.684   2.17 0.686   2.19 0.691
```

## Who the update finds and who it likes by mistake

The update on its own and the role level on its own rank on points a game
with nothing taken off, so they fill up on quarterbacks: 301 and 332 of
their 420 picks, against the model's 68. That does open the blind spot.
Between them they add 59 and 56 hits the model's top twenty never had,
and the first dozen are all passers: Justin Herbert in 2020, Trevor
Lawrence and Matthew Stafford in 2025, Ryan Tannehill in 2020, Bo Nix in
2024, Justin Fields in 2022.

It costs more than it pays. The same two orders add 182 and 228 misses,
and those are passers too: Andy Dalton at 23.5 points a game in relief
and nothing after it, Marcus Mariota, Jameis Winston, Joe Flacco, Dwayne
Haskins, Deshaun Watson, Dorian Thompson-Robinson on a role level of 17.8
off 1.2 points a game. Pass attempts pay a quarterback level whatever he
does with them, and most of these lost the job or the season inside a
week or two. They drop 82 and 110 hits to make room, among them Justin
Jefferson in 2020 at every cut, Brian Thomas Jr. in 2024, Brock Bowers,
Bucky Irving and Hunter Renfrow.

Added to the model as terms, where the score is centred inside a position
again, the two swap 48 of the 420 picks and the swap is worth eight hits.
What comes in is a cheap quarterback who was already scoring and went on
scoring: Trevor Lawrence in 2025, Ryan Tannehill in 2020, Jameis Winston
in 2019, Jordan Love in 2023, Kirk Cousins in 2022 at two cuts, with
Courtland Sutton in 2024 the one receiver among them. What goes out is a
tight end or a receiver whose share had arrived before his points did,
Jefferson in 2020, Hunter Renfrow, Garrett Wilson, Cole Kmet and Pat
Freiermuth. The passers it adds and misses on are Gardner Minshew at all
three cuts of 2020, Joe Burrow, Carson Wentz and Jared Goff, so the same
caretakers are still in the population and the terms take more of the
passers who kept the job than of the ones who lost it. The model's own
shape is unchanged underneath: it still finds its hits through work share
at back and tight end, 88 of its 167, and it still takes only 68
quarterbacks where the pair takes 92.

## Taking the points back out of the terms

Points a game so far is the biggest term in the shipped fit, and a player
can score well and then get hurt or score badly on work that pays in
December. So three more fits drop it. "usage, no points" is the shipped
set without it. "usage plus role" adds the role level back, which is what
his usage pays with his own scoring rate left out. "usage, split trend"
is the first one with the trend split into the target trend and the carry
trend it was summed from.

None of them ship. Against the shipped 0.398 at twenty they read 0.343,
0.369 and 0.345, and on the rate against 0.364 they read 0.310, 0.331 and
0.310. The per-game outcome was where they had the best case and it does
not arrive. Two of them lose the points a pick as well, at 9.00 and 9.04
against 10.02, and usage plus role comes out a tenth of a point ahead at
10.11 while still finding twelve fewer players a league starts.

Splitting the trend changes nothing: 0.345 against 0.343, with the target
trend at 0.19 and the carry trend at 0.30 where the sum was 0.38.

With the points gone the work share takes the weight, 1.68 against 0.60,
the price hit rate goes to 1.16 and games played to 0.78. The usage set
swaps 167 of the model's 420 picks. It adds 37 hits and 130 misses and
drops 60 hits and 107 misses, so it is not finding a different kind of
player so much as a worse-ordered one. What it adds are backs whose share
arrived before the points did, Bucky Irving in 2024 at weeks 4 and 6 and
Courtland Sutton in 2024, and what it drops are quarterbacks who were
already scoring and went on scoring, Josh Allen in 2020, Baker Mayfield
in 2024 at three cuts, Dak Prescott in 2019 at all three.

That is the finding underneath. The worry is a player whose points so far
are a lie, and the fit's own answer is that most of the time they are
not. A cheap player scoring 20 a game in week 6 usually keeps a good part
of it, and the four to eight weeks the cut reads are long enough that
this is true more often than it is false. Dropping the term to avoid the
Andy Daltons costs more Dak Prescotts than it saves.

The role level is the closest thing to a usage-only term that works, at
0.369, and it gets there by being made of usage: a 2.26 weight on it in
the usage fit against the 0.28 it takes beside the points. It is still
under the shipped 0.398.

The script prints the top ten after week 6 of 2025 under all three sets,
so the swap can be read player by player. The shipped set leads with
Javonte Williams, Rico Dowdle, Cam Skattebo, Jake Ferguson and Dallas
Goedert, the first two on points a game so far. The usage set keeps
Dowdle, Williams and Skattebo, all of them on work share, drops both
tight ends, and brings in Jordan Mason, Kenny Gainwell and Jacory
Croskey-Merritt. Adding the role level puts Goedert and Ferguson back.

## Whether a contingent score finds the player one injury away

Everything above ranks a player who has already outscored his price. By
week 6 the rest of the league can see him too, so what the score has
found is a waiver pickup. A different question is who would score a lot
if the job in front of him came free. `src/model/contingentSleepers.ts`
takes that one in two parts and `sleeperEval.ts` benches both on the same
cuts, against the same rivals, with the same oracles.

The first part is what he would average with the job. Take his points per
opportunity this season and last, pull it toward what the position gets
per opportunity by how few opportunities he has behind it, and multiply
by the opportunities a game a next man up at his position actually gets
when a job opens. An opportunity is a target or a carry, and a pass
attempt or a carry for a quarterback. Both halves of that were guessed at
when the score first shipped and both are now measured, below. Where he
was drafted and how old he is move the prior he starts from, by at most
fifteen percent of the position mean either way, which washes out by the
time he has fifty touches of his own.

### What the next man up actually gets

`inheritanceProbe.ts` takes weeks 4, 6 and 8 of 2015 to 2025, finds every
player ranked second or third at his position on his club, and keeps the
ones who went on to play half their club's offensive snaps for three
weeks or more. 2864 of them. For those weeks it puts what he got a game
beside what the man in front of him had been getting a game through the
cut.

```
what share of the man in front's opportunities a game he got
  position    cases   lower   median   upper    mean
  QB          208   0.971    1.206   1.485   1.268
  RB          452   0.873    1.117   1.427   1.190
  WR         1575   0.525    0.703   0.925   0.750
  TE          629   0.395    0.615   0.950   0.738
  all        2864   0.549    0.782   1.071   0.855
```

The points share reads almost the same: 1.235 for a passer, 1.205 for a
back, 0.679 and 0.612 for a receiver and a tight end.

A back or a passer who takes the job gets more than the man he replaced
was getting, not less, because the man he replaced was already splitting
the work or already playing hurt by the time he lost it. A receiver gets
two thirds of what his club's WR1 was getting, which is the number to
expect, since replacing the WR1 on the depth chart does not mean
replacing him in the game plan.

Splitting it by whether he already had a fifth of the snaps moves it very
little: 0.903 for a bench player against 0.771 for a rotational one,
pooled, and the sign flips inside three of the four positions. The share
read off the snap share he already had has a correlation of 0.033 at
receiver and 0.089 at tight end.

The share is not the interesting half. What the man in front was getting
barely predicts what the next man up got at all:

```
what he got a game read off what the man in front had
  position    cases   intercept   slope   correlation   said   he got
  QB           53       35.08   0.057         0.129   30.7   36.8
  RB          165       19.21  -0.050        -0.046   16.1   18.4
  WR          571        4.80   0.143         0.173    8.7    6.0
  TE          215        3.45   0.034         0.035    5.5    3.6
```

Those are the 2015 to 2018 rows, which is what the constants are fitted
on so the benched seasons stay out of sample. The full eleven seasons
give the same lines. Inside a position, a back behind a 28 touch
workhorse and a back behind a 14 touch committee both end up around
eighteen touches. The pooled slope of 1.10 in the same measurement is a
position effect and nothing else: quarterback jobs are large and
quarterback backups inherit large jobs.

What he was getting himself does predict, but only for the pass catchers:

```
what he got a game read off what he was getting himself
  position    cases   intercept   slope   correlation   said   he got
  QB           53       36.70   0.016         0.027    8.1   36.8
  RB          165       18.56  -0.019        -0.016    7.9   18.4
  WR          571        3.86   0.423         0.395    5.2    6.0
  TE          215        2.42   0.716         0.426    1.7    3.6
```

So the model now reads the inherited workload off a line per position,
both readers together, with the running back's two slopes dropped because
both came out slightly negative:

```
  QB   33.5 + 0.09 x the job + 0.08 x his own work
  RB   18.4
  WR    3.7 + 0.02 x the job + 0.41 x his own work
  TE    2.3 + 0.02 x the job + 0.72 x his own work
```

### How much of his own efficiency he keeps

Almost none of it. Over the 752 backups of 2015 to 2018 with fifteen
opportunities or more behind them, the points an opportunity they had
scored at before the job opened predicts the points an opportunity they
scored at with it at a slope of 0.12 and a correlation of 0.149. Per
position it runs 0.27 at running back, 0.10 at receiver, 0.16 at tight
end and 0.05 at quarterback. They had 35 opportunities behind them on
average, so a slope that flat asks for a shrink weight near 250 rather
than the 60 the score shipped with. The weights are now 250 for everybody
but the passer, who is at 600 for the same reason he was always higher:
he gets thirty chances a game rather than six.

Between the two changes, Jeremy McNichols behind Derrick Henry in 2021
comes out at 15.2 a game rather than 28.3. He went on to average 4.0, and
the job never opened, so 15.2 is still what he would have been worth had
it opened rather than a prediction that it would. Jordan Mason behind
Christian McCaffrey in 2023 goes from 18.1 to 13.3, Quentin Johnston in
2023 from 20.8 to 9.7 against the 6.4 he averaged, and Alec Pierce in the
same season from 15.9 to 9.4 against 6.0. Kyren Williams, who did have
the job by the week 8 cut of 2023, goes the other way, 12.8 to 15.1
against the 24.0 he went on to average.

The second part is the chance the job opens. A ridge fit on earlier
seasons is asked, for every player ranked second or third at his position
at the cut, how likely he is to go on to average half his club's
offensive snaps over the weeks he plays after it. A player's rank comes
off the work his club has actually handed out through the cut rather than
off the published depth chart, which changed shape in 2025 and lags a
club by a week or two either way. 3768 of the cheap candidates are second or third
at their position, and the job came to 1187 of them.

The score is the chance times what the job would be worth over what a
player at his price averages. Both sides of that subtraction are points
over the games a player played, which is the mismatch that made the same
subtraction wrong for the score above.

### Whether the man in front says anything

The fit now gets four more terms about the incumbent, off
`injuries_<season>.csv` and the weekly roster file rather than off missed
games alone: how many weeks he has been on the injury report this season,
whether he is on it in the cut week itself, whether the roster file has
him as anything but active, and his seasons in the league. What the 2018
to 2024 fit weighs, in chance per standard deviation, with what each term
averaged over the 4342 rows behind it:

```
  term                      weight   the term's own average
  depth rank                -0.041                   2.446
  players ahead of him       0.012                   1.260
  snap share so far          0.234                   0.410
  in a committee            -0.043                   0.204
  the starter's age          0.038                  26.639
  games the starter missed  -0.001                   4.773
  weeks he has been listed  -0.015                   0.757
  he is listed now          -0.004                   0.161
  he is off the roster      -0.004                   0.127
  his seasons in the league -0.015                   4.161
  the position base rate     0.006                   0.241
  weeks left                 0.001                  10.734
  is RB                     -0.055                   0.304
  is WR                      0.034                   0.308
  is TE                     -0.034                   0.286
```

The averages say the terms are filled in. A starter in this population
has been on the injury report 0.76 weeks by the cut, is on it in the cut
week 16% of the time, and is off the active roster 12% of the time. The
weights say none of it predicts. Weeks listed comes out at -0.015, listed
now and off the roster at -0.004, and snap share so far is still five
times the size of everything about the incumbent put together.

That could be snap share crowding the others out, so the same fit was run
again over only the backups under 30% of the snaps at the cut, where a
player's own share has almost no room to say anything. 1658 rows, 129 of
which took a job:

```
  term                      weight   the term's own average
  depth rank                -0.020                   2.595
  players ahead of him       0.006                   1.332
  snap share so far          0.027                   0.152
  in a committee             0.000                   0.000
  the starter's age          0.043                  26.728
  games the starter missed   0.005                   5.069
  weeks he has been listed  -0.000                   0.618
  he is listed now           0.000                   0.130
  he is off the roster      -0.000                   0.108
  his seasons in the league -0.054                   4.271
  the position base rate    -0.006                   0.262
  weeks left                 0.002                  10.778
  is RB                     -0.089                   0.497
  is WR                     -0.019                   0.040
  is TE                     -0.070                   0.301
```

With the backup's own share out of the way, the biggest terms are the
position a player plays and how long the man in front has been in the
league, and the three injury report terms are still nought to three
decimal places. An incumbent who has been listed every week this season
is no likelier to lose his job in the next ten than one who has never
been listed. His age and his years point opposite ways at +0.043 and
-0.054, which is two readings of the same thing cancelling, and together
they are worth about as much as being a running back.

So the incumbent does not predict, and that is the answer rather than a
missing feature. The injury report says who is hurt this week. The
question here is who will be hurt in five weeks, and nothing in the file
knows.

Both fits mean what they say over the players they are for. Every number
here came from a fit that had not seen the season it scored. The main
fit, in deciles of the chance over all 3768 backups:

```
  band          players    said     was
  0.02 to 0.02      376   0.020   0.011
  0.02 to 0.08      377   0.046   0.056
  0.08 to 0.13      377   0.106   0.103
  0.13 to 0.17      377   0.151   0.122
  0.17 to 0.23      377   0.199   0.143
  0.23 to 0.32      376   0.265   0.223
  0.32 to 0.46      377   0.388   0.387
  0.46 to 0.61      377   0.544   0.589
  0.61 to 0.76      377   0.683   0.650
  0.76 to 0.95      377   0.852   0.865
```

And the fit shown only the quiet backups, over the 1632 quiet backups:

```
  band          players    said     was
  0.02 to 0.02      163   0.020   0.043
  0.02 to 0.02      163   0.020   0.012
  0.02 to 0.03      163   0.026   0.012
  0.03 to 0.05      163   0.042   0.037
  0.05 to 0.06      163   0.057   0.037
  0.06 to 0.08      163   0.072   0.055
  0.08 to 0.10      163   0.090   0.067
  0.10 to 0.15      163   0.127   0.080
  0.16 to 0.21      163   0.185   0.160
  0.21 to 0.38      164   0.249   0.262
```

Its whole range is 0.02 to 0.38, which is the range it should have: a
backup nobody is playing takes the job about one time in thirteen. The
middle bands run one to five points high and the top band is within a
point and a half.

### On the outcome the bench already had, it still loses

The contingent rows drop into the same table. Nothing else in it moved.
The old numbers are beside the new ones.

```
                         club games, on the total     was
method                       ppg  p@10   p@20  h@20        p@20  h@20
the price itself            8.55  0.238  0.250  105       0.250   105
points a game so far       11.17  0.410  0.343  144       0.343   144
the model                  10.02  0.438  0.398  167       0.398   167
the model plus in-season   10.52  0.452  0.417  175       0.417   175
would average              10.01  0.348  0.240  101       0.114    48
the chance it opens        10.57  0.219  0.243  102       0.248   104
the chance, five a position 8.90  0.195  0.238  100           -     -
the chance off the incumbent 10.60 0.319 0.240  101           -     -
contingent                 10.08  0.352  0.331  139       0.140    59
model plus contingent      10.43  0.486  0.402  169       0.264   111
better of the two          10.01  0.443  0.376  158       0.193    81
oracle: the rest known     15.45  0.852  0.698  293       0.698   293
```

The value half is no longer the worst column in the table. "Would
average" goes from 48 hits to 101 and the product from 59 to 139, which
is more than the price alone's 105 and more than the raw work share's
121. It is still well short of the model's 167, and the model still does
better on its own than with the contingent score added to it, 167 against
169 being within a hit or two of nothing. On the rate outcome the same
rows read 0.310 for the product against the model's 0.364.

By cut, the product reads 0.343, 0.321 and 0.329 at weeks 4, 6 and 8,
against 0.179, 0.107 and 0.136 before. It is no longer a loss to doing
nothing. It is still a loss to the model.

### On whether the job came to him, it wins

The second outcome takes the players ranked second or third at their
position at the cut, has every method pick its top twenty out of only
them, and asks how many went on to average half the snaps and what they
averaged when they did.

```
method                       starters  of picks   rate   ppg when they did   ppg overall
the price itself                  188       420  0.448              10.14          7.63
points a game so far              292       420  0.695              10.55          8.97
raw work share                    157       420  0.374              10.41          7.73
the in-season level               315       420  0.750              10.23          9.22
the role level                    308       420  0.733               9.99          8.83
the model                         291       420  0.693               9.89          8.96
the model over the curve          210       420  0.500              10.42          8.51
the model's own line              291       420  0.693              10.24          9.11
the model plus in-season          295       420  0.702              10.02          9.05
plus in-season, own line          297       420  0.707              10.18          9.20
usage, no points                  269       420  0.640               9.58          8.52
usage plus role                   299       420  0.712               9.93          9.05
usage, split trend                268       420  0.638               9.60          8.54
usage, own line                   244       420  0.581               9.91          8.32
would average                     103       420  0.245              11.98          6.07
the chance it opens               350       420  0.833               9.18          8.13
the chance, five a position       275       420  0.655               9.48          7.59
the chance off the incumbent      333       420  0.793               9.60          8.16
contingent                        269       420  0.640              10.50          8.68
model plus contingent             297       420  0.707              10.14          9.09
better of the two                 286       420  0.681              10.33          9.20
oracle: the rest known            345       420  0.821              12.93         12.57
oracle: the rate known            343       420  0.817              13.65         13.46
```

The chance on its own takes 350 of 420, which is 0.833, against 0.693 for
the model and 0.821 for an oracle that knew the rest of the season. It is
the only method here that beats the oracle, and it beats it because the
oracle is answering a different question: a player can score a lot over
the rest of a season without ever taking half the snaps. It took 354
before the four incumbent terms were added, which is four picks of 420
and means nothing either way.

The product went the other way, 326 to 269, and its picks now average
10.50 a game when the job comes to them where they used to average 8.95.
Capping what a backup inherits moved it off the third receivers on bad
passing games and onto players a league would want, and cost it role
changes to do it.

Most of a rank 2 or 3 player is a second receiver who already has the job
and keeps it, so the table above is partly a test of whether a method can
spot a man who is already playing. Cutting it to the ones under half the
snaps at the cut leaves the question the owner asked, which is whether an
opening is coming. 2622 candidates, and the job came to 377 of them.

```
method                       starters  of picks   rate   ppg when they did   ppg overall
the price itself                   58       420  0.138              10.39          5.86
points a game so far              100       420  0.238               9.64          6.56
raw work share                     55       420  0.131              10.53          6.46
the in-season level                95       420  0.226               9.93          6.96
the role level                     88       420  0.210              10.20          6.86
the model                          96       420  0.229               8.84          6.40
the model over the curve           66       420  0.157              10.49          6.61
the model's own line               91       420  0.217               9.97          6.85
the model plus in-season           98       420  0.233               9.04          6.55
plus in-season, own line           92       420  0.219              10.04          7.01
usage, no points                   99       420  0.236               9.07          6.41
usage plus role                   102       420  0.243               9.09          6.55
usage, split trend                 99       420  0.236               9.07          6.42
usage, own line                    85       420  0.202              10.46          6.26
would average                      73       420  0.174              11.23          5.38
the chance it opens               143       420  0.340               7.88          5.12
the chance, five a position       133       420  0.317               9.11          5.78
the chance off the incumbent      136       420  0.324               9.75          5.30
contingent                         68       420  0.162              10.87          6.27
model plus contingent              93       420  0.221               9.86          6.87
better of the two                  81       420  0.193              10.23          6.59
oracle: the rest known            178       420  0.424              11.23          9.66
oracle: the rate known            201       420  0.479              11.71         10.72
```

The chance wins here too, 143 of 420 against 102 for the best rival and
96 for the model, with the oracle at 178, and it is exactly where it was
before. The two new ways of ranking it both lose to it. Five a position
takes 133 and the fit taught only on quiet backups takes 136, though both
of them pick better players when they do hit, 9.11 and 9.75 a game
against 7.88.

The product falls to 68, which is worse than the 87 it had. It keeps the
best "ppg when they did" in the table at 10.87, so what it is now finding
is the right kind of player, and it is finding fewer of them than doing
nothing at all.

### Reading it

The chance finds role changes and it still does not find valuable ones.
Its picks in the second table average 7.88 a game when the job comes to
them where the price alone's picks average 10.39. It is picking the third
receiver who gets promoted on a club that throws for nothing. A league
does not want that player, so a method that finds him more often than
anybody else has still not earned a place on the page by itself.

Measuring the value half fixed most of what was wrong with it and did not
make it a pick. The 2025 week 6 list is a fair reading of the change. It
used to be nineteen receivers and Justice Hill. It is now seven backs,
nine receivers and three quarterbacks, led by Quentin Johnston at 90% and
13.1 with the job, who took it and averaged 10.6, and Jaxson Dart at 72%
and 19.6, who took it and averaged 20.3. Thirteen of the twenty took a
job and the twenty averaged 8.3 a game, against twelve and 6.0 before.
The shipped score's twenty at the same cut still average over ten.

So the shipped score keeps the board and the contingent score stays off
the page. Neither gate it was measured against came in. The product loses
to the model on the points outcome, 139 hits against 167, and on the
job outcome, 68 against 96. Ranking the chance five to a position loses
to ranking it across the league, 133 against 143. `buildSite.ts` does not
write `wouldAverage` or `roleChance`, so the card text that renders them
stays inert, and the Waivers view gets no second table.

What did come out of it is two measurements that were guesses before. A
next man up gets a workload that depends on his position and on his own
work and hardly at all on the size of the job he is stepping into, and a
backup keeps about an eighth of the gap between his own scoring rate and
his position's when he gets the job.

### Asking the chance who went on to score like a starter

The two things the section above said to try next have been tried
together. The chance is fitted again on the same fifteen terms, and what it
predicts changes from "he averaged half his club's snaps over the weeks
he played after the cut" to "he averaged his position's starter tier over
the weeks he played after the cut", which is the `hitPerGame` the points
table already marks a player on. The old outcome stays in the bench as
its own column, so every table below reads across. And the value half stops
multiplying the chance and starts breaking its ties: the chance is cut
into bands, and inside a band the players are ordered on what the job
would be worth over what their price already pays. Bands of 0.05 and 0.10
were both run and neither was chosen by how it scored. The reverse, the
value leading and the chance breaking its ties inside a point a game, is
in the tables for contrast.

The new outcome happens much less often than the old one. Of the 4342
backups the last fit reads, 364 went on to score like a starter where
1558 went on to play half the snaps, and over the 3768 backups the bench
scores it is 147 against 1187.

What the 2018 to 2024 fit weighs on the new outcome, in chance per
standard deviation:

```
  term                      weight   the term's own average
  depth rank                -0.024                   2.446
  players ahead of him      -0.013                   1.260
  snap share so far          0.073                   0.410
  in a committee            -0.001                   0.204
  the starter's age          0.002                  26.639
  games the starter missed  -0.003                   4.773
  weeks he has been listed  -0.015                   0.757
  he is listed now           0.000                   0.161
  he is off the roster      -0.008                   0.127
  his seasons in the league  0.012                   4.161
  the position base rate     0.002                   0.241
  weeks left                -0.003                  10.734
  is RB                      0.050                   0.304
  is WR                      0.019                   0.308
  is TE                      0.000                   0.286
```

Snap share so far is still the biggest term but it falls from 0.234 to
0.073, and the second biggest is now the running back flag at 0.050.
Everything about the man in front is nought to two decimal places, the
same as it was before.

The deciles say the fit is too sure of itself everywhere above the
bottom:

```
  band          players    said     was
  0.02 to 0.02      376   0.020   0.019
  0.02 to 0.02      377   0.020   0.008
  0.02 to 0.02      377   0.020   0.005
  0.02 to 0.04      377   0.034   0.019
  0.04 to 0.07      377   0.056   0.021
  0.07 to 0.09      376   0.081   0.040
  0.09 to 0.12      377   0.106   0.053
  0.12 to 0.15      377   0.133   0.048
  0.15 to 0.18      377   0.164   0.082
  0.18 to 0.29      377   0.218   0.095
```

The top decile promises 0.218 and delivers 0.095, and the middle bands
run two to three times high. The old fit was within a few points at every
decile. A ridge on a nought or one gives back a spread wider than the
thing it is fitted to whenever that thing is rare, and this one happens
8% of the time, so everything above the floor comes out too big. The
ordering it produces can still be read; the number printed beside a
player cannot.

On the points outcome, with the shipped rivals beside the new columns:

```
                         club games, on the total  games played, on the rate
method                       ppg  p@10   p@20  h@20    ppg  p@10   p@20  h@20
the price itself            8.55  0.238  0.250  105  10.07  0.229  0.236   99
points a game so far       11.17  0.410  0.343  144  13.43  0.410  0.329  138
the model                  10.02  0.438  0.398  167  11.65  0.405  0.364  153
the model plus in-season   10.52  0.452  0.417  175  12.17  0.414  0.374  157
the chance it opens        10.57  0.219  0.243  102  12.98  0.171  0.217   91
the chance, five a position 8.90  0.195  0.238  100  10.60  0.224  0.243  102
the new chance alone       10.88  0.281  0.274  115  13.20  0.262  0.264  111
chance then value, 0.05    10.79  0.262  0.281  118  13.05  0.271  0.279  117
chance then value, 0.10    10.44  0.348  0.260  109  12.56  0.329  0.260  109
value then chance           4.18  0.067  0.071   30   5.37  0.057  0.064   27
contingent                 10.08  0.352  0.331  139  11.92  0.329  0.310  130
oracle: the rest known     15.45  0.852  0.698  293  16.23  0.762  0.626  263
```

Every other row in that table is where it was, so nothing about the new
fit moved the old methods.

The new chance beats the old one, 115 hits against 102, and the bands add
three more at 0.05 and take six away at 0.10. All of them are well under
the old product's 139 and nowhere near the model's 167. Leading on the
value is the worst thing in the whole bench at 30 hits, which is what the
2025 list further down explains.

Both role tables now show both outcomes. Over every player ranked second
or third at his position:

```
                           half the snaps           a starter's points
method                   landed   rate  ppg when  landed   rate  ppg when
the price itself            188  0.448     10.14      46  0.110     15.09
points a game so far        292  0.695     10.55      61  0.145     15.50
the in-season level         315  0.750     10.23      65  0.155     15.24
the model                   291  0.693      9.89      63  0.150     15.08
usage plus role             299  0.712      9.93      68  0.162     14.87
the chance it opens         350  0.833      9.18      38  0.090     15.84
the chance, five a position 275  0.655      9.48      42  0.100     14.12
the new chance alone        310  0.738      9.41      41  0.098     15.78
chance then value, 0.05     266  0.633      9.64      44  0.105     15.45
chance then value, 0.10     227  0.540      9.58      44  0.105     15.27
value then chance            35  0.083     10.40      18  0.043     13.88
contingent                  269  0.640     10.50      58  0.138     15.99
oracle: the rest known      345  0.821     12.93     139  0.331     15.12
```

And over the ones still under a starter's share at the cut, which is the
question an owner is actually asking:

```
                           half the snaps           a starter's points
method                   landed   rate  ppg when  landed   rate  ppg when
the price itself             58  0.138     10.39      20  0.048     14.17
points a game so far        100  0.238      9.64      33  0.079     14.27
the in-season level          95  0.226      9.93      39  0.093     13.97
the model                    96  0.229      8.84      34  0.081     13.72
usage plus role             102  0.243      9.09      38  0.090     13.61
the chance it opens         143  0.340      7.88      17  0.040     14.53
the chance, five a position 133  0.317      9.11      25  0.060     14.95
the new chance alone         74  0.176      9.22      28  0.067     13.62
chance then value, 0.05      59  0.140     10.11      27  0.064     13.68
chance then value, 0.10      60  0.143      9.80      26  0.062     13.63
value then chance            32  0.076     10.54      19  0.045     13.79
contingent                   68  0.162     10.87      31  0.074     13.78
oracle: the rest known      178  0.424     11.23      65  0.155     14.18
```

The narrower outcome is harder for everybody. 66 of the 2622 quiet
backups scored like a starter where 377 played half the snaps, and the
oracle that knew the rest of the season finds 65 of the 66 against 178
of the 377.

The new chance does beat the old one on the question it was refitted for,
28 against 17, and that is the only gate it comes near. It loses to the
in-season level's 39, to usage plus role's 38, to the model's 34 and to
the old product's 31, so a fit built to find this player finds him less
often than four orders that were never asked about him. Its picks average
13.62 a game when they land, under the model's 13.72 and under every
other row in the table. Neither the hit count nor the points clears what
it had to clear, so nothing ships, `buildSite.ts` still does not write
`wouldAverage` or `roleChance`, and the card text stays inert.

### Where the new chance sends the list

The 2025 week 6 top twenty says what happened. Ranked on the new chance
alone it is thirteen quarterbacks, four backs, two tight ends and one
receiver, led by Aaron Rodgers, Matthew Stafford, Javonte Williams and
Geno Smith. Sixteen of the twenty already had the job at the cut, and
seven went on to score like a starter.

That is the running back flag and the fallen snap share doing their work.
A cheap quarterback who is playing clears his position's tier far more
often than a cheap receiver who is playing clears his, because there are
twelve quarterback seats and about thirty six receiver ones against a
much deeper pool of cheap receivers. So a fit asked who scores like a
starter learns to answer "the quarterback", and the same list under the
old chance was seven backs, nine receivers and three quarterbacks.

Breaking ties on the value inside 0.05 pushes Javonte Williams, Rhamondre
Stevenson and Travis Etienne to the top and adds Cam Skattebo, Rico
Dowdle, Nick Chubb and Kyle Pitts, which is a better list to read and
three more hits over the seven seasons. Widening to 0.10 pulls in Justice
Hill at 17.2 with the job and 3.0 without it, Trey Benson at 15.8 and
nothing, and Cam Akers, and the extra room costs nine hits.

Leading on the value is where it breaks. Its twenty are twenty running
backs, ten of them on the floor chance of 2%, and they are there because
the value is `wouldAverage` less what a player at his price averages:
every deep back inherits the same 18.4 touches a game off the running
back line and every deep back is priced at the bottom of the curve, so
the subtraction hands the whole position an identical eight or nine
points and the chance, squeezed into a tie-break, cannot undo it. Eight
of the twenty scored under 3.0 a game over the rest of the season. That
is a property of the value half rather than of the ordering rule, and it
is why the old product multiplied rather than banded.

### What to try next on this

Give the chance a fit that suits a rare outcome. The ridge lands 0.218 on
a decile that comes in at 0.095, which is what least squares does to a
binary that happens 8% of the time. A logistic fit over the same terms
would keep the ordering and make the number printable, and the number is
what a card would show.

Ask it inside a position. The new fit's second biggest term is the
running back flag, and the list it produces is mostly quarterbacks, so
most of what it learned is which position clears its own tier most often.
That is a fact about tier sizes rather than about any player. Ranking the
chance five to a position already loses to ranking it across the league
on the old outcome, 133 against 143, but fitting it per position is a
different change and has not been tried.

Fix the value half before ranking on it. Every deep running back gets the
same 18.4 touches from the inheritance line and the same bottom of the
price curve, so the value cannot tell one from another, and the ranking
that leads on it picks twenty backs. The line was fitted with both of a
back's slopes dropped for coming out negative, which is why he has
nothing left that varies.

Take the incumbent's side out. Six terms describe the man in front and
under both outcomes they weigh nought to two decimal places. Dropping
them would say what the fit is actually doing.

## Scoring a backup in points instead of in a chance times a price

Everything above turns the two halves into one number by multiplying a
chance by a rate. This round changes all three parts of that. The chance
the man in front misses a week comes off the availability model the site
already ships instead of a ridge fitted from scratch on a rare binary. A
second road to the job is added, which is the man in front keeping his
health and losing the job anyway. And the score stops being a rate over a
price and becomes the points a backup adds over the rest of the season
for the roster spot he takes up.

`src/model/expectedSleepers.ts` is the model and
`src/backtest/expectedBench.ts` builds the rows. `sleeperEval.ts` benches
it beside everything else, on the tables above and on one more.

### Where the chance of missing a week comes from

`src/features/gamesPlayed.ts` fits a ridge on a player's last three
seasons of games, his age, the touches a game he was handed, his weight,
the weeks he was listed out, the weeks he was listed at all, whether he
finished last season still on the report, how much of his home schedule
is on turf and the weeks his club had him on reserve. What comes back is
his expected games, which is the number a card already prints as "about
9.1 projected games".

`src/features/fitAbsence.ts` is the other half. It reads played weeks
into a per-position hazard of a spell starting and a pool of spell
lengths, and `hazardFor` moves the league's hazard until a player's
expected misses land on what the availability model said of him. Under
that process the share of weeks he is down is the hazard times the mean
spell over one plus the same product, and that share is the weekly chance
used here. Both fits read only seasons before the one being scored, and
neither is refitted for this.

Over the 3559 backups the score covers, this is what it says about the
man in front of each of them:

```
  position  backups   misses a week   the job opens   points added
  QB            475           0.220           0.914           45.1
  RB           1075           0.213           0.913           35.1
  WR            995           0.194           0.907            7.5
  TE           1014           0.220           0.904            8.0
  all          3559           0.210           0.909           21.0
```

The weekly number is small and the season number is not, and both are
right. A starter misses about a fifth of his weeks, so over the ten to
fourteen weeks left at a cut something opens up in front of almost
everybody, which is why the middle column is nine in ten for every
position. That is the first thing this round found: a chance of the job
opening at some point does no separating at all, and the ordering the
score produces is very nearly the value half on its own.

### How often a fit starter loses his job anyway

The sweep takes weeks 4, 6 and 8 of 2015 to 2025, ranks every club's
position group on the work it has handed out through the cut, and pairs
the man on top with the players ranked second and third. 6560 pairs, 4439
of them with four more games on the club's schedule to read. A backup
counts as having taken the job when he got more opportunity than the man
in front over those four weeks and at least three a game of it, while the
roster file had the man in front active and the injury report had nothing
on him in three of the four weeks including the last. That happened 449
times, so about one pair in ten.

Reading it off the roster file rather than off who played is what makes
the quarterbacks work. A benched passer still dresses, so a rule that
asks whether he played would throw away the cases the question is about.

```
  position    pairs   the backup took the job
  QB            518                        57
  RB           1368                       142
  WR           1380                       200
  TE           1173                        50
```

The fit reads six terms: the man in front's points a game so far less
what the curve says a player at his price averages, whether the backup
went inside the top hundred and is in his first two seasons, how far the
backup's share of the snaps moved over the three weeks to the cut, and
his position. The seasons before 2018 have no price curve, so they count
toward the rate above and stay out of the fit.

```
  term                          weight   the term's own average
  the starter against his price -0.022                   1.554
  the backup's draft capital     0.043                   0.128
  his snaps over three weeks     0.026                  -0.002
  is RB                         -0.006                   0.312
  is WR                          0.014                   0.306
  is TE                         -0.028                   0.256
```

```
  band          players    said     was
  0.00 to 0.02      237   0.009   0.017
  0.02 to 0.04      238   0.033   0.008
  0.04 to 0.06      237   0.051   0.042
  0.06 to 0.08      238   0.068   0.025
  0.08 to 0.09      238   0.085   0.046
  0.09 to 0.11      237   0.101   0.034
  0.11 to 0.13      238   0.119   0.071
  0.13 to 0.16      237   0.141   0.080
  0.16 to 0.20      238   0.178   0.113
  0.21 to 0.42      238   0.265   0.168
```

It predicts something, which is more than the six terms about the
incumbent in the old chance managed. Draft capital is the biggest term:
a backup a club spent a top hundred pick on in the last two drafts is the
one who takes a job off a fit starter. The snap trend is next, so a
backup whose share was already climbing keeps climbing. The starter's own
gap comes out at -0.022 with the sign it should have, a starter beating
his price being the one who keeps his place, and it is half the size of
the draft pick behind him.

The deciles order the population out of sample, from 1.7% at the bottom
to 16.8% at the top, and the fit is too sure of itself in the middle,
promising 10% where 3% happened. That is least squares on a binary that
comes up one time in ten again. The ordering can be read; the number
beside a player cannot.

### Rest of season total points per roster spot

The tables above score a pick on points a game over his club's remaining
games and on whether he cleared his position's starter tier. Neither is
the question this score was built for, which is what a roster spot
returns from the cut to the end of the season. So each method's twenty
are added up on what they actually scored, zero weeks included.

```
method                       total   a spot   week 4   week 6   week 8   jobs opened   ppg when open
the price itself             39363     93.7    15514    13042    10807          111           9.62
points a game so far         51096    121.7    19497    17232    14367           64          11.58
the in-season level          53722    127.9    21079    17674    14970           39          11.98
the model                    45796    109.0    17605    15425    12766           69          11.78
the model plus in-season     48107    114.5    18596    15962    13549           55          11.87
contingent                   46104    109.8    17652    15360    13092           92          10.88
would average                45993    109.5    18062    15456    12475           73          12.04
the chance it opens          48766    116.1    19072    16245    13450           47           9.33
value then chance            19073     45.4     7594     6136     5343          103           7.91
expected points added        13969     33.3     6030     4627     3312          166           8.98
oracle: the rest known       70959    168.9    27013    23703    20244          115          15.83
oracle: the totals known     71109    169.3    27016    23761    20332          117          15.66
```

A job opened for a pick when the man in front of him missed three or more
of the weeks left or the pick himself went on to take half the snaps.
"ppg when open" is what the picks scored over the weeks their job was
open, counting a week they did not play as nothing.

The new score is the worst thing in the table. 13969 points against the
shipped model's 45796, the in-season level's 53722 and an oracle's 71109,
and one of its spots returns 33.3 points where doing nothing but reading
the price returns 93.7. On the starter tier it finds 10 players of 420
against the shipped model's 167. Neither gate came close.

What it does find is openings. 166 of its 420 picks saw the job in front
of them open, which is more than any other method in the bench and more
than either oracle, since an oracle that knows the rest of the season is
answering a different question. The openings are worth nothing: its picks
average 8.98 a game over the weeks their job was open, where the shipped
model's picks average 11.78 and the price alone's 9.62.

### Where the list goes

218 quarterbacks and 202 running backs of 420 picks, and not one receiver
or tight end. After week 6 of 2025 it is fifteen backup quarterbacks and
five deep running backs:

```
  Tyler Shough         QB  99% the job opens, worth 104.1; it opened, 158 points in 10 games
  Jalen Milroe         QB  96% the job opens, worth  84.1; it did not, 0 in 0
  Anthony Richardson   QB  99% the job opens, worth  78.8; it opened, 0 in 0
  Mason Rudolph        QB 100% the job opens, worth  77.5; it opened, 15 in 3
  Kirk Cousins         QB 100% the job opens, worth  71.8; it opened, 102 in 9
  Zach Wilson          QB  97% the job opens, worth  71.2; it opened, 0 in 3
  Joe Milton III       QB  99% the job opens, worth  64.2; it did not, 11 in 3
  Isaac Guerendo       RB  99% the job opens, worth  64.0; it did not, 0 in 3
  Dameon Pierce        RB 100% the job opens, worth  62.9; it did not, 1 in 3
  Drew Lock            QB  95% the job opens, worth  54.2; it did not, 0 in 2
  Devin Neal           RB  96% the job opens, worth  53.6; it opened, 59 in 8
  Trey Lance           QB  89% the job opens, worth  53.4; it did not, 11 in 3
  Mitchell Trubisky    QB  92% the job opens, worth  52.8; it did not, 30 in 3
  Jaxson Dart          QB 100% the job opens, worth  50.8; it opened, 183 in 9
  Jacoby Brissett      QB  97% the job opens, worth  50.3; it opened, 207 in 11
  Joshua Dobbs         QB  94% the job opens, worth  47.1; it did not, 2 in 3
  Andy Dalton          QB  93% the job opens, worth  45.3; it opened, 3 in 2
  Davis Mills          QB  81% the job opens, worth  45.2; it opened, 67 in 5
  Tahj Brooks          RB  90% the job opens, worth  44.3; it did not, 5 in 8
  Brian Robinson       RB  99% the job opens, worth  44.1; it did not, 46 in 11
```

Ten of the twenty had the job open and the twenty scored about 900 points
between them, which is 45 a spot and the best cut the score has. The
three that paid are Brissett, Dart and Shough, and every one of them was
a quarterback the room already knew about.

The reason the list looks like this is the value half, and it is the same
reason the "value then chance" ordering picked twenty running backs
further up. What a backup would average with the job is his shrunk points
per opportunity times the opportunities the inheritance line gives his
position, and that line hands every deep quarterback 33.5 attempts and
every deep back 18.4 touches whatever his own work says. A third string
quarterback's present role pays him nothing. So the gap between the two
is a large number that barely moves inside a position, the weekly chance
is nine in ten for everybody, and the ordering ends up sorting the league
by position.

### Reading it

It does not ship. The score loses on points per roster spot, 13969
against 45796, and on the starter tier, 10 hits against 167, so neither
gate the owner set came in. `buildSite.ts` still does not write
`wouldAverage` or `roleChance` or anything new, the card text in
`app/lib/sleeperWords.ts` stays inert, and the Waivers view gets no
second table.

Two of the three changes were worth making on their own terms. Taking the
weekly chance off the availability model means the sleeper side and the
season sim now say the same thing about who is likely to miss games, and
it costs no fit of its own. The benching fit is the first thing about the
man in front that has predicted anything here: six terms about the
incumbent weighed nought in the role chance, and this one orders its
population from 1.7% to 16.8% off his price gap and the pick behind him.

The third change is the one that fails. Adding up the weeks is the right
arithmetic and it is being applied to a value half that cannot tell one
deep back from another.

### What to try next on this

Give the inheritance line something that varies inside a position. The
running back line is a constant 18.4 and the quarterback line is very
nearly 33.5, so the value half hands a whole position the same number and
the ranking follows. Until that changes, any ordering that leads on the
value picks the same twenty players.

Take the job's size off the score. A backup who inherits a job for two
weeks and a backup who inherits it for ten are both paid the full weekly
gap here. Reading the expected open weeks as a spell rather than as a
steady rate would separate a starter with a history of long absences from
one who misses the odd Sunday.

Put the benching chance into the shipped fit as a term rather than
scoring on it. It predicts, it is cheap, and the shipped model already
knows how to weigh a term against points a game so far.

Rank inside a position. Nine in ten is the open chance at every position,
so the only thing separating positions in this score is the size of the
job, which is a fact about quarterbacks and not about any player.

## What to try next

Four things, in the order they look most likely to pay.

Fit the rest of a season per position rather than pooled with position
offsets. Points a game so far is doing nearly all the work and its slope
almost certainly differs between a quarterback and a tight end, and one
pooled slope is why the score has to be re-centred per position after the
fact.

Score the thing the score is for. The fit predicts points a game and the
measure it wins on is whether a player clears his position's starter
tier, so fit that instead, as a probability, against the curve's own hit
rate at his price. The hit rate is already the best price term in the fit
at 0.81 and it is the only one pointing at the tier.

Put the player's own remaining schedule in. Nothing here knows who he
plays, and a cheap back with six soft fixtures left is a different bet
from one with six hard ones.

Ask whether the player still has the job in December. Most of what the
in-season update added were passers who scored well and then stopped
playing, and the model's own worst calls are the same story at back. A
term for how likely he is to keep the work would help both, where a
better read of the level did not.

## Putting the benching fit into the score, and splitting the list by position

The benching fit is the one thing about the man in front that has ever
predicted anything on this page, so it goes into the sleeper fit as
terms. Two ways of doing that. "With benching" adds the three features
the benching fit reads: whether a club spent a top hundred pick on the
backup in the last two drafts, how far his share of the snaps moved over
the three weeks to the cut, and the man in front's points a game against
what a player at his price averages. "With benching chance" adds the one
number those three add up to instead. A player who is not ranked second
or third at his position has no man in front, so all four come out zero
for him.

Nothing new is measured. `expectedBench.ts` already builds the pair for
every backup at every cut, and the chance for a season comes off a fit
that read only the seasons before it, the same as every other fit here.

The second change is how the twenty are picked. Every method above takes
the best twenty in the league, which hands a position whatever share of
the list its scores happen to win. The new rule gives each position a
number of the twenty in proportion to the starter-tier hits that position
accounted for in the seasons the fit was taught on. For 2025 that is five
quarterbacks, four backs, five receivers and six tight ends.

What the 2018 to 2024 fits weigh on the new terms, in points a game for
each deviation, with the shipped set's own weights unmoved beside them:

```
  with benching                         with benching chance
    the backup's draft capital  0.28      the benching chance   0.12
    his snaps over three weeks  0.17
    the starter against his price -0.18
```

All three signs are the ones the benching fit had. Nothing else in either
set moves by more than six hundredths: points a game so far reads 2.24
and 2.23 against the shipped 2.22, and the work share 0.58 and 0.60
against 0.60.

```
                         club games, on the total  games played, on the rate
method                       ppg  p@10   p@20  h@20    ppg  p@10   p@20  h@20
the price itself            8.55  0.238  0.250  105  10.07  0.229  0.236   99
points a game so far       11.17  0.410  0.343  144  13.43  0.410  0.329  138
the in-season level        11.69  0.400  0.343  144  14.02  0.371  0.314  132
the model                  10.02  0.438  0.398  167  11.65  0.405  0.364  153
the model plus in-season   10.52  0.452  0.417  175  12.17  0.414  0.374  157
the model plus benching     9.66  0.429  0.376  158  11.26  0.395  0.343  144
the model plus bench chance 9.80  0.448  0.386  162  11.42  0.414  0.345  145
the model, in proportion   10.44  0.429  0.395  166  12.14  0.433  0.374  157
plus benching, in proportion 10.35 0.424  0.402  169  12.04  0.429  0.374  157
plus bench chance, in prop 10.48  0.443  0.407  171  12.17  0.448  0.381  160
oracle: the rest known     15.45  0.852  0.698  293  16.23  0.762  0.626  263
```

Across the league the terms lose. The three features drop nine hits and
the chance drops five, and both lose a third of a point a pick. Split by
position they win: 169 and 171 against 166 for the same rule over the
shipped terms, and 171 against the shipped model's 167.

On the roster spot:

```
method                       total   a spot   week 4   week 6   week 8   jobs opened   ppg when open
the price itself             39363     93.7    15514    13042    10807          111           9.62
points a game so far         51096    121.7    19497    17232    14367           64          11.58
the in-season level          53722    127.9    21079    17674    14970           39          11.98
the model                    45796    109.0    17605    15425    12766           69          11.78
the model plus in-season     48107    114.5    18596    15962    13549           55          11.87
the model plus benching      44069    104.9    17019    14798    12252          107          11.20
the model plus bench chance  44672    106.4    17300    14843    12528           88          11.54
the model, in proportion     47672    113.5    18293    15944    13435           58          11.79
plus benching, in proportion 47201    112.4    18120    15672    13410           87          11.36
plus bench chance, in prop   47820    113.9    18315    15943    13563           68          11.85
oracle: the rest known       70959    168.9    27013    23703    20244          115          15.83
```

The same shape. Across the league both sets return less a spot than the
model, 104.9 and 106.4 against 109.0. Split by position they return more,
113.9 at the top against 109.0, which is most of the way to what the
in-season level returns by picking quarterbacks who are already scoring.

The benching terms do find players whose job is about to open. The three
features raw take 107 picks whose job opened against the model's 69,
which is the most of anything in the bench that is not built for it, and
the chance takes 88. Those openings pay less than the ones the model
already finds, 11.20 and 11.54 a game against 11.78, which is the same
thing the contingent score kept running into: the backups nearest a job
are on clubs that do not score.

By cut, nothing rests on one week. The winner reads 57, 57 and 57 hits at
weeks 4, 6 and 8 against the model's 56, 55 and 56, and on the rate 51,
50 and 59 against 51, 48 and 54.

### Reading it

The split by position is doing most of the work and the terms are doing
the rest. Take the shipped terms and split the list: 166 hits against
167, which is a hit of 420, and 113.5 points a spot against 109.0,
which is four and a half points a spot for nothing. Then add the benching
chance on top: five more hits and another four tenths of a point. Neither
half clears the gate alone, and the pair clears it on both measures.

Where the split sends the list is why it pays. The model across the
league takes 68 quarterbacks of 420 and 106 tight ends; in proportion it
takes 111 and 123. The quarterbacks it adds hit half the time, 55 of 111
against a 0.40 hit rate over the whole list, because a cheap quarterback
who is playing clears a twelve deep tier far more often than a cheap
receiver clears a thirty six deep one. The old list was leaving those
seats empty and spending them on the fourth best cheap back.

The three features raw are the worse of the two sets everywhere: 158
against 162 across the league and 169 against 171 split by position, and
they cost a point a spot both ways. Rolling them into one chance is what
the benching fit is for, and a ridge that has already weighed them
against each other beats three columns fighting for their own weight
inside a much bigger fit.

The 2025 week 6 list says what the two changes do to a reader's page. The
old twenty were two quarterbacks, nine backs, three receivers and six
tight ends. The new twenty are five, four, five and six. The five backs
that went were Travis Etienne, Rachaad White, Kenny Gainwell, Jordan
Mason and Jacory Croskey-Merritt, of whom Etienne and Gainwell finished
inside the tier. The five that came in were Justin Fields, Daniel Jones
and Matthew Stafford at quarterback and Romeo Doubs and Wan'Dale Robinson
at receiver, of whom Stafford at 22.1 a game and Robinson at 14.2
finished inside it. So the same seven of twenty at this cut, from a very
different list: the ranking pays over seven seasons rather than in any
one week of one of them.

### What shipped

`SHIPPED_TERM_SET` is now "with benching chance", `sleepersNow.ts` builds
the pair for the week being scored and the chance off a fit that read
only earlier seasons, and `positionQuota` in `sleeperBench.ts` is the
rule the bench picks its twenty by. `sleeperWords.ts` says "the job may
come free" for the new term.

The waivers page still sorts its eight free agents on the score alone.
The quota was measured on twenty picked from every cheap player in the
league; a league's waiver wire has eight names on it and the page already
filters by position, so there is nothing there for the rule to divide up.

### What to try next on this

Fit the quota rather than reading it off the hits. The share of hits a
position accounts for is not the share of a list that should go to it:
what matters is how far down each position's order the marginal pick is
still worth more than the next position's. A per-position score threshold
would answer that directly, and it would move with the week rather than
with a seven season average.

Ask the benching chance inside a position. It is one number for the whole
league and the population it was fitted on is three quarters pass
catchers, so a quarterback's chance is being read off a line that mostly
describes receivers.

# What snap share and a short season are worth to the board

`seasonShrinkEval.ts` prints this in about eight minutes. It covers
2086 players over 2019 to 2025, PPR points a game, with the fit for
each season taught only on transitions that had finished before it.

The season model used to start from a player's own points a game and
never ask how many games that came off or how much of the offence he
was on the field for. Snap share reached the trees but not the level
the trees scale, and the two halves are averaged, so it moved a
projection barely at all.

Two changes, and the numbers with the model as it was beside them:

| | error | correlation | ordering | part time | under 11 games |
| --- | --- | --- | --- | --- | --- |
| his own last season | 2.795 | .802 | .795 | 2.406 | 2.649 |
| the model as it was | 2.485 | .834 | .824 | 2.201 | 2.223 |
| snaps read, short seasons shrunk | 2.453 | .838 | .831 | 2.157 | 2.178 |
| a reader who knew the answer | 0 | 1 | 1 | 0 | 0 |

Part time means a player who took under half his side's snaps. The
change wins six of the seven seasons and loses 2023 by .03.

## Where the level should pull toward

Toward what his snap share pays, not toward his position's mean. Both
were measured on the level alone, before the ridge and the trees. The
position mean is best at a shrinkage of two games and gets worse from
there, and it makes part time players worse, 2.396 against 2.356,
because it drags a rotational receiver up toward a starter. The snap
share line still wins at twenty games, and it is the part time players
it helps most.

Adding targets, carries and air yards to that line is worse than snap
share alone, 2.671 against 2.656. Volume per game is measured over the
same short season the points are, so it repeats the noise it was meant
to temper.

## How much to shrink

The fit picks it, so nothing is hand chosen: whichever shrinkage
predicts the training seasons best, over nothing to twenty games. Nine
seasons of players land on five, and the whole model scores 2.447 to
2.454 anywhere from two to eight, so the answer is not delicate.

## What to try next

Split the shrinkage by why the season was short. A player who was hurt
in week nine and a player who was inactive for eight weeks both come
out with nine games, and the first one's average is the better read of
him.

Take the same idea into the parts model. The board's own points a game
is the parts line scored by the league rules, and the parts are still
scaled off a short season at face value.

# Updating the level once the season is running

The board's preseason number never moved on its own. Weeks 1 and 2 came
off usage times rates, weeks 3 to 5 faded between that and the preseason
projection, and from week 6 the preseason projection had the line to
itself. So by October the model was saying August was right whatever the
player had done since.

`inSeasonLevelEval.ts` asks the question that settles it. Standing at the
end of week W, how well does each reader predict a player's points a game
from week W plus 1 to week 18? Marked over 2019 to 2025, QB, RB, WR and
TE, everyone with a game before the cut and at least three after it.
Every fit, the anchor included, is trained on seasons before the one it
predicts.

Mean absolute error, points a game:

| after week | anchor | season to date | the update | oracle | players |
| --- | --- | --- | --- | --- | --- |
| 2 | 2.730 | 3.723 | 2.500 | 0 | 2292 |
| 4 | 2.803 | 3.130 | 2.474 | 0 | 2482 |
| 6 | 2.888 | 2.903 | 2.496 | 0 | 2524 |
| 8 | 2.980 | 2.867 | 2.541 | 0 | 2501 |
| 10 | 3.103 | 2.883 | 2.619 | 0 | 2417 |

Correlation with what happened:

| after week | anchor | season to date | the update |
| --- | --- | --- | --- |
| 2 | .797 | .720 | .832 |
| 4 | .783 | .771 | .833 |
| 6 | .769 | .787 | .827 |
| 8 | .753 | .795 | .823 |
| 10 | .734 | .791 | .811 |

The anchor gets worse every week it is left alone, which is the bug. A
player's average so far starts far worse and catches the anchor at week
6. The update beats both at every cut, and beats the better of the two by
between .23 and .33 points a game.

The quarter of players whose usage says the furthest from where August
had them is where it matters. Error on them, points a game:

| after week | anchor | season to date | the update |
| --- | --- | --- | --- |
| 2 | 3.206 | 4.033 | 2.573 |
| 4 | 3.405 | 3.382 | 2.558 |
| 6 | 3.431 | 3.126 | 2.566 |
| 8 | 3.541 | 2.996 | 2.525 |
| 10 | 3.719 | 2.969 | 2.623 |

Correlation on that quarter goes from .46 for the anchor at week 6 to
.73 for the update, and at week 10 from .37 to .72.

## What each part is worth

Usage first, points second. The usage term takes half its weight after
one to three games and the points term after five, fitted separately
every season and landing in the same place each time. Switching the
usage term off costs .055 at week 2, .018 at week 4 and .009 at week 6,
and by week 10 it is worth nothing at all, 2.620 without it against
2.619 with it. So the role reading pays for itself in September and
stops mattering once there are enough games for the points to speak.

Recency and the changepoint barely earn their keep. A decay of 0.9 on
the latest game is picked every season, and the break threshold is only
picked from 2025 on. Switching both off costs nothing before week 6 and
.027 at week 10. They stay because they are what makes the update move
fast when a role changes outright, which is the case it is for, but the
pooled number does not see it.

## Travis Hunter

He is the case that started this. His rows in the weekly file are filed
at cornerback, so the season model never sees him and his board number
comes from the rookie model, which has him at 15.5 in 2025 and 14.7 in
2026 and never moves. What the update says, reading his usage under the
receiver role model:

| cut | games | snap share | to date | role says | update | what happened |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 2 | .61 | 7.1 | 11.8 | 13.2 | 9.9 |
| 4 | 4 | .58 | 6.1 | 8.7 | 10.7 | 13.0 |
| 6 | 6 | .63 | 6.6 | 8.6 | 9.9 | 24.1 |

The rest of season figure at week 6 is off the two games he played
before he was hurt, so it is not much of a target. The point is the
anchor sat at 15.5 all year while his snaps and targets said a ten point
receiver. In 2026 he played four offensive snaps in week 1, seven per
cent, and the update takes him from 14.7 to 11.3 off that one game.

## What to try next

Read the team as well as the player. A receiver whose own share is
steady on a side that has started throwing forty times a game is a
different player from one on a side that has stopped, and nothing here
sees that.

Fit the role model on the horizon instead of the same games. It learns
what a role paid over the season it was measured in, which is the right
thing to point at a three game window but not obviously the right thing
to predict the next twelve weeks with.

Split the shrinkage by why a player's games are short, the same way the
season model still wants. A player back from a four week absence and a
player who has been rotational all year both come out at six games.

# How much the kicker model is worth

The kicker model had never been measured. `kickerSeasonEval.ts` and
`kickerWeekEval.ts` measure it two ways: how well it predicts a kicker's
points a game over a season, which is the draft question, and how well
it predicts one week of his, which is the start or sit question.

Both score under a middle of the road ladder: three for a field goal,
four from forty, five from fifty, a point an extra point and a point off
a miss, with nothing paid for yardage. The board itself pays a tenth a
yard, which roughly doubles the spread between kickers and is what makes
a long kicking club's kicker look worth reaching for.

## Over a season

Each season is predicted from the one before. The rates come from last
season's kicking, the kicks a club is expected to take come from the
walk it ran for the coming season, and nothing reads the season being
predicted. 79 kicker seasons over 2023, 2024 and 2025, averaging 8.14
points a game.

```
method                     MAE    corr    bias   spread
the model                 1.11   0.458   -0.06   0.87
last season, his own      1.34   0.130   -0.17   1.25
the mean kicker           1.15  -0.000   -0.17   0.00
an oracle                 0.00   1.000    0.00   1.54
```

The model beats looking up last year and it is not close: 0.458 against
0.130 on ordering, and a fifth off the error. It does not beat calling
every kicker average by anything that matters, 1.11 against 1.15 over 79
seasons, because a kicker's points a game only vary by 1.54 to begin
with and most of that is luck.

Which reading is right depends on what you are asking. If the question
is how many points he will score, assuming every kicker is average costs
you almost nothing. If the question is which kicker to take, the mean
has nothing to say and the model does.

The ceiling puts the 0.458 in proportion. A kicker's first half season
against his second reads 1.83 and 0.268, which by Spearman and Brown
makes a full season's reliability about 0.42. The model correlates 0.458
with a season it has not seen, which is at or above the reliability of
the thing being predicted. There is not much left to win here.

A leak check, since that number is higher than the ceiling suggests it
should be. The walk's projected kick volume for a club correlates with
the club's own kicking the season **before** more than with the season
being projected, in all three seasons (0.21 against -0.09 for 2023, 0.30
against 0.26 for 2024, 0.47 against 0.27 for 2025). The walk is
projecting forward, not peeking.

## Over one week

2174 kicker weeks over 2022 to 2025, averaging 8.08 points. The line
reads three things: what he has paid over his own recent weeks, what the
line expects his side to score, and how willing a staff at that ground
is to send him out.

```
method                       MAE    corr
the shipped line            3.70   0.101
the fit, held out           3.71   0.081
his own recent weeks        4.11   0.046
the mean kicker             3.72  -0.000
his own season, hindsight   3.52   0.326
an oracle                   0.00   1.000
```

Nothing about a kicker's week can be told in advance. Held out by
season the fit reads 0.081 and saves a hundredth of a point of error
against calling every kicker average. Even hindsight, his own average
over the whole season including the week being predicted, only manages
0.326.

The line ships anyway, because a kicker on the slate gets a fixture, a
floor, a ceiling and a score for a week already played, where before he
fell through to a flat eight point week with none of those. It should
not be read as ranking kickers.

One number in the fit looks wrong and is not. Expecting a side to score
more **costs** its kicker points, at 0.11 a point of implied total, and
the column on its own reads -0.091 against what he goes on to kick. A
drive that reaches the end zone pays him one and a drive that stalls in
range pays him three.

## Over the rest of a season

`kickerSeasonEval.ts --rest` asks the waiver question: standing at week
4, 6, 8 or 10, what does a kicker score a game over the rest of the
season? It reads the model's preseason number, what he has scored so
far, and the average kicker so far, each season held out from the
weights the other two learnt. 295 kicker cuts over 2023 to 2025, on the
ladder above:

```
each season held out       MAE    corr   spread
the average kicker        1.63   0.070   0.23
the model, as it is       1.50   0.358   0.90
his season so far         2.04   0.200   1.88
the model, shrunk         1.50   0.346   0.71
his season so far, shrunk 1.64   0.131   0.44
both, shrunk              1.51   0.329   0.74
```

What a kicker has scored so far is a worse guide to the rest of his
season than calling every kicker average, 2.04 against 1.63. Fitted on
every season, a point over the average on the model is worth 0.74 of a
point to come and a point on his season so far 0.10, and the pair does
no better than the model alone. So the preseason number stays as it is
and the season so far is left out: a kicker who has run hot is mostly a
kicker who has been lucky, and the kicks his side will set up are what
carries over. In November 2026 Nick Folk had scored 6.6 a game to the
model's 9.1, and Jason Sanders 9.7 to its 6.3; the fit's best guess for
the rest of the season is 9.1 and 7.3.

The miss is still a point and a half a game either way, so a kicker
swap the model favours is a lean and not a lock.

That bench only counts a kicker who went on to play three more games,
so a kicker who was cut never reached it, and being cut is most of what
his misses cost him. Folk was released the week after it was written.
The next section counts him.

## What a kicker's misses cost him

`kickerMissesEval.ts` cuts every season from 2016 to 2025 at week 4, 6,
8 and 10 and takes whoever kicked for each club last, 1193 kicker cuts.
His accuracy is read as makes over expected: each attempt against what
every kicker makes from that band, so a miss from 55 costs him 0.68 of
a kick and a miss from 25 costs him 0.97. What he goes on to score is
counted over every game his club has left, nothing for the ones somebody
else kicks in, since that is what the manager holding him gets.

```
makes over expected so far   cuts   made so far   made after   kicked the club's games left   pts a club game after
3 or more under                 9        66%          87%                61%                          5.06
2 to 3 under                   56        70%          85%                80%                          5.56
1 to 2 under                  163        76%          85%                82%                          6.14
within 1                      756        88%          87%                91%                          7.08
1 or more over                209        96%          87%                95%                          7.77
```

His accuracy barely carries: whatever he made so far, he makes about
what the distances say afterwards, and accuracy over expected so far
correlates .12 with the same thing after. His job does carry. A kicker
two or more under keeps it for about four games in five of what is left,
one within a kick of expected for nine in ten, and the board was giving
all of them the same nine in ten. Counted that way what he has scored so
far correlates .27 with what a manager goes on to get, where the bench
above, which never saw a kicker lose his job, put it at .20.

The walk's own number over the same cuts for 2023 to 2025, the seasons
with a walk on disk, each season held out of the keep fit and of the
level, 308 cuts:

```
each season held out                         MAE    corr
the average kicker                            2.26  -0.021
his season so far                             2.47   0.130
the walk as the board had it                  2.18   0.251
with this season's kicks in his accuracy      2.17   0.278
as it was, with the job at risk               2.14   0.345
with both                                     2.13   0.354
```

Both ship. His rates are read from last season and this one together,
and his games are 17 times the chance he keeps the job, a logistic in
his makes over expected so far: 2.233 + 0.433 a kick, which is the 15.3
the board always gave a kicker who has not kicked, 72% at three under
and 96% at two over. Folk had made 13 of 18, 2.5 under, and read 76%.

Whoever kicked for a club last also stopped being the club's kicker on
the board only when somebody else kicked for it, and nflverse's roster
file still had Folk active at Atlanta four days after he was let go.
Sleeper's player file had him unsigned and Jake Moody at Atlanta the
afternoon it happened. The refresh downloads it before every build, so
the job read now takes a kicker Sleeper has elsewhere or nowhere off his
club and gives the job to the kicker Sleeper has there.

## What the flat 15.3 games is doing

Every kicker on the board is given 15.3 games. Over the same three
seasons the kickers who held a job in the spring played 15.0 on average,
so the level is right, but the shape is not: the median one played all
17, a quarter played 15 or fewer and a tenth played 9 or fewer. It is
two populations, the kicker who keeps the job and the kicker who loses
it, and 15.3 is the point between them.

Nothing available in the spring separates them. Last season's accuracy
barely moves it:

```
                    made   games played   under twelve
least accurate third  79%          14.6         6 of 27
middle third          88%          14.5         5 of 27
most accurate third   95%          15.9         1 of 28
```

Age moves it less, at -0.136 against games played over 112 job holders.
The kickers 34 and over played 14.5 games against 15.4 for everyone
else, and the four oldest to hold a job played 15, 16, 17 and 14.

So 15.3 stays. What the flat number was actually hiding was simpler and
worse: a kicker with no job at all was getting it. Matt Prater was
Buffalo's kicker on the 2026 board and Brandon McManus was Green Bay's,
and neither is on an NFL roster. The job read now asks the roster file
first, which drops both and picks up the five clubs whose kicker is new.

## What to try next

The board's make rate. Kickers really make about 84% of their attempts
and the board has them at 87.9%. Attempt volume is right, 1.96 a game
against 1.97 in life, so the excess is in the makes, which points at the
distances the walk generates being short of life rather than at anybody's
accuracy.

Two seasons of kicking rather than one. A kicker who missed last season
has no record at all, which is why Tyler Bass reads as a kicker with
nothing behind him after a year out.

Sleeper's kicker projections. `fetchSleeperProjections.ts` asks for the
skill positions and the defences and never for kickers, so a kicker's
slate row ships no rival number beside ours. Sleeper beat our defence
line through week four and it would be worth knowing whether it beats a
kicker line that reads 0.08.

# What a word on the injury report is worth

`injuryStatusEval.ts` counts the nflverse injury reports for 2018 to
2025 against what the player then did, at QB, RB, WR, TE and K. 6,499
listings, taking the last report of each player's week. He counts as
having played if he has a stat row or an offensive snap.

```
status         listings  played
Out                2637   0.001
Doubtful            417   0.012
Questionable       3445   0.639
```

Doubtful is out. Twelve of the 417 doubtful players in eight seasons
took a snap, which is close enough to zero that the app now prices it
there. Questionable is the word that decides a lineup, and about a third
of the players carrying it do not play.

Who it hits depends on the position. A questionable quarterback plays
43% of the time, where a receiver plays 68%:

```
pos           Out      Doubtful  Questionable
QB     0.00 (265)     0.00 (44)    0.43 (264)
RB     0.00 (603)    0.02 (119)    0.60 (878)
WR    0.00 (1125)    0.02 (163)    0.68 (1571)
TE     0.00 (580)     0.00 (79)    0.67 (633)
K       0.00 (64)     0.00 (12)     0.68 (99)
```

Practice splits questionable nearly in half:

```
practice   listings  played
DNP             533   0.432
Limited        2222   0.657
Full            638   0.745
```

A questionable player who does play scores 86% of what the same player
averaged over his weeks that season with nothing said about him, 7.1
points against 8.3, over 1,997 weeks. Whether that belongs on a
projection as a second discount, past what `playChance` already prices
in, is measured below.

Four rules for the chance he plays, fitted on 2018 to 2022 and scored by
Brier score on 2023 to 2025, against an oracle that knew the scoring
seasons' own rates:

```
rule                                    brier
A  the app today (Q 1.00, D 1.00)       0.2598
B  priors (Q 0.60, D 0.00)              0.1234
C  measured by status (Q 0.65, D 0.01)  0.1241
D  measured by status and practice      0.1224
   ceiling: the same seasons' own rates 0.1233
```

Treating everybody not ruled out as certain to play is twice as wrong as
anything else here. Past that there is almost nothing in it: Matt's
priors, the measured rates and the oracle all land within a thousandth
of each other, and practice participation buys a further 0.001. The app
ships the measured rates by status, since the live providers send the
status word and never say who practised.

## Whether the 0.86 belongs on a line

`questionablePlayedEval.ts` measured the two lines against what a
questionable player who played then scored, PPR, for 2024 to 2026, the
seasons `data/curated/sleeperWeekly.csv` covers. 382 questionable
listings matched both a stat row and a Sleeper number; 8,082 unlisted
players the same weeks are the control.

```
line        factor 1.0   0.86        fit factor   ceiling
ours             4.686       4.620    4.620 (0.86)     4.611 (0.9)
sleeper          4.651       4.548    4.546 (0.88)    4.546 (0.88)
```

Multiplying either line by 0.86 does lower its error. It also lowers the
control group's error by nearly as much: 0.86 knocks 0.066 points of MAE
off the questionable group's ridge line and 0.063 off the control
group's, and it knocks 0.103 off questionable's Sleeper line against
0.143 off control's. A skewed week of fantasy points rewards any
across-the-board discount, and the control group has nothing wrong with
it, so most of what 0.86 buys is that skew rather than anything about
being questionable. Netting the control group's own drop out of the
questionable group's leaves 0.003 of MAE for the ridge line and -0.039
for Sleeper's, both inside noise. Split by practice, questionable's own
ridge ratio runs from 0.82 at DNP to 1.00 at Limited to 0.87 at Full,
which does not look like a rate a single factor should chase either.

Neither line gets a `QUESTIONABLE_PLAYED_SHARE` constant. `playChance`
already prices how often he plays; the app does not fold a second
discount into what he scores when he does.

## What to try next

Practice participation from a live source. It is worth 0.001 on the
Brier score, which is nothing, but the split is wide: 43% for a player
who did not practise against 75% for one who practised in full. Sleeper
and ESPN both send only the status word.

# What the weather does to a skill player's week

`weatherEval.ts` scores every outdoor player game from 2015 on against
a line that never saw the forecast: his own trailing four game mean
inside the season, carried across by the setting lift the slate already
applies. Wind and temperature come from nflverse. `games.csv` has no
rain column, so rain and snow come from Open-Meteo's hour by hour
archive, summed over the three hours from kickoff and cached by
`fetchWeatherArchive.ts`. Both services describe the same 1899 games,
and they agree: 0.977 correlation on temperature and 0.675 on wind,
with the archive reading a tenth of a mile an hour and a third of a
degree lower on average.

Every group loses points to weather and the size follows what you would
guess. A tight end over 20 mph of wind scored 0.681 of his line across
79 games, a receiver 0.911, a quarterback 0.894. Rain costs more than
either: a soaked tight end came in at 0.805, a receiver at 0.859, and a
back who catches at 0.815. Deep receivers lose more to wind than short
ones and short receivers lose more to rain, which is the right way
round for both.

Fitted per group on the seasons before the one being scored and checked
on 2021 to 2025, the term lowers out of sample error 2.78% on the games
it is meant for (wind 15 plus, under 40 F, or a millimetre of rain) and
1.05% across every outdoor game. Those rough games are 10.7% of all
player games with a line. An oracle fitted on the season it scores gets
4.51% and 2.58%, so the term collects over half of what is there.

Two details decided how it ships. The fitted intercept is not one, so
using the fit raw would discount a mild still afternoon as well; the
tables are divided by their own intercept instead, which leaves a
benign day at exactly one and scores better everywhere (2.13% against
2.78% on the rough games). And the wind by cold corner term runs
positive for a tight end, so a day past anything the fit saw would come
out as a lift. Wind is held at 35 mph, temperature at 0 F, and the
factor never goes above one.

A back who mostly runs gets no weather term. His wind coefficient came
out positive in all five training windows, which is a believable thing
about football, and applying it made his line worse by 1.8% on the
rough games. Under the shipped clamps he lands at +0.68%, below the 1%
bar and coming entirely from the cap holding his own fit back, so there
is nothing there worth shipping.

## What to try next

Wind direction and the stadium's orientation. Open-Meteo sends
`wind_direction_10m` for free, and a crosswind at an open end is a
different game from a following wind. Then measure whether a forecast a
week out predicts the day as well as the record of it does, since every
number here was scored against weather that had already happened.

# What the weather does to a kick

`kickerWeatherEval.ts` pulls every kick and every fourth down from the
43 or closer out of the play by play since 2015, caches them, and reads
them against the ground's weather. Temperature and wind are nflverse's,
rain and snow the Open-Meteo archive's.

Appetite is where the weather shows, not the make rate. Of the fourth
downs in range a staff sends the kicker out 64.4 times in a hundred on
a mild afternoon, 62.9 in a wind, 57.6 between 32 and 40, 54.2 below
freezing and 51.7 in snow. Snow was priced as a mild afternoon before
this, which the count of the kicks says is wrong. Rain on its own does
almost nothing: 63.9 against 64.4, so `wet` gets no term of its own.

The make rates keep freezing equal to cold. The split is inside noise
at every band, and the fifty plus row reads *higher* below freezing
(0.711 on 38 kicks) than in the mild (0.635), which is the same
selection that makes wind look helpful. A staff only tries a long one
on a brutal day when they already like it.

A wet ball in the cold is not worse than the wet and the cold apart.
Against a dry mild afternoon, falling and mild sends him out at 0.997,
dry and cold at 0.876, the two multiplied at 0.873, and the cell that
is both at 0.841 on 321 fourth downs, plus or minus 0.043. That is 0.7
standard errors of interaction. It leans the way the guess did and
there is nothing there to fit.

The decision number says almost nothing, and the reason is structural.
`projectKickerWeek` scales its parts to a total read off his recent
weeks and the game total, so `paid` equals that total whatever the
venue and the appetite cancels exactly. A blizzard against a mild
afternoon for the same kicker moves the line 0.004 points, and that is
only the rows where the scale hit its band. Out of sample on 2021 to
2025 the new tables move the error 0.06% on rough fixtures and 0.02%
across every outdoor one, nowhere near the 1% bar.

The tables changed anyway. Saying a staff is as happy to kick in snow
as on a mild afternoon is wrong on the count of the kicks themselves,
and appetite reaches the season walk, the floor and ceiling draws, and
the parts a league with its own ladder pays by. None of those three
rescale it away.

## What to try next

Let the venue reach the weekly total rather than only the mix. The
rescale to `wanted` is what discards it, and `wanted` is fitted from
recent pay and the game total with no weather column at all. Fitting a
weather column into `wanted` is the change that would make any of this
reach the slate's headline number.

# What a receiver loses when his quarterback is out

The weekly ridge heard about a club's quarterback change only through
the implied team total. `qbAbsenceShare` was already on every row, the
cut of the club's pass attempts over its last four game weeks thrown by
quarterbacks ruled Out or Doubtful that week, and no position used it.
The sweep that added it in 83804d9 tried it at every position, judged by
Spearman over every player-week of 2024 and 2025, and kept it nowhere.
Its numbers were not written down.

It also missed most of the weeks it was meant for. Over 2016 to 2025
there are 561 club weeks after week four where the club's busiest
recent passer threw nothing. The report flags 155 of them, because a
club never lists a player on a reserve list on its report, while the
slate saw those players through Sleeper's IR status. The share now also
counts a quarterback the week's roster has on a reserve list, released,
or with another club. That flags 251, and in four of them the starter
threw after all. A game-day inactive is not counted, since that is
decided at kickoff.

Scored walk-forward: each season from 2019 to 2025 by a fit on 2016
through the season before, the same player-weeks for every column. The
rival is the ridge as shipped. The report column uses the share as it
was. The two ceilings know things nobody knows before the game: which
quarterbacks threw that week, and that plus how many passes the club
actually threw. Change in mean absolute error against the rival, PPR:

```
                                  n    rival  report  +reserve  who threw  attempts
WR  flagged before the game     805    3.975  -0.071    -0.126     -0.103    -0.157
WR  usual passer threw nothing 1778    4.182  -0.027    -0.051     -0.097    -0.125
WR  every week                11993    4.569  -0.001    -0.001     -0.000    -0.064
TE  flagged before the game     397    3.353  -0.043    -0.024     -0.001    -0.045
TE  usual passer threw nothing  912    3.491  -0.017    -0.009     -0.001    -0.047
TE  every week                 5897    3.641  -0.001    -0.000     -0.000    -0.055
RB  flagged before the game     507    4.727  +0.089    +0.022     -0.014    -0.001
RB  usual passer threw nothing 1127    4.590  +0.036    +0.009     -0.012    +0.000
RB  every week                 7507    4.595  +0.001    +0.000     -0.000    -0.001
```

The standard error on the paired difference is about 0.02 for receivers
flagged before the game and under 0.01 for tight ends. Over every week
the change is nothing, which is why a sweep scored on every week threw
it out: Spearman within a week goes from 0.6548 to 0.6545 for receivers
and from 0.5824 to 0.5828 for tight ends.

On the weeks it is for, it helps. The rival had flagged receivers 0.54
points too high, and with the share that is -0.06. It helps receivers
in all seven held out seasons and tight ends in all seven. On the
flagged weeks, knowing who actually threw does no better than knowing
who was ruled out, and knowing the club's actual attempts as well adds
only another 0.03 for receivers. Across every week the usual passer
threw nothing, knowing who threw does twice as well, because it also
catches the benchings. Fitted on every season, a receiver loses
0.87 points with the whole of the club's recent passing out, and a
tight end 0.16, on top of what the lower implied total already takes.

Backs are worse off with it in five of seven seasons, so they do not get
it. The same share multiplied by the back's own last four games does
help them, -0.046 on the flagged weeks and in all seven seasons, but
that was the second of two forms tried, so it is not shipped on one
bench.

Chicago in week 3 of 2026, with Caleb Williams doubtful and 86% of the
club's recent attempts his: Rome Odunze's ridge line goes from 8.2 to
7.6, Luther Burden's from 8.3 to 7.7, Kalif Raymond's from 8.9 to 8.2,
and Colston Loveland's from 5.7 to 5.6.

## What to try next

Benchings. In more than 200 of the 561 weeks the usual passer was
active on the week's roster with nothing on the report, which is a
coach's decision the injury data never sees. The club's depth chart for the week is the one pre-game
source that says it, and it has a week column through 2024.

Take the walk's line into the slate for the pass catchers on these
weeks. The walk plays the game with the quarterback who is going to
play, so his accuracy and his depth of target reach the receivers,
which one share across the whole room cannot do.

## What injured reserve costs, and the games after it

`injuredReserveEval.ts`. The waiver page took six games off anybody on
reserve and then handed him back at full value, which listed De'Von
Achane second on the wire in week 8 of 2026 while he sat on it. Over
2016 to 2025, 311 players averaging seven half PPR points went from
active to reserve with two or more games behind them:

| went on in | n | back that season | games missed, mean of left |
| --- | --- | --- | --- |
| weeks 1-5 | 51 | 55% | 8.6 of 13.4 |
| weeks 6-9 | 67 | 51% | 6.9 of 10.1 |
| weeks 10-18 | 193 | 27% | 3.0 of 3.9 |

Of the 64 with twelve or more games left, 45% were back within six
games, 50% within seven, 55% within eight, 59% within nine, and nobody more after that. Having already sat some of it changes little: with six or
more games still left, about half never come back whether he has sat
none, two or four.

Back from four to seven games out, a player scored 76% of his old level
in his first two games and 86% after that, where players at the same
level who never went on the list scored 94% of theirs over the same
stretch, the fall a seven point cut builds in. Net of that, 82% and 91%.
Back from one to three he scored above his old level, which is the
usual short stint for a man who was never badly hurt.

The page now holds six games as the floor, has 50%, 55% and then 60% of
players back in the games after it, marks the first two games back down
to 83% and the next two to 92%, and ends the season outright for an
ACL, an Achilles or a patellar tendon. Achane on reserve goes from 3.6%
of win chance to 1.4%, sixth on that wire rather than second. The body
part in the nflverse injury file is a word like Knee, so how often a
named injury ends a season could not be measured here; that list is a
reading of what those injuries are, not a fit.

## Red zone looks in the role level

The role level reads snap share, targets, carries, air yards and pass
attempts, and nothing about where on the field the touches came. A back's
touchdowns come from carries inside the 20, so the two counts in
`data/curated/leverage.csv`, looks inside the 20 and inside the 10, were
added to its ridge and `inSeasonLevelEval.ts` was run with and without
them:

```
the update, MAE then correlation, all players
              without         with looks
after week 2  2.490 0.840     2.500 0.839
after week 4  2.516 0.832     2.531 0.830
after week 6  2.484 0.829     2.491 0.829
after week 8  2.505 0.827     2.518 0.827
after week 10 2.553 0.823     2.557 0.825
```

Worse at every cut, and worse again on the players whose role changed
(2.564 against 2.452 after week 2). A few games of red zone work are the
lumps the points term already struggles with, and a role read off them
moves on noise. They do not go into the fit. The counts are kept on each
played week, since the player card now shows a player's work beside his
points and the looks are part of reading it by eye.

## The game a player left hurt

De'Von Achane's third game of 2026 was 5% of the snaps and 1.7 points,
the game he was hurt in, and the update reads it as a game like any other.
So a game under half a player's usual snap share was dropped from his
window, for players with three or more games and a usual share of 40% or
more, with a share of zero left alone as a missing count:

```
the update, MAE, all players then role changed
              as shipped       low snap games dropped
after week 2  2.490  2.452     2.477  2.454
after week 4  2.516  2.508     2.520  2.537
after week 6  2.484  2.458     2.499  2.543
after week 8  2.505  2.340     2.529  2.519
after week 10 2.553  2.389     2.580  2.532
```

A little better after two games and worse from four on, and much worse on
the players whose role changed. A low snap game is as often the first game
of a smaller role as it is an injury, and that is the game the update most
needs to see. It does not ship, and other cut-offs were not tried on the
same seasons.

## Sleeper's next week beside the update

Sleeper hears about a depth chart or a teammate's injury before a box
score shows it, so its projection for the week after a cut might carry
the short term part of a role that usage only reads once it has been
played. `inSeasonLevelEval.ts` now blends the update with that one week
at a range of weights, over 2024 and 2025, the two finished seasons
`data/curated/sleeperWeekly.csv` covers, for the players Sleeper has
playing that week. Only the next week is read: Sleeper revises a week up
to its kickoff, so a week further out would carry news the cut never had.

```
MAE on the rest of the season, by the weight on Sleeper's next week
weight   2024 (1425)   2025 (1443)
0.0      2.691         2.503
0.1      2.640         2.484
0.2      2.599         2.475
0.3      2.567         2.480
0.4      2.545         2.497
0.5      2.528         2.525
0.6      2.516         2.563
```

Every weight from 0.1 to 0.4 is better than none in both seasons. Picked
the honest way it splits: picked on 2025 the weight is 0.2 and it takes
2024 from 2.691 to 2.599, but picked on 2024 it is 0.6, the edge of the
grid, and that makes 2025 worse, 2.563 against 2.503. Choosing 0.2 after
seeing both would be choosing on the seasons it is scored on, so it does
not ship. It is the strongest lead in this round: run it again once 2026
is played out, with the weight picked on 2024 and 2025 and scored on 2026.

## A defence's season, moved by the season

The board's defence was last season and nothing else: the sacks and
takeaways of the players on the roster now, and the points the club gave
up. The weekly line already reads a defence's own recent weeks, but the
season number the waiver page prices a defence by never moved, so a
defence that had collapsed or arrived by October was valued as if it were
still last year.

`defenceSeasonEval.ts` reads every defence at weeks 3, 4, 6, 8 and 10 of
2017 to 2025 and marks three readings against what it paid a game over
the rest of the season, under the standard ladder:

```
rest of the season, MAE then correlation, 2022-2025
cut   last season    so far         shipped level
3     1.86 0.16      2.84 0.17      1.51 0.19
4     1.90 0.12      2.39 0.19      1.55 0.18
6     2.00 0.10      2.28 0.21      1.62 0.18
8     2.10 0.12      2.27 0.23      1.76 0.22
10    2.25 0.09      2.23 0.24      1.93 0.21
```

The shipped level is `src/features/defenceSeason.ts`: last season pulled
half way to the league's average, then this season taking a share of
games over games plus seventeen. The seventeen was picked on 2017 to 2021
and is the best of the grid on 2022 to 2025 too, within a hair of 25. It
wins on error and on order at every cut. Most of the error it saves is
the pull to the middle, since a defence's season is mostly noise and the
extremes come back; most of the order it gains is this season. Every
correlation here is small, so the gain is real and the number stays a
rough one.

The eval reads last season off the club's own games, where the board reads
the counting parts off the players on the roster now. Before a game is
played the level is last season pulled to the middle, so the draft board's
defences move toward each other as well. After week 7 of 2026 it moves
Philadelphia from 7.4 a game to 5.2 and the Jets from 1.2 to 4.2.

# Where a card's spread comes from outside the walk's cast

The board took a player's band from three places in turn: the games the
walk dealt him, then the role simulation, then the pooled residual band
that gives every player at a level the same range. The role simulation
was the last thing reading `fitRoles.ts` and its four situations, and
it only ever spoke for the men outside every side's cast that it knew
from last season, about sixty a season with four or more played weeks.
`bandSourceEval.ts` scored exactly those men over 2023 to 2025, each
band hung on the same August level as the board hangs it and scored on
the weeks he really played. Pinball is the loss over the five quantiles
the card shows, which rewards a band for being right and narrow at
once, and its gap comes with a standard error from resampling the men:

```
the men the role simulation spoke for, 193 over 2058 weeks
                         80% holds  50% holds  80% width  pinball
role simulation            86.9%      59.5%      8.13     1.0637
pooled band                76.1%      40.7%      7.69     1.0332
borrowed from the walk     83.7%      34.3%      7.21     1.0286

pinball the pooled band saves on the role's, by season
2023   +.050, se .041
2024   +.057, se .026
2025   -.020, se .026
all    +.031, se .018
```

The role simulation's band is too wide, holding 86.9% where it says 80
and 59.5% where it says 50, and the pooled band too narrow, 76.1% and
40.7%. On the loss that weighs both, the pooled band is the better
of the two in two seasons and the worse in the third, and better over
all three by a little under two standard errors. It is not the worse
band, which is what the retirement needed. So those men take the pooled
band now, as the uncast it had never seen already did, and the role
simulation, `seasonSim.ts`, `situationalWeek.ts`, `fitRoles.ts`,
`fitSwing.ts`, `situations.ts`, the older `teamWeek.ts` and
`playerWeek.ts` beneath them, `aggregateSituations.ts` and
`data/curated/situations.csv` have been deleted. The role arm went from
the bench with them; the table above and the bench as it was first
committed are the record of it.

The third row asks whether the walk could speak for the uncast too: a
man it never dealt a game borrows the median shape of the twelve walk
men at his position nearest him in level. It holds the 80% band best of
the three and the 50% band worst, 34.3% inside where half belong. On
pinball it saves .0045, standard error .0114, on these men and .0066,
standard error .0158, on the 271 men neither source knew, so it is
nothing and it does not ship.

What the bench shows on the way past is that the pooled band runs
narrow everywhere. On the walk's own 973 men over the same seasons it
holds 71.9% of their weeks inside its 80%, where the walk's dealt games
hold 82.7%, and on the men neither source knew it holds 70.1%. Those
are mostly rookies and men who did not play the season before, and
their card's band says more than it knows.

## What to try next

Widen the pooled band for the uncast. The walk's bands came right when
`DEALT_WIDER` stretched them around their middle, and the same stretch
fitted on the pooled band, around the level rather than the median,
would put the men with no walk games where the rest of the board is.

# What the weeks of 2026 say about the weekly line

Three benches were run once nine weeks of 2026 had been played. Two ask
whether the weekly ridge could do better than it does, and one scores
what actually went out. None of them ships a change.

## The slates that went out

Every other bench scores a model refitted on past seasons.
`inSeasonScorecard.ts` scores the slates the site shipped, each week's
file as it stood when its games kicked off, read out of the repository's
history, against the box scores on the board. So it is the only bench
that sees what a reader saw, injury news and Sleeper's number included.
A row counts only if its slate was written before that row's own game
kicked off, and only for a player with a blended line of five or more
who dressed. Weeks 4 to 9, 883 player weeks:

```
line                   pairs all   0-2    2-5    5+    mae    bias, QB  RB    WR    TE
ours                    63.3%   53.4%  62.7%  74.6%   5.40       -0.3 -0.2  -0.2   0.1
sleeper                 63.6%   53.1%  61.9%  74.7%   5.37        1.1  0.2   0.3   0.3
sleeper, qb bias off    63.6%   53.1%  61.9%  74.7%   5.34       -1.9  0.2   0.3   0.3
shipped blend           63.6%   52.8%  62.6%  75.8%   5.32       -1.1 -0.0   0.1   0.2
```

The blend is level with Sleeper on pairs and has the smallest error of
the four, which is what it was fitted to do, and the pairs more than
five points apart are where it earns it, 75.8% against 74.6% for ours
alone. Inside two points none of them beats a coin flip by more than
three and a half points, as on 2024 and 2025.

Taking `SLEEPER_QB_BIAS` off Sleeper's passers overshoots on these
weeks: Sleeper read 1.1 points high on a quarterback, and with the bias
off it reads 1.9 low, which leaves the shipped blend 1.1 low. That is
158 quarterback weeks of one season, and the bias was fitted on two
whole ones, so it stays where it is and is worth reading again when the
season is out.

The bands hold what they say:

```
share of weeks landing   80% range: below  inside  above    50% range: inside
QB  (158)                           7.0%   81.6%  11.4%               51.9%
RB  (244)                          11.1%   78.7%  10.2%               45.9%
WR  (327)                          10.1%   79.5%  10.4%               49.2%
TE  (154)                          14.9%   74.0%  11.0%               45.5%
all (883)                          10.6%   78.7%  10.6%               48.1%
```

78.7% inside the 80% range with the miss split evenly either side, and
48.1% inside the 50%. Tight ends are the one place a band runs short,
landing under the floor 14.9% of the time where 10% is right.

Sweeping the blend weight on these weeks alone runs from 63.3% all ours
to 63.7% at 0.8, against 63.5% at the 0.5 that ships, and week by week
it is ours in weeks 4, 6 and 9 and Sleeper in 5, 7 and 8. Two tenths of a
point on six weeks is nothing to move a weight on.

## Teaching the weekly ridge the season it is projecting

The slate's ridge is fitted on every season from 2016 to the one before
and never sees a week of the season it is asked about, so by week ten
it has left nine weeks of the same players and schemes out.
`inSeasonRowsEval.ts` walks forward over 2024, 2025 and 2026: for every
week from the fifth, A is the ridge as shipped, B adds this season's
rows from the weeks already played, and C adds them three times over.
All three predict the same rows, built from the games before the week
as the slate's are, scored on the players the shipped line puts at five
or more by pair accuracy within a position in a week and by error.

```
                       2024 (2709)    2025 (2705)    2026 (919)     all (6333)
                       pairs  mae     pairs  mae     pairs  mae     pairs  mae
A shipped              66.92  5.526   66.29  5.607   67.17  5.533   66.58  5.562
B + this season        66.89  5.524   66.31  5.606   67.17  5.533   66.59  5.560
C + this season x3     66.85  5.524   66.31  5.605   67.18  5.534   66.57  5.560
```

Neither moves anything. The widest gap anywhere is seven hundredths of
a pair, and B and C land either side of A from one season to the next.
Weighting the season three times over takes 2024's bias from -0.449 to
-0.391 and leaves pair accuracy, which is what a start and sit call
turns on, where it was. A season's played weeks are a few thousand rows
against eight or more seasons of them, and what the season has shown
already reaches the ridge through its rows: the recent means, snap
share and usage are read off the games before the week. The ridge stays
fitted on past seasons.

## How a player's role meets his game

The ridge adds a side's implied total to every player alike, so a back
on a quarter of his side's work and one on a twentieth get the same lift
from a twenty eight point total. Scaling the touches by the total was
tried in the component model and counted Vegas twice, since the total is
already in the ridge. `weeklyInteractionEval.ts` asks it the other way
round and lets the fit find how much of the total a player's role
carries: R is one pooled ridge on the shipped features, the fair
comparison for D, which is the same ridge with his recent points,
targets, carries and snaps each times his side's implied total over the
average and his recent points times the opponent. G is the shipped ridge
with a small boosted correction, 120 trees of depth 3, fitted to what it
gets wrong, which can find any such combination on its own. Fitted on
the seasons before each one scored, every week from the fifth, players
the shipped line puts at five or more:

```
                            2024 (2709)     2025 (2705)     2026 (919)      all (6333)
                            pairs  mae      pairs  mae      pairs  mae      pairs   mae    bias
A shipped                   66.92  5.526    66.29  5.607    67.17  5.533    66.58   5.562  -0.105
R pooled ridge              66.30  5.592    65.89  5.624    66.34  5.603    66.03   5.607  -0.214
D pooled + role x game      66.40  5.572    65.94  5.595    66.47  5.573    66.08   5.582  -0.246
G shipped + boosted fix     66.84  5.519    66.32  5.587    67.11  5.519    66.56   5.548  -0.134
```

The interactions take the pooled ridge from 66.03% to 66.08% and the
error from 5.607 to 5.582, and the pooled ridge is half a point behind
the per position one that ships before they start, so D never reaches
A. The boosted fix takes a hundredth and a half off the error and moves
pair accuracy by nothing, 66.56% against 66.58%, a little either side of
A season by season. A correction that can find any combination and
finds none worth a pair is the strongest form of the answer: how a
player's role meets his game is already in what the ridge adds up, as
far as anything known before kickoff can say. Nothing ships.

# Handing the walk the line

The backlog's downward message was that what a team is worth is known at
the top and never reaches the plays, which is why the walk orders a
side's points at about .15 where the line gets .39. Half of that is out
of date. `playedSeason.ts`, which writes the season the board reads,
already lifts every play a side makes by the size `gameSize.ts` reads
off the line, to the power 0.7. The game bench never had it, so its .15
is the walk playing every fixture knowing only the two sides.

`scorePredictionEval.ts` now takes MARKET_LIFT, the same lift at any
strength, and ranks each side's points against what it scored beside
the points the line implies for it. The walk is fitted on the four
seasons before the one scored, thirty runs a fixture, all 272 regular
season games:

```
              margin off   total off   a side off   a side ranked   picked the winner
2023, off       14.59        14.09       10.14          .180             58.5%
      0.3       14.50        14.07       10.10          .245             58.5%
      0.5       14.54        14.26       10.18          .272             58.8%
      0.7       14.76        14.18       10.23          .322             64.3%
      1         15.71        15.03       10.87          .330             64.3%
      the line  13.07        13.13        9.26          .358             68.0%
2024, off       14.49        13.69        9.97          .143             59.9%
      0.3       14.02        13.72        9.81          .246             66.5%
      0.5       13.66        13.66        9.66          .324             68.8%
      0.7       13.30        13.59        9.51          .374             69.1%
      1         14.23        14.13       10.03          .385             72.1%
      the line  12.61        12.55        8.89          .424             71.3%
2025, off       14.51        13.81       10.02          .214             58.3%
      0.3       13.98        13.77        9.81          .285             61.3%
      0.5       14.53        13.90       10.05          .291             62.7%
      0.7       14.92        14.25       10.32          .319             65.3%
      1         16.03        14.61       10.84          .351             62.4%
      the line  12.27        13.19        9.01          .399             65.3%
```

And read again under GAME_SEED=1, the same games under other draws, at
the three strengths that matter:

```
              margin off   total off   a side off   a side ranked   picked the winner
2023, off       14.73        14.31       10.27          .165             56.3%
      0.3       14.33        14.01       10.02          .252             57.0%
      0.7       14.79        14.49       10.35          .294             59.2%
2024, off       14.29        13.66        9.89          .161             59.6%
      0.3       13.58        13.53        9.59          .279             65.4%
      0.7       13.72        13.77        9.72          .361             69.5%
2025, off       14.70        13.82       10.09          .190             56.8%
      0.3       14.41        13.55        9.89          .281             61.3%
      0.7       14.76        14.24       10.25          .334             63.1%
```

The order comes in at every strength in every season and under both
seeds. Off, the walk ranks a side's points at .14 to .21; at 0.7 it is
.29 to .37 against the line's .36 to .42, and it picks the winner 59%
to 70% of the time where off it managed 56% to 60%.

The points do not follow it. At 0.7 the margin is further off than with
the lift off in 2023 and 2025 and the total further off in both, and at
full strength the total and a side's own points are further off in every
season. The likeliest reason is that a lift on a play's yards moves a
side's points by more than the lift, since a longer gain is also a drive
that finishes, so the line's size is the right message handed in too
hard. That has not been measured on its own.

Two readings of the same code move the margin by as much as .44, so one
reading of a gap says little, and what holds is its sign. At 0.3 the
walk is closer on the margin than with the lift off in every season
under both seeds, by .25, .59 and .41 on the mean of the two, on a
side's own points by .15, .23 and .21, and on the total by .16, .05 and
.16, and it ranks the sides about a tenth better. It is the only
strength better than off on every error and on the order in every
season. At 0.7 the order is better again, .31 to .37, but the margin is
better only in 2024 and the total no better anywhere.

Nothing ships from this. The game bench is not on the board, and the
season the board reads already plays at 0.7, which was chosen on the
players' points rather than the sides'. Whether 0.3 is better there is
a question for `boardShareEval.ts` and `walkBandEval.ts` with the
2023 to 2025 seasons played again at both strengths, and the board
bench needs those seasons' draft boards, which were not on disk where
this was run. `teamState.ts` is still read by nothing.

## What to try next

`ALPHA` at 0.3 in `playedSeason.ts`, against 0.7 run at the same time:
the three past seasons played again at each, the board and the walk
column scored on both, and `DEALT_WIDER` swept again, since a weaker
lift narrows the spread of a man's dealt games.
# How long a man ruled out stays out

`outSpellEval.ts`. A man listed Out lost exactly the one game and was
priced at his healthy rate, the board's games over seventeen, for every
week after it. A hamstring or a high ankle is often three weeks, and the
club only ever rules him out of one at a time. Over 2018 to 2025 the eval
takes every QB, RB, WR and TE whose final report for his side's game said
Out, who was not on a reserve list that week, and who had a steady role:
two or more games played and half the snaps or more over his last three.
That is 963 listings. Whether he played each of his side's next games, a
stat row or a snap, censored at the end of the season:

| games missed in a row, this one included | listings | next | 2nd | 3rd | 4th | 5th | 6th | 8th | the app had the next at |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| one | 487 | .36 | .56 | .68 | .70 | .74 | .75 | .74 | .75 |
| two | 269 | .38 | .58 | .66 | .71 | .73 | .71 | .79 | .75 |
| three or more | 207 | .36 | .55 | .63 | .68 | .72 | .74 | .71 | .76 |

He plays the next game about a third of the time where the app said
three in four, the one after about half the time, and he is back at his
healthy rate by the fifth. How long he has already sat does not move it:
the third game out reads the same as the first.

By what the report says is hurt, on the first game out:

| | listings | next | 2nd | 3rd | 4th | 5th to 8th |
| --- | --- | --- | --- | --- | --- | --- |
| hamstring | 64 | .36 | .49 | .65 | .65 | .57 to .71 |
| ankle | 71 | .23 | .56 | .77 | .74 | .81 to .92 |
| knee | 65 | .27 | .47 | .59 | .75 | .61 to .68 |
| concussion | 87 | .48 | .71 | .76 | .73 | .69 to .82 |
| foot | 35 | .16 | .32 | .46 | .48 | .59 to .71 |
| anything else | 165 | .42 | .59 | .69 | .72 | .77 to .80 |

And by position, over every listing:

| | listings | next | 2nd | 3rd | 4th | 5th to 8th |
| --- | --- | --- | --- | --- | --- | --- |
| QB | 170 | .25 | .38 | .46 | .54 | .57 to .60 |
| RB | 138 | .36 | .59 | .77 | .83 | .90 to .93 |
| WR | 478 | .41 | .60 | .68 | .69 | .72 to .77 |
| TE | 177 | .36 | .59 | .71 | .74 | .67 to .75 |

A foot is the slow one and a concussion the quick one. A quarterback ruled
out is the worst bet here: a quarter play the next game and fewer than
three in five are back by the eighth, which is a job lost as often as a
body healing. A back who gets back stays back, .90 and over from the fifth.

Rules for the next four games, fitted on 2018 to 2022 and scored by Brier
score on 2023 to 2025, 356 listings. The first column is each rule fitted
on four of the five fit seasons and scored on the fifth, in turn, so a
rule can be picked without looking at the scored seasons:

| rule | held out, 2018-2022 | next four, 2023-2025 | next | 2nd | 3rd | 4th |
| --- | --- | --- | --- | --- | --- | --- |
| the app as it was | .3064 | .2855 | .4068 | .2868 | .2169 | .2041 |
| by games ahead | .2345 | .2259 | .2534 | .2437 | .2065 | .1911 |
| and games missed in a row | .2361 | .2267 | .2543 | .2452 | .2069 | .1917 |
| and the body part | .2390 | .2245 | .2467 | .2410 | .2112 | .1914 |
| and both | .2363 | .2231 | .2483 | .2393 | .2064 | .1903 |
| and the position | .2340 | .2217 | .2563 | .2340 | .1989 | .1878 |
| as a share of his own healthy rate | .2454 | .2323 | .2526 | .2514 | .2146 | .2033 |
| that, and the body part | .2497 | .2279 | .2438 | .2441 | .2142 | .2038 |
| by games ahead, never above his healthy rate | .2332 | .2278 | .2534 | .2431 | .2098 | .1967 |
| the app now, in sample | | .2200 | .2485 | .2394 | .1976 | .1853 |
| ceiling: the scored seasons' own rates | | .2159 | .2443 | .2359 | .1928 | .1815 |

Counting by games ahead takes .060 of the .070 between the app and the
ceiling, and everything past it trades a few thousandths. Position wins
the scored seasons by .004 and ties held out. Over every Out listing with
no snap filter, 1,805 of them, it is the body part that wins held out and
position that loses. Neither holds both ways, so neither ships, and the
app needs only the word: no part, no position and no count of the games
already missed. Reading the table as a share of each man's own healthy
rate does worse than reading it straight, and so does capping it at his
healthy rate. The board's games come off his history, and they do not say
who comes back quickly.

That holds past the fourth game too. Over the fifth to the eighth, one
flat .71 for everybody scores .1762 where his healthy rate scores .1857.
That is a lead rather than a change, and the app still hands him back to
the board from the fifth.

The app now has nothing for the coming game, .36, .56, .67 and .70 for the
four after it, counted over 2018 to 2025, and his healthy rate from there.
His games left are the sum of those weeks, the way a man on reserve's are.
DeVonta Smith was ruled out of week 8 of 2026 with a hamstring, on 12.8
board games and a week 10 bye. The app had week 9 at .84 and 7.5 games
left, and has .36 and 6.1 now. He sat week 9 as well.

## The games after a short absence

`RAMP` was measured on men back from four to seven games and is laid only
on reserve. The same question for a short absence: one to three of his
side's games missed in a row, at least one of them on the report as Out or
Doubtful, never on a reserve list, by a player averaging seven half PPR
points before it. Each is set against players at the same level whose
season never put them on the report, matched in bands from 7, 10 and 14
points, so the fall a seven point cut builds in is netted out:

| missed | returns | 1st back | 2nd | net 1st | net 2nd | net 3rd and 4th |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 135 | .880 | .907 | .927 | .952 | .997 |
| 2 | 112 | .740 | .885 | .783 | .935 | .877 |
| 3 | 65 | .824 | .892 | .875 | .944 | .943 |
| 1 to 3 | 312 | .816 | .896 | .862 | .944 | .940 |

Net of the control he scores 86% of his level in his first game back and
94% in his second. A ramp for those two games, fitted at .883 on 2018 to
2022 and scored by MAE on 2023 to 2025:

| | games | no ramp | ramp | saved | se |
| --- | --- | --- | --- | --- | --- |
| back from one to three | 225 | 6.108 | 5.934 | .174 | .092 |
| never listed | 685 | 6.156 | 6.112 | .044 | .060 |

The control gains from the same discount, which is the skew in a fantasy
week rewarding any discount at all. Net of it the ramp saves .130 with a
standard error of .110, inside noise, so it does not ship. Nor does it look
much like a ramp: the third and fourth games back are at .94 too, which
reads more like a level that came down than one coming back up.

## What to try next on this

Doubtful in the season pricing. Twelve of the 417 doubtful players in
eight seasons played, and `playChance` prices his coming week near
nothing, but the waiver page's weeks still have a doubtful man playing it
at his healthy rate. Over 181 doubtful listings of a steady role the four
games after go .49, .69, .66 and .69, against a healthy rate of about
three in four. `outSpellEval.ts --status Doubtful` prints it, and 72 of
those listings in the scored seasons is thin.

The weeks past the four. A flat rate beats the board's own for a man
coming off an Out listing, which says the board's games are a season's
question being asked of a week.

The quarterback. A starter ruled out is back for his side's eighth game
less than three times in five. Whether a backup who played well is the
reason would take the depth chart, which the injury report does not carry.

# Whether the update misses a role that is shrinking

The question was whether a player losing his share of the snaps is held
too high for too long, the way a rising one is caught. `inSeasonLevelEval.ts`
now splits the update's error by which way his snap share moved over his
last three games against the games before them, the same reading the break
takes. A player needs four games to have a move at all, so this pools the
cuts after weeks 4, 6, 8 and 10 over 2019 to 2025. Signed error is what the
update said less what he went on to average, so a positive number is a
player held too high.

First a fix to the eval. It had been marking the live season beside the
seven finished ones, where 2026's few weeks after a cut made a rest of
season of two or three games. The parts switched off beside the update were
never fitted for 2026 either, so they were marked on fewer players than the
update was. The live season is now fitted for the table at the end and not
marked. The update's error after weeks 2, 4 and 6 moves from 2.485, 2.499
and 2.525 to 2.466, 2.475 and 2.484, and weeks 8 and 10 had no 2026 rows to
lose.

Each cell is the signed error, then the MAE:

| his snaps over the last three | players | preseason anchor | the update | one gap at .20 | shipped, in sample |
| --- | --- | --- | --- | --- | --- |
| dropped .20 or more | 585 | +1.38, 3.362 | +.69, 3.009 | -.15, 2.784 | +.08, 2.800 |
| dropped .15 or more | 908 | +1.01, 3.229 | +.54, 2.833 | +.03, 2.686 | +.15, 2.692 |
| steady, inside .15 | 7220 | +.01, 3.105 | -.09, 2.464 | -.09, 2.457 | -.06, 2.439 |
| rose .15 or more | 1322 | -.76, 3.140 | -.53, 2.735 | +.12, 2.765 | -.02, 2.693 |
| rose .20 or more | 840 | -.92, 3.204 | -.59, 2.872 | +.48, 2.914 | +.21, 2.817 |

The update as the eval fits it does hold a shrinking role too high, .69 a
game after a drop of twenty points, and a growing one too low by nearly as
much, .59. It is worse late in the season, and worse for the drop: after
week 10 a drop is held 1.34 too high and a rise .93 too low. A drop of
twenty is real and it sticks, since the preseason anchor has those players
1.38 a game above what they go on to score.

But that update has no break. Its own search turns the break off in every
season from 2019 to 2025, and only the fit over 2018 to 2025 that the build
ships picks twenty points. Pin the break at the shipped twenty and fit the
rest on earlier seasons the same way, and a drop is held .15 under rather
than .69 over, with the error on it down from 3.009 to 2.784. So the board
as it ships does not miss a role that is shrinking. What it overreads is a
rise: a man whose snaps went up twenty points is held .48 above what he did.

The whole pool, MAE:

| after week | the update | one gap at .20 | a drop at .20, a rise not | a drop's own gap | a drop held two games |
| --- | --- | --- | --- | --- | --- |
| 2 | 2.466 | 2.454 | 2.454 | 2.463 | 2.466 |
| 4 | 2.475 | 2.470 | 2.463 | 2.472 | 2.471 |
| 6 | 2.484 | 2.477 | 2.475 | 2.480 | 2.484 |
| 8 | 2.505 | 2.490 | 2.487 | 2.487 | 2.493 |
| 10 | 2.553 | 2.530 | 2.534 | 2.525 | 2.527 |

Pinning the break at twenty beats the update's own search at every cut, by
.012 at week 2 and .023 at week 10. Nobody has four games at week 2, so
nothing can break there, and some of that is which weights the fit lands on
rather than the break itself.

Three ways of reading a drop apart from a rise, each fitted on the seasons
before the one it marks:

- A drop with a gap of its own, searched over the same values as the
  rise's. The fit picks a drop gap every season, .15 to .30, and leaves a
  rise unbroken every season. It beats the update at every cut and takes a
  drop from .69 over to .12 under, but it loses to the one gap at weeks 2,
  4 and 6, and on the drops themselves, 2.812 against 2.784.
- The one gap's own weights with a rise left unbroken, so the rise is the
  only thing that differs. A rise goes from .48 over to .77 under and its
  error from 2.914 to 2.891. The pool is better at weeks 4, 6 and 8 by .002
  to .007 and worse at week 10 by .004.
- A drop counted only where two of his last three games are that far down,
  so a game a man left hurt is not read as a demotion. It does worse than
  counting every drop, .20 over on the drops against .12 under. The first
  game of a smaller role and a game a man left hurt look the same in a snap
  count, which is what dropping low snap games found as well.

None beats the one gap at every cut, so the shape stays as it ships. The
drop options are left in `inSeasonLevel.ts`, switched off, so the eval
can mark them. More weight on the role term after a drop was not tried:
under the one gap a drop is already held a little under what he did, and
more weight on the role would push it further under.

## A rise read more warily than a drop

The one gap held a man whose snaps rose twenty points .48 a game too high,
and leaving a rise unbroken swung him .77 under. A rise is often a man
filling in for a hurt starter, who has a big game or two and hands the job
back, so the eval now marks four warier readings of a rise, each on the one
gap's own weights so the rise is the only thing that differs, every cut
pooled:

| players whose snaps rose .20 or more, 840 | signed error | MAE |
| --- | --- | --- |
| one gap at .20, either way | +.479 | 2.914 |
| a rise not broken at all | -.772 | 2.891 |
| a rise at .25 | +.224 | 2.917 |
| a rise at .30 | +.044 | 2.892 |
| a rise held two games | +.302 | 2.923 |
| a rise at .30, held two games | -.043 | 2.874 |

Held means two of his last three games are that far over the share
before, so one game in a hurt starter's place is not read as the job. The
whole pool, MAE:

| after week | one gap | a rise not | a rise at .30, held | shipped | shipped with it, in sample |
| --- | --- | --- | --- | --- | --- |
| 2 | 2.454 | 2.454 | 2.454 | 2.462 | 2.462 |
| 4 | 2.470 | 2.463 | 2.465 | 2.461 | 2.459 |
| 6 | 2.477 | 2.475 | 2.476 | 2.459 | 2.460 |
| 8 | 2.490 | 2.487 | 2.488 | 2.472 | 2.469 |
| 10 | 2.530 | 2.534 | 2.524 | 2.524 | 2.518 |

A rise at thirty, held, beats the one gap at every cut after week 2, where
nobody has four games and nothing can break. Against a rise left unbroken
it loses weeks 4 to 8 by a thousandth or two and wins week 10 by a
hundredth, and it is the best of all of them on the mean over the cuts.
The steady and the drops do not move. On the shipped constant it takes a
rise from .21 over to .16 under and its error from 2.817 to 2.783, better
at weeks 4, 8 and 10 and a thousandth worse at week 6. The build ships it:
a drop breaks at twenty points, a rise at thirty in two of the last three
games. The gains on the whole pool are small, since a rise of twenty is one
row in ten; on the men it is about, the bias is gone.

What did not help: a wider gap on its own (.25 is still .22 over) and the
hold on its own (.30 over). Either half alone leaves most of the bias.

## Why his snaps rose

The wary rise guesses from the size of a move and how long it held. His
club's roster says outright whether a man filling in for a hurt starter
is what happened, so `src/features/riseReason.ts` reads it. The games he
rose in are those of his last three twenty points or more over his share
before them. Of the teammates at his position on his club, the one who
lost the most share between his games before and the games he rose in is
the man the snaps came from, and where that man lost under fifteen
points nobody at his position is missing. Then, off the last roster of
his club the cut has seen and the injury reports up to it:

- a promotion: that man is on a reserve list, on the practice squad or
  off the roster, or on another club;
- a fill-in: he is on the roster and listed Out, Doubtful or
  Questionable, or on the COVID list, or he missed one of the games and
  has played since;
- a depth change: he is playing, only less, or he is healthy and not
  dressing, or nobody lost the snaps.

A fullback is a room of his own: the roster files him as a back, only
its depth chart column says fullback, and his snaps do not go to the
tailback. Nothing after the cut is read, so a starter put on injured
reserve the Tuesday after week 6 is a fill-in at week 6. The roster
loader now keeps the league's reason code beside the status, since RES
covers injured reserve and the COVID list alike.

Every cut pooled over 2019 to 2025, the men whose snaps rose twenty
points on the mean of the three games, and every man with one game of
the three twenty points up:

| why | rose .20 or more | rose in a game |
| --- | --- | --- |
| promotion | 208 | 409 |
| promotion: a reserve list | 176 | 342 |
| promotion: released | 6 | 14 |
| promotion: traded | 26 | 53 |
| fill-in | 395 | 822 |
| fill-in: listed on the report | 244 | 462 |
| fill-in: the COVID list | 3 | 7 |
| fill-in: back already | 148 | 353 |
| depth change | 237 | 829 |
| depth: still playing, less | 125 | 461 |
| depth: healthy, not dressing | 42 | 69 |
| depth: nobody lost them | 70 | 299 |
| all | 840 | 2060 |

What each went on to do was not what the guess was. The bench reads past
the cut for this one table: of the 2060 who rose in a game, his share of
the snaps and his points a game before he rose, in the games he rose in,
and over the rest of the season, and how often the man who lost the
snaps played a fifth of a game or more for the club again:

| why | players | snap share | points a game | the other man back |
| --- | --- | --- | --- | --- |
| promotion, a reserve list | 342 | .30, .61, .47 | 4.2, 8.1, 6.4 | .54 |
| promotion, released | 14 | .39, .68, .53 | 5.3, 5.6, 6.0 | .14 |
| promotion, traded | 53 | .28, .63, .50 | 3.4, 7.7, 5.8 | .02 |
| fill-in, listed | 462 | .30, .65, .46 | 4.1, 8.5, 6.0 | .87 |
| fill-in, the COVID list | 7 | .37, .73, .53 | 6.1, 8.6, 7.7 | .86 |
| fill-in, back already | 353 | .30, .52, .42 | 4.0, 6.9, 5.5 | .92 |
| depth, still playing less | 461 | .31, .53, .48 | 5.0, 7.8, 7.0 | .92 |
| depth, healthy, not dressing | 69 | .37, .75, .67 | 6.5, 11.4, 11.1 | .61 |
| depth, nobody lost them | 299 | .39, .58, .51 | 5.3, 6.8, 6.1 | |

A fill-in keeps about half the share he gained, as expected. So does a
promotion off a reserve list: the man on it played again after the cut
54 times in a hundred, since a starter on injured reserve can come back
after a few games. A depth change keeps two thirds to four fifths of it,
and the man who took a healthy starter's place keeps nearly all of his
points, 11.4 a game while rising and 11.1 after.

`inSeasonLevelEval.ts` marks fourteen readings of a rise by its reason,
each laid over the wary rise, out of sample on the one gap's weights
the way the wary rise was marked and in sample on the shipped constant.
A reason with no read of its own keeps the wary rise. At once reads only
the games from the first he rose in, however few; whole reads every game
and never breaks. Each reason's read moves only its own men, so they can
be shown apart. Signed error, then MAE, out of sample, every cut pooled,
first the 840 whose snaps rose twenty points:

| why | the wary rise | at once | at .20, no hold | whole | other |
| --- | --- | --- | --- | --- | --- |
| promotion, 208 | +.191, 2.840 | +.901, 3.015 | +.658, 2.960 | -.704, 2.853 | |
| fill-in, 395 | +.446, 2.840 | | | -.299, 2.746 | his games before he rose -1.853, 3.118; whole with half the season's weight back on the anchor -.380, 2.820 |
| depth change, 237 | -1.064, 2.962 | -.231, 2.745 | -.502, 2.811 | | at .25 -.912, 2.899; at .20 held -.673, 2.884 |

and the 2060 with one game of the three twenty points up:

| why | the wary rise | at once | at .20, no hold | whole |
| --- | --- | --- | --- | --- |
| promotion, 409 | -.167, 2.598 | +.670, 2.732 | +.071, 2.659 | -.622, 2.605 |
| fill-in, 822 | +.269, 2.606 | | | -.089, 2.561 |
| depth change, 829 | -.672, 2.535 | +.119, 2.605 | -.512, 2.492 | |

The reading this set out to test, a promotion at once and a fill-in
read whole, loses. Read at once a promotion is held .90 a game above what
he did, where the wary rise has him .19 over, and at twenty points
without the hold he is .66 over. The wary rise is already the best read
of a promotion. A fill-in read whole is better than the wary rise, .30
under against .45 over, and dropping his fill-in games altogether, or
handing half the weight back to the anchor, is worse. A depth change is
where breaking sooner pays: at twenty points without the hold it goes
from 1.06 under to .50 under on the rises of twenty and is better on the
men who rose in one game too, where breaking at once is not.

The whole pool, MAE:

| after week | the wary rise | promotion at once, fill-in whole | a promotion at once | a fill-in whole | a depth change at .20 | fill-in whole, depth at .20 | shipped | shipped, fill-in whole, depth at .20 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 2.454 | 2.454 | 2.454 | 2.454 | 2.454 | 2.454 | 2.462 | 2.462 |
| 4 | 2.465 | 2.471 | 2.474 | 2.463 | 2.463 | 2.461 | 2.459 | 2.456 |
| 6 | 2.476 | 2.479 | 2.479 | 2.477 | 2.472 | 2.472 | 2.460 | 2.455 |
| 8 | 2.488 | 2.478 | 2.485 | 2.481 | 2.483 | 2.476 | 2.469 | 2.460 |
| 10 | 2.524 | 2.534 | 2.538 | 2.520 | 2.524 | 2.519 | 2.518 | 2.519 |

The last two columns are in sample. Nobody has four games at week 2, so
nothing reads differently there. Every reading against the wary rise,
the difference in MAE with its standard error from a paired bootstrap
that draws whole players, 2000 draws: 840 rows from 424 players on the
rises of twenty, 2060 from 641 rising in a game, 13572 from 1117 in the
whole pool. Out of sample:

| reading | rose .20 or more | rose in a game | whole pool | cuts it beats |
| --- | --- | --- | --- | --- |
| promotion at once, fill-in whole | -.001 ± .046 | +.009 ± .021 | +.0013 ± .0031 | 1 of 5 |
| promotion at .20, fill-in whole | -.014 ± .042 | -.006 ± .016 | -.0009 ± .0025 | 2 of 5 |
| promotion at once, fill-in whole, depth at once | -.062 ± .053 | +.037 ± .031 | +.0056 ± .0048 | 1 of 5 |
| promotion at once, fill-in whole, depth at .20 | -.043 ± .051 | -.009 ± .022 | -.0013 ± .0033 | 2 of 5 |
| promotion at once, fill-in on his games before | +.175 ± .086 | +.093 ± .037 | +.0141 ± .0057 | 0 of 5 |
| promotion at once, fill-in half to the anchor | +.034 ± .059 | +.041 ± .029 | +.0062 ± .0044 | 1 of 5 |
| a promotion at once alone | +.044 ± .025 | +.027 ± .015 | +.0041 ± .0023 | 1 of 5 |
| a fill-in whole alone | -.044 ± .037 | -.018 ± .015 | -.0027 ± .0023 | 3 of 5 |
| a depth change at .20 alone | -.043 ± .022 | -.017 ± .009 | -.0026 ± .0014 | 4 of 5 |
| fill-in whole, depth at .20 | -.087 ± .043 | -.035 ± .017 | -.0054 ± .0026 | 4 of 5 |
| fill-in whole, depth at once | -.105 ± .045 | +.010 ± .027 | +.0015 ± .0041 | 1 of 5 |
| fill-in whole, depth at .20, promotion whole | -.083 ± .053 | -.034 ± .022 | -.0052 ± .0034 | 3 of 5 |
| fill-in whole, depth at .25 | -.062 ± .039 | -.025 ± .015 | -.0038 ± .0024 | 4 of 5 |
| fill-in whole, depth at .20 held | -.066 ± .042 | -.027 ± .017 | -.0041 ± .0026 | 4 of 5 |

On the shipped constant, in sample, fill-in whole with a depth change at
twenty is -.051 ± .031 on the rises of twenty, -.021 ± .013 on the men
rising in a game, -.0032 ± .0019 on the whole pool, and beats it at
weeks 4, 6 and 8 and loses week 10 by a thousandth. It takes the rises
of twenty from .16 under to .28 under and their error from 2.783 to
2.731. The reading this set out to test is +.011 ± .033, +.018 ± .015
and +.0027 ± .0023 there, worse on all three.

Season by season, out of sample, fill-in whole with a depth change at
twenty against the wary rise, the whole pool then the rises of twenty:

| season | whole pool | rose .20 or more |
| --- | --- | --- |
| 2019 | -.015 | -.190 |
| 2020 | -.001 | -.012 |
| 2021 | -.014 | -.244 |
| 2022 | -.004 | -.065 |
| 2023 | -.008 | -.141 |
| 2024 | +.004 | +.068 |
| 2025 | .000 | +.002 |

Nothing ships. The reading this set out to test beats the wary rise at
one cut of five, week 8, and is no better on the rises. The best
reading, a fill-in read whole and a depth change broken at twenty
without the hold, beats
the wary rise at every cut that can differ out of sample and is two
standard errors better on the rises and on the pool. But it was put
together after the first eight readings showed which halves helped, it
is the best of fourteen, its neighbours at .25 or held are a standard
error and a half, on the shipped constant it is 1.6 to 1.7 standard
errors and loses week 10, and the last two seasons do not back it. The
best of fourteen coming in two standard errors up is what noise hands
over often enough.

The reasons are read and the reads are there, `riseBy` on the shape in
`inSeasonLevel.ts`, switched off: the shipped shape gives no reason a
read of its own, so the board reads every rise as before.
`updateBoardLevels` reads the rosters and each riser's reason at build
time only where the shape it is given has one. Run over every skill
player in the 2026 files through week 9 with the best reading, it reads
a reason for 107 risers and changes 11 numbers, so shipping it is one
line in `SHIPPED_SHAPE`.

## What to try next on this

Mark fill-in whole with a depth change at twenty alone on 2026 once it
is played out, the one season it was not picked on, against the wary
rise.

Tell a starter put on injured reserve for the season from one who will
be back in four games. Over half come back, which is why a promotion
read at once is held too high, and the injury named on his last report
might say which.

Split the shrinkage by why a player's games are short, which the update's
own section already asks for. None of this touched it.

# What a player's next three seasons are worth to a keeper league

The board prices a player for what is left of this season, and a keeper
or a dynasty league is buying the next few as well. Jeremiyah Love is
the case that started it: taken third overall by Arizona in 2026, his
snaps ran 64, 45, 49 and 19 per cent in weeks 3, 4, 5 and 8, and he was
on injured reserve by week 9. Priced off November he is a hurt backup,
and most of what he is worth is in 2027 and after.

`seasonsAheadEval.ts` stands at week 10 of a season, has three readers
say every skill player's points a game when he plays and his games out
of seventeen in each of his next three seasons, and marks each on the
season total those make, in half PPR. It runs in about fifteen seconds;
`--ablate` adds the term by term table, the penalty sweep and boosted
trees, and takes two minutes. `--taught` and `--stars` add the two
sections below on the stars three seasons out and on the games, about
twenty seconds between them. `--week` and `--scoring` move the cut and
the rules.

The readers:

- **carried** is this season's points a game and his share of his
  club's games, carried forward as they are, every season ahead.
- **aged** is the same times what players of his age and position kept
  of each a horizon on, a quadratic in age fitted per position to the
  ratio of sums at each age. Games are counted over everybody, so leaving
  the league is in the curve.
- **the model** is `src/model/seasonsAhead.ts`, a ridge per position and
  horizon for the rate and another for the games.

Every reader is taught only on seasons that had finished by that week:
a t+1 fit at 2023 is taught on cuts from 2021 and earlier, whose t+1 is
2022 or before. The players marked are the ones a keeper league is
choosing between, picked off the cut alone so nobody is marked on a set
chosen by what happened: with his club or on its reserve list, and
scoring five a game over two games or more this season, or over four
last season, or in his first three seasons from the first three rounds.
About 310 a season. A standard error resamples players, so a man who is
in all three seasons goes in or out as one.

Error is the mean absolute miss of the season total, in points:

| horizon | marked on | carried | aged | the model | model against aged | rmse, aged / model | ordering, aged / model | bias, aged / model |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| t+1 | 2022 to 2024, 928 | 59.4 ± 2.0 | 51.4 ± 1.8 | 49.9 ± 1.6 | -1.5 ± 0.8 | 71.5 / 66.8 | .621 / .667 | -9.3 / -1.5 |
| t+2 | 2022 and 2023, 633 | 68.9 ± 2.6 | 52.9 ± 2.4 | 51.4 ± 2.1 | -1.5 ± 0.9 | 73.4 / 69.3 | .550 / .617 | -11.4 / -2.5 |
| t+3 | 2021 and 2022, 655 | 77.2 ± 2.9 | 48.7 ± 2.5 | 47.9 ± 2.1 | -0.8 ± 1.0 | 72.9 / 68.1 | .526 / .604 | -10.2 / -1.0 |

Carrying the season forward is a long way behind both. It says every
player keeps his job, his health and his rate, and it overshoots by 21
points a season at t+1 and by 52 at t+3. The age curve is the honest
baseline, and on absolute error alone it is closer than it looks: it
runs nine to eleven points low at every horizon, and a reader that runs
low gains on absolute error whenever the outcome has a long right tail,
which a season total does. The model beats it on error at every horizon,
by 1.5 points at t+1 and t+2, near two standard errors, and by 0.8 at
t+3, under one. It beats it by a long way on the two things a dynasty
price needs, the order and the level: it ranks the t+3 season at .604
against .526, and its bias is one to two and a half points where the
curve's is nine to eleven.

By who, error with the bias beside it:

| who | horizon | players | carried | aged | the model | model against aged |
| --- | --- | --- | --- | --- | --- | --- |
| rookies | t+1 | 123 | 49.9 (-8.2) | 51.4 (-8.7) | 45.8 (+1.3) | -5.6 ± 2.0 |
| rookies | t+2 | 85 | 62.7 (-4.2) | 60.3 (-6.4) | 58.2 (-0.2) | -2.1 ± 2.3 |
| rookies | t+3 | 80 | 60.3 (+1.2) | 54.5 (-7.3) | 58.8 (-0.7) | +4.2 ± 3.7 |
| 23 and under | t+1 | 237 | 52.9 (-2.3) | 52.9 (-6.2) | 50.7 (+0.8) | -2.2 ± 1.6 |
| 24 to 26 | t+1 | 340 | 56.3 (+21.2) | 50.1 (-7.8) | 48.9 (-2.3) | -1.2 ± 1.4 |
| 27 to 29 | t+1 | 231 | 65.7 (+38.3) | 50.6 (-10.9) | 49.7 (-2.3) | -0.8 ± 1.7 |
| 30 and over | t+1 | 120 | 68.8 (+35.2) | 54.1 (-16.9) | 52.0 (-2.4) | -2.0 ± 2.2 |
| 23 and under | t+3 | 174 | 65.7 (+14.4) | 59.4 (-5.9) | 58.0 (-1.2) | -1.5 ± 2.5 |
| 30 and over | t+3 | 81 | 102.2 (+84.2) | 46.6 (-1.6) | 47.0 (+11.2) | +0.4 ± 2.8 |
| first round rookie backs and receivers | t+1 | 19 | 58.1 (-11.1) | 63.4 (-1.4) | 55.3 (+4.2) | -8.1 ± 4.8 |
| first round rookie backs and receivers | t+2 | 12 | 107.2 (-54.8) | 107.1 (-42.5) | 106.7 (-36.2) | -0.4 ± 6.2 |
| first round rookie backs and receivers | t+3 | 13 | 74.0 (-11.3) | 62.8 (-10.0) | 60.4 (-8.6) | -2.4 ± 8.5 |
| fourteen a game or more so far | t+1 | 146 | 102.1 (+69.0) | 77.9 (-6.0) | 76.6 (-1.8) | -1.3 ± 3.1 |
| fourteen a game or more so far | t+3 | 106 | 135.1 (+119.0) | 85.4 (-30.9) | 79.5 (-13.0) | -5.8 ± 3.9 |

The rookies next season are where the model earns its place, five and
a half points closer than the curve and unbiased where both baselines
are eight low. A rookie's November is a thin read of him and his draft
slot is most of what anyone knows. By t+3 the rookies are four points
worse than the curve, inside the noise of eighty players.

The first round rookie backs and receivers are few, and at t+2 every
reader misses them by more than a hundred points a season and is 36 to
55 short on average. That is the 2022 and 2023 classes, Bijan Robinson, Jahmyr Gibbs,
Jaxon Smith-Njigba, Garrett Wilson and Chris Olave among them, two years
on. Twelve players is not enough to fit a correction on, and nothing
tried here closed it.

## Which terms earned their place

The terms were chosen on development seasons, 2016 to 2021 for t+1,
2020 for t+2 and 2019 for t+3, each season marked by a fit taught on
the others. None of those outcomes is one the held out seasons are
marked on. Error against the shipped fit, a plus being worse:

| change | t+1 | t+2 | t+3 | rookies, t+1 |
| --- | --- | --- | --- | --- |
| without this season and last together | +0.7 ± 0.2 | +0.9 ± 0.3 | +0.7 ± 0.3 | +1.6 |
| without the square of it | +0.2 ± 0.1 | +0.6 ± 0.2 | +0.5 ± 0.2 | +0.2 |
| without last season on its own | +0.2 ± 0.2 | -0.1 ± 0.1 | -0.0 ± 0.2 | -0.0 |
| without age | +0.2 ± 0.1 | +0.1 ± 0.2 | +0.5 ± 0.2 | +0.0 |
| without seasons in the league | +0.6 ± 0.1 | +0.2 ± 0.1 | +0.4 ± 0.2 | +0.8 |
| without draft capital | +0.1 ± 0.3 | -0.0 ± 0.3 | +0.3 ± 0.3 | +2.0 |
| without snap share and work share | -0.0 ± 0.1 | +0.2 ± 0.1 | +0.1 ± 0.1 | -0.0 |
| with the trends in his snaps and share | -0.0 ± 0.1 | +0.2 ± 0.1 | +0.0 ± 0.2 | -0.1 |
| with where he stands on the roster | +0.2 ± 0.1 | +0.3 ± 0.1 | +0.4 ± 0.1 | +0.1 |
| with the room he plays in | -0.0 ± 0.1 | -0.1 ± 0.1 | +0.1 ± 0.1 | -0.1 |
| with the season before last | +0.1 ± 0.1 | +0.3 ± 0.2 | +0.3 ± 0.2 | -0.1 |
| with draft capital in every season | +0.2 ± 0.1 | +0.1 ± 0.1 | -0.2 ± 0.2 | +0.3 |
| a penalty of 3 rather than 10 | -0.0 ± 0.0 | -0.1 ± 0.1 | -0.1 ± 0.1 | +0.1 |
| a penalty of 30 | +0.1 ± 0.1 | +0.3 ± 0.1 | +0.3 ± 0.1 | +0.1 |
| a penalty of 100 | +0.5 ± 0.1 | +0.9 ± 0.3 | +1.1 ± 0.3 | +0.7 |

What ships: his points a game and games so far and his share of his
club's games; last season's rate and games; this season and last pooled,
last season at half weight, and the square of that; age and its square
about 26; seasons in the league and a rookie flag; draft capital, the
log of the pick, in his first three seasons only, and an undrafted flag;
and his snap share and share of the work at his position. A back's work
is his carries and targets over his club's backs', a receiver's or a
tight end's his targets over his club's, a quarterback's his throws.

Draft capital is worth little to the pool and two points a season to
the rookies, which is what it is for. Read in every season it is worse at
t+1 and t+2 and level at t+3: a veteran's draft slot says nothing his
own seasons do not.

The square of the pooled rate was found by looking at the held out
calibration, which is a peek, and kept because it wins on the
development seasons as well. Without it a player scoring fourteen a
game or more was held 23 points a season short three years on, since a
straight line through a rate cannot say that a good player stays in the
league and on the field. With it that is 13, which is still short; how
much of that is real, and what was tried for it, is in the section on
the stars three seasons out.

Snap share and work share were worth half a point at t+2 before the
square went in and are worth a fifth of one after it. They stay.

What lost:

- **The trend in his snaps and his share**, the last three games against
  the ones before. Level at t+1 and t+3 and worse at t+2. A role that is
  shrinking already shows in the average.
- **Where the roster file has him**, reserve, practice squad or off it.
  Worse at every horizon. The games he has already missed say it first,
  and a reserve list does not say which injury put him there.
- **The room he plays in**, the busiest teammate's share and the
  earliest pick among his young teammates. Level everywhere. A room is
  remade every spring and the November one says little about the next.
- **The season before last**. Slightly worse everywhere. Last season and
  this one already carry it.
- **Boosted trees** on the shipped terms, with the season model's
  settings. Level with the ridge on error at t+1 and t+2, worse at t+3,
  and seven to eleven points low at every horizon. The average of the
  two is the closest reader on error, 49.2, 50.7 and 47.8 against the
  ridge's 49.9, 51.4 and 47.9, but it is four and a half to seven points
  low and its rmse is worse than the ridge's at t+2 and t+3. A dynasty price is a sum of expected seasons, so the reader
  that is right on average ships, and the ridge alone is that.

## The stars three seasons out

A player scoring fourteen a game or more at the cut is held 1.8 season
points short a season on, 0.6 two on and 13.0 three on. The held out
t+3 fits are taught on two and three seasons and the build's on seven,
so the first question is whether that is the bench. `--taught` marks
every cut again with fits taught on every other season that has an
outcome that far on, the later ones included. Nobody could have had
that score on the day, so it is a diagnostic and not a held out number;
it says only whether the shortfall shrinks once a fit has more seasons
to learn from. The stars three seasons on, with the games said against
played and the rate said against had over the games they played:

| the stars at t+3 | players | bias | se | games | rate |
| --- | --- | --- | --- | --- | --- |
| held out cuts, taught on the seasons before them | 106 | -13.0 | 10.7 | 9.7 / 10.8 | 13.8 / 13.9 |
| held out cuts, taught on every other season | 106 | -11.3 | 9.8 | 9.9 / 10.8 | 13.8 / 13.9 |
| every cut, taught on every other season | 359 | -5.5 | 6.8 | 10.4 / 10.8 | 13.8 / 13.9 |
| the held out backs, taught on the seasons before them | 30 | -46.0 | 16.9 | 8.9 / 10.5 | 9.4 / 12.4 |
| the held out backs, taught on every other season | 30 | -31.6 | 16.6 | 8.9 / 10.5 | 10.9 / 12.4 |
| the held out receivers, taught on the seasons before them | 23 | +28.3 | 13.2 | 11.7 / 12.4 | 13.7 / 10.7 |

Six seasons taught rather than two or three moves the held out stars
from 13.0 short to 11.3, so the short teaching is under two points of
it. Most of the rest is those two cuts. Cut by cut, every other season
taught, the stars three seasons on run from 30.6 short in 2017 to 14.7
over in 2016, and over all seven cuts they are 5.5 short with a standard
error of 6.8. On the development cuts, each left out in turn, they are
4.9 short. The held out 13.0 has a standard error of 10.7. The same
diagnostic has them 5.9 over a season on and 1.1 over two on.

Two things in it hold up. The miss is the games, not the rate: over
every cut the rate is right to a tenth of a point at every horizon, and
the stars play four tenths of a game more three seasons on than the fit
says, a game more on the held out cuts. And on the held out cuts it is
the backs. Thirty of them are 46 short and 23 receivers 28 over;
Christian McCaffrey, Derrick Henry, Saquon Barkley and Josh Jacobs had
seasons in 2024 and 2025 that no earlier back of their age had, and with
every other season taught those thirty are still 31.6 short. The stars
who were stars last season too are 3.9 short on the held out cuts, and
the ones who were not are 23.5 short.

Each way of lifting them was chosen on the development seasons, the
same ones the terms were, and checked on the held out ones, all in
`--stars`. Error against the shipped fit, a plus being worse, then the
stars' bias at t+1, t+2 and t+3. On the development seasons:

| change | t+1 | t+2 | t+3 | stars |
| --- | --- | --- | --- | --- |
| the shipped fit | | | | +7.7 / +1.0 / -4.9 |
| with his best season of the three | +0.1 ± 0.1 | +0.1 ± 0.1 | +0.2 ± 0.1 | +8.1 / +1.4 / -4.7 |
| with three seasons pooled and its square | -0.2 ± 0.1 | -0.2 ± 0.1 | -0.0 ± 0.1 | +7.6 / +1.0 / -4.9 |
| three seasons pooled in place of two | -0.2 ± 0.1 | -0.1 ± 0.1 | -0.0 ± 0.1 | +8.0 / +0.7 / -5.5 |
| with how many of the three were at his position's star line | -0.1 ± 0.1 | +0.0 ± 0.1 | -0.1 ± 0.2 | +9.1 / +3.6 / -1.2 |
| with the pooled rate times his age | -0.0 ± 0.1 | -0.1 ± 0.1 | -0.3 ± 0.2 | +8.0 / +0.9 / -5.1 |
| a tenth of the penalty on the rate terms | -0.0 ± 0.0 | -0.1 ± 0.1 | +0.0 ± 0.1 | +8.1 / +2.1 / -3.1 |
| the four positions in one fit | +0.6 ± 0.3 | +1.0 ± 0.5 | +1.2 ± 0.6 | +5.4 / -1.0 / -4.6 |
| a straight line through the season totals | +0.9 ± 0.1 | +0.8 ± 0.1 | +0.9 ± 0.1 | +0.4 / -2.8 / -7.7 |

On the held out seasons:

| change | t+1 | t+2 | t+3 | stars |
| --- | --- | --- | --- | --- |
| the shipped fit | | | | -1.8 / -0.6 / -13.0 |
| with his best season of the three | +0.1 ± 0.1 | +0.0 ± 0.1 | +0.4 ± 0.2 | -1.9 / -1.5 / -14.1 |
| with three seasons pooled and its square | -0.1 ± 0.1 | -0.2 ± 0.1 | -0.2 ± 0.2 | -1.6 / -0.7 / -13.0 |
| three seasons pooled in place of two | -0.2 ± 0.2 | -0.2 ± 0.2 | -0.2 ± 0.2 | -1.4 / -1.6 / -14.7 |
| with how many of the three were at his position's star line | +0.0 ± 0.1 | -0.2 ± 0.2 | -0.3 ± 0.4 | +0.8 / +4.1 / -6.4 |
| with the pooled rate times his age | +0.1 ± 0.1 | +0.1 ± 0.2 | +0.6 ± 0.4 | -2.7 / -3.4 / -17.4 |
| a tenth of the penalty on the rate terms | +0.0 ± 0.1 | -0.0 ± 0.1 | +0.1 ± 0.3 | -1.4 / +0.5 / -10.2 |
| the four positions in one fit | +1.2 ± 0.4 | +1.5 ± 0.7 | +1.4 ± 0.9 | -1.4 / +0.5 / -3.6 |
| a straight line through the season totals | +0.8 ± 0.2 | +0.7 ± 0.1 | +1.7 ± 0.3 | -7.5 / -3.1 / -22.4 |

The three seasons are this one, last and the one before, his best of
them counting this season over four games or more and the others over
six. The star line is eighteen a game for a quarterback, fourteen for a
back or a receiver and eleven for a tight end. The pooled three are at
weights of one, a half and a quarter.

- **How many of his last three seasons were at the star line** is the
  only one that moves the stars, and it moves them in the wrong place.
  On the held out seasons it takes them from 13.0 short to 6.4 at t+3
  with the error level, but the stars who were stars last season too go
  from 3.9 short to 7.2 over while the ones who were not, where the
  shortfall is, go from 23.5 short to 22.2. On the development seasons
  it puts the stars a season and two on 9.1 and 3.6 over, against 7.7
  and 1.0. It lifts the stars' level rather than finding the ones who
  will last.
- **Three seasons pooled**, beside the two or in place of them, is a
  tenth or two of a point closer at t+1 and t+2 on both sets of seasons,
  inside two standard errors, and leaves the stars where they were. The
  season before last lost as terms of its own; pooled into the rate it
  is level to a fifth better, which is not what was being fixed.
- **His best season** and **the rate times his age** are worse at t+3,
  the second by six tenths and with the stars 17.4 short.
- **A tenth of the penalty on the rate terms** is level, and the stars
  at t+3 are 10.2 short on the held out seasons rather than 13.0 and
  3.1 on the development ones rather than 4.9. The penalty is not much
  of what holds them.
- **One fit for the four positions**, an offset for each, is a point a
  season worse. A fit per position is what ships.
- **A straight line through the season totals**, fitted on what the
  model said of each training season with that season left out of its
  teaching, is near a point worse or more at every horizon and holds
  the stars shorter.

So nothing ships for the stars. Two held out cuts' worth of backs who
lasted is most of the 13, inside the noise of a hundred players, and
what is left over every cut, four tenths of a game three seasons on, is
the games fit's to say rather than a new term's.

## The games in the later seasons

Puka Nacua at week 10 of 2026 has played seven of nine games at 19.8 a
game, this season and last pooled at 19.6, the highest of any receiver
in the data. The games fit says 14.9, 17.3 and 17.4 games in his next
three seasons, and the board writes 14.9, 17 and 17. `--stars` takes it
apart, each term against an average receiver:

| horizon | games said, before the cap | the share of his club's games adds | the square of the pooled rate adds | as a hurdle |
| --- | --- | --- | --- | --- |
| t+1 | 14.9 | +2.5 | -2.1 | 14.5 |
| t+2 | 17.3 | +0.7 | +7.1 | 15.3 |
| t+3 | 17.4 | -0.0 | +11.5 | 15.4 |

A season on, the games fit leans on the share of his club's games he
has played and bends down at the top of the rate. Two and three seasons
on it bends up, because the low rates have left the league by then and
a parabola through that bottom end climbs fast, and at his rate it
climbs past seventeen. Nobody like him rises. What players went on to
play, every cut whose three seasons have finished:

| who at the cut | players | t+1 | t+2 | t+3 |
| --- | --- | --- | --- | --- |
| fourteen a game or more, had missed a fifth of his club's games or more | 56 | 11.7 | 11.1 | 10.2 |
| fourteen a game or more, had missed none | 253 | 13.3 | 12.5 | 11.4 |
| seventeen a game or more | 169 | 13.7 | 12.9 | 11.6 |

So the shape is wrong, and it is the square's: his later seasons should
come down from his next one, not climb to the cap.

The heaviest users, every game his club played but one on three snaps
in four or more, are right on average on the development seasons, 11.1
games said against 11.2 played at t+2 and 9.3 against 9.6 at t+3, and
short on the held out ones, 11.0 against 11.9 and 9.5 against 10.8,
which is the later seasons playing more games than the earlier ones the
fits were taught on. The top is high everywhere: the men said to play
fifteen or more at t+2 played 13.8 on the development seasons and 14.4
on the held out ones, against 16.2 and 16.3 said. The cap does real
work. On the development seasons it stops 19, 16 and 11 men at the
three horizons, said 18.0, 18.5 and 19.0 before it and playing 14.1,
14.0 and 12.1, and taking it away costs two tenths of a point a season
at every horizon.

What was tried for the games, error against the shipped fit at t+1, t+2
and t+3, then on the held out seasons the bias, the stars', the
rookies' and the ordering. The shipped fit there is -1.5 / -2.5 / -1.0,
-1.8 / -0.6 / -13.0, +1.3 / -0.2 / -0.7 and .667 / .617 / .604:

| change | development | held out | bias | stars | rookies | ordering |
| --- | --- | --- | --- | --- | --- | --- |
| stopped at sixteen | -0.2 ± 0.1, -0.1 ± 0.0, -0.1 ± 0.0 | -0.2 ± 0.0, -0.1 ± 0.1, -0.0 ± 0.0 | -1.7 / -2.8 / -1.1 | -2.8 / -2.3 / -13.5 | +0.7 / -0.7 / -0.9 | .667 / .617 / .604 |
| stopped at fifteen | -0.3 ± 0.1, -0.2 ± 0.1, -0.2 ± 0.1 | -0.4 ± 0.1, -0.1 ± 0.2, -0.1 ± 0.1 | -2.3 / -3.2 / -1.3 | -5.6 / -4.9 / -14.3 | -0.5 / -1.5 / -1.2 | .667 / .618 / .604 |
| a logistic out of seventeen | -0.4 ± 0.2, -0.7 ± 0.2, -1.1 ± 0.3 | -0.1 ± 0.2, -0.6 ± 0.3, -0.5 ± 0.5 | -0.8 / -1.8 / +0.4 | -3.3 / -2.2 / -12.3 | +5.0 / +4.3 / +8.9 | .661 / .615 / .592 |
| the chance he plays times his games if he does | -0.4 ± 0.2, -0.4 ± 0.2, -0.8 ± 0.3 | -0.4 ± 0.2, -0.8 ± 0.3, -0.4 ± 0.4 | -1.2 / -2.1 / +0.1 | -2.8 / -3.7 / -18.3 | +1.0 / +0.7 / +6.4 | .666 / .623 / .605 |

- **A lower cap** gains on error only by running low. Each step down
  takes a tenth or two off the error and puts the bias lower, the way a
  reader that runs low always gains on absolute error when the outcome
  has a long right tail.
- **A logistic out of seventeen**, the games as seventeen tries each
  played with a chance logistic in the terms, is the closest on the
  development seasons and nearer nought in bias everywhere. On the held
  out seasons it orders worse at t+1 and t+3, by .006 and .012, and puts
  the rookies five to nine points over where the shipped fit has them
  level.
- **The chance he plays at all, times his games if he does**, a
  logistic for the first and a logistic out of sixteen past the first
  game for the second, is the best games reading measured here. It is
  closer at every horizon on both sets of seasons, orders level or
  better, is nearer nought in bias, and nobody reaches the cap: Puka
  Nacua is 14.5, 15.3 and 15.4, still rising a little but not to
  seventeen, and Bijan Robinson 14.0, 13.7 and 12.2 against 14.7, 13.1
  and 10.7. It does not ship because on the held out seasons it holds
  the stars at t+3 18.3 short against 13.0, the number the section above
  set out to shrink. That is the short teaching: in `--taught`, taught
  on every other season, it has them 5.4 short against the shipped fit's
  5.5. A logistic for the chance a star leaves the league needs more
  than two or three seasons of stars leaving to learn it.

So the shape is not right and nothing ships for it either. The cap at
seventeen stays, since it is doing real work, and the hurdle waits for a
t+3 bench that can teach it on more seasons.

## Jeremiyah Love

At week 10 of 2026: six games of nine at 8.0 a game, a snap share of .43
falling by .11, 57% of Arizona's backs' work in the games he played, on
reserve, age 21.3. The board has him at 11.1 a game for the rest of the
season. The model, taught on every earlier season cut at week 10:

| what changes | 2027 | 2028 | 2029 |
| --- | --- | --- | --- |
| him | 13.7 a game in 13.1 | 13.8 in 13.2 | 12.1 in 13.2 |
| taken 40th | 11.1 in 11.5 | 10.8 in 10.9 | 9.9 in 9.6 |
| undrafted | 8.9 in 9.9 | 8.5 in 9.0 | 8.5 in 6.7 |
| 23 rather than 21 | 12.8 in 12.5 | 12.8 in 12.0 | 11.4 in 11.8 |
| every game his club played, at the same rate | 14.0 in 15.2 | 14.0 in 14.9 | 12.1 in 14.6 |

As the board writes it that is `of` 1.24, 1.24 and 1.09 on his 11.1,
and 13.1, 13.2 and 13.2 games. The third pick is worth two and a half
points a game a season against the fortieth and five against nobody's,
and the games he has missed cost him one and a half to two games a
season. Neither his
falling snaps nor the reserve list moves him, because both terms lost.

No back in the data looks like him at that week. Every rookie back taken
in the top twelve since 2016, at week 10, and what came next:

| who | season | pick | so far | games | said t+1 | was t+1 | said t+2 | was t+2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ezekiel Elliott | 2016 | 4 | 19.1 | 8 of 8 | | 19.0 in 10.6 | | 19.4 in 15.9 |
| Christian McCaffrey | 2017 | 8 | 11.3 | 9 of 9 | | 20.8 in 17.0 | | 25.8 in 17.0 |
| Leonard Fournette | 2017 | 4 | 20.4 | 6 of 8 | | 13.7 in 8.5 | | 14.8 in 15.9 |
| Saquon Barkley | 2018 | 2 | 21.8 | 8 of 8 | 22.7 in 17.0 | 16.8 in 13.8 | | 6.2 in 2.1 |
| Bijan Robinson | 2023 | 8 | 11.0 | 9 of 9 | 13.5 in 15.7 | 18.3 in 17.0 | 13.4 in 14.6 | 19.5 in 17.0 |
| Jahmyr Gibbs | 2023 | 12 | 13.7 | 6 of 8 | 14.7 in 14.1 | 19.8 in 17.0 | 14.0 in 14.4 | 19.3 in 17.0 |
| Ashton Jeanty | 2025 | 6 | 13.3 | 8 of 8 | 16.1 in 16.9 | | 14.3 in 16.4 | |
| Jeremiyah Love | 2026 | 3 | 8.0 | 6 of 9 | 13.7 in 13.1 | | 13.8 in 13.2 | |

The early ones have no fit, since nothing before them had finished.
Bijan Robinson and Jahmyr Gibbs were held five points a game short of
what they did next and Saquon Barkley six over. Three backs is not a
correction, and neither is the first round table, which is four over at
t+1 and well short at t+2.

## What the numbers rest on

Games are weeks with a stat row, the way `seasonSummary.ts` counts
them. The board's in-season update also counts a week a man dressed and
never touched the ball, which the roster file only marks reliably from
about 2021, so a backup's rate here runs a little above the board's. Seasons
before 2021 are put on seventeen games.

The held out t+3 fits are taught on two and three seasons, 2016 to
2018, and the build's on seven, so if anything the bench understates the
build at the long horizon rather than flattering it. For the shipped fit
`--taught` says by how little: taught on every other season, the stars
on the held out cuts are 11.3 short rather than 13.0. A fit with more to
learn, like the hurdle for the games, can lean on it much harder.

A man older than anybody in the data is read off the quadratic in age,
so Aaron Rodgers at 42 comes out at sixteen a game in 2029, over three
games. The games are what keep that from mattering.

## What to try next

The games as the chance he plays times his games if he does. It is the
model of the chance he is still in the league that the square of his
rate stands in for by accident, it is closer at every horizon, and it
keeps Puka Nacua's later seasons off the cap, but taught on two and
three seasons it holds the stars at t+3 five points shorter. The 2023
cut's t+3 finishes with 2026, and a third held out cut taught on four
seasons will say whether that holds.

The first round rookies two years on, once there are enough classes to
fit anything on.

Fit every horizon at once, with how far ahead as a term, so the t+3 fit
can borrow the seasons only t+1 has. That is the other way to give the
hurdle more to learn from.

## How much of the rest a player plays, once the season is under way

`availabilityNowEval.ts`. The waiver page drew every player's remaining
weeks off the board's games, which come from the summer: his history and
his age. They never moved. Brock Purdy's history put him at 9.7 games of
17, so in week 11 of 2026, having played every game, he was still drawn to
miss 43% of what was left. That made his owner's other quarterback the
starter in nearly half the weeks, and made dropping Purdy look cheap.

Over 2017 to 2025, starters who had played every game so far:

```
history     cut   n      says    played
0%-60%      6     82     43%     79%
0%-60%      10    62     44%     86%
60%-75%     10    72     69%     85%
75%-90%     10    190    83%     85%
90%-100%    10    345    97%     88%
```

Once a season is under way the history says little: a man on the field
plays about 85% of the rest whatever it said. Over every starter who
played his side's last game, healthy all year or not, the line fitted on
2017 to 2021 is 0.465 + 0.149 x history + 0.255 x the share of his side's
games he has played this season. On 2022 to 2025 it lands within a point
of what happened in each band it predicts (70% against 69%, 82% against
82%, 86% against 87%), and its error a player is 0.175 against 0.189
for the history alone.

`gamesNow` in `app/lib/availability.ts` ships it for the waiver page's
weeks left. A player who missed his side's last game keeps the board's
number, since the line was fitted on players who had not, and so does one
with fewer than two games behind him. Purdy goes from 57% of the
remaining weeks to 81%.

## A quarterback's own update weights

The in-season update shares one set of weights across every position.
Brock Purdy scored 22.6 a game into November of 2026 and the board read
him at 18.1, which raised the question of whether a passer's points are
trusted too little. `inSeasonLevelEval.ts` now fits the weights on
quarterbacks alone and marks both sets on the same quarterbacks, each
season's weights fitted on the seasons before it:

```
quarterbacks, MAE, bias (said less got), correlation, 2019-2025
              pooled                quarterbacks alone
after week 2  3.620  0.51  0.757    3.656  0.45  0.753
after week 4  3.783  0.34  0.748    3.773  0.27  0.744
after week 6  3.857  0.28  0.729    3.794  0.27  0.731
after week 8  3.927  0.30  0.730    3.839  0.37  0.745
after week 10 3.981  0.31  0.723    3.833  0.38  0.749
```

Better from week 6 on and in order from week 8 on, a little worse after
week 2. The weights fitted on quarterbacks alone put more on points, 0.7
at half by five games against 0.6, and read recent games harder, with a
decay of 0.8. The build ships them as `SHIPPED_PASSER_SHAPE`, with the
shipped shape's break rules, since a passer takes nearly every snap.

It does not answer the question the way it was asked. Both sets say more
than quarterbacks went on to score, by about 0.3 a game, so as a group a
passer running hot does come back. And for Purdy himself the new weights
read his recent games, which through week 7 were his three quietest, and
say 17.6 against the pooled 17.9. The prior that was too sticky was his
availability, which the section above fixes.

## The end of a game that is already decided

A manager watching Dallas fall twenty-six behind saw his odds jump from
8% to 16% every time Dallas got the ball back, with CeeDee Lamb on his
side. Dallas was not going to score twice in four minutes, and the live
engine thought it might. `blowoutProbe.ts` asks why, by stopping every
2026 game at a snap with thirty, fifteen, five and two minutes left,
handing the engine the state the scoreboard would have given it, and
setting its mean for every skill player against what he actually scored
from there, by the margin at the snap.

Three things were wrong, in order of size.

**A drive never ran out of time.** The engine played a drive until it
scored, punted or turned the ball over, and only the caller noticed the
clock had gone. A side down three scores with twenty seconds left at its
own twenty-five reached the end zone in 22% of draws. A side in front by
three scores with three minutes left kept running into the clock and
then kicked a field goal, 1.6 points a draw where kneeling gives none.
The Node walk's stand-in for the end of a half, one drive in fourteen cut
to a random number of snaps whatever the clock said, had been copied
across. A drive now stops when the half or the game does, with a kick
first if one is in range and worth taking, and the random cut is gone,
since it was counting the same drives twice.

**The pace in the last five minutes was one number.** The fitted play
clock knows three paces: normal, nine or more behind, and the last two
minutes, when everybody hurries. While drives could run past nought that
did not matter, because the drives that should have stopped made up for
the snaps that were missing. With an honest clock it is the whole story.
The table build now measures the gap from one snap to the next in every
score and clock band from `touches.csv`, the same plays the world learns
from, pulled toward the fitted gap until a band has forty plays of its
own. A side in front by one score sees its runs come every 14 to 22
seconds late, because the defence spends its timeouts; up three scores
it lets 30 to 40 go.

**The tables had seven score bands and four clock bands where the
model has nine and five.** The two that went missing were two scores
or more either way and the last two minutes, so a side twenty-six down
was played as one fourteen down, throwing 95% of the time where the model
says 72%. `app/lib/simTables.ts` now cuts both where
`src/model/playFactors.ts` does, and a test holds the two together.

Before and after, 768 snaps over 192 games, 400 draws each, points still
to come:

```
                          engine before  engine after  actual
team, within 8, behind        5.85           5.80        6.76
team, within 8, ahead         5.76           5.51        6.16
team, 9 to 15, behind         6.01           5.81        6.60
team, 9 to 15, ahead          6.44           5.94        5.45
team, 16+, behind             4.25           3.56        3.97
team, 16+, ahead              4.83           3.86        3.12
top receiver, 16+, behind     3.17           2.85        2.81
  and his chance of 6+        19.4%          17.0%       18.3%
top receiver, 16+, ahead      1.74           1.60        1.05
running backs, 16+, ahead     1.76           1.59        1.05
```

By the clock at the snap, both sides together:

```
            before   after   actual
30 min      11.08    10.94   11.69
15 min       6.63     6.22    6.77
 5 min       3.17     2.75    2.96
 2 min       1.80     1.29    1.52
```

The old engine was a little short with half the game left and
increasingly long as the game ran out, which is the shape of a late spike.
The new one is short by a similar fraction everywhere, the engine's own
low scoring that the remainder section above already found at half time,
which the late runaway drives had been hiding. That is a level to
calibrate, not a shape to fix.

Who wins does not move. The engine's chance for the home side scores a
Brier of .1295 before and after, against .1174 for nflfastR's
`vegas_home_wp`, which knows the closing spread. A decided game stays
decided; what changes is how many fantasy points get played out of it.

Still wrong after this, and worth a look: the side in front is long
everywhere (its starters rest more than the pulls say, or its backups
take more of the work), and quarterbacks are long by a point and a half
in close second halves, which no band explains.

## A week's five figures against the weeks played

The player card now draws his week as a shape, and the first try drew it
straight through the five figures a slate ships: floor, lower quartile,
line, upper quartile, ceiling, read as the tenth, quarter, half, three
quarters and ninetieth of his week. That is how the matchup odds read
them too. The shape came out jagged, with a bump just above the line, so
`weekBandsEval.ts` asks how each figure does against the weeks that were
played, over 2026's first thirteen slates, for players who took the field
with a line of three or more (kickers and defences left out):

```
2026, weeks 1-13: 2901 player-weeks
  under the floor (10%)                          10.5%
  under the lower quartile (25%)                 25.3%
  under the line (50% if it were the middle)     59.0%
  over the upper quartile (25%)                  26.5%
  over the ceiling (10%)                         10.4%
```

The four percentiles hold. The line does not: it is his average week, and
a week's points have a long top end, so most weeks land under it. Read as
the middle week it squeezes the stretch from the line to the upper
quartile, which is the bump. The card now draws a smooth curve through
the four percentiles alone, fitted on the normal scale and monotone
between them, and marks the line on top. The odds still read all five;
whether they should read a lower middle is a separate question, since it
moves every player's draws, and it has not been benched.

The card also adds up a player's weeks to come, which needs to know
whether a miss carries into the next week. It does not:

```
a miss carried on: correlation of his quantile so many weeks apart
  1 apart   2135 pairs  -0.005
  2 apart   1823 pairs  -0.011
  3 apart   1588 pairs  -0.043
  4 apart   1383 pairs  -0.015

weeks added up on their own: real totals outside the drawn range
  3 weeks   1583 runs  outside 80% 22.2%  outside 50% 49.9%  under the middle 52.6%
  4 weeks   1164 runs  outside 80% 19.9%  outside 50% 49.6%  under the middle 53.3%
  5 weeks    833 runs  outside 80% 20.0%  outside 50% 51.0%  under the middle 53.9%
```

Each slate is made the week it covers, so a level that drifts is caught
up with every week, and what is left from one week to the next is noise.
Weeks drawn on their own and added up give a range for the total that
holds at four and five weeks and is a little narrow at three.

## Where the odds should put a player's middle week

The last section found the line is a player's average week and not his
middle one, and the matchup odds read it as the middle. `weekMiddleEval.ts`
tries two lower middles against it: the middle of a smooth curve through
the four percentiles (the one the player card draws), and the middle of
the residual model those percentiles come off, rebuilt the way the build
fits it. It scores each on 2026's first thirteen slates three ways: every
player-week, made-up lineups of seven drawn from each week's players, and
the real games of the user's league with every starter priced under its
scoring, which pays nothing for a catch.

```
players: 2901 player-weeks, 2026 weeks 1-13
way     under middle   draws' mean - scored   CRPS
line        59.0%              0.23         3.360
curve       51.3%             -0.06         3.330
model       50.1%             -0.09         3.330

lineups: 3900 made-up lineups of seven
way     under middle   outside 80%   CRPS
line        53.8%         20.3%    10.276
curve       49.4%         19.8%    10.243
model       48.8%         19.8%    10.249

league Mildred League XIV: 78 games, 156 sides, 22 of 1404 starters with no line
every starter, against the real result
way     side under middle   side CRPS   game Brier   game log loss
line            41.7%      12.328       0.2214         0.6284
curve           38.5%      12.575       0.2212         0.6279
model           38.5%      12.598       0.2215         0.6285
quarterbacks, backs, receivers and tight ends with a line, against what they scored
way     side under middle   side CRPS   game Brier   game log loss
line            50.6%      10.788       0.2340         0.6574
curve           46.8%      10.841       0.2338         0.6567
model           46.2%      10.859       0.2343         0.6580
```

A player's own week is better with the lower middle on every count: it
lands under it half the time, his draws stop running a quarter of a point
high, and the CRPS drops by about 1%. Added up into a lineup most of that
washes out, since a total of seven is close to symmetric whatever each
part is, and the gain is 0.3%. Who wins a game does not move at all: both
sides come down together, and Brier and log loss agree to the third
decimal. In the league's own games the side totals go the other way, the
lower middle a little worse, but 156 sides is a small sample and its
starters were picked by managers who know things the line does not; the
first league table is also in the build's scoring for kickers and
defences, which this league does not use, and that is why its sides beat
their middle 58% of the time under every way.

The curve and the model agree, which says the curve is a fair stand-in
where the model's buckets are not to hand (the rebuilt model sits 0.68 of
a point from the floors the slates shipped, close but not exact, since the
data behind it has been revised since). Not shipped to the odds: it would
not change who is favoured, and the one figure it would move, a side's
projected total, gets better on the season's players and worse, within the
noise, on the league's own games. The card's shape uses the curve, where
a single player's week is the whole point.

# Why the quarterbacks' line ran low in 2026

Over the first thirteen weeks of 2026 the slate's quarterbacks scored
more than their lines said, by a point and a third a week, where the
backs, receivers and tight ends ran two to seven tenths high. The 2026
section above saw the start of it and left `SLEEPER_QB_BIAS` alone until
the season was further on. `qbLineBiasEval.ts` asks where it comes from
and whether a refit holds up on the seasons it was not picked on.

## The slates that went out

Every quarterback a 2026 slate gave a line of three or more, who was not
ruled out and played, 379 weeks, scored against the board's box scores at
half a point a catch. Each side's rows come from the version of its
week's file committed last before its game kicked off, out of the
repository's history, since a week's file goes on being refreshed after
its games. Read off the files as they stand now the numbers are within a
tenth of these. Bias is the line less what he scored:

```
                    n     ours   sleeper  sleeper less 3  shipped blend   blend mae
all               379    -0.66    +0.96       -2.04           -1.33          6.17
ours under 15     167    -1.58    +1.04       -1.96           -1.76          5.75
15 to 18          132    +0.34    +1.31       -1.69           -0.65          6.70
18 to 21           66    -0.15    +0.69       -2.31           -1.20          5.84
21 and over        14    -1.48    -1.90       -4.90           -3.18          7.79
runners            33    +0.24    +1.20       -1.80           -0.77          7.00
passers           346    -0.75    +0.94       -2.06           -1.38          6.09
```

The blend is lower than both of the things it averages. Ours reads 0.66
low and Sleeper 0.96 high, but the blend reads Sleeper with three taken
off, which is 2.04 low, so the even blend lands 1.33 low, with a standard
error of 0.39. It is not one kind of quarterback: a runner, five carries
a game or more over his season, and a passer are both under, and no size
of line is clear of it. Nor is it a bad week or two: the debiased Sleeper
is under in all thirteen weeks and the blend in eleven. It shows in the
band, which is drawn around the blend: 12.4% of these weeks went over the
ceiling and 7.9% under the floor, where 10% each is right.

## What moved

Sleeper did. The refresh writes every week of the season into
`sleeperWeekly.csv`, and a week stops changing once it is played, so the
file's history says what Sleeper's number was at every fetch. Between the
fetch committed on 7 September and the one committed on the evening of
the opener, every quarterback in every week of 2026 came down, and
nothing else did:

```
every 2026 week, the fetch of 10 September (UTC) against that of 7 September
position    player weeks      was    moved
QB                   551    19.60    -2.36
RB                  2049     5.94    +0.18
WR                  3214     5.78    -0.06
TE                  1891     4.01    -0.06
```

It was not a flat amount, which a change to what a stat pays would have
been: in week 1 the 32 quarterbacks moved from -5.76 to +0.52, with their
carries where they were. So Sleeper re-projected its passers in the days
before the season, and they have run about 0.8 over since, which is what
the three now overshoots.

## Whether 2024 and 2025 had it

They did not. The harness `SLEEPER_QB_BIAS` was fitted with is every
quarterback stat row in weeks 1 to 17 that Sleeper projected, with ours
the weekly ridge fitted on the seasons before, and last season's points a
game for a quarterback the ridge has no row for. It is rebuilt here at
half a point a catch for all three seasons. Bias in weeks 1 to 4 and
then from week 5, and the error over the season:

```
season     n           ours            sleeper       sleeper less 3     shipped blend
2024     486   +1.01/-1.37 6.17   +4.25/+1.96 6.45   +1.25/-1.04 6.00   +1.13/-1.21 6.00
2025     492   -0.68/-0.61 6.46   +3.01/+3.39 6.96   +0.01/+0.39 6.38   -0.34/-0.11 6.36
2026     364   -0.26/-0.55 6.34   +0.77/+0.78 6.17   -2.23/-2.22 6.22   -1.24/-1.39 6.18
```

Sleeper read 2.44 high on a quarterback over 2024 and 3.30 over 2025,
which is the three, and close to the +3.65 and +2.69 the first bench
found for the early and late weeks pooled at full PPR. The blend came out
near level. In 2026 Sleeper reads 0.78 high, and steadily, 0.77 through
week 4 and 0.78 after, and the same harness puts the blend 1.24 and 1.39
low, as the slates do. Ours stays within seven tenths in 2025 and 2026,
and the low in 2024's later weeks is ours, -1.37, not Sleeper's. So this
is one season, and it is Sleeper's number that changed rather than a bug
in how the blend reads it. What the history cannot say is whether Sleeper
restated its archive at the same time: the 2024 and 2025 rows were
fetched on 6 and 7 September 2026, before the step, and the refresh only
fetches the season it is on.

## The candidates

Each season is scored with constants picked on the other two. The debias
refit is Sleeper's mean over-projection at quarterback on those seasons.
The weight refit is the quarterback blend weight with the best pair
accuracy on them, by `fitBlendWeight`. The in-season debias takes off
Sleeper's over-projection on this season's quarterback weeks already
played, with the refit standing in as a prior worth so many quarterback
weeks, that number picked on the other seasons with each scored on its
prior from the remaining one. Pair accuracy is every two quarterbacks in
a week, and a constant taken off every quarterback cannot reorder them,
so only the weight moves it.

```
                      2024 (486)             2025 (492)             2026 (364)
                      bias   mae    pairs    bias   mae    pairs    bias   mae    pairs
shipped              -0.71  5.997  63.5%    -0.16  6.357  58.7%    -1.34  6.177  60.9%
no debias            +0.79  6.085  63.5%    +1.34  6.460  58.7%    +0.16  6.143  60.9%
debias refit         -0.33  5.998  63.5%    +0.47  6.373  58.7%    -1.28  6.171  60.9%
qb weight refit      -0.60  5.971  62.5%    +0.07  6.349  59.1%    -1.25  6.186  60.5%
both refit           +0.05  5.985  62.5%    +1.02  6.409  59.1%    -1.20  6.182  60.5%
debias in season     -0.71  5.995  63.5%    -0.06  6.365  58.7%    -0.25  6.151  60.9%
same, held at 32     -0.71  5.995  63.5%    +0.02  6.364  58.7%    -0.45  6.142  60.9%
```

The refit debias comes to 2.23 for 2024, 1.73 for 2025 and 2.88 for
2026. Picked on 2024 and 2025 it is the three again and cannot touch
2026; picked with 2026 in it, it lands between the two kinds of season
and is wrong for both, half a point high in 2025. No constant serves a
source whose level moved. The weight refit picks 0.85, 0.75 and 0.45,
and moves pair accuracy a point the wrong way in 2024, four tenths the
wrong way in 2026 and four tenths the right way in 2025, so the half
stays, as it did when it was fitted.

The in-season debias is the one that holds. 2026 goes from 1.34 low to
0.25, and 2024 and 2025 are where the flat three left them or nearer
level. The prior's weight it picked was 32 quarterback weeks for 2024
and none for 2025 and 2026, but the error anywhere from none to 128
moves by less than a hundredth on every pair of seasons, while a prior
that never moves is worse by one to five hundredths on all three. So the
row held at 32, about one week of slates, is the same answer steadied.
On 2026 it would have taken off 2.9 in week 1, 1.8 in week 2, and between
0.7 and 1.2 from week 4 on.

The 2026 slates under each candidate, picked on 2024 and 2025, with the
shipped 80% band moved by as much as the line:

```
                     bias  median    mae   pairs   under the floor   over the ceiling
shipped             -1.33   -0.50  6.172  61.8%         7.9%              12.4%
no debias           +0.17   +1.00  6.199  61.8%        10.3%              10.6%
debias refit        -1.27   -0.44  6.169  61.8%         7.9%              12.4%
qb weight refit     -1.26   -0.45  6.177  61.6%         7.9%              12.4%
both refit          -1.21   -0.39  6.174  61.6%         7.9%              12.4%
debias in season    -0.24   +0.56  6.193  61.8%        10.0%              10.8%
same, held at 32    -0.44   +0.44  6.178  61.8%         9.5%              11.3%
```

## Reading it

Nothing here moves the error by more than three hundredths either way,
in any season, and no quarterback debias can move a start or sit call
between two quarterbacks. The error does not reward the fix on the
slates because a quarterback's week has a long top end: the shipped line
was 1.33 under his average week but only half a point under his middle
one, and an absolute error is smallest at the middle. The line is meant
as his average week, as the section on a week's five figures says, and
the band is drawn around it, so the level is what a fix is for. A
quarterback 1.3 low reads low on his card, runs over his ceiling an
eighth of the time, and loses ground to a back or a receiver wherever
the two are set side by side, a superflex slot above all. A head to head
with one passer a side barely notices, since both come down together.

So the recommendation is to replace the flat `SLEEPER_QB_BIAS` with
Sleeper's own over-projection at quarterback, measured on the season's
weeks already played, with the past seasons' figure counting as 32
quarterback weeks in front of it. It takes the 2026 level from 1.33 low
to 0.44 low and the band to 9.5% under and 11.3% over, it leaves 2024 and
2025 where they were, and it would follow Sleeper the next time it moves.
A refitted weight does not hold up, and a refitted constant cannot be
right for 2024, 2025 and 2026 at once.

Shipped on 8 December 2026: `sleeperQbBias` in `src/features/sleeperBlend.ts`
takes off Sleeper's over-projection at quarterback on this season's weeks
before the one being priced, with `SLEEPER_QB_PRIOR` (2.88) counted as
`SLEEPER_QB_PRIOR_WEEKS` (32) quarterback weeks in front of it. The build
measures it from the season's box scores on every refresh. The bench keeps
the flat three as its shipped row, so its tables read as they did.

## What to try next

Fetch Sleeper's 2024 and 2025 weeks again, aside from the committed
file, and see whether its quarterbacks come back 2.4 lower. If they do,
the three was fitted on numbers Sleeper no longer publishes, a flat 0.8
would have served every season, and the in-season debias reaches that
level on its own within a few weeks. If they do not, Sleeper changed how
it projects from 2026 on, and the prior a week 1 would start from after
these three seasons, pooled, is 2.31, a point and a half more than 2026
says. Whether that prior should be last season's figure alone has not
been benched.

# A defence in a league that pays more than the standard ladder

The slate's defence rows are paid under the standard ladder: sacks,
takeaways, defensive scores, safeties, blocked kicks and the
points-allowed brackets. The app reads those rows as they come, whatever
the league pays. `defenceLeagueEval.ts` pays every 2026 defence week,
weeks 1 to 13, both ways and sets the rows against them. Sleeper's
weekly stats are the record. For the Mildred league, paying those stats
under its own scoring reproduces every defence score Sleeper posted for
a rostered defence, 189 of 189.

```
npx tsx scripts/defenceLeagueEval.ts --stats <2026 weekly stats> \
  --last <2025 weekly stats> --league <league file>
```

## Against the standard ladder

The line holds up out of sample. The 2024–25 bench had our line ordering
defences at 0.39 from week 5 on, and 2026 reads 0.34. Sleeper's parts
read about the same. Sleeper's lead in the first four weeks did not come
back this season: our line ordered them better, 0.268 to 0.194.

```
                     weeks 1-4        weeks 5 on       every week
                   MAE   rank        MAE   rank        MAE   rank
  ours             3.78  0.268       3.82  0.338       3.81  0.316
  sleeper's parts  3.91  0.194       3.78  0.345       3.83  0.298
  what ships       3.91  0.194       3.82  0.338       3.85  0.293
  half each        3.81  0.233       3.78  0.350       3.79  0.314
```

Half each is level with the best on every cut and the 2024–25 bench had
it at 0.350 against 0.357 for what ships, so nothing here is worth a
change. The range is a little narrow at the ends: 13.6% of weeks land
under the floor and 14.4% over the ceiling, against 10% each, with the
quartiles where they should be (24.9% and 27.5%). Stretching the floor
and ceiling 1.3 times their distance from the middle brings them to
7.0% and 10.2%.

## Against what the league paid

The Mildred league pays 2.28 points a week more than the standard ladder:

```
  kick return yards        +1.06   (a point per hundred yards)
  fourth-down stops        +0.64
  held to 14-20            +0.23   (2 rather than 1)
  allowed 28-34            -0.17   (-2 rather than -1)
  special teams recoveries +0.16
  punt return yards        +0.15
  special teams scores     +0.11
  interception returns     +0.08
  the rest                 +0.03
```

It was 2.46 in 2025. So every defence line on the site runs about two
and a half points low in that league, and the range is in the wrong
place: 44.7% of weeks beat the upper quartile and 28.9% beat the ceiling.

```
this league's scoring        every week               weeks 5 on
                          bias   MAE   rank        bias   MAE   rank
  what ships              +2.43  4.50  0.290       +2.77  4.64  0.338
  + 2025's league extra   -0.03  4.38  0.290       +0.31  4.37  0.338
  + its own, pulled in    +0.08  4.37  0.304       +0.44  4.37  0.356
```

A flat league-wide amount takes out the bias. A defence's own extras so
far this season, pulled toward the league figure as if that were six
games, order a shade better, but by less than the noise between weeks.
Week to week the extras move by 1.6 points, so moving the whole range
up leaves it too narrow: 20.9% of weeks under the floor and 17.6% over
the ceiling. The extras have to be drawn as part of the week, not added
on after.

## What shipped

Since 8 December 2026 each defence row carries its parts (rates and
bracket chances), and the app pays them under the league's own scoring.
Whatever the league pays beyond the standard ladder is taken from a real
2025 week that landed in the same points-allowed bracket, out of the 544
in `app/lib/defenceWeekTable.ts`, so the extras keep how much they move
and their tie to the score. A league that pays nothing beyond the
standard ladder gets the numbers it did before. The board's season
number for a defence and the live engine past half time take the
extras too. `backfillDefenceParts.ts` put the parts on weeks 1 to 13,
rebuilt; 380 of 386 rebuilt lines sat within half a point of the
shipped ones and the six that did not were left as built.

Under the Mildred league's scoring, every defence row built again and
paid by the app's own `slateUnder`:

```
                          every week               weeks 5 on
                       bias   MAE   rank        bias   MAE   rank
  what shipped         +2.43  4.50  0.290       +2.77  4.64  0.338
  the app, as of now   +0.04  4.37  0.298       +0.38  4.37  0.343

the range against the weeks     <floor    <q1    >q3  >ceil
  what shipped                    7.5%  19.0%  44.7%  28.9%
  the app, as of now             16.3%  29.9%  28.9%  14.2%
```

The level is right and the range is back around the middle. Its ends
were still a little narrow, as they were under the standard ladder,
because the parts were drawn apart; the next section fixes that in the
draw itself, and with it the range under this league's scoring reads
10.7%, 23.5%, 28.3% and 10.2%.

One thing the draw shows that a flat amount could not: return yards on
their own barely widen the range. A side that scores more kicks off
more, so a defence's return yards rise exactly when its points-allowed
bracket falls, and the two partly cancel. The Mildred league's range
widens through its special teams scores and its steeper 14-20 and 28-34
brackets.

# A defence's sacks and takeaways move with the points it allows

The defence range ran narrow at both ends under any scoring. That is a
fault in the base stats or in how they are drawn, so `defenceLinkEval.ts`
builds every defence week of 2024, 2025 and 2026 so far again, 1,472 of
them, and sets each part against what happened.

The averages are right: sacks 2.386 a game on the line against 2.377,
takeaways and scores within a hundredth, and the points allowed land
around the line with a spread of 8.98 where the line assumes 8.91. What
is wrong is that the draw treated them as unrelated. In a game where the
other side scores less than the line expected, the defence has more
sacks and takeaways, partly because takeaways cost a side its points:

```
slope of each part on the points allowed against the line, per sd
part       2024-25   2026 alone   swing against Poisson
sack       -0.219     -0.119          1.37
int        -0.298     -0.275          1.02
fum_rec    -0.270     -0.125          1.00
def_td     -0.318     -0.102          1.04
safe       +0.082     +0.342          1.21   (too rare to read)
blk_kick   +0.040     -0.435          0.93   (too rare to read)
```

Every slope that can be read has the same sign in the season it was not
fitted on. So a week is now drawn bracket first, and where the draw
landed among the brackets, as a normal deviate, moves each counting
part's rate by `DAY_LINK` (the 2024-25 slopes) with its average kept.
Safeties and blocked kicks stay on their own. Letting sacks swing more
than a Poisson draw on top of the link changed nothing that could be
seen, so it is not in.

Where each real week landed in its drawn range, in tenths, under the
standard ladder. Ten in each is right. Defence scores are whole numbers
and a week often lands exactly on a quantile, which a count of weeks
strictly under the floor misses, so a tie counts half on each side:

```
2024 and 2025         drawn apart  14.9 11.5  9.5  8.9  8.3  6.9  7.6  9.5  8.7 14.2
                      with link    10.1  9.3 11.5  9.8  9.5  9.4  9.7 10.3  9.8 10.6
2026, not fitted on   drawn apart  12.8 10.9  9.9  9.4  7.0  7.6  9.4  7.3 10.4 15.4
                      with link     9.4  8.9  9.6 11.7  8.1  9.6 10.7  8.9 13.3  9.9
```

The variance of the drawn weeks goes from 15.0 to 22.8 on 2026, where
the real weeks varied by 22.1. Under the Mildred league's own scoring,
through the app's pricing, the 2026 weeks land at 10.7 9.6 9.1 11.0 11.0
10.7 7.0 10.4 10.4 10.2 by tenths. No average moves, so the line, its
error and its ordering of defences are as they were; only the floor,
the quartiles and the ceiling change. Shipped on 8 December 2026, in the
build's draw and the app's.

# How the shipped lines did, weeks 1-13 of 2026

`inSeasonScorecard.ts` now scores each player on the last version of his
week's slate committed before his own game kicked off. It used to read the
file as it stands now, and every refresh rewrites every slate, so once a
week was rebuilt after its games the whole week was left out as already
known. Each slate has a handful of versions in the history (seven for
week 5), and the newest before each kickoff is the one people saw.

`npx tsx scripts/inSeasonScorecard.ts --from 1`, run on December 9:

```
2026, weeks 1-13: 2225 player weeks scored, 253 relevant players who did not dress left out

line                   pairs all   0-2    2-5    5+    mae    bias by position (line minus scored)
ours                    63.9%   53.7%  63.5%  75.9%   5.42   QB -0.5  RB -0.1  WR 0.1  TE 0.5
sleeper                 65.6%   53.4%  63.9%  78.0%   5.35   QB 1.0  RB 0.2  WR 0.6  TE 0.8
sleeper, qb bias off    65.6%   53.4%  63.9%  78.0%   5.34   QB -1.9  RB 0.2  WR 0.6  TE 0.8
shipped blend           65.2%   53.9%  64.4%  78.2%   5.34   QB -1.2  RB 0.1  WR 0.4  TE 0.7

bands, share of weeks landing        80% range: below  inside  above     50% range: inside
  QB   ( 383)                              8.4%   79.4%  12.3%               45.5%
  RB   ( 604)                             10.4%   79.5%  10.1%               48.9%
  WR   ( 864)                             10.5%   80.1%   9.4%               48.5%
  TE   ( 374)                             11.8%   78.6%   9.6%               47.6%
  all  (2225)                             10.3%   79.6%  10.1%               48.0%
```

- The shipped blend ordered pairs of players right 65.2% of the time, and
  Sleeper alone 65.6%. Our own line alone was 63.9%. The blend's error is
  the same as Sleeper's (5.34 against 5.35 points).
- On these weeks the blend weight sweeps toward Sleeper: 0.5 ships at
  65.2%, 1.0 reads 65.6%. Sleeper is ahead in eight of the thirteen weeks
  and we are ahead in five, four of them in weeks 4-9. That is one season
  of weeks that splits by stretch, so it is a lead to test on past seasons
  with the same harness and not a change to make.
- The bands are right: 79.6% of weeks land inside the 80% range and 48.0%
  inside the 50% range. Quarterbacks clear their ceiling a little more
  often than they fall under their floor (12.3% against 8.4%), and tight
  ends the other way (11.8% under, 9.6% over).
- The shipped quarterback line runs 1.2 points a game under what they
  scored, and the correction on Sleeper's line takes Sleeper from a point
  over to nearly two under. Every week scored here went out before 8
  December, when the flat correction was replaced by one measured on the
  season's own weeks (the section on why the quarterbacks' line ran low);
  `qbLineBiasEval.ts` puts these weeks at 0.44 low under the new one.

# How the August board did as a draft board

`draftReview.ts` reads the board as it stood before the league's draft
(committed 30 August 2026) and orders each position two ways: as the app
showed it to the Mildred league on draft day, and by Sleeper's standard
ADP. Both are scored against the points each player has scored through
week 13, season totals, so a player who got hurt counts as the miss he
was. The pool at each position is everyone either order would have
drafted (24 quarterbacks, 48 backs, 60 receivers and 20 tight ends from
each).

The app reorders the board for a league's scoring, size and lineup, so
the order a drafter saw is not the order the build writes into the file.
The first version of this section scored the file's order. The script now
runs the board through the app as it stood at the same commit, and the
table below is that order (`--order build` gives the old one).

```
position   players   ours    adp     pairs right where they disagree by 6+ spots: ours / adp
QB              26    62.8%   56.3%     6 / 5
RB              51    64.5%   66.1%     5 / 8
WR              64    68.2%   72.5%     7 / 19
TE              21    74.6%   60.3%     7 / 2
```

- The board beat the room at quarterback (62.8% of pairs ordered right
  against 56.3%) and at tight end (74.6% against 60.3%), was a point and
  a half behind at running back, and lost at receiver (68.2% against
  72.5%).
- Receiver is where the room knew more. Where the two disagreed by six
  places or more, the room was closer 19 times and the board 7. The
  biggest were Brian Thomas Jr. (board WR22, room WR37, finished WR53,
  the room right to be wary), Carnell Tate (WR43, WR28, finished WR22),
  DJ Moore (WR40, WR26, WR32) and Quentin Johnston (WR34, WR45, WR52).
- The board's best calls were at quarterback and tight end: Travis Kelce
  (board TE6, room TE19, finished TE4), Jaxson Dart and Jayden Daniels
  below the room and finishing there, and Rome Odunze (WR21 against WR31,
  finished WR17).
- How the board ranks young receivers is benched in the next section.

# Three leads from the 2026 review, tested

The two sections above left three leads: lean further toward Sleeper's
weekly line, take less off Sleeper's quarterbacks, and look at how the
board ranks young receivers. Nothing here changes a live number.

## Leaning further toward Sleeper

`blendWeightEval.ts` is the harness the quarterback correction was
refitted on, widened to every position: every quarterback, back,
receiver and tight end Sleeper projected in weeks 1 to 17 of 2024 and
2025 and weeks 1 to 13 of 2026, with our line the weekly ridge fitted on
the seasons before each one and Sleeper's quarterbacks corrected the way
the build does now. Only rows where the even blend is five points or
more count, as on the scorecard, which leaves 7,722. Pair accuracy is
every two players at a position in a week, at half a point a catch.

```
pair accuracy at each weight (0 all ours, 1 all Sleeper)
weight    2024    2025    2026   pooled
0.0      63.7%   62.8%   63.1%   63.2%
0.5      64.8%   64.4%   64.5%   64.6%   ships
0.7      65.0%   64.8%   64.9%   64.9%
0.8      65.0%   64.9%   65.0%   65.0%
1.0      64.9%   65.0%   65.0%   64.9%

each season with the weight picked on the other two
scored on   picked   pairs at pick   at 0.5   gain   standard error   weeks the pick won / lost
2024         0.90        64.9%       64.8%    +0.1        0.2               8 / 9
2025         0.85        64.9%       64.4%    +0.5        0.3              11 / 6
2026         0.85        65.0%       64.5%    +0.5        0.1              11 / 2

from week 5 on
scored on   picked   pairs at pick   at 0.8   at 0.5   error at 0.8 / 0.5
2024         0.75        65.2%       65.2%    65.2%    5.19 / 5.20
2025         0.75        65.2%       65.1%    64.8%    5.34 / 5.33
2026         0.70        65.1%       65.1%    64.8%    5.20 / 5.22
```

- Every season, scored with a weight picked on the other two, lands at
  0.85 or 0.9 and does at least as well as the even blend: level in
  2024, half a point better in 2025 and 2026. The 2026 gain is about
  five standard errors and the 2025 one under two.
- Most of it is the first four weeks, where our line has only last
  season to read. There a weight of 0.9 or 1.0 beats the even blend in
  every season, by 1.7, 1.7 and 1.2 points. From week 5 on, the weight picked
  is 0.7 or 0.75, and 0.8 gains nothing in 2024 and three tenths in 2025
  and 2026.
- The error is flat at every weight from a half up, within three
  hundredths of a point.
- The slates that went out in 2026 say the same, with the slate's own
  line in place of the bare ridge: on the scorecard, weeks 1 to 4 go
  from 65.5% at a half to 65.8% at 0.8, and weeks 5 to 13 from 65.0% to
  65.3%.
- The weight was set at a half in September, on the pooled ridge at
  full PPR and on every row. On the per position ridge that ships now,
  and on the rows where someone is choosing between players, the fit
  leans toward Sleeper in all three seasons.

The recommendation is to move `SHIPPED_BLEND_WEIGHT` from 0.5 to 0.8. On
these seasons that is worth two to five tenths of a point of pair
accuracy, most of it in the first month, with the error unchanged. The
floor and ceiling on a card are drawn around the blend, so they move
with it; their width does not change.

Shipped on 10 December 2026. This bench and `qbLineBiasEval.ts` keep the
even blend as their comparison, so their tables read as they did.

## Taking less off Sleeper's quarterbacks

This one shipped on 8 December, before the scorecard was run. Every week
the scorecard scored went out under the old flat correction, which is
why it still shows the quarterback line 1.2 points per game low. The
correction now measured on the season's own weeks puts those weeks at
0.44 low. The question left open in that section, whether Sleeper
rewrote its 2024 and 2025 quarterbacks when it cut its 2026 ones, needs
Sleeper's projection host, which this environment cannot reach.
`fetchSleeperProjections.ts --seasons 2024,2025` run into a scratch copy
of the file would answer it.

## Young receivers

`youngReceiverEval.ts` scores every season from 2019 with fits trained
only on the seasons before it: rookies on the draft slot model, second
year players and veterans on the season model the board ranks by. Each
is set against the points per game he went on to score, full PPR, for
players who played three games or more. Bias is the board less what he
scored.

```
                        n   board  scored   bias   standard error   seasons low / high
RB rookie             168    5.9     5.3    +0.5        0.3               3 / 4
RB second year        104    6.7     7.8    -1.1        0.4               6 / 1
RB veteran            491    7.4     7.9    -0.5        0.2               5 / 2
WR rookie             237    5.3     5.3    +0.1        0.2               3 / 4
WR second year        148    6.9     7.8    -0.9        0.3               7 / 0
WR veteran            716    7.8     8.3    -0.6        0.1               6 / 1
TE rookie             100    4.0     4.1    -0.0        0.3               3 / 4
TE second year         60    5.1     5.3    -0.2        0.4               4 / 3
TE veteran            416    5.4     5.8    -0.4        0.1               7 / 0

WR rookie, round 1     33    9.7    11.0    -1.2        0.7               5 / 2
WR rookie, round 2     37    6.9     7.6    -0.7        0.7               4 / 3
WR rookie, round 3     32    5.9     4.9    +0.9        0.6               2 / 5
WR rookie, round 4-7   80    4.0     3.8    +0.2        0.4               2 / 5
WR rookie, undrafted   55    3.2     2.5    +0.7        0.4               1 / 5
```

- The draft slot model is level on rookie receivers, a tenth of a point
  per game high. First round rookies run 1.2 low and third round and
  later run high, so its slope on the draft slot is a little flat, but
  the first round figure is under two standard errors on 33 players.
  Giving receivers their own slope (they share one with tight ends today)
  changes nothing: the same bias in every group and an error of 2.80
  against 2.81.
- Second year receivers run 0.9 low, low in all seven seasons, against
  0.6 for veterans. How much of that reaches the board this bench cannot
  say: the season model reads each player's draft price, and the past
  seasons' prices are not in this environment, so the bench's season
  model goes without them.

The simulation is the other place a rookie's number comes from, and it
is a fifth of a skill player's place on the board. The August walk of
each season from 2023 is kept in `data/kept`, and what it handed each
player per game is set beside the same groups:

```
                        n   model   walk   scored   walk less scored: 2023  2024  2025  2026
RB rookie              64    6.5    8.4     5.7                     +2.6  +3.7  +1.6  +3.3
RB second year         49    7.7    6.5     9.5                     -4.7  -3.3  -1.6  -2.1
RB veteran            223    8.5    7.8     9.0                     -0.8  -1.5  -1.7  -1.1
WR rookie              88    6.4    4.7     6.0                     -2.3  -1.2  -0.5  -1.4
WR second year         64    7.7    6.5     8.3                     -0.5  -2.4  -0.6  -2.8
WR veteran            340    8.8    8.3     9.1                     -0.7  -1.1  -0.6  -0.7
TE rookie              40    5.2    3.4     4.8                     -1.8  -1.9  -3.9  +0.3
TE veteran            185    6.3    5.6     6.7                     -1.2  -1.2  -0.8  -1.3

WR rookie, round 1     19    9.9    8.5    11.1
WR rookie, round 2     14    7.5    5.9     7.7
```

- The walk is off on rookies in both directions. It handed rookie backs
  2.7 points per game more than they scored, high in every season, while
  it ran veteran backs 1.3 low. It handed rookie receivers 4.7 against
  6.0 scored, and first round rookie receivers 8.5 against 11.1. On the
  August 2026 board it gave Carnell Tate 3.4 targets per game where our
  model said 7.1.
- Taking its vote away from rookies, which is how the board stood until
  the morning of the 2026 draft, does not help the one draft there is to
  score. Tate moves from WR43 to WR39 and Jordyn Tyson from WR37 to WR26
  (he has scored 3.5 per game). Pair accuracy is 68.2% at receiver either
  way, 64.5% to 64.9% at back, and 62.8% to 62.2% at quarterback. Most of
  Tate's low place came from the share vote, which put his opportunity
  173rd among skill players.

No change to the rookie model. The candidate worth a bench is the walk's
rookie shares, backs high and receivers low, through `boardShareEval.ts`,
which is what the board's votes were weighed on. That bench reads every
past season's draft prices, which this environment cannot download, so
it waits for a run where they are on disk.

# Trying to beat the 0.8 line

With the weekly line at 0.8 of Sleeper's number and 0.2 of ours,
`blendBeatEval.ts` tries eleven other ways of putting the two together.
The rows are `blendWeightEval.ts`'s, now loaded from `blendRows.ts` so
both benches read the same 7,722 player-weeks (the weight bench's tables
are unchanged). Each way is fitted on two seasons and scored on the
third, so 2026 is scored by a fit on 2024 and 2025 alone, the test the
live site would have faced.

The ways:

- one weight for weeks 1-4 and another after;
- a weight per position, and per position and stretch of season;
- a weight by how many of this season's games he has played;
- a weight by how far Sleeper's number moved since his last week;
- a weight by the size of the line;
- the blend taken on the log of each line;
- a linear fit with the two lines and where they disagree, split by
  week, position, games played, Sleeper's move and projected volume;
- a boosted tree fitted to what the 0.8 line missed;
- a ridge per position fitted to what the 0.8 line missed, on every
  input the weekly model has, at a light and a heavy penalty.

Gain in pairs against 0.8, in points of pair accuracy, with the standard
error over the weeks and the weeks won and lost:

```
way                          2024                 2025                 2026                 mean
by stretch of season         +0.10 (0.05) 11/5    +0.12 (0.08) 13/4    +0.07 (0.08) 8/5     +0.10
by position                  -0.20 (0.06) 2/15    -0.00 (0.07) 8/8     -0.13 (0.07) 5/7     -0.11
by position and stretch      +0.03 (0.07) 7/10    -0.01 (0.08) 7/9     -0.03 (0.10) 8/5     -0.00
by games played              +0.07 (0.07) 11/6    +0.07 (0.12) 10/7    +0.02 (0.09) 6/7     +0.05
by Sleeper's move            -0.18 (0.10) 6/11    -0.03 (0.09) 5/12    -0.01 (0.05) 8/3     -0.07
by size of line              -0.11 (0.10) 6/11    -0.01 (0.06) 5/11    -0.14 (0.11) 6/7     -0.09
on the log of each line      -0.11 (0.07) 5/11    +0.03 (0.03) 9/6     +0.00 (0.05) 6/5     -0.03
linear fit                   -0.04 (0.09) 8/9     -0.11 (0.10) 5/11    -0.06 (0.12) 4/8     -0.07
boosted tree on the miss     -0.07 (0.20) 9/7     +0.02 (0.16) 6/9     +0.00 (0.14) 5/8     -0.02
ridge on the miss, light     -0.59 (0.18) 4/9     -0.50 (0.22) 3/10    -0.46 (0.24) 2/7     -0.52
ridge on the miss, heavy     -0.12 (0.08) 5/8     -0.09 (0.11) 5/8     -0.04 (0.10) 4/5     -0.08
```

- One way comes out ahead in all three seasons: Sleeper alone for weeks
  1-4 and 0.75 after. It gains a tenth of a point of pair accuracy per
  season, and wins 32 weeks against 14 across the three. The average
  miss moves by a hundredth of a point or less.
- On the 2026 slates as they went out (`inSeasonScorecard.ts --from 1`)
  the same split reads 65.5%, the same as 0.8 throughout. Weeks 1-4 go
  from 65.8% to 65.9% and weeks 5 on from 65.3% to 65.2%.
- The linear fit, left free to weigh the two lines, puts 0.24 on ours and
  0.76 on Sleeper's, close to what ships. None of the splits it is given
  on top of that hold from one season to the next.
- The boosted tree and the ridges on the miss look for anything in the
  weekly inputs that Sleeper's number leaves out. The tree finds nothing
  and the ridges lose, the light one by half a point. What our line knows
  that Sleeper does not is already in the 0.2.

Nothing ships. For the rest of 2026 every week left is past week 4, where
the split would move the weight from 0.8 to 0.75 for no gain. The one
lead is Sleeper alone for the first four weeks of 2027, worth a tenth of
a point on the bench, and to be rerun in August with 2026 among the
fitted seasons. To move the line further it needs a source neither line
reads, not a better mix of the two.

# Looking for what the weekly line does not know

Mixing our line and Sleeper's differently gained nothing, so the next
question was where the room above the line is and what could fill it.
Nothing here changes a live number.

## Where the room is

`lineCeiling.ts` puts lines that cheat beside the shipped one, on the same
7,663 player-weeks of 2024 to 2026 (the blend rows with three other games
that season and a workload row):

```
line                                2024    2025    2026   pooled      QB      RB      WR      TE
the 0.8 line                       64.9%   64.8%   64.9%    64.9%   61.0%   69.0%   64.3%   60.6%
knowing his season                 64.4%   64.1%   64.0%    64.2%   59.6%   68.1%   63.7%   60.4%
knowing his workload this week     77.8%   77.8%   77.7%    77.7%   72.5%   80.4%   77.4%   78.2%
```

- "Knowing his season" is his average in his other games that season,
  before and after the week scored. The shipped line already orders
  players better than that, 64.9% against 64.2%. There is nothing left to
  gain from knowing how good a player is.
- "Knowing his workload" is what his targets, carries and passes that week
  were worth at league rates (ffopportunity's expected points, which price
  each one by where on the field it came). A line that knew that in
  advance would be right 77.7% of the time. That is 13 points of room, and
  all of it is who gets the ball this week.
- The other 22 points, from 77.7% up, are what he did with the workload:
  touchdowns and long plays. No line gets those.

So a source is worth having if it knows something about this week's
workload that the published lines do not.

## A second published line

ESPN's fantasy read API serves its projected stat line for every player
and week, past seasons included, with no login. `fetchEspnProjections.ts`
stores it in `data/curated/espnWeekly.csv` (about 17,400 player-weeks, 2024 to
2026), and `thirdSourceEval.ts` scores it on the blend rows at half a
point per catch. ESPN has a line for all but 3 of the 7,722 rows.

```
alone, pair accuracy     2024    2025    2026
ours                    63.7%   62.8%   63.1%
Sleeper                 64.9%   65.0%   65.0%
ESPN                    65.2%   65.0%   64.7%
0.8 line                65.0%   64.9%   65.0%

gain against the 0.8 line, each season scored by a pick on the other two
(standard error over the weeks, weeks ahead / behind)
mix                               2024                2025                2026               mean
three shares picked               +0.31 (0.19) 11/6   +0.28 (0.17) 10/7   +0.17 (0.29) 7/6   +0.25
0.2 ours, 0.4 each                +0.35 (0.12) 11/6   +0.08 (0.13) 9/7    +0.18 (0.19) 7/6   +0.20
0.1 ours, 0.45 each               +0.30 (0.14) 11/6   +0.20 (0.16) 8/9    +0.18 (0.19) 7/6   +0.23
0.1 ours, 0.3 Sleeper, 0.6 ESPN   +0.33 (0.18) 11/6   +0.28 (0.17) 10/7   +0.26 (0.27) 7/6   +0.29
no ours, half each                +0.33 (0.17) 13/4   +0.26 (0.19) 10/6   +0.25 (0.22) 8/5   +0.28
ESPN in Sleeper's place           +0.27 (0.22) 11/6   +0.04 (0.20) 10/7   -0.20 (0.38) 6/7   +0.03
```

- ESPN alone is as good as Sleeper alone, and the two are much alike
  (correlation 0.951). Putting ESPN in Sleeper's place gains nothing.
- Having both gains a quarter of a point of pair accuracy in every season,
  whichever way they are mixed. That is more than twice anything in the
  section above. No one season's gain is two standard errors on its own;
  the case is that all three agree.
- The picked shares put ours at 0.05 or 0.10, Sleeper at 0.30 or 0.35 and
  ESPN at 0.60 or 0.65 in each fold.
- The gain is largest in weeks 1-4 (65.1% against 64.4% in 2024, and
  much the same in the other two seasons) and at tight end. The average miss goes from 5.23 points to
  5.20.
- Where the two published lines are 3 points or more apart, which is 3% of
  rows, neither is reliably the closer one (Sleeper in 54%, 45% and 58% of
  them by season).
- The stored line is ESPN's last word for a week already played, the same
  as Sleeper's file. One check that it is from before kickoff: for the 788
  rows that scored under a quarter of their line, ESPN's number is 1.003
  of Sleeper's, against 1.026 for the rest. A line marked down after an
  injury in the game would show far below 1. What cannot be checked from
  here is how late before kickoff each site's last revision came.

FantasyPros' expert consensus ranks were tried as a third source. The
dynastyprocess archive of them stops in December 2024, so only weeks 4-17
of 2024 overlap, and the ranks are from each Friday. Alone they order
pairs right 64.6% of the time against 65.2% for the 0.8 line on the same
2,313 rows, and no share of them added to Sleeper and ESPN half each
(65.5% without them, 65.4% with a third).

The candidate is 0.1 ours, 0.45 Sleeper, 0.45 ESPN, or near it. ESPN's
line is a full stat line, so it can be scored at a league's own settings.

The last section of `thirdSourceEval.ts` scores that mix the way the
build would run it: Sleeper's quarterbacks with their lean taken off,
ESPN's number as it stands, and the 0.8 line for a player ESPN has no
number for. Each cell is the mix, then the 0.8 line.

```
season   pairs at a position   backs, receivers and tight ends together   average miss
2024           65.3% / 65.0%                              66.3% / 65.9%    5.17 / 5.18
2025           65.1% / 64.9%                              66.5% / 66.3%    5.25 / 5.26
2026           65.1% / 65.0%                              66.5% / 66.1%    5.23 / 5.25
all            65.2% / 65.0%                              66.4% / 66.1%    5.21 / 5.23

line less points scored, all seasons    QB      RB      WR      TE
the mix                               -0.1    +0.2    +0.2    -0.1
the 0.8 line                          -0.3    -0.1    +0.1     0.0
```

- A flex spot is a choice across positions, so the middle column is the
  one a lineup feels. There the mix is ahead by 0.32 points of pair
  accuracy per week (standard error 0.08), in 36 weeks out of 47 (77%).
- No position's line moves by more than three tenths of a point, so
  ESPN's number needs nothing taken off it.

**Shipped on 10 December 2026.** The slate's `average` and the board's
weeks ahead are now 0.1 ours, 0.45 Sleeper and 0.45 ESPN where ESPN has a
number, and the 0.8 blend where it has none (`publishedLine` in
`src/features/sleeperBlend.ts`). Each slate row carries `espn`, and the
this-week table on the site shows it beside ours and Sleeper's.

- The weekly refresh pulls ESPN before every build. If ESPN does not
  answer, the build uses a pull up to 24 hours old and after that goes
  back to the 0.8 blend for the week, and says so in its log.
- The bench could only score ESPN's last word before kickoff. Its numbers
  for weeks further out get the same shares on the board without a test,
  because neither site keeps what it said earlier. On 10 December its
  lines for weeks 15 to 18 sat as close to Sleeper's as its lines for
  played weeks do (correlation 0.92 to 0.93 against 0.93 to 0.96).
- `start.ts` and `aggregateLiveLines.ts` still read ours and Sleeper's
  alone.
- Each slate file says how its rows were mixed (`mix`: the three shares,
  Sleeper's share where ESPN has no number, and the points taken off
  Sleeper's quarterbacks that week). The rankings table has a fold over
  it that puts this in words, because a quarterback's blend can sit below
  all three numbers shown beside it. In week 14 of 2026 that step was
  0.96 points, and Brock Purdy's 19.9, 19.7 and 20.0 made 19.4.

## The scan of the miss

`residualScan.ts` is the stratified scan the research plan called for.
For 24 signals known before kickoff, read three ways each (as it is, and
as a flag for its top and bottom tenth at the position), it takes the
slope of the line's miss on the signal inside 23 slices: all rows, each
position, three stretches of the season, three sizes of line, and each
position at each size. The standard error leaves out one week at a time,
and the 1,178 tests are passed through Benjamini and Hochberg's rule at a
10% rate of false finds. `src/backtest/strata.ts` holds the sums.

On the 0.8 line, every signal on all rows. "Typical" is the points the
miss moves for one typical move of the signal:

```
signal                            rows   typical       z   seasons   reading
ESPN above Sleeper                7722    +0.55     +7.1   + + +     a find, see above
side's implied total              5714    +0.38     +3.8   + + +     a find, small in pairs
usual passer out                  5714    -0.24     -2.8   - - -     a find in its top tenth
season average above the line     5600    -0.24     -2.3   - - -     a find in its top tenth
spread                            5714    +0.26     +2.2   + + +     one sign, not a find
soft opponent                     5714    +0.18     +1.8   + + +     one sign, not a find
limited in practice               5714    -0.18     -1.8   - - -     one sign, not a find
questionable                      5714    -0.15     -1.5   - - -     one sign, not a find
Sleeper's carries above ours      5714    -0.12     -1.4   - - -     a find in its top tenth
scored above his usage            6609    -0.11     -1.2   + - -     nothing
last four games above the line    5714    -0.10     -1.1   + - -     nothing
Sleeper up on his last week       7043    +0.06     +0.9   + + +     nothing
ours above Sleeper                7722    -0.06     -0.7   + - -     nothing
usage above the line              6609    +0.06     +0.7   + + -     nothing
snap share, target share, backfield share, teammates' work out, missed
a game lately, at home, no last season, usage rising, the line itself,
Sleeper's targets above ours: all under one standard error
```

- 51 of the 1,178 tests pass. ESPN's number against Sleeper's is 25 of
  them and the strongest by far, which is the scan finding on its own what
  the mix bench found.
- The side's implied total passes in all three seasons: the line gives
  too little to players on sides expected to score, most of all backs
  with a line of 13 or more (1.4 points for a typical move).
- Three more pass only at the extreme. When the usual passer is out the
  line is a point too high. When a player's season average is far above
  his line, he falls short even of the lowered line by 0.7. When Sleeper
  gives a back many more carries than his recent work, the line is 0.9
  too high.
- The old ideas, for the record. Recent form (last four games against the
  line) and usage against the line show nothing, and the scan could have
  seen a typical effect of 0.18 points: they are already in the line.
  Opponent softness, questionable and limited in practice each keep one
  sign in all three seasons at about 0.15 to 0.18 points for a typical
  move, which is under the 0.20 the scan can tell from nothing. They are
  not ruled out; they are too small to measure in three seasons.

What the finds are worth, used the way they would have to be: the scan is
run on two seasons, everything that passes on all rows is fitted together,
and the third season's line is corrected with it.

```
scanned line                      2024    2025    2026    mean gain in pairs
the 0.8 line                     +0.25   +0.04   +0.27    +0.18   (ESPN's gap is kept in every fold)
0.2 ours, 0.4 Sleeper, 0.4 ESPN  +0.01   +0.08   +0.07    +0.05   (what is left once ESPN is in)
```

Once ESPN is mixed in, its gap to Sleeper stops predicting the miss, and
the rest (implied total, passer out, season average far above the line,
Sleeper's carries) are worth five hundredths of a point of pair accuracy
together. They are real and small.

With `--target workload` the same scan is run on the workload miss, the
week's expected points less what the line implied, which has no touchdown
luck in it. More passes (73 tests) and the errors are tighter, but a
correction fitted to the workload miss and scored on points gains 0.15,
no more than the points scan. One signal shows why: a player who has
scored above his usage gets less workload than his line implies (z of
-4.3) and still scores his line, because doing more with the ball partly
lasts.

## Our own DVOA

`src/features/valueOverAverage.ts` rates every offence and defence the way
DVOA does, from nflverse play-by-play. Each pass and run's expected points
added (already set against the down, distance and field position) is
fitted as league average plus an offence effect plus a defence effect,
all 64 solved together, so a side that has faced strong opponents is not
marked down for it. A rating for a week reads only earlier weeks, and
starts from 0.6 of last season's final rating, which counts for 16 games
of plays and fades as this season's arrive. There are five of them per
side: passes, runs, and passes thrown at receivers, tight ends and backs.
The settings were picked on 2022 and 2023 team-games alone, with no
fantasy number in view. `valueOverAverageEval.ts` is the bench.

Is it a better measure of a team? The rating before a game against that
game's expected points added per play, as a correlation, averaged over
offence and defence, pass and run:

```
season             ours    plain average to date   last season's average
2022 (picked on)   0.108          0.050                   0.087
2023 (picked on)   0.153          0.111                   0.095
2024               0.153          0.119                   0.069
2025               0.172          0.110                   0.109
2026               0.166          0.101                   0.153
```

Yes, in every season. Most of the gain is in weeks 1-4, where a plain
average has next to nothing to read. Defences are hard to predict by any
measure: from week 5 on, a pass defence's rating correlates 0.14 with
what it allows next.

Does it add to the weekly line? A correction to the 0.8 line fitted on
two seasons and scored on the third, gain in points of pair accuracy:

```
correction built on                  2024    2025    2026    mean (se)
opponent's ratings                  -0.11   -0.06   -0.01   -0.06 (0.03)
opponent's and his own side's       -0.15   -0.04   -0.01   -0.06 (0.04)
opponent's ratings times his line   -0.09   -0.05   -0.01   -0.05 (0.03)
the 5 best and 5 softest only       -0.07   -0.00   +0.05   -0.01 (0.03)
oppIndex, what the ridge has now    +0.01   -0.02   +0.01   +0.00 (0.01)
```

No. Put into our own ridge beside or in place of `oppIndex`, it moves the
0.8 line by a hundredth of a point (65.0%, 64.9% and 65.0% either way).

- The ratings are 0.35 to 0.65 correlated with `oppIndex` and 0.2 to 0.34
  with the side's implied total, and the published lines have both. What a
  defence is worth is already in the line.
- There is no effect at the extremes. Against the five softest pass
  defences less the five best, the line's miss for quarterbacks is -0.40
  points (standard error 0.90) and for receivers -0.11 (0.51), and both
  flip sign from season to season.
- The one cell with a sign that holds is tight ends against the opponent's
  pass defence: 1.26 points (0.72) more against the five softest than the
  five best, in all three seasons. It is one cell in about twenty, and it
  did not turn into pairs (+0.07 with a standard error of 0.14).
- Ratings by who the pass was thrown to (receivers, tight ends, backs) do
  worse than the plain pass and run ratings.
- A check that the bench can see a matchup when there is one: with a
  rating that wrongly includes the game being scored, the same corrections
  gain 0.11 to 0.26. The clean ratings gain nothing.

The rating is a better description of a team, and it is not a way to a
better weekly line. So the site shows it and no projection reads it.

- A player's card, for a game still to be played, says where the defence
  he meets stands against his kind of player and where his own offence
  stands at passing or running, each as a place out of 32.
- Over the week's rankings, a folded table has every defence's place
  against quarterbacks, backs, receivers and tight ends.
- Both say that the projection already takes the opponent into account.

`buildTeamRatings.ts` writes `docs/data/teams-<season>.json` at the end of
each refresh, from this season's plays before the coming week. The season
starts from last season's final ratings in
`data/curated/teamValueFinals.csv`, which `aggregateTeamValue.ts` writes
once per year. Ratings chained through that file match a fit over all six
seasons of plays to within rounding (largest gap 0.0005 points per play).

## This week's workload

Knowing every target and carry in advance would be worth about 13 points
of pair accuracy (`lineCeiling.ts`, above). `workloadEval.ts` asks how
much of that can be reached before kickoff. Workload is ffopportunity's
expected points for the week: each target, carry and pass priced by where
on the field it came, so it has how much he was used and how good the
looks were, and nothing of what he did with them. The rows are 2024 to
2026 with a line of five points or more, and "the mix" is the line that
ships (0.1 ours, 0.45 Sleeper, 0.45 ESPN).

How well is the week's workload ordered already? Pairs of players at a
position ordered right by workload, on 7,702 player-weeks:

```
line                             2024    2025    2026   pooled      QB      RB      WR      TE
ours                            66.5%   65.8%   67.1%    66.4%   60.7%   71.6%   66.0%   59.9%
Sleeper                         68.1%   68.2%   69.1%    68.4%   62.1%   74.4%   67.6%   62.4%
ESPN                            68.6%   68.7%   68.4%    68.5%   62.3%   74.0%   67.9%   63.1%
the mix                         68.7%   68.7%   69.1%    68.8%   62.8%   74.5%   68.1%   63.0%
his last four games' workload   64.6%   65.2%   65.3%    65.0%   59.9%   70.2%   64.3%   59.2%
```

(The last row is on the 7,162 rows where he had played that season. The
mix is 69.0% on those.)

- The mix orders workload right 68.8% of the time, against 65.1% for the
  points on the same rows. Workload is easier to call than points, and the
  mix is already the best single line at it.
- The published lines are four points ahead of a player's own recent
  workload. They know things his last four games do not.
- The published counts are close to what chance allows. The three sources'
  average misses a receiver's targets by 2.25 per game. If that average
  were his true rate exactly and each target then fell by chance, the miss
  would still be 1.98. For a back's carries it is 3.90 against 2.74.

What is the mix's workload miss made of? Split so the parts add up:

```
            his role   his side's volume   both at once   recent usage against the mix
all            70.8%               25.7%           2.4%                           1.1%
QB             45.7%               47.7%           2.7%                           3.8%
RB             84.6%               15.0%           1.0%                          -0.6%
WR             75.6%               20.4%           3.3%                           0.8%
TE             79.2%               18.7%           2.1%                          -0.1%
```

- Most of the miss is his role: his share of his side's work, 71% of it
  overall and 85% for backs. How much work his side had in total is 26%.
- Cut another way, 76% is how many looks he got and 24% is how good they
  were (where on the field).
- Each part can be forecast a little from recent games, snap share,
  teammates out and the betting line (correlations of 0.36 to 0.51). None
  of those forecasts knows anything the mix does not. Against the mix's
  miss they correlate -0.01 for the side's volume, 0.01 for his role and
  0.03 for the quality of his looks, each with a standard error of 0.02.

A projection of workload was then fitted on two seasons and scored on the
third, from 16 inputs fixed in advance (the three lines, Sleeper's and
ESPN's targets and carries, his workload last game, over his last four
and this season, snap share, target share, implied total, spread,
teammates out and the usual passer out). It reads weeks 5 on, 5,702 rows.

```
gain in workload pairs over the mix    2024    2025    2026   all three (se)   weeks ahead/behind
a ridge per position                  +0.29   +0.28   +0.35    +0.30 (0.10)         26/9
a small boosted tree                  -0.49   +0.19   +0.04    -0.11 (0.11)         16/19
```

The ridge is a real gain and a very small one. Its correction explains
1.2% of the mix's workload miss, and nearly all of it is at receiver
(+0.48), where it leans on ESPN's projected targets and the side's
implied total.

Does that turn into points? The projected workload was turned back into a
points line several ways, each fitted on the two seasons not scored, and
scored on all 7,722 rows against the mix. Rows the projection does not
read stay on the mix.

```
way                                                   2024    2025    2026   all three (se)   weeks ahead/behind
mix + k x the ridge's workload gap, k per position   +0.21   -0.10   -0.05    +0.03 (0.06)        18/15
the same with one k                                  +0.15   -0.03   -0.01    +0.04 (0.06)        19/14
the same with the tree's gap                         +0.02   +0.02   +0.03    +0.02 (0.03)        17/16
projected workload x his efficiency, one share       +0.14   +0.03   +0.06    +0.08 (0.03)        24/10
the same with a share per position                   +0.14   +0.03   -0.03    +0.06 (0.05)        22/13
the mix's own workload x his efficiency              -0.01   -0.07   +0.03    -0.02 (0.02)        13/18
a points ridge on the same inputs                    -0.01   -0.05   +0.07    -0.01 (0.06)        14/19
cheat: the TRUE workload gap, its own k             +12.44  +12.62  +12.67   +12.57 (0.33)        47/0
```

- Nothing beats the mix by an amount that matters. The best is +0.08
  points of pair accuracy. It is the best of 8 ways tried, and the best of
  8 would reach that by chance about 8% of the time. It is also -0.23 at
  quarterback.
- The average miss in points is 5.21 for the mix and 5.21 or 5.22 for
  every way that does not cheat.
- The conversion works when the workload is right. The true workload
  through the same step is worth +12.57. What is missing is the
  projection.
- A player's own points per point of workload barely lasts. The fits pull
  it nearly all the way to his position's rate.

So of the 13 points, about 0.1 can be reached from these inputs, and that
much could be chance. The lines already hold what recent usage, snap
share, injuries to teammates and the betting line say about this week's
workload. A better model of the same inputs will not get there. What
would is news the lines do not have about who gets the looks, and backs
are where it would pay first, since role is 85% of their miss.

Checks that nothing in the bench sees the week it scores:

- Replacing every 2026 workload, score and count with noise left every
  2026 projection unchanged (0 out of 18,864 values moved), and the scores
  did move.
- Deleting every 2026 workload row from week 9 on left week 9's inputs
  unchanged and moved week 10's for 139 out of 164 rows (85%).
- A second run of the bench gives the same output byte for byte.

Two things to hold against it. The second and fourth ways in the table
were added after the first results were seen (one k because the k per
position was unstable, one share because the per-position share was
tangled up with rescaling the mix); every way tried is in the output. And
"chance alone" treats a count as Poisson, which is rough for carries.

## Whether our number sees the surprises coming

`surpriseEval.ts`, on blendRows.ts's rows from weeks 5 on, where our line
is the weekly ridge's (5,738 player-weeks over 2024 to 2026). A week's
surprise is what he scored less the even split of Sleeper and ESPN, the
consensus; our edge is our line less the same. Our share of the line is
only worth having if the surprises go our way where we disagree, and the
question was whether that is spread thin or sits in a few kinds of week.

How much of our disagreement comes true, as the slope of the surprise on
the edge (standard error clustered by week):

```
season   rows   slope (se)      week went our way   miss: consensus  ours   shipped
2024     2132   0.230 (0.066)   50.5%                        5.18    5.26   5.17
2025     2163   0.129 (0.114)   53.8%                        5.34    5.38   5.34
2026     1443   0.024 (0.088)   49.2%                        5.18    5.30   5.18
all      5738   0.162 (0.052)   51.4%                        5.24    5.31   5.24
```

- About a sixth of where we disagree comes true, which is what a share
  of 0.1 to 0.2 assumes. It has faded season on season and is nothing in
  2026 so far.
- It is not held in the big disagreements. Measured by how far we are
  off the consensus, each band closes between 12% and 17% of the gap our
  way (26% four or more under, on 91 rows; less than nothing four or more
  over, on 22), so a bigger disagreement is no surer one. Leaning on us
  more past 1, 2, 3 or 4 points picks up nothing on two seasons scored on
  the third.
- It does not see busts coming, though in points it looks as if it does.
  Of the tenth of weeks furthest below the consensus in points, we were 2
  or more under on 15.8% against 10% on every row. But a gap of 2 points
  sits on bigger lines (a consensus of 13.7 against 10.4), where a
  seven point miss is ordinary. Taken as a share of the consensus, the
  weeks we are 2 or more under bust 8.7% of the time and the ones we are
  2 or more over 13.9%, with big weeks 6.5% and 13.6%: a lean over is a
  smaller, more volatile line, not a call. A week under half the shipped
  line comes 21% to 28% of the time wherever we sit against 24.9% on every
  row, higher only 30% or more under (31.0%, on 158 rows, and in 2024
  alone), and the floor drawn as the build draws it holds back 11.1% of
  the weeks we are 20% or more under against 10.3% on every row. No split
  of those under-calls by why (back from missing games, on the report,
  teammates back, few games behind him, position) holds a bust rate that
  stands out from twelve others.
- A week falls short of the consensus 56.5% of the time, so the share of
  weeks that go our way runs high for a lean under and low for a lean
  over without meaning anything.
- It is twice as strong with a teammate out. Where a sixth or more of his
  group's recent work belongs to teammates ruled out (531 rows), the slope
  is 0.34 (0.16) and 41% of the gaps of 2 or more close our way. A larger
  share of ours in those weeks, picked on two seasons, gains +0.02 (0.13),
  +0.09 (0.05) and +0.24 (0.16) points of pair accuracy, 20 weeks won to
  15 lost. The shares picked are 0.5 to 0.8.
  Most of it is the weeks we lean over (63% of 38 wide gaps close our
  way) and receivers, and it is 44%, 64% and 9% by season, so 2026 has
  not kept it up so far.
- With his quarterback out it goes the other way: 18% of the wide gaps
  close against us. The consensus reads a missing passer better than the
  ridge's `qbAbsence` does.
- The consensus runs high for receivers in rough weather, a wind of 15 or
  more or under 40 degrees outdoors: -1.02 (0.35) points a week against
  +0.02 in mild weather, and -0.92 (0.73) for quarterbacks. The shipped
  weather tables on the whole line rather than on ours alone gain +0.04
  and +0.25 points of pairs in 2024 and 2025 and take the miss on the rows
  they move from 5.04 to 4.98. The weather here is the game's at kickoff
  from the games file, with no rain and none yet for 2026, and the tables
  were fitted on games that include these, so it is the most the
  consensus could be missing.

- The three lines far apart do not say the week is less certain than
  his range already says. The third of rows with the widest spread among
  ours, Sleeper's and ESPN's miss by 58.5% of the line against 49.2% for
  the closest, but they are smaller lines (8.8 against 12.1) and the range
  is drawn by size of line already: 19.8% of them land outside the 10-90
  band, as they should. A range drawn per third of spread does worse on
  the season held out, a pinball of 1.609 over four quantiles against
  1.596.

Nothing ships. The teammate share wins all three seasons but by about
what the split by stretch of season won above, on a weaker week record,
and the weather on the whole line has two seasons of kickoff weather
behind it rather than forecasts. Both are in `BACKLOG.md`, to be rerun
with 2026 finished. A flag for a bust when we are under the consensus
was the first thing this suggested, and it is not there to show.

## What the walk is missing

`walkGapEval.ts` scores the walk's weekly file (2024 and 2025, odd weeks
3 to 17, full PPR) against what happened, beside ESPN's projected stat
line, Sleeper's points and a man's own average so far. Rows are the 2,984
player-weeks with a stat line, both published lines, and ESPN at five
points or more. Every ordering is a correlation within one position and
one week. These rows are wider than the weekly bench's (men averaging
ten), so the walk's lead over the average is smaller here than there.

| ordering within a slate | walk | ESPN | Sleeper | his average so far |
|---|---|---|---|---|
| points | .378 | .448 | .438 | .367 |
| touches (RB, WR, TE) | .492 | .578 | .560 | .492 |
| touchdowns | .145 | .248 | – | .166 |
| points less touchdowns | .426 | .501 | – | – |

Ranked by how much each costs:

1. **Who gets the ball.** The walk orders touches no better than a man's
   own average, and after week 7 it orders them worse (.511 against .530
   in weeks 7 to 11, .489 against .507 in 13 to 17; it leads only in
   weeks 3 to 5, .468 against .412). Only 37% to 46% of its departures
   from his average come true. Where ESPN and the walk disagree on a
   man's touches, 75% to 97% of ESPN's difference happens. Its touch
   lines spread men too far: the slope of what happened on what it said
   is .55 to .74, against ESPN's .90 to .93. The walk already reads the
   injury report (`buildWorld` drops men ruled Out or Doubtful), so it is
   not dealing touches to men who are not playing. What it lacks is the
   role news that ESPN carries, and enough shrinking of its own
   departures.
2. **Who scores.** Touchdowns are the walk's worst part. It orders them
   below a man's average (.145 against .166) and, for tight ends, close
   to chance (.042 against ESPN's .183). Its touchdown slopes are .16 to
   .59: it puts men far apart on scoring and is mostly wrong. Over a
   season, the touchdowns a man scores per touch correlate .23 (backs),
   .12 (receivers) and .08 (tight ends) with the walk's rate for him,
   and .45, .31 and .43 with ESPN's. Near the goal `goesTo` shrinks a
   man's own leaning by his count in a thin cell, so he rests mostly on
   his position's share there (the scoreboard's "where a thin man is
   left") rather than on his own red-zone role. `scoringShare.ts` holds the
   measures that predicted a man's share of his team's scores best
   (chances inside the twenty for backs, targets inside the twenty for
   tight ends) and nothing calls it.
3. **The level runs low.** Against what happened, the walk is low by
   0.70 a game at QB, 1.07 at RB, 1.22 at WR and 2.26 at TE (ESPN: −0.11,
   +1.09, +0.44, −0.91 the same way). That level is all of the thin top
   its forty games seemed to have: 19.8% of weeks land over its
   ninetieth game and 18.4% reach twice its mean against 7.6% of its
   games. With each man's games scaled to ESPN's level and their shape
   kept, 11.0% land under the tenth game, 9.6% over the ninetieth and
   50.8% in the middle half; real weeks stray 1.02 times as far as the
   games, and 7.6% of weeks and 7.6% of games reach twice the line. The
   shape is right, and only the place is wrong. By position the scaled
   bands run a little narrow at QB and TE (1.12, 1.13) and a little wide
   at the top for backs (7.1% over the ninetieth).
4. **The two sides of a game do not share a day.** Measured over ESPN's
   lines, so a team the walk misjudges as a whole does not look like men
   moving together, two quarterbacks in the same game move together at
   .28 and the walk has them at −.01. A quarterback and the other side's
   tight end move together at .16 against .00, and the other side's
   receivers at .075 against .005. Within one side the walk is close: a
   side's skill players added up stray 1.16 times what independent men
   would over ESPN, and 1.14 times in the walk. (Over the walk's own
   means real sides stray 24.0 against 16.6, but most of that is the walk
   misjudging a team's level, not its day.) Two receivers on one side are
   at +.02 over ESPN and −.04 in the walk, so the 0.07 the backlog
   recorded for catcher pairs is gone. The side day that was tried
   (`SIDE_DAY`, at 0) gives one side a good afternoon. The draw this
   points to is shared by both sides: the pace or the scoring of the
   game itself.

**What the walk adds to another line.** Mixed into a man's average so
far it helps (points .367 to .400 at half and half, touches .492 to
.518), so it does hold information the average lacks. Mixed into ESPN,
it adds .003 at a tenth or a fifth and costs at a half, and on
touchdowns it costs at every share. ESPN already has whatever the walk
knows.

Nothing changes in the model. The first two are where a data source
could help: depth charts, snap or route shares from the week before,
and red-zone usage feed who gets the ball and who scores. The third is
a level to set, and the fourth a draw to add and bench. All four are in
`BACKLOG.md`.

## The depth chart for the week

`depthWeekEval.ts`. From 2025 the weekly model handed every week the last
depth chart before the opener, though the release has a dated snapshot
nearly every day of the season. The chart decides who takes a ruled-out
teammate's work in `weeklyVolume.ts`, the channel `surpriseEval.ts` found
our number ahead on. `DEPTH_DATED=1` reads, for each side, the last
snapshot dated before its game. The rows are `blendRows.ts`'s for 2025 and
2026, built once each way and scored on the 3,604 player-weeks both
builds share. Our line moves on 1,391 of them, by 0.043 points on average.

| pair accuracy, both seasons | rows | preseason | for the week | gain |
|---|---|---|---|---|
| ours alone | 3604 | 63.77 | 63.76 | −0.01 ± 0.02 |
| ours, some of his group out | 625 | 64.29 | 64.19 | −0.10 ± 0.13 |
| 0.8 Sleeper + 0.2 ours | 3604 | 65.00 | 65.02 | +0.01 ± 0.01 |
| our expected touches, by touches | 2988 | 67.19 | 67.26 | +0.07 ± 0.07 |
| the same, some of his group out | 556 | 66.19 | 66.68 | +0.49 ± 0.27 |

The chart for the week tells who picks up the work better, in both
seasons (+0.27 and +0.78 where someone is out, 12 weeks won to 6), but a
change that size in expected touches is worth too little to the ridge to
move the points. Giving the ridge the chart itself as well, as starter
and as third or lower (`depthStarter` and `depthReserve`, columns it has
and does not use), reads +0.04 ± 0.06 for ours alone (+0.00 in 2025, +0.12
in 2026) and +0.02 ± 0.02 for the blend. With the preseason chart the same
two columns cost 0.51 ± 0.21 where some of the group is out, which is the
stale chart showing. Nothing ships. `DEPTH_DATED` stays, off, and
`loadBlendRows` takes the weekly model's extra columns so a bench can try
more.

## What the published lines underweight

`signalScan.ts`. Every bench before it tested one idea against Sleeper and
ESPN, whose history is three seasons. This rebuilds our line walk forward
for 2019 to 2026 (18,273 player-weeks at five points or more) and scans 46
signals by position against what it missed, most of them unused: inputs
the weekly model builds and ignores, red-zone and end-zone shares, depth
of target, yards after the catch and catch rate from the play-by-play
touches (2021 on), the share of passes he was on the field for and its
trend (2022 on), last season's scoring share, pace, rest, wind and cold.

**Against our own line**, ten pass a t of 3 with the sign held in nearly
every season. For receivers: catch rate, target share, catches and yards,
the injury report, wind and his side's pace (a fast side's receivers
score less than their line). For tight ends: the trend in his share of
pass plays. For quarterbacks: wind and games missed. They are all small,
correlations of .04 to .08, and as corrections fitted on earlier seasons
they gain 0.01 to 0.11 points of pair accuracy each, +0.14 for the eight
receiver signals together, and swing by season. A boosted tree on every
signal loses about a point at every position, fitted on four seasons or
fewer.

**Against Sleeper's miss**, 2024 to 2026, the published line runs
high on receivers whose quarterback is out (r −.057, t −3.6, every
season), low on backs on a favoured side or in a high total, and high on
receivers in wind or on the injury report. Our model has all of these,
and the shipped blend passes on a tenth of it.

Each way below is fitted on two of 2024 to 2026 and scored on the third,
against the shipped line (0.1 ours, 0.45 Sleeper, 0.45 ESPN at Sleeper's
level), which orders 65.99% of pairs on the 6,165 rows that have all
three lines.

| way | gain | 2024 | 2025 | 2026 |
|---|---|---|---|---|
| the three weights picked again by position | −0.09 ± 0.05 | −0.19 | −0.05 | +0.00 |
| shipped + the set fixed beforehand (who is out, QB out, spread, total, wind, report) | +0.19 ± 0.08 | +0.27 | +0.24 | −0.07 |
| shipped + spread | +0.12 ± 0.04 | +0.11 | +0.12 | +0.14 |
| shipped + limited in practice | +0.10 ± 0.04 | +0.14 | +0.06 | +0.11 |
| shipped + questionable | +0.07 ± 0.04 | +0.13 | +0.01 | +0.08 |
| shipped + wind | +0.13 ± 0.06 | +0.16 | +0.16 | +0.00 |
| shipped + those four | +0.25 ± 0.08 | +0.25 | +0.23 | +0.31 |

The weights picked again jump from season to season (a quarterback's
weight on ours goes 0.05, 0.45, 0.50), so the shipped weights stand. What
gains is a correction by factor: a standard deviation of spread is worth
+0.33 points to a quarterback, +0.45 to a back and +0.33 to a tight end
over the shipped line; being limited in practice −0.22 to −0.28 at
quarterback, back and receiver; questionable −0.43 at quarterback and
−0.25 at receiver; wind −0.54 at quarterback and −0.35 at receiver,
though it costs at tight end. 2026 has no wind in the file yet, which is
its +0.00.

The last row is the most hopeful reading. The four were kept for gaining
in every season, which is picking on the seasons it is scored on, and
spread was first seen in the scan against Sleeper's miss on the same
rows. The practice report and questionable came from the scan against
our own line over 2019 to 2025, and wind from `surpriseEval.ts`, so they
carry more weight than spread does.

**Shipped on 13 December 2026, to be reviewed when the season is done**
(`src/features/lineCorrection.ts`). Each position keeps what gained there:
the spread at every position, wind at quarterback and receiver, and the
practice report and questionable at receiver. A quarterback on the
report is 18 rows in three seasons, and the first fit gave a
questionable one −3.0 points off them, so the report is left off
quarterbacks. Scored the same way, fitted on two seasons and scored on
the third, that set gains +0.26 ± 0.08 (+0.34, +0.25, +0.16). Downstream,
on the same rows:

| | shipped | corrected |
|---|---|---|
| pair accuracy | 65.99% | 66.25% |
| calls under two points apart | 54.35% | 54.86% |
| squared error a player-week | 45.08 | 44.92 |
| an NFL side's skill players added up, ordering within the week | .557 | .562 |
| a game's, both sides | .456 | .460 |

In drawn twelve-team leagues (two quarterbacks, five backs, six
receivers and two tight ends a roster, from the players a league that
size keeps) the corrected line changes a team's lineup in 19% to 31% of
weeks and is worth 0.11 to 0.17 points a team-week, about two points
over a fourteen-week season (sd 12 to 19 between teams) and 0.03 wins:
one more win in about thirty seasons. It is the right direction and a
small step.

On the week 14 slate it moves 391 of 910 rows, by −2.0 to +1.2, and
takes no playing line to zero, since under five points, the smallest
line it was fitted on, it shrinks with the line.

## Other sources, and what each would take

- **Betting lines on players** (receiving yards, carries, touchdown
  prices). The market reads the same news as the sites and is usually
  sharper, and it speaks directly to this week's workload, which is where
  `workloadEval.ts` says the room is and where our own inputs add nothing.
  Nothing free keeps a history, so it cannot be benched from here. It
  could be collected from now on and scored after a season.
- **More published lines.** Each new one is about as alike to the others
  as ESPN is to Sleeper, so the second gains a quarter of a point and a
  third would gain less. NFL.com's fantasy API is the other one known to
  keep past weeks.
- **Routes run.** The share of pass plays a receiver is on the field for
  is a better guide to targets than snaps. `onField.csv` has it for 2022
  to 2025, but nflverse publishes it after a delay, so the live site could
  not read it in season.
- **Weather.** Wind and rain forecasts for the passing game. Small, and
  the implied total already carries part of it.

**Surveyed again, December 2026**, against `walkGapEval.ts`'s two biggest
gaps: who gets the ball, and who scores. Checked by downloading from this
sandbox, whose network reaches GitHub and AWS but not most sites (ESPN's,
Sleeper's and Open-Meteo's own hosts among them).

- **Prop lines do have some free history now**, scraped from The Odds API
  into public GitHub repos with no licence: receptions and receiving
  yards for 2026 weeks 2 to 9, 11 and 13 (`azcal/mbm-nfl`, about 185
  players a week, five or more books), and rushing yards, passing and
  anytime touchdowns for weeks 6 to 14 (`dkaps6/imtiredofthis`). That is
  enough to bench a season's half against ESPN's touch line, the gap the
  walk and our number both lose on, but not to ship on, given the licence.
- **FantasyPros weekly rankings**, kept in the git history of
  `dynastyprocess/data`'s `files/fp_latest_weekly.csv` (GPL-3.0), roughly
  twice a day from August 2021: expert consensus rank, its spread, and
  best and worst. Benchable on 2021 to 2026 now.
- **The depth chart through the week.** From 2025 the release is dated
  snapshots, and `weeklyStatus.ts` reads only the last one before the
  opener for every week. That chart decides who picks up a ruled-out
  teammate's touches in the weekly volume model (`targetsExpected`,
  `carriesExpected`), the one place `surpriseEval.ts` found our number
  ahead of the consensus. The snapshots are already in `data/raw`, 121
  in-season days of them for 2025. Benched under "The depth chart for
  the week": better touches, the same points.
- **Who is on the field, back to 2016.** `pbp_participation` is published
  for 2016 to 2021 too (21 to 22 MB a season, `offense_players` filled),
  though `fetchData.ts` starts at 2022 and says earlier seasons have
  none. That would take route shares from four seasons to ten. Its
  `route` column is only the targeted receiver's route.
- **For who scores**, nothing new is needed: red-zone chances come from
  the play by play already on disk, and `scoringShare.ts` holds the
  measures that predicted a man's share best but is called by nothing.
- **Unused and probably small for share:** Next Gen Stats weekly
  (separation, cushion, share of intended air yards, rush yards over
  expected; about 70 receivers a week, the ones over a minimum), FTN
  charting for 2022 to 2026 (catchable, contested, created, screens,
  play action; play level with no player ids, CC-BY-SA), Pro Football
  Reference's weekly advanced tables for 2018 on (drops, pressures,
  broken tackles), and ESPN's weekly QBR.
- **Not found free or not reachable:** routes run per player (PFF, FTN
  and Fantasy Points sell them), daily practice participation, and any
  stored history of NumberFire or ffanalytics projections.
