// Visual queries only. Plotly is supplied by the source application, not loaded here.
export function hoverPlotlyAt(Plotly, plots, point) {
  for (const div of plots) {
    const r = div.getBoundingClientRect(); let hit = false;
    for (const [id, subplot] of Object.entries(div._fullLayout?._plots || {})) {
      const xa = subplot.xaxis, ya = subplot.yaxis;
      const x = point ? point.x - r.left - xa._offset : -Infinity;
      const y = point ? point.y - r.top - ya._offset : -Infinity;
      if (x >= 0 && x <= xa._length && y >= 0 && y <= ya._length) {
        Plotly.Fx.hover(div, { xval: xa.p2d(x), yval: ya.p2d(y) }, [id]); hit = true; break;
      }
    }
    if (!hit) Plotly.Fx.unhover(div);
  }
}
