'use client';

export type ChartSlice = { label: string; value: number; color: string };

function totalOf(slices: ChartSlice[]) {
  return slices.reduce((s, x) => s + x.value, 0) || 1;
}

/** Full donut / pie with legend */
export function DonutChart({
  slices,
  size = 240,
  thickness = 42,
  centerLabel,
  centerSub,
}: {
  slices: ChartSlice[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerSub?: string;
}) {
  const total = totalOf(slices);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const cx = size / 2;
  const cy = size / 2;

  return (
    <div className="chart-donut">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Donut chart">
        <circle
          className="chart-donut-track"
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          strokeWidth={thickness}
        />
        {slices
          .filter((s) => s.value > 0)
          .map((s) => {
            const len = (s.value / total) * c;
            const el = (
              <circle
                key={s.label}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={thickness}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
                transform={`rotate(-90 ${cx} ${cy})`}
              />
            );
            offset += len;
            return el;
          })}
        {centerLabel != null && (
          <>
            <text
              x={cx}
              y={cy - (centerSub ? 6 : 0)}
              textAnchor="middle"
              dominantBaseline="middle"
              className="chart-center-n"
            >
              {centerLabel}
            </text>
            {centerSub && (
              <text x={cx} y={cy + 16} textAnchor="middle" className="chart-center-sub">
                {centerSub}
              </text>
            )}
          </>
        )}
      </svg>
      <ul className="chart-legend">
        {slices.map((s) => (
          <li key={s.label}>
            <span className="chart-swatch" style={{ background: s.color }} />
            <span className="chart-legend-label">{s.label}</span>
            <strong>{s.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Vertical bar chart — full width */
export function BarChart({
  items,
  height = 220,
  valueFormat,
}: {
  items: ChartSlice[];
  height?: number;
  valueFormat?: (n: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const fmt = valueFormat || ((n: number) => String(n));
  if (!items.length) return <p className="muted">No data</p>;

  return (
    <div className="chart-bars" style={{ minHeight: height }}>
      {items.map((item) => {
        const pct = (item.value / max) * 100;
        return (
          <div key={item.label} className="chart-bar-col" title={`${item.label}: ${fmt(item.value)}`}>
            <div className="chart-bar-val">{fmt(item.value)}</div>
            <div className="chart-bar-track">
              <div
                className="chart-bar-fill"
                style={{ height: `${pct}%`, background: item.color }}
              />
            </div>
            <div className="chart-bar-label">{item.label}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Ranked headcount rows — coral leaderboard style */
export function RankChart({
  items,
  valueFormat,
}: {
  items: ChartSlice[];
  valueFormat?: (n: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const sum = items.reduce((s, i) => s + i.value, 0) || 1;
  const fmt = valueFormat || ((n: number) => String(n));
  if (!items.length) return <p className="muted">No data</p>;

  return (
    <div className="chart-rank">
      {items.map((item, i) => {
        const pct = Math.max(8, (item.value / max) * 100);
        const share = Math.round((item.value / sum) * 100);
        return (
          <div key={item.label} className="chart-rank-row" title={`${item.label}: ${fmt(item.value)}`}>
            <span className={`chart-rank-n ${i < 3 ? 'top' : ''}`}>{i + 1}</span>
            <div className="chart-rank-body">
              <div className="chart-rank-meta">
                <span className="chart-rank-label">{item.label}</span>
                <span className="chart-rank-share">{share}%</span>
              </div>
              <div className="chart-rank-track">
                <div
                  className="chart-rank-fill"
                  style={{
                    width: `${pct}%`,
                    background: `linear-gradient(90deg, ${item.color} 0%, color-mix(in srgb, ${item.color} 55%, #d4a45a) 100%)`,
                  }}
                />
              </div>
            </div>
            <strong className="chart-rank-val">{fmt(item.value)}</strong>
          </div>
        );
      })}
    </div>
  );
}

/** Horizontal bars — full width */
export function HBarChart({
  items,
  valueFormat,
}: {
  items: ChartSlice[];
  valueFormat?: (n: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const fmt = valueFormat || ((n: number) => String(n));
  if (!items.length) return <p className="muted">No data</p>;

  return (
    <div className="chart-hbars">
      {items.map((item) => {
        const pct = (item.value / max) * 100;
        return (
          <div key={item.label} className="chart-hbar-row">
            <div className="chart-hbar-label">{item.label}</div>
            <div className="chart-hbar-track">
              <div
                className="chart-hbar-fill"
                style={{ width: `${pct}%`, background: item.color }}
              />
            </div>
            <div className="chart-hbar-val">{fmt(item.value)}</div>
          </div>
        );
      })}
    </div>
  );
}
