'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ChevronLeft, ChevronRight, Clock, ImageIcon, Info, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import GlobeView, {
  type GlobeCone, type GlobeFocus, type GlobeMarker, type GlobeOverlayPoint, type GlobePath,
} from '@/components/GlobeView';
import StormPlayback from './StormPlayback'
import PredictionCards from './PredictionCards';
import { apiGet, errorMessage } from '@/lib/api';
import { clamp, fmtShortTime, fmtTime, kmCircleRing, windCategoryColor } from '@/lib/scales';
import type { HistoricalDetail, HistoricalListResponse, StormSummary } from '@/lib/types';

const QUICK_NAMES = ['Remal', 'Mocha', 'Biparjoy', 'Dana', 'Ragasa', 'Melissa'];

interface Props {
  variant: 'historical' | 'simulation';
}

interface CropState {
  url: string | null;
  loading: boolean;
  error: string | null;
  date: string | null;
}

export default function ReplayLab({ variant }: Props) {
  const [countries, setCountries] = useState<any[]>([]);
  const [storms, setStorms] = useState<StormSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [browse,library]=useState(false)
  const [query, setQuery] = useState('');
  const [basinFilter, setBasinFilter] = useState<'NI' | 'ALL'>('NI');

  const [selectedSid, setSelectedSid] = useState<string | null>(null);
  const [analysisIndex, setAnalysisIndex] = useState<number | null>(null);
  const [detail, setDetail] = useState<HistoricalDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [focus, setFocus] = useState<GlobeFocus | null>(null);
  const [crop, setCrop] = useState<CropState>({ url: null, loading: false, error: null, date: null });
  const lastFocusedSid = useRef<string | null>(null);

  const chooseStorm = useCallback((sid: string) => {
    library(false);setSelectedSid(sid);
    setAnalysisIndex(null);
    setDetail(null);
    setDetailError(null);
  }, []);

  // Countries for the lab globe.
  useEffect(() => {
    let cancelled = false;
    fetch('/geo/countries.json')
      .then((r) => (r.ok ? r.json() : { features: [] }))
      .then((d) => {
        if (!cancelled) setCountries(Array.isArray(d?.features) ? d.features : []);
      })
      .catch(() => {
        // the globe still works without country outlines
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Historical catalogue.
  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    setListError(null);
    apiGet<HistoricalListResponse>('/cyclones/historical?limit=1000')
      .then((d) => {
        if (!cancelled) setStorms(d.storms || []);
      })
      .catch((e) => {
        if (!cancelled) setListError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Default selection: Remal, else first North Indian Ocean storm, else first storm.
  useEffect(() => {
    if (selectedSid || storms.length === 0) return;
    const remal = storms.find((s) => s.name.toLowerCase() === 'remal');
    const firstNi = storms.find((s) => s.is_indian_ocean);
    const saved=sessionStorage.getItem("cx.sid")
    if(saved&&storms.some(s=>s.sid===saved)){
      chooseStorm(saved)
      if(sessionStorage.getItem("cx.index"))setAnalysisIndex(Number(sessionStorage.getItem("cx.index")))
    }else chooseStorm((remal || firstNi || storms[0]).sid);
  }, [storms, selectedSid, chooseStorm]);

  // Fetch the chosen storm / analysis point. Debounced when the timeline moves.
  useEffect(() => {
    if (!selectedSid) return;
    let cancelled = false;
    const controller=new AbortController()
    const idx = analysisIndex;
    const run = async () => {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const q = idx != null ? `?at_index=${idx}` : '';
        const d = await apiGet<HistoricalDetail>(`/cyclones/historical/${encodeURIComponent(selectedSid)}${q}`,controller.signal);
        if (cancelled) return;
        setDetail(d);
        sessionStorage.setItem("cx.sid",selectedSid)
        sessionStorage.setItem("cx.index",String(d.analysis_index))
        
        if (lastFocusedSid.current !== selectedSid) {
          const pt = d.analysis.analysis_point;
          setFocus((f) => ({ lat: pt.lat, lng: pt.lon, altitude: 1.18, token: (f?.token ?? 0) + 1 }));
          lastFocusedSid.current = selectedSid;
        }
      } catch (e) {
        if (!cancelled) setDetailError(errorMessage(e));
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (idx == null) {
      void run();
    } else {
      timer = setTimeout(() => void run(), 160);
    }
    return () => {
      cancelled = true;
      controller.abort();if (timer) clearTimeout(timer);
    };
  }, [selectedSid, analysisIndex, reloadNonce]);

  const point = detail?.analysis.analysis_point || null;
  const rawIdx = detail?.analysis_index ?? 0;
  const pointDate = point?.time ? point.time.slice(0, 10) : '';
  const pointKey = point ? `${point.lat.toFixed(2)},${point.lon.toFixed(2)},${pointDate}` : '';

  // Historical daily true-colour crop around the analysis point (context only).
  useEffect(() => {
    if (!point || variant !== 'historical') {
      setCrop({ url: null, loading: false, error: null, date: null });
      return;
    }
    let cancelled = false;
    const controller=new AbortController()
    let objectUrl: string | null = null;
    setCrop({ url: null, loading: true, error: null, date: null });
    fetch(`/api/py/satellite/crop?lat=${point.lat.toFixed(3)}&lon=${point.lon.toFixed(3)}&date=${pointDate}&kind=truecolor`,{signal:controller.signal})
      .then(async (r) => {
        if (!r.ok) {
          let msg = `Historical imagery is unavailable (HTTP ${r.status}).`;
          try {
            const j = await r.json();
            if (j?.error?.message) msg = j.error.message;
          } catch {
            // ignore non-JSON body
          }
          throw new Error(msg);
        }
        const date = r.headers.get('X-CycloneX-Date');
        const blob = await r.blob();
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setCrop({ url: objectUrl, loading: false, error: null, date });
      })
      .catch((e) => {
        if (!cancelled) setCrop({ url: null, loading: false, error: errorMessage(e), date: null });
      });
    return () => {
      cancelled = true;
      controller.abort();if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pointKey, variant]); // eslint-disable-line react-hooks/exhaustive-deps

  // Globe layers derived from the current analysis point.
  const globeLayers = useMemo(() => {
    const markers: GlobeMarker[] = [];
    const paths: GlobePath[] = [];
    const cones: GlobeCone[] = [];
    const overlayPoints: GlobeOverlayPoint[] = [];
    if (!detail || !point) return { markers, paths, cones, overlayPoints };
    const a = detail.analysis;
    const idx = detail.analysis_index;

    const full = detail.track.filter((p) => p.lat != null && p.lon != null).map((p) => [p.lat, p.lon] as [number, number]);
    if (full.length > 1) {
      paths.push({ id: 'full-track', name: 'Historical best track · IBTrACS (actual)', points: full, color: 'rgba(96,165,250,0.7)', stroke: 1.1, kind: 'historical' });
    }
    // Actual best-track points after the analysis time, for comparison with the model.
    const after = detail.track
      .slice(idx + 1)
      .filter((p) => p.lat != null && p.lon != null)
      .map((p) => [p.lat, p.lon] as [number, number]);
    if (after.length > 0) {
      paths.push({
        id: 'actual-after', name: 'Actual track after analysis time · IBTrACS (verification)', points: [[point.lat, point.lon], ...after],
        color: '#34d399', stroke: 1.6, kind: 'historical_actual',
      });
    }

    const trackPred: any = a.predictions.track;
    if (trackPred.available && Array.isArray(trackPred.horizons) && trackPred.horizons.length > 0) {
      paths.push({
        id: 'model-track', name: 'CYCLONE-X model track · experimental (not official)', points: [[point.lat, point.lon], ...trackPred.horizons.map((h: any) => [h.lat, h.lon] as [number, number])],
        color: '#fbbf24', stroke: 1.9, dashLength: 0.34, dashGap: 0.24, animateDash: true, kind: 'model',
      });
      for (const h of trackPred.horizons) {
        const r = Number(h.uncertainty_radius_km);
        if (Number.isFinite(r) && r > 0) {
          cones.push({
            id: `cone-${h.hours}`, ring: kmCircleRing(h.lat, h.lon, r), color: 'rgba(245,158,11,0.11)',
            label: `CYCLONE-X +${h.hours} h model position · ±${Math.round(r)} km mean held-out error (not a calibrated cone)`,
          });
        }
        overlayPoints.push({
          lat: h.lat, lng: h.lon, color: '#fbbf24', radius: 0.115,
          label: `CYCLONE-X model +${h.hours} h: ${Number(h.lat).toFixed(2)}°, ${Number(h.lon).toFixed(2)}° · valid ${fmtShortTime(h.valid_at)}`,
        });
      }
    }

    const color = windCategoryColor((point as any).category?.code);
    markers.push({
      id: 'analysis-point', name: detail.meta.name, lat: point.lat, lng: point.lon,
      color: color || '#f59e0b', selected: true, kind: 'analysis', radius: 0.98,
      sublabel: `${point.wind_kt != null ? `${Math.round(Number(point.wind_kt))} kt` : 'wind n/a'} · ${a.analysis_point.category_label || ''} · ${fmtShortTime(point.time)}`,
    });
    return { markers, paths, cones, overlayPoints };
  }, [detail, point]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return storms.filter((s) => {
      if (basinFilter === 'NI' && !s.is_indian_ocean) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.sid.toLowerCase().includes(q) || String(s.season || '').includes(q);
    });
  }, [storms, query, basinFilter]);

  const quickStorms = useMemo(() => QUICK_NAMES.map((n) => storms.find((s) => s.name.toLowerCase() === n.toLowerCase())).filter(Boolean) as StormSummary[], [storms]);

  const selectedStorm = storms.find((s) => s.sid === selectedSid) || null;
  const maxIdx = detail ? Math.max(0, detail.analysis_indices.length - 1) : 0;
  const sliderValue = detail ? clamp(analysisIndex ?? detail.analysis_index, 0, maxIdx) : 0;
  const firstTime = detail ? detail.track[0]?.time : null;
  const lastAnalysisTime = detail ? detail.track[detail.analysis_indices[detail.analysis_indices.length - 1]]?.time : null;
  const observed = detail?.analysis.observed;
  const trackPred: any = detail?.analysis.predictions.track;

  function step(delta: number) {
    if (!detail) return;
    const next = clamp((analysisIndex ?? detail.analysis_index) + delta, 0, maxIdx);
    if (next !== (analysisIndex ?? detail.analysis_index)) setAnalysisIndex(next);
  }

  const isSim = variant === 'simulation';

  return (
    <div className="replay-flow">
      <div className="library-line">
       <button aria-expanded={browse} onClick={()=>library(!browse)}><Archive size={17}/> {listLoading?'Loading archive…':browse?'Close archive':'Change storm'} <span>{storms.length||'—'} records</span></button>
       {quickStorms.slice(0,4).map(s=><button key={s.sid} aria-pressed={s.sid===selectedSid} onClick={()=>{if(s.sid!==selectedSid)chooseStorm(s.sid)}}>{s.name}</button>)}
      </div>
      {(browse||listError)&&<section className="panel library">
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name, season or IBTrACS SID…"
                className="field !pl-8"
                aria-label="Search historical storms"
              />
            </div>
            <div className="flex rounded-lg border border-white/10 bg-ink-950/60 p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setBasinFilter('NI')}
                className={`min-h-[36px] rounded-md px-2.5 py-1.5 transition-colors ${basinFilter === 'NI' ? 'bg-sky-400/15 text-sky-200' : 'text-slate-400 hover:text-slate-200'}`}
              >
                North Indian Ocean
              </button>
              <button
                type="button"
                onClick={() => setBasinFilter('ALL')}
                className={`min-h-[36px] rounded-md px-2.5 py-1.5 transition-colors ${basinFilter === 'ALL' ? 'bg-sky-400/15 text-sky-200' : 'text-slate-400 hover:text-slate-200'}`}
              >
                All basins
              </button>
            </div>
          </div>

          {quickStorms.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="eyebrow mr-1">Quick picks</span>
              {quickStorms.map((s) => (
                <button
                  key={s.sid}
                  type="button"
                  onClick={() => s.sid===selectedSid?library(false):chooseStorm(s.sid)}
                  className={`inline-flex min-h-[36px] items-center rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                    selectedSid === s.sid ? 'border-amber-400/50 bg-amber-400/10 text-amber-100' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-sky-400/35 hover:text-white'
                  }`}
                >
                  {s.name} <span className="mono text-[10px] text-slate-500">{s.season}</span>
                </button>
              ))}
            </div>
          )}

          {listError && (
            <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3 text-xs text-amber-100">
              <p className="flex gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> The historical catalogue is unavailable: {listError}</p>
            </div>
          )}
          {listLoading && storms.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-slate-400"><RefreshCw className="h-3.5 w-3.5 animate-spin" /> Loading IBTrACS catalogue…</div>
          )}
          {storms.length > 0 && (
            <>
              <div className="grid max-h-[148px] grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
                {filtered.slice(0, 60).map((s) => (
                  <button
                    key={s.sid}
                    type="button"
                    onClick={() => s.sid===selectedSid?library(false):chooseStorm(s.sid)}
                    className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      selectedSid === s.sid ? 'border-sky-400/60 bg-sky-400/[0.12]' : 'border-white/[0.07] bg-white/[0.02] hover:border-sky-400/30 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="block truncate text-[11px] font-semibold text-slate-100">{s.name}</span>
                    <span className="mono block truncate text-[9px] text-slate-500">
                      {s.season} · {s.basin} · {Math.round(s.max_wind_kt)} kt
                    </span>
                  </button>
                ))}
                {filtered.length === 0 && <p className="col-span-full py-2 text-xs text-slate-500">No storms match this search.</p>}
              </div>
              <p className="text-[10px] leading-snug text-slate-500">
                Showing {Math.min(60, filtered.length)} of {filtered.length} matching systems ({storms.length} loaded from the last three years of IBTrACS; North Indian
                Ocean list is prioritised). Historical best-track archive — not live data.
              </p>
            </>
          )}
        </div>
      </section>}

      {!selectedSid && !listLoading && !listError && (
        <section className="panel p-8 text-center text-sm text-slate-400">
          <Archive className="mx-auto mb-2 h-5 w-5 text-slate-500" />
          Select a storm from the catalogue to start the {isSim ? 'replay' : 'analysis'}.
        </section>
      )}

      {selectedSid && !detail && detailLoading && (
        <section className="panel flex min-h-[300px] flex-col items-center justify-center gap-3 p-8 text-center">
          <RefreshCw className="h-6 w-6 animate-spin text-sky-300" />
          <p className="text-sm font-medium text-slate-200">Loading {selectedStorm?.name || 'historical storm'} best track and computing models…</p>
          <p className="max-w-md text-xs text-slate-500">The backend reads IBTrACS rows up to the analysis point and runs the genesis, track and intensity baselines.</p>
        </section>
      )}

      {selectedSid && !detail && detailError && !detailLoading && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow text-amber-300">Historical analysis</p>
              <h2 className="mt-0.5 text-sm font-semibold text-slate-100">Could not load this storm</h2>
            </div>
            <TriangleAlert className="h-4 w-4 text-amber-400" />
          </div>
          <div className="space-y-3 p-4 text-sm text-slate-400">
            <p>{detailError}</p>
            <button type="button" className="btn" onClick={() => setReloadNonce((n) => n + 1)}>
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        </section>
      )}

      {detail && point && (
        <div className="study">
          {/* Main column */}
          <div className="min-w-0 space-y-3">
            <StormPlayback key={detail.meta.sid+"-"+rawIdx} detail={detail} countries={countries} layers={globeLayers} focus={focus?{...focus,lat:point.lat,lng:point.lon}:null}/>
            <div className="analysis-title"><div className="kicker">02 &nbsp; / &nbsp; Historical record</div><h2>Storm analysis</h2><p>Move the analysis time to recompute the experimental forecasts.</p></div>
            {/* Timeline */}
            <section className="panel p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow text-sky-300">Analysis point on the best-track timeline</p>
                  <h2 className="mono mt-1 text-base font-semibold text-slate-50">{fmtTime(point.time)}</h2>
                  <p className="mono mt-0.5 text-[11px] text-slate-400">
                    {point.lat.toFixed(2)}°, {point.lon.toFixed(2)}° · {point.wind_kt != null ? `${Math.round(Number(point.wind_kt))} kt` : 'wind n/a'} · {detail.analysis.analysis_point.category_label}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {detailLoading && (
                    <span className="mr-1 flex items-center gap-1.5 text-[10px] text-sky-200">
                      <RefreshCw className="h-3 w-3 animate-spin" /> Recomputing
                    </span>
                  )}
                  <button type="button" className="btn !px-2 !py-1.5" onClick={() => step(-1)} disabled={sliderValue <= 0 || detailLoading} aria-label="Previous analysis point" title="Previous best-track point">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" className="btn !px-2 !py-1.5" onClick={() => step(1)} disabled={sliderValue >= maxIdx || detailLoading} aria-label="Next analysis point" title="Next best-track point">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={maxIdx}
                step={1}
                value={sliderValue}
                onChange={(e) => setAnalysisIndex(Number(e.target.value))}
                className="mt-4 w-full cursor-pointer"
                aria-label="Analysis time on the best-track timeline"
              />
              <div className="mono mt-1 flex justify-between gap-2 text-[10px] text-slate-500">
                <span>{fmtShortTime(firstTime)}</span>
                <span className="text-slate-400">Point {sliderValue + 1} of {maxIdx + 1} analysable points</span>
                <span>{fmtShortTime(lastAnalysisTime)}</span>
              </div>
              {detailError && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-400/30 bg-rose-400/[0.06] px-3 py-2 text-[11px] text-rose-100">
                  <span className="flex gap-2"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Could not recompute this point: {detailError}</span>
                  <button type="button" className="btn !px-2 !py-1 !text-[11px]" onClick={() => setReloadNonce((n) => n + 1)}>Retry</button>
                </div>
              )}
              <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                Models only see best-track rows up to the analysis point. Later rows are used only to show the actual outcome for verification.
                {detailLoading ? ' Showing the previous result until the new one arrives.' : ''}
              </p>
            </section>

            <div className="flex items-end justify-between gap-3 px-0.5">
              <div>
                <p className="eyebrow text-sky-300">Experimental predictions · {isSim ? 'model vs. reality replay' : 'three separate modules'}</p>
                <p className="mt-0.5 text-xs text-slate-400">Internal statistical baselines trained on IBTrACS with 2025+ hold-out seasons. Not official forecasts.</p>
              </div>
            </div>
            <PredictionCards predictions={detail.analysis.predictions} />

            {isSim && (
              <section className="panel overflow-hidden">
                <div className="panel-head">
                  <div>
                    <p className="eyebrow text-amber-300">Hypothetical simulation · not enabled</p>
                    <h2 className="mt-0.5 text-sm font-semibold text-slate-50">No environmental perturbation controls are shown</h2>
                  </div>
                  <Info className="h-4 w-4 text-amber-300" />
                </div>
                <div className="space-y-2.5 p-4 text-xs leading-relaxed text-slate-400">
                  <p>
                    This mode is a step-by-step historical replay and model-vs-actual comparison. It does not provide sliders for sea-surface temperature,
                    wind shear or moisture, because the integrated genesis, track and intensity baselines do not ingest those variables. A slider would
                    suggest a physically valid simulation that this model cannot produce.
                  </p>
                  <p>
                    The amber forecast path and its circles are the same statistical baseline shown in Historical analysis. The green path is the real
                    best track after the analysis time. Move the timeline, or pick another storm, to compare how the model behaves across the life cycle.
                  </p>
                  <p className="rounded-md border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] text-slate-500">
                    Planned extension: add an environmental-input provider (SST, shear, moisture) and, after validation, couple the track and intensity
                    contracts to a numerical or AI weather model. The interface contract can remain the same.
                  </p>
                </div>
              </section>
            )}
          </div>

          {/* Side column */}
          <div className="min-w-0 space-y-3">
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <div>
                  <p className="eyebrow text-sky-300">Observed state at analysis time</p>
                  <h2 className="mt-0.5 text-sm font-semibold text-slate-50">Historical observation, not a model output</h2>
                </div>
                <span className="chip border-emerald-400/30 text-emerald-200">IBTrACS best track</span>
              </div>
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-white/[0.06] bg-ink-900/60 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-[0.08em] text-slate-500">Observed wind</p>
                    <p className="mono mt-1 text-lg font-semibold text-slate-50">
                      {point.wind_kt != null ? `${Math.round(Number(point.wind_kt))}` : '—'} <span className="text-[11px] font-normal text-slate-400">kt</span>
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.06] bg-ink-900/60 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-[0.08em] text-slate-500">Central pressure</p>
                    <p className="mono mt-1 text-lg font-semibold text-slate-50">
                      {point.pressure_hpa != null ? `${point.pressure_hpa}` : '—'} <span className="text-[11px] font-normal text-slate-400">hPa</span>
                    </p>
                  </div>
                </div>
                <div>
                  <p className="eyebrow mb-1">Observed identification</p>
                  <p className="text-sm font-semibold text-slate-100">{observed?.identification?.class_label || detail.analysis.analysis_point.category_label}</p>
                  {Array.isArray(observed?.identification?.characteristics) && (
                    <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-slate-400">
                      {observed.identification.characteristics.map((c: string, i: number) => (
                        <li key={i} className="flex gap-2"><span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-emerald-400" />{c}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="eyebrow mb-1.5">Observed classification</p>
                  {observed?.classification?.dims ? (
                    Object.entries(observed.classification.dims).map(([k, d]: [string, any]) => (
                      <div key={k} className="rounded-lg border border-white/[0.06] bg-ink-900/50 px-3 py-2">
                        <p className="text-[10px] uppercase tracking-[0.08em] text-slate-500">{k.replace(/_/g, ' ')}</p>
                        <p className="mt-0.5 text-sm font-semibold text-slate-100">{d.label}</p>
                        <p className="mt-1 text-[10px] leading-snug text-slate-500">{d.explanation}</p>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-400">Observed classification unavailable.</p>
                  )}
                </div>
                <div className="flex items-start gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[10px] leading-relaxed text-slate-500">
                  <Clock className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>Best-track time {fmtTime(point.time)}. Source: NOAA NCEI IBTrACS v04r01. This is historical reanalysis, not a real-time observation.</span>
                </div>
              </div>
            </section>

            {!isSim && (
              <section className="panel overflow-hidden">
                <div className="panel-head">
                  <div>
                    <p className="eyebrow text-sky-300">Historical satellite imagery</p>
                    <h2 className="mt-0.5 text-sm font-semibold text-slate-50">MODIS Aqua true-colour crop</h2>
                  </div>
                  <ImageIcon className="h-4 w-4 text-slate-400" />
                </div>
                <div className="p-4">
                  {crop.loading && (
                    <div className="flex h-44 items-center justify-center gap-2 rounded-lg border border-white/[0.06] bg-ink-950/60 text-xs text-slate-400">
                      <RefreshCw className="h-4 w-4 animate-spin text-sky-300" /> Loading NASA GIBS composite…
                    </div>
                  )}
                  {!crop.loading && crop.error && (
                    <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3 text-[11px] leading-relaxed text-amber-100">
                      <p className="flex gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {crop.error}</p>
                      <p className="mt-1.5 text-amber-200/70">Daily polar-orbiting composites can be missing for some dates and locations. No substitute image is generated.</p>
                    </div>
                  )}
                  {!crop.loading && !crop.error && crop.url && (
                    <>
                      <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-ink-950">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={crop.url} alt={`NASA GIBS MODIS Aqua true-colour crop around ${detail.meta.name} on ${crop.date}`} className="aspect-square w-full object-cover" />
                      </div>
                      <p className="mono mt-2 text-[10px] text-slate-400">
                        {crop.date} · MODIS Aqua corrected reflectance (true colour) · {point.lat.toFixed(1)}°, {point.lon.toFixed(1)}° ± 11°
                      </p>
                      <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                        Daily polar-orbiting composite from NASA GIBS. It can contain swath gaps (black areas) and may not show the storm at this
                        exact hour. Shown as historical context only; it is not the greyscale IR frame used by the Cloudie model.
                      </p>
                    </>
                  )}
                </div>
              </section>
            )}

            <section className="panel p-4 text-[10px] leading-relaxed text-slate-500">
              <p className="eyebrow mb-1.5 text-slate-400">Provenance</p>
              <p>{detail.provenance?.source || 'NOAA NCEI IBTrACS v04r01'}. {detail.provenance?.note}</p>
              <p className="mt-1.5">{detail.analysis.provenance?.note}</p>
              <p className="mt-1.5 text-slate-600">{detail.analysis.disclaimer}</p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
