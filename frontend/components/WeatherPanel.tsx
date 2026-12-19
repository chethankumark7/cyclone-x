'use client';

import { ArrowUp, Clock, Database, MapPin, RefreshCw, TriangleAlert } from 'lucide-react';
import Sparkline from './Sparkline';
import { clamp, fmtTime } from '@/lib/scales';
import type { WeatherParam, WeatherResponse } from '@/lib/types';

interface Props {
  weather: WeatherResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

const STYLE: Record<string, { color: string; pair: [number, number] }> = {
  temperature_2m: { color: '#fb923c', pair: [-5, 45] },
  relative_humidity_2m: { color: '#38bdf8', pair: [0, 100] },
  wind_speed_10m: { color: '#22d3ee', pair: [0, 120] },
  surface_pressure: { color: '#c4b5fd', pair: [950, 1040] },
  precipitation: { color: '#60a5fa', pair: [0, 20] },
  cloud_cover: { color: '#cbd5e1', pair: [0, 100] },
  sea_surface_temperature: { color: '#fb7185', pair: [15, 35] },
  wave_height: { color: '#7dd3fc', pair: [0, 8] },
  vertical_wind_shear: { color: '#fbbf24', pair: [0, 50] },
  relative_humidity_700hPa: { color: '#2dd4bf', pair: [0, 100] },
  visibility: { color: '#86efac', pair: [0, 20] },
};

function toneFor(key: string, value: number): string {
  const s = STYLE[key];
  if (!s) return '#94a3b8';
  if (key === 'vertical_wind_shear') {
    // low shear is favourable for tropical cyclones, high shear is hostile
    return value < 10 ? '#34d399' : value < 20 ? '#fbbf24' : '#fb7185';
  }
  const t = clamp((value - s.pair[0]) / (s.pair[1] - s.pair[0]), 0, 1);
  return t > 0.85 ? '#fb7185' : t > 0.65 ? '#fbbf24' : s.color;
}

function ParamRow({ p }: { p: WeatherParam }) {
  const isDirection = p.key === 'wind_direction_10m';
  const style = STYLE[p.key] || { color: '#94a3b8', pair: [p.min ?? 0, p.max ?? 100] };
  const range: [number, number] = p.min != null && p.max != null && p.max > p.min ? [p.min, p.max] : style.pair;
  const pct = p.available && p.value != null ? clamp(((p.value - range[0]) / (range[1] - range[0])) * 100, 2, 100) : 0;
  const tone = p.available && p.value != null ? toneFor(p.key, p.value) : '#64748b';
  return (
    <div className="px-4 py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] font-medium text-slate-300">{p.label}</span>
        {p.available && p.value != null ? (
          <span className="mono flex items-center gap-1.5 text-[13px] font-semibold text-slate-50">
            {isDirection && p.value != null && (
              <ArrowUp className="h-3.5 w-3.5 text-sky-300" style={{ transform: `rotate(${p.value}deg)` }} aria-hidden />
            )}
            {p.display}
            <span className="text-[11px] font-normal text-slate-400">{isDirection ? '' : p.unit}</span>
          </span>
        ) : (
          <span className="chip border-slate-600/60 text-slate-400" title={p.unavailable_reason || undefined}>
            Unavailable
          </span>
        )}
      </div>
      {p.available && p.value != null && !isDirection && p.key!=="vorticity" && (
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: tone }} />
        </div>
      )}
      {isDirection && p.available && p.direction_text && (
        <p className="mt-0.5 text-[10px] text-slate-500">Wind blowing from {p.direction_text} · meteorological direction</p>
      )}
      <p className="mt-1 text-[10px] text-slate-400">{p.source} · {p.valid_at?fmtTime(p.valid_at):'Time unavailable'}</p>
      {!p.available && p.unavailable_reason && (
        <p className="mt-1 text-[10px] leading-snug text-slate-500">{p.unavailable_reason}</p>
      )}
    </div>
  );
}

export default function WeatherPanel({ weather, loading, error, onRetry }: Props) {
  if (loading && !weather) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow text-sky-300">Atmosphere</p>
            <h2 className="mt-0.5 text-sm font-semibold text-slate-100">Loading model fields…</h2>
          </div>
          <RefreshCw className="h-4 w-4 animate-spin text-slate-400" />
        </div>
        <div className="space-y-3 p-4">
          <div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.06]" />
          <div className="h-12 animate-pulse rounded-lg bg-white/[0.04]" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.06]" />
          <div className="h-20 animate-pulse rounded-lg bg-white/[0.04]" />
        </div>
      </section>
    );
  }
  if (error && !weather) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow text-sky-300">Atmosphere</p>
            <h2 className="mt-0.5 text-sm font-semibold text-slate-100">Weather unavailable</h2>
          </div>
          <TriangleAlert className="h-4 w-4 text-amber-400" />
        </div>
        <div className="space-y-3 p-4 text-sm text-slate-400">
          <p>{error}</p>
          <button type="button" className="btn" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" /> Retry request
          </button>
        </div>
      </section>
    );
  }
  if (!weather) return null;

  const params = weather.parameters;
  const find = (key: string) => params.find((p) => p.key === key);
  const keyRows = [find('temperature_2m'), find('wind_speed_10m'), find('sea_surface_temperature') || find('precipitation'), find('cloud_cover')].filter(Boolean) as WeatherParam[];
  const trend = weather.trend;

  return (
    <section className="panel overflow-hidden">
      <div className="panel-head">
        <div className="min-w-0">
          <p className="eyebrow text-sky-300">Atmosphere · Model analysis</p>
          <h2 className="mt-0.5 flex items-center gap-1.5 truncate text-sm font-semibold text-slate-50">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-300" />
            {weather.location.name}
          </h2>
          <p className="mono mt-0.5 text-[10px] text-slate-500">
            {weather.location.lat.toFixed(2)}°, {weather.location.lon.toFixed(2)}° · {weather.location.ocean ? 'Ocean region' : 'Land region'}
            {weather.location.elevation_m != null ? ` · model elevation ${Math.round(weather.location.elevation_m)} m` : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="chip border-sky-400/25 text-sky-200">Open-Meteo</span>
          {weather.stale && <span className="chip border-amber-400/40 text-amber-300">Stale cache</span>}
          {loading && <span className="text-[10px] text-slate-400">Updating…</span>}
        </div>
      </div>

      {weather.history&&<details className="p-3 text-xs text-slate-300"><summary className="cursor-pointer">Previous 24 hours · model history</summary>
      {params.map(p=>weather.history?.[p.key]?.length?<div className="mt-2" key={p.key}>{p.label}<Sparkline values={weather.history[p.key]} color="#38bdf8" unit={p.unit}/></div>:null)}</details>}
      {keyRows.length > 0 && (
        <div className="grid grid-cols-2 gap-px border-b border-white/[0.06] bg-white/[0.05] sm:grid-cols-4 lg:grid-cols-2">
          {keyRows.map((p) => (
            <div key={p.key} className="bg-ink-850 px-3.5 py-3">
              <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">{p.label.replace(' (2 m)', '').replace(' (10 m)', '')}</p>
              {p.available && p.value != null ? (
                <p className="mono mt-1 text-lg font-semibold leading-none text-slate-50">
                  {p.display}
                  <span className="ml-1 text-[11px] font-normal text-slate-400">{p.unit}</span>
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500">Unavailable</p>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="border-b border-white/[0.06] px-4 py-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500">
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3" /> Valid: <span className="mono text-slate-300">{fmtTime(weather.time.valid_at)}</span>
          </span>
          <span className="flex items-center gap-1">
            <Database className="h-3 w-3" /> Retrieved: <span className="mono text-slate-300">{fmtTime(weather.time.retrieved_at)}</span>
          </span>
        </div>
      </div>

      <div className="divide-y divide-white/[0.045]">
        {params.map((p) => (
          <ParamRow key={p.key} p={p} />
        ))}
      </div>

      <div className="border-t border-white/[0.06] px-4 py-3.5">
        <div className="mb-2 flex items-center justify-between">
          <p className="eyebrow">Next 24 h · hourly model trend</p>
          <span className="text-[10px] text-slate-500">Open-Meteo</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
          <div>
            <p className="mb-1 text-[11px] text-slate-400">Temperature (°C)</p>
            <Sparkline values={trend.temperature_c} color="#fb923c" unit="°C" />
          </div>
          <div>
            <p className="mb-1 text-[11px] text-slate-400">Wind (km/h)</p>
            <Sparkline values={trend.wind_kmh} color="#22d3ee" unit="km/h" />
          </div>
          <div>
            <p className="mb-1 text-[11px] text-slate-400">Precipitation (mm)</p>
            <Sparkline values={trend.precipitation_mm} color="#60a5fa" unit="mm" />
          </div>
        </div>
      </div>

      <div className="border-t border-white/[0.06] bg-ink-900/60 px-4 py-3 text-[10px] leading-relaxed text-slate-500">
        {weather.note} Air temperature, humidity, wind, pressure, precipitation and cloud cover are Open-Meteo model values (best match
        grid cell). Sea-surface temperature and wave height come from the Open-Meteo Marine API only when an ocean context is selected.
        Vertical wind shear is derived from model 200–850 hPa winds. Retrieval time is shown separately from the model valid time.
      </div>
    </section>
  );
}
