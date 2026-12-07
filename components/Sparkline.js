// Inline SVG trend line, rendered on the server: 100 invested at the start of the window, grown by each
// week's return. Fund in black, benchmark in blue, similar funds dashed grey. No chart library.
import { isNum } from './format';

function grow(rows, key) {
  let v = 100;
  const pts = [v];
  for (const r of rows) {
    v = isNum(r[key]) ? v * (1 + r[key] / 100) : v;
    pts.push(v);
  }
  return pts;
}

export default function Sparkline({ rows, label }) {
  const W = 560;
  const H = 120;
  const P = 6;
  const series = [
    { key: 'wow', cls: 'sp-fund', stroke: '#111', width: 2.5, dash: null },
    { key: 'bm_wow', cls: 'sp-bm', stroke: '#1d4ed8', width: 2, dash: null },
    { key: 'cat_wow', cls: 'sp-cat', stroke: '#4d4d48', width: 1.5, dash: '4 3' },
  ].map((s) => ({ ...s, pts: grow(rows, s.key) }));
  const all = series.flatMap((s) => s.pts);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const n = rows.length;
  const x = (i) => P + (i * (W - 2 * P)) / Math.max(n, 1);
  const y = (v) => P + ((hi - v) * (H - 2 * P)) / span;
  const base = y(100);
  const last = series[0].pts[series[0].pts.length - 1];
  const summary = `${label}: 100 rupees at the start of the window would be ${last.toFixed(2)} now, against ${series[1].pts[
    n
  ].toFixed(2)} for the benchmark and ${series[2].pts[n].toFixed(2)} for similar funds.`;
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={summary}
      data-testid="history-sparkline"
      preserveAspectRatio="none"
    >
      <line x1={P} x2={W - P} y1={base} y2={base} stroke="#cfcfc8" strokeWidth="1" />
      {series
        .slice()
        .reverse()
        .map((s) => (
          <polyline
            key={s.key}
            className={s.cls}
            points={s.pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
            fill="none"
            stroke={s.stroke}
            strokeWidth={s.width}
            strokeDasharray={s.dash || undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
    </svg>
  );
}
