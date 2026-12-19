'use client';

import { CheckCircle2, Crosshair, Info, Route, Sprout, TrendingUp, XCircle } from 'lucide-react';
import { fmtShortTime, fmtTime } from '@/lib/scales';
import type { ModelMeta, PredictionBlock } from '@/lib/types';

interface Props {
  predictions: { genesis: PredictionBlock; track: PredictionBlock; intensity: PredictionBlock };
}

function fmtNum(v: unknown, digits = 1): string {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}

function ModelFooter({ model, metricLine }: { model?: ModelMeta; metricLine?: string }) {
  if (!model) return null;
  return (
    <div className="mt-auto border-t border-white/[0.06] bg-ink-900/60 px-4 py-3 text-[10px] leading-relaxed text-slate-500">
      <p>
        <span className="text-slate-400">{model.model}</span> · {model.version} · {model.kind.replace(/_/g, ' ')}
      </p>
      {metricLine && <p className="mono mt-1 text-slate-400">{metricLine}</p>}
      {model.notes && <p className="mt-1">{model.notes}</p>}
    </div>
  );
}

function Unavailable({ reason }: { reason?: string }) {
  return (
    <div className="flex-1 p-4">
      <div className="flex gap-2.5 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3 text-xs leading-relaxed text-slate-400">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
        <div>
          <p className="font-medium text-slate-300">Not available for this input</p>
          <p className="mt-1">{reason || 'The provider returned no output and no reason.'}</p>
        </div>
      </div>
    </div>
  );
}

function GenesisCard({ p }: { p: PredictionBlock }) {
  const m = p.model?.metrics || {};
  const metricLine =
    m.test_auc != null
      ? `Held-out (${m.test_years}): AUC ${Number(m.test_auc).toFixed(3)} · Brier ${Number(m.test_brier).toFixed(3)} · n = ${m.n_test}`
      : undefined;
  const v = p.validation_at_analysis_time;
  return (
    <article className="panel flex flex-col overflow-hidden">
      <div className="panel-head">
        <div>
          <p className="eyebrow text-sky-300">A · Genesis prediction</p>
          <h3 className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-50">
            <Sprout className="h-3.5 w-3.5 text-emerald-300" /> Will it become a tropical cyclone?
          </h3>
        </div>
        <span className="chip border-amber-400/35 text-amber-200">Experimental</span>
      </div>
      {!p.available ? (
        <Unavailable reason={p.reason} />
      ) : (
        <div className="flex-1 space-y-3 p-4">
          <div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="mono text-4xl font-bold leading-none text-slate-50">
                  {fmtNum(p.probability_percent, 1)}
                  <span className="ml-0.5 text-lg text-slate-400">%</span>
                </p>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Probability of reaching 34 kt within the next {p.horizon_hours ?? 24} h
                </p>
              </div>
              <span className="chip border-amber-400/30 text-amber-200">{p.horizon_hours ?? 24} h window</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/[0.06]">
              <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-300" style={{ width: `${Math.max(2, Math.min(100, Number(p.probability_percent) || 0))}%` }} />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">{p.event}</p>
          </div>

          {v && (
            <div className={`rounded-lg border px-3 py-2.5 text-[11px] ${v.available ? (v.developed ? 'border-emerald-400/25 bg-emerald-400/[0.06]' : 'border-sky-400/25 bg-sky-400/[0.05]') : 'border-white/[0.07] bg-white/[0.02]'}`}>
              <p className="eyebrow mb-1 flex items-center gap-1.5 text-slate-300">
                {v.available ? (v.developed ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> : <XCircle className="h-3.5 w-3.5 text-sky-300" />) : <Info className="h-3.5 w-3.5" />}
                Actual outcome · verification only
              </p>
              {v.available ? (
                <>
                  <p className="text-slate-200">
                    Outcome: <span className="font-semibold">{v.developed ? 'reached 34 kt' : 'did not reach 34 kt'}</span> by {fmtTime(v.actual_time)}
                    {v.actual_wind_kt != null ? ` (actual wind ${fmtNum(v.actual_wind_kt, 0)} kt)` : ''}.
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{v.note}</p>
                </>
              ) : (
                <p className="text-slate-400">{v.reason || v.note || 'No later best-track data exists for this window.'}</p>
              )}
            </div>
          )}

          {Array.isArray(p.evidence) && p.evidence.length > 0 && (
            <div>
              <p className="eyebrow mb-1.5">Supporting evidence · model inputs</p>
              <ul className="space-y-1 text-[11px] leading-relaxed text-slate-300">
                {p.evidence.map((e: string, i: number) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                    {e}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {p.uncertainty?.note && (
            <p className="rounded-md border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[10px] leading-relaxed text-slate-500">
              <span className="font-medium text-slate-400">Uncertainty: </span>
              {p.uncertainty.note}
            </p>
          )}
        </div>
      )}
      <ModelFooter model={p.model} metricLine={metricLine} />
    </article>
  );
}

function TrackCard({ p }: { p: PredictionBlock }) {
  const m = p.model?.metrics || {};
  const h24 = m['24'];
  const h48 = m['48'];
  const metricLine =
    h24 && h48
      ? `Held-out (${m.test_years}): mean position error ${fmtNum(h24.test_mean_position_error_km_model, 0)} km at +24 h and ${fmtNum(h48.test_mean_position_error_km_model, 0)} km at +48 h (persistence ${fmtNum(h24.test_mean_position_error_km_persistence, 0)} / ${fmtNum(h48.test_mean_position_error_km_persistence, 0)} km)`
      : undefined;
  return (
    <article className="panel flex flex-col overflow-hidden">
      <div className="panel-head">
        <div>
          <p className="eyebrow text-sky-300">B · Track prediction</p>
          <h3 className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-50">
            <Route className="h-3.5 w-3.5 text-amber-300" /> Where will it move?
          </h3>
        </div>
        <span className="chip border-amber-400/35 text-amber-200">Experimental</span>
      </div>
      {!p.available ? (
        <Unavailable reason={p.reason} />
      ) : (
        <div className="flex-1 space-y-3 p-4">
          {p.movement && (
            <p className="rounded-md border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] leading-snug text-slate-300">
              Forecast motion toward <span className="font-semibold text-slate-100">{p.movement.direction_text} ({fmtNum(p.movement.direction_deg, 0)}°)</span> at{' '}
              <span className="mono text-slate-100">{fmtNum(p.movement.speed_kmh, 1)} km/h</span> ({fmtNum(p.movement.speed_kt, 1)} kt). <span className="text-slate-500">{p.movement.note}</span>
            </p>
          )}
          <div className="space-y-2">
            {(p.horizons || []).map((h: any) => (
              <div key={h.hours} className="rounded-lg border border-white/[0.07] bg-ink-900/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="chip border-amber-400/30 text-amber-200">+{h.hours} h</span>
                  <span className="mono text-[10px] text-slate-400">{fmtShortTime(h.valid_at)}</span>
                </div>
                <div className="mono mt-2 flex items-baseline gap-2 text-lg font-semibold text-slate-50">
                  <Crosshair className="h-4 w-4 self-center text-amber-300" />
                  {fmtNum(h.lat, 2)}°, {fmtNum(h.lon, 2)}°
                </div>
                <p className="mt-1 text-[10px] leading-snug text-slate-500">
                  Historical mean error {fmtNum(h.uncertainty_radius_km, 0)} km — mean held-out position error, not a calibrated cone.
                </p>
                {h.actual ? (
                  <div className="mt-2 rounded-md border border-emerald-400/20 bg-emerald-400/[0.05] px-2.5 py-1.5 text-[10px] leading-snug text-slate-300">
                    <span className="font-semibold text-emerald-300">Actual +{h.hours} h:</span>{' '}
                    {fmtNum(h.actual.lat, 2)}°, {fmtNum(h.actual.lon, 2)}° · position error{' '}
                    <span className="mono font-semibold text-slate-100">{fmtNum(h.actual.error_km, 0)} km</span>
                  </div>
                ) : (
                  <p className="mt-2 text-[10px] text-slate-500">No best-track point near this valid time exists for verification.</p>
                )}
              </div>
            ))}
          </div>
          <p className="text-[10px] leading-relaxed text-slate-500">
            The amber dashed track and the error-radius circles on the globe are CYCLONE-X experimental outputs. They are separate from any official advisory.
          </p>
        </div>
      )}
      <ModelFooter model={p.model} metricLine={metricLine} />
    </article>
  );
}

function IntensityCard({ p }: { p: PredictionBlock }) {
  const m = p.model?.metrics || {};
  const h24 = m['24'];
  const h48 = m['48'];
  const metricLine =
    h24 && h48
      ? `Held-out (${m.test_years}): MAE ${fmtNum(h24.test_mae_kt_model, 1)} kt at +24 h and ${fmtNum(h48.test_mae_kt_model, 1)} kt at +48 h (persistence ${fmtNum(h24.test_mae_kt_persistence, 1)} / ${fmtNum(h48.test_mae_kt_persistence, 1)} kt)`
      : undefined;
  const trendTone = (trend?: string) =>
    trend === 'strengthening' ? 'border-rose-400/35 text-rose-200' : trend === 'weakening' ? 'border-sky-400/35 text-sky-200' : 'border-slate-500/40 text-slate-300';
  return (
    <article className="panel flex flex-col overflow-hidden">
      <div className="panel-head">
        <div>
          <p className="eyebrow text-sky-300">C · Intensity prediction</p>
          <h3 className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-slate-50">
            <TrendingUp className="h-3.5 w-3.5 text-rose-300" /> Will it strengthen or weaken?
          </h3>
        </div>
        <span className="chip border-amber-400/35 text-amber-200">Experimental</span>
      </div>
      {!p.available ? (
        <Unavailable reason={p.reason} />
      ) : (
        <div className="flex-1 space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <div className="min-w-[96px] flex-1 rounded-lg border border-white/[0.07] bg-ink-900/50 px-3 py-2">
              <p className="text-[10px] uppercase tracking-[0.08em] text-slate-500">Current wind</p>
              <p className="mono mt-1 text-xl font-semibold text-slate-50">
                {fmtNum(p.current_wind_kt, 0)} <span className="text-[11px] font-normal text-slate-400">kt</span>
              </p>
            </div>
            <div className="min-w-[96px] flex-1 rounded-lg border border-white/[0.07] bg-ink-900/50 px-3 py-2">
              <p className="text-[10px] uppercase tracking-[0.08em] text-slate-500">Current</p>
              <p className="mono mt-1 text-xl font-semibold text-slate-50">
                {fmtNum(p.current_wind_kmh, 0)} <span className="text-[11px] font-normal text-slate-400">km/h</span>
              </p>
            </div>
          </div>
          <div className="space-y-2">
            {(p.horizons || []).map((h: any) => (
              <div key={h.hours} className="rounded-lg border border-white/[0.07] bg-ink-900/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="chip border-amber-400/30 text-amber-200">+{h.hours} h</span>
                  <span className={`chip ${trendTone(h.trend)}`}>{h.trend_label || h.trend || 'stable'}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="mono text-2xl font-semibold leading-none text-slate-50">{fmtNum(h.wind_kt, 1)}</span>
                  <span className="text-[11px] text-slate-400">kt · {fmtNum(h.wind_kmh, 0)} km/h</span>
                  <span className="mono text-[11px] text-slate-400">
                    ({Number(h.delta_kt) >= 0 ? '+' : ''}
                    {fmtNum(h.delta_kt, 1)} kt)
                  </span>
                </div>
                <p className="mono mt-1 text-[10px] text-slate-500">
                  Valid {fmtShortTime(h.valid_at)} · historical MAE {fmtNum(h.uncertainty_kt, 1)} kt (held-out MAE, not a prediction interval)
                </p>
                {h.actual ? (
                  <div className="mt-2 rounded-md border border-emerald-400/20 bg-emerald-400/[0.05] px-2.5 py-1.5 text-[10px] leading-snug text-slate-300">
                    <span className="font-semibold text-emerald-300">Actual +{h.hours} h:</span>{' '}
                    {fmtNum(h.actual.wind_kt, 0)} kt · error{' '}
                    <span className="mono font-semibold text-slate-100">
                      {Number(h.actual.error_kt) >= 0 ? '+' : ''}
                      {fmtNum(h.actual.error_kt, 1)} kt
                    </span>
                  </div>
                ) : (
                  <p className="mt-2 text-[10px] text-slate-500">No best-track point near this valid time exists for verification.</p>
                )}
                <p className="mt-1.5 text-[10px] text-slate-500">
                  {h.category?.label} · Central pressure: <span className="text-slate-400">{h.pressure_hpa != null ? `${h.pressure_hpa} hPa` : 'not predicted'}</span>
                  {h.pressure_hpa == null && h.pressure_note ? ` — ${h.pressure_note}` : ''}
                </p>
              </div>
            ))}
          </div>
          <p className="text-[10px] leading-relaxed text-slate-500">{p.note}</p>
        </div>
      )}
      <ModelFooter model={p.model} metricLine={metricLine} />
    </article>
  );
}

export default function PredictionCards({ predictions }: Props) {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <GenesisCard p={predictions.genesis} />
      <TrackCard p={predictions.track} />
      <IntensityCard p={predictions.intensity} />
    </div>
  );
}
