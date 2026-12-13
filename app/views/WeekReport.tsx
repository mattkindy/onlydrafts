/**
 * The week in review, under the week's games, and the same picture the
 * share button sends to the chat.
 *
 * The card draws the blocks the share layout works out, so the page and
 * the picture cannot drift into saying different things. Every small bar
 * is a share of its row, in the page's own colours, so both themes work.
 */

import { Fragment } from "preact";
import { useMemo, useState } from "preact/hooks";

import {
  footLine, layoutReport, shareReport,
  type ReportRow, type RowChart, type ScoresBlock,
} from "../lib/shareReport.ts";
import { scoredSays } from "../lib/scoring.ts";
import type { Report } from "../lib/weekReport.ts";
import { ShareButton } from "./ShareButton.tsx";

const pct = (share: number) =>
  Math.min(100, Math.max(0, share * 100)) + "%";

/** the same share, kept clear of the ends so the dot stays on the bar */
const inset = (share: number) =>
  `calc(7px + (100% - 14px) * ${Math.min(1, Math.max(0, share)).toFixed(4)})`;

/** his floor to his ceiling, the middle half darker, his week as a dot */
function Range({ chart }: { chart: RowChart }) {
  if (chart.kind !== "spread") {
    return null;
  }

  const { bar } = chart;

  return (
    <span class="rng" aria-hidden="true">
      <u style={{ left: pct(bar.q1), right: pct(1 - bar.q3) }} />
      <b style={{ left: inset(bar.mid) }} />
      <i class={bar.beyond ? "out" : ""} style={{ left: inset(bar.at) }} />
    </span>
  );
}

/**
 * Every week he could have had, with the part past the week he did have
 * filled in. That filled sliver is the odds the line above says in
 * words, so it is drawn over the rest rather than beside it.
 */
function Bell({ chart }: { chart: RowChart }) {
  if (chart.kind !== "curve") {
    return null;
  }

  const { curve } = chart;
  const across = (share: number) => (share * 100).toFixed(2);
  const up = (share: number) => (100 - share * 96).toFixed(2);
  const outline = curve.line
    .map(([x, y]) => `${across(x)},${up(y)}`)
    .join(" ");
  const shape = `M0,100 L${outline} L100,100 Z`;
  const at = across(curve.at);
  const tail = curve.high
    ? `M${at},0 H100 V100 H${at} Z`
    : `M0,0 H${at} V100 H0 Z`;

  return (
    <svg
      class="bell" viewBox="0 0 100 100" preserveAspectRatio="none"
      aria-hidden="true"
    >
      <clipPath id="past"><path d={tail} /></clipPath>
      <path class="all" d={shape} />
      <path
        class={curve.high ? "past up" : "past down"} d={shape}
        clip-path="url(#past)"
      />
      <path class="edge" d={`M${outline}`} />
      <path class="line" d={`M${across(curve.mid)},18 V100`} />
      <path
        class={curve.high ? "mark up" : "mark down"} d={`M${at},0 V100`}
      />
    </svg>
  );
}

/** a chance, with a tick at the end for the side that actually won */
function Fill({ chart }: { chart: RowChart }) {
  if (chart.kind !== "fill") {
    return null;
  }

  return (
    <span class="fillbar" aria-hidden="true">
      <u
        class={chart.won === false ? "no" : ""}
        style={{ width: pct(chart.fill) }}
      />
      {chart.won !== null && <b class={chart.won ? "right" : "left"} />}
    </span>
  );
}

const CHARTS: Record<RowChart["kind"], typeof Range> = {
  spread: Range,
  curve: Bell,
  fill: Fill,
};

/**
 * The line under a row. Where its parts are separate things said, each
 * part keeps to itself, so a narrow phone breaks the line between them
 * and never in the middle of one.
 */
function Foot({ row }: { row: ReportRow }) {
  if (row.soft || !row.foot.includes("\n")) {
    return <span class="ft">{footLine(row)}</span>;
  }

  return (
    <span class="ft">
      {row.foot.split("\n").map((part, at) => (
        <Fragment key={at}>
          {at > 0 && " · "}
          <span class="part">{part}</span>
        </Fragment>
      ))}
    </span>
  );
}

function Row({ row }: { row: ReportRow }) {
  const Chart = row.chart ? CHARTS[row.chart.kind] : null;
  const kind = row.chart?.kind === "curve" ? " hero" : row.lineup ? " line" : "";

  return (
    <div class={"rev" + kind}>
      <span class="lab">{row.label}</span>
      <span class="who">{row.head}</span>
      <span class={"fig " + row.tone}>{row.figure}</span>
      {row.foot && <Foot row={row} />}
      {Chart && row.chart && <Chart chart={row.chart} />}
    </div>
  );
}

/** every score in the league, biggest first, with the week's middle marked */
function Strip({ block }: { block: ScoresBlock }) {
  return (
    <div class="strip">
      {block.bars.map((bar) => (
        <div class="score" key={bar.owner}>
          <span class="nm">{bar.owner}</span>
          <span class="bar">
            <u class="best" style={{ width: pct(bar.most) }} />
            <u
              class={bar.won ? "won" : "lost"}
              style={{ width: pct(bar.fill) }}
            />
            <b style={{ left: pct(block.median) }} />
          </span>
          <span class="pts">{scoredSays(bar.points)}</span>
        </div>
      ))}
      <p class="pkey">
        <span><i class="kseg k-won" />won</span>
        <span><i class="kseg k-lost" />lost</span>
        <span><i class="kseg k-bench" />benched</span>
        <span><i class="ktick" />median {block.middle}</span>
      </p>
    </div>
  );
}

/**
 * A block's rows, two across where there is room. A lineup's players
 * follow on a line each and closer together, the way a lineup is read.
 */
function Rows({ rows, wide }: { rows: ReportRow[]; wide: boolean }) {
  const lineup = rows.filter((row) => row.lineup);
  const rest = rows.filter((row) => !row.lineup);
  const draw = (row: ReportRow, at: number) =>
    <Row row={row} key={row.label + row.head + at} />;

  return (
    <>
      {rest.length > 0 && (
        <div class={wide ? "revrows wide" : "revrows"}>{rest.map(draw)}</div>
      )}
      {lineup.length > 0 && (
        <div class="revrows lineup">{lineup.map(draw)}</div>
      )}
    </>
  );
}

/**
 * How many blocks the recap opens with. The headline and the scores are
 * the part a league reads on Tuesday; the rest is there for whoever wants
 * the whole week, a tap away rather than four screens of scrolling.
 */
const OPENS_WITH = 2;

export function WeekReport({ report }: { report: Report }) {
  const layout = useMemo(() => layoutReport(report), [report]);
  const [whole, setWhole] = useState(false);

  if (!layout.blocks.length) {
    return null;
  }

  return (
    <div class="card plain review">
      <div class="revtop">
        <h3>week {report.week} recap</h3>
        <ShareButton
          label="share"
          onShare={() => shareReport(layout)}
        />
      </div>

      {layout.note && <p class="hint warn">{layout.note}</p>}

      {(whole ? layout.blocks : layout.blocks.slice(0, OPENS_WITH)).map((block) => (
        <section class="revblock" key={block.title}>
          <h4>{block.title}</h4>
          {block.kind === "scores"
            ? <Strip block={block} />
            : <Rows rows={block.rows} wide={block.wide} />}
        </section>
      ))}

      {layout.blocks.length > OPENS_WITH && (
        <button
          class="quiet whole"
          aria-expanded={whole}
          onClick={() => setWhole((on) => !on)}
        >
          {whole
            ? "show less"
            : `the whole recap, ${layout.blocks.length - OPENS_WITH} more`}
        </button>
      )}
    </div>
  );
}
