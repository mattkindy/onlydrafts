/**
 * The size a chart is drawn at, in the pixels it takes up on the page.
 *
 * A chart drawn on a fixed canvas and stretched to fill its column grows
 * every label with it, so on a desktop page a ten pixel axis label read at
 * thirty and a line chart stood half a screen tall. Drawing at the
 * column's own width keeps the labels their real size and gives the extra
 * room to the plot. A chart stops growing at `most` pixels and sits at the
 * left of its column; its height grows by a quarter of what its width
 * gained, so a wide chart does not turn into a thin strip.
 *
 * Below its usual width a chart is drawn at that width and scaled down to
 * fit, which is how every chart worked before. Without ResizeObserver (the
 * tests' browser) it stays at its usual size.
 */

import { useCallback, useRef, useState } from "preact/hooks";

/** how much of the extra width a chart's height takes on */
export const HEIGHT_GROWS = 0.25;

/** past this a chart stops widening */
export const CHART_MOST = 640;

/** the width to draw at for a column this wide */
export function drawnWidth(room: number, usual: number, most: number): number {
  return Math.round(Math.min(most, Math.max(usual, room)));
}

/** the height that goes with a width */
export function drawnHeight(width: number, usual: { w: number; h: number }): number {
  return Math.round(usual.h + Math.max(0, width - usual.w) * HEIGHT_GROWS);
}

/** the width inside an element's padding */
function innerWidth(el: HTMLElement): number {
  const css = getComputedStyle(el);

  return el.clientWidth - (parseFloat(css.paddingLeft) || 0) - (parseFloat(css.paddingRight) || 0);
}

/**
 * `ref` goes on the chart's svg, and the chart is drawn `w` by `h` with
 * `style` on it. The column measured is the svg's parent, watched for as
 * long as the svg is on the page, so a chart that only draws once there is
 * enough to show still finds its width. `node` is the svg, for a chart
 * that reads where a pointer is.
 */
export function useDrawnFrame(usual: { w: number; h: number }, most = CHART_MOST) {
  const node = useRef<SVGSVGElement | null>(null);
  const watch = useRef<ResizeObserver | null>(null);
  const [w, setW] = useState(usual.w);
  const ref = useCallback((el: SVGSVGElement | null) => {
    watch.current?.disconnect();
    watch.current = null;
    node.current = el;

    const room = el?.parentElement;

    if (!room || typeof ResizeObserver === "undefined") {
      return;
    }

    const read = () => {
      const inner = innerWidth(room);

      if (inner > 0) {
        setW(drawnWidth(inner, usual.w, most));
      }
    };

    watch.current = new ResizeObserver(read);
    watch.current.observe(room);
    read();
  }, [usual.w, most]);

  return { ref, node, w, h: drawnHeight(w, usual), style: { maxWidth: `${w}px` } };
}
