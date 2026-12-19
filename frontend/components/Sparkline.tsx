'use client';

interface Props {
  values: (number | null)[];
  color?: string;
  unit?: string;
  height?: number;
}

export default function Sparkline({ values, color = '#38bdf8', unit = '', height = 38 }: Props) {
  const pts = values.map((v, i) => ({ i, v })).filter((p): p is { i: number; v: number } => typeof p.v === 'number' && Number.isFinite(p.v));
  if (pts.length < 2) {
    return <div className="flex h-[38px] items-center text-[11px] text-slate-500">Trend unavailable</div>;
  }
  const W = 240;
  const H = height;
  const pad = 4;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  const span = hi - lo || 1;
  const n = values.length > 1 ? values.length - 1 : 1;
  const coords = pts.map((p) => {
    const x = pad + (p.i / n) * (W - pad * 2);
    const y = H - pad - ((p.v - lo) / span) * (H - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${pad},${H - pad} ${line} ${coords[coords.length - 1][0].toFixed(1)},${H - pad}`;
  const last = coords[coords.length - 1];
  const fmt = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toString() : v.toFixed(1));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Trend from ${fmt(lo)} to ${fmt(hi)} ${unit}`}>
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="rgba(125,163,204,0.14)" strokeWidth="1" />
        <line x1={pad} y1={pad} x2={W - pad} y2={pad} stroke="rgba(125,163,204,0.08)" strokeWidth="1" strokeDasharray="2 3" />
        <polygon points={area} fill={color} opacity="0.09" />
        <polyline points={line} fill="none" stroke={color} strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={last[0]} cy={last[1]} r="2.4" fill={color} />
      </svg>
      <div className="mono mt-0.5 flex justify-between text-[10px] text-slate-500">
        <span>
          {fmt(lo)}–{fmt(hi)} {unit}
        </span>
        <span>hour 0 → 23</span>
      </div>
    </div>
  );
}
