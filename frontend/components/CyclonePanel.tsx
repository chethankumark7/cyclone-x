'use client';

import { Activity, ExternalLink, RefreshCw, TriangleAlert, Wind, X } from 'lucide-react';
import { fmtTime, windCategoryColor } from '@/lib/scales';
import type { ActiveCycloneDetail } from '@/lib/types';

interface Props {
  detail: ActiveCycloneDetail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
}

export default function CyclonePanel({ detail, loading, error, onClose, onRetry }: Props) {
  if (loading && !detail) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow text-amber-300">Active cyclone · Official advisory</p>
            <h2 className="mt-0.5 text-sm font-semibold text-slate-100">Loading GDACS advisory…</h2>
          </div>
          <RefreshCw className="h-4 w-4 animate-spin text-slate-400" />
        </div>
        <div className="space-y-2 p-4">
          <div className="h-16 animate-pulse rounded-lg bg-white/[0.04]" />
          <div className="h-24 animate-pulse rounded-lg bg-white/[0.04]" />
        </div>
      </section>
    );
  }
  if (error && !detail) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow text-amber-300">Active cyclone · Official advisory</p>
            <h2 className="mt-0.5 text-sm font-semibold text-slate-100">Cyclone advisory unavailable</h2>
          </div>
          <button type="button" className="btn !px-2 !py-1.5" onClick={onClose} aria-label="Close cyclone panel">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="space-y-3 p-4 text-sm text-slate-400">
          <p className="flex gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" /> {error}
          </p>
          <button type="button" className="btn" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" /> Retry GDACS request
          </button>
        </div>
      </section>
    );
  }
  if (!detail) return null;

  const cur = detail.current;
  const color = windCategoryColor(cur.category?.code);
  const pressure = cur.pressure_hpa != null ? `${cur.pressure_hpa} hPa` : 'Not supplied';

  return (
    <section className="panel overflow-hidden">
      <div className="panel-head">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-1.5 text-amber-300">
            <Activity className="h-3 w-3" /> Live system · Official advisory
          </p>
          <h2 className="mt-0.5 flex items-center gap-2 truncate text-base font-semibold text-slate-50">
            <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
            {detail.name}
          </h2>
          <p className="mono mt-0.5 text-[10px] text-slate-500">GDACS event {detail.id}</p>
        </div>
        <button type="button" className="btn !px-2 !py-1.5" onClick={onClose} aria-label="Close cyclone panel">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-4 py-2.5">
        <span className="chip" style={{ borderColor: `${color}55`, color }}>
          {cur.category?.label}
        </span>
        {detail.alert_level && <span className="chip border-amber-400/35 text-amber-200">{detail.alert_level} alert</span>}
        <span className="chip border-sky-400/25 text-sky-200">Observed + official forecast</span>
        {detail.provenance?.stale && <span className="chip border-amber-400/40 text-amber-300">Stale cache</span>}
      </div>

      <div className="grid grid-cols-2 gap-px border-b border-white/[0.06] bg-white/[0.05]">
        <div className="bg-ink-850 px-4 py-3">
          <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Max sustained wind</p>
          <p className="mono mt-1 flex items-baseline gap-1.5 text-xl font-semibold text-slate-50">
            <Wind className="h-4 w-4 self-center text-slate-400" />
            {cur.wind_kt != null ? Math.round(cur.wind_kt) : '—'}
            <span className="text-[11px] font-normal text-slate-400">kt</span>
          </p>
          <p className="mono text-[10px] text-slate-500">{cur.wind_kmh != null ? `${Math.round(cur.wind_kmh)} km/h` : '—'} · reported</p>
        </div>
        <div className="bg-ink-850 px-4 py-3">
          <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Position</p>
          <p className="mono mt-1 text-xl font-semibold text-slate-50">
            {cur.lat.toFixed(2)}°, {cur.lon.toFixed(2)}°
          </p>
          <p className="text-[10px] text-slate-500">{cur.lat >= 0 ? 'N' : 'S'} / {cur.lon >= 0 ? 'E' : 'W'}</p>
        </div>
        <div className="bg-ink-850 px-4 py-3">
          <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Report time</p>
          <p className="mono mt-1 text-xs text-slate-200">{fmtTime(cur.valid_at)}</p>
          <p className="mt-0.5 text-[10px] text-slate-500">{cur.kind}</p>
        </div>
        <div className="bg-ink-850 px-4 py-3">
          <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Central pressure</p>
          <p className="mono mt-1 text-xs text-slate-200">{pressure}</p>
          <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{cur.pressure_hpa == null ? cur.pressure_note || 'Not included in the GDACS feed.' : 'Official advisory value'}</p>
        </div>
      </div>

      <div className="border-b border-white/[0.06] px-4 py-3">
        <p className="eyebrow mb-1.5">Movement</p>
        {detail.movement ? (
          <>
            <p className="mono text-sm text-slate-100">
              Toward {detail.movement.direction_text} ({Math.round(detail.movement.direction_deg)}°) at {detail.movement.speed_kmh.toFixed(1)} km/h
            </p>
            <p className="mt-1 text-[10px] leading-snug text-slate-500">
              {detail.movement.speed_kt.toFixed(1)} kt · {detail.movement.note}
            </p>
          </>
        ) : (
          <p className="text-xs text-slate-500">Movement unavailable — fewer than two observed track points.</p>
        )}
      </div>

      <div className="px-4 py-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="eyebrow">Track & forecast</p>
          <span className="chip border-amber-400/30 text-amber-200">Official forecast</span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg border border-white/[0.06] bg-ink-900/60 px-3 py-2">
            <p className="text-slate-500">Observed track</p>
            <p className="mono mt-0.5 text-sm font-semibold text-sky-300">{detail.observed_track.length} points</p>
            <p className="mt-0.5 text-[10px] text-slate-500">{detail.observed_track.length ? `${fmtTime(detail.observed_track[0].time)} → ${fmtTime(detail.observed_track[detail.observed_track.length - 1].time)}` : 'None parsed'}</p>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-ink-900/60 px-3 py-2">
            <p className="text-slate-500">Forecast track</p>
            <p className="mono mt-0.5 text-sm font-semibold text-amber-300">{detail.forecast_track.length} points</p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              {detail.forecast_track.length ? `Out to ${fmtTime(detail.forecast_track[detail.forecast_track.length - 1].time)}` : 'No forecast points supplied'}
            </p>
          </div>
        </div>
        {detail.forecast_track.length > 0 && (
          <div className="mt-2 overflow-hidden rounded-lg border border-white/[0.06]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-white/[0.03] text-[10px] uppercase tracking-[0.08em] text-slate-500">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Forecast valid</th>
                  <th className="px-3 py-1.5 font-medium">Lat</th>
                  <th className="px-3 py-1.5 font-medium">Lon</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.045]">
                {detail.forecast_track.map((p, i) => (
                  <tr key={`${p.time}-${i}`}>
                    <td className="mono px-3 py-1.5 text-slate-300">{fmtTime(p.time)}</td>
                    <td className="mono px-3 py-1.5 text-slate-200">{p.lat.toFixed(2)}°</td>
                    <td className="mono px-3 py-1.5 text-slate-200">{p.lon.toFixed(2)}°</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[10px] leading-snug text-slate-500">
          {detail.cones.length > 0
            ? 'The official GDACS forecast cone is drawn on the globe as a translucent amber polygon.'
            : 'GDACS did not supply a forecast cone for this event; no uncertainty cone is drawn.'}
        </p>
      </div>

      {detail.provenance?.warnings?.length > 0 && (
        <div className="mx-4 mb-3 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2 text-[10px] text-amber-200">
          {detail.provenance.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}

      <div className="border-t border-white/[0.06] bg-ink-900/60 px-4 py-3 text-[10px] leading-relaxed text-slate-500">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>Retrieved: <span className="mono text-slate-400">{fmtTime(detail.provenance?.retrieved_at)}</span></span>
          <span>Advisory updated: <span className="mono text-slate-400">{fmtTime(detail.provenance?.updated_at)}</span></span>
          {detail.provenance?.list_url && (
            <a className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200" href={detail.provenance.list_url} target="_blank" rel="noreferrer">
              GDACS event <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        <p className="mt-1.5">{detail.provenance?.note} Track and forecast geometry are official advisory data from GDACS; they are not CYCLONE-X model predictions.</p>
      </div>
    </section>
  );
}
