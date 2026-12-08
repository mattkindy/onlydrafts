/**
 * Two opposed odds as whole percentages that add up to 100. Rounding
 * each side on its own says 64% and 37% for a 63.5 game, so the favoured
 * side is rounded and the other side is what is left.
 */
export function wholePair(odds: number): [number, number] {
  const favoured = Math.round(100 * Math.max(odds, 1 - odds));
  const pair: [number, number] = [favoured, 100 - favoured];

  return odds >= 0.5 ? pair : [pair[1], pair[0]];
}

/**
 * A share as a whole percentage, except under 5% and over 95%. There a
 * point is a big share of what is left: 1% and 4% are four times apart,
 * and a game rounded to 100% or 0% reads as over when it is not. The
 * tenth says both.
 */
export function pct(share: number): string {
  const percent = 100 * share;

  if (percent === 0 || percent === 100 || (percent >= 5 && percent <= 95)) {
    return percent.toFixed(0) + "%";
  }

  // rounded toward the middle, so 99.97 says 99.9 and 0.04 says 0.1:
  // only a settled game prints as 100 or 0. The tenths are snapped first
  // because 0.001 * 1000 comes out a hair over 1 and ceiled to 0.2.
  const inTenths = Math.round(percent * 1e8) / 1e7;
  const tenths = percent > 95
    ? Math.floor(inTenths) / 10
    : Math.ceil(inTenths) / 10;

  // 4.96 rounds toward the middle to 5.0, which is whole territory
  return tenths >= 5 && tenths <= 95 ? tenths.toFixed(0) + "%" : tenths.toFixed(1) + "%";
}
