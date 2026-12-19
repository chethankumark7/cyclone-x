'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, FileImage, FlaskConical, Info, RefreshCw, ShieldAlert, Upload, XCircle } from 'lucide-react';
import PredictionCards from './PredictionCards';
import { apiPostForm, errorMessage } from '@/lib/api';
import { fmtTime } from '@/lib/scales';
import type { LabAnalyzeResponse } from '@/lib/types';

const CLASS_LABEL: Record<string, string> = {
  D_DD: 'Depression / deep depression',
  CS: 'Cyclonic storm',
  SCS: 'Severe cyclonic storm',
  VSCS: 'Very severe cyclonic storm',
  ESCS_SUCS: 'Extremely severe / super cyclonic storm',
};

const SAMPLES = [
  {
    file: 'ir_nrl_invest96e_2021.png',
    label: 'Real IR sample · Invest 96E',
    note: 'NRL Infrared-Gray, 2021-09-07 12:26 UTC. Gate accepts this organized frame.',
    tone: 'text-emerald-300',
  },
  {
    file: 'ir_nrl_talas_20220924.png',
    label: 'Weak / flat frame · Talas',
    note: 'Real IR frame where the gate does not find an organized cold core. It is rejected.',
    tone: 'text-slate-300',
  },
  {
    file: 'ir_himawari_wp_20261110.png',
    label: 'Colour-enhanced frame · Himawari',
    note: 'Colour-enhanced imagery is not a greyscale IR field. The gate rejects it.',
    tone: 'text-slate-300',
  },
];

function GateBars({ features }: { features: Record<string, number> }) {
  const rows: { key: string; label: string; note: string }[] = [
    { key: 'symmetry', label: 'Radial symmetry', note: 'scale-relative symmetry around the image centre' },
    { key: 'cold_concentration', label: 'Cold-core concentration', note: 'share of cold cloud near the centre' },
    { key: 'wall_contrast', label: 'Eyewall contrast', note: 'contrast between inner ring and surroundings' },
    { key: 'eye_contrast', label: 'Eye contrast', note: 'warm centre relative to the cloud ring' },
  ];
  return (
    <div className="space-y-2.5">
      {rows.map((r) => {
        const raw = Number(features?.[r.key]);
        const pct = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw * 100)) : 0;
        const positive = Number.isFinite(raw) && raw >= 0;
        return (
          <div key={r.key}>
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span className="text-slate-300">{r.label}</span>
              <span className="mono font-semibold text-slate-100">{Number.isFinite(raw) ? raw.toFixed(2) : '—'}</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: positive ? '#38bdf8' : '#64748b' }} />
            </div>
            <p className="mt-0.5 text-[10px] text-slate-500">{r.note}</p>
          </div>
        );
      })}
    </div>
  );
}

function ObservationResults({ result }: { result: LabAnalyzeResponse }) {
  const obs = result.observation;
  const ident = result.identification;
  const cls = result.classification;
  const gate = obs.gate;
  const features = gate?.features || {};
  const distribution = ident.distribution || obs.class_probs || null;
  const accepted = Boolean(obs.ok);

  return (
    <div className="space-y-3">
      <section className="panel overflow-hidden">
        <div className="panel-head">
          <div>
            <p className="eyebrow text-sky-300">Observation analysis</p>
            <h2 className="mt-0.5 text-sm font-semibold text-slate-50">{obs.filename || 'Uploaded frame'}</h2>
          </div>
          <span className={`chip ${accepted ? 'border-amber-400/35 text-amber-200' : 'border-rose-400/40 text-rose-200'}`}>
            {accepted ? 'Experimental model estimate' : 'Gate rejected'}
          </span>
        </div>

        <div className={`flex items-start gap-3 border-b border-white/[0.06] px-4 py-3 text-xs leading-relaxed ${accepted ? 'bg-amber-400/[0.045] text-amber-100' : 'bg-rose-400/[0.05] text-rose-100'}`}>
          {accepted ? <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />}
          {accepted ? (
            <p>
              The infrared gate accepted this frame and the Cloudie model produced an experimental wind estimate. This is not an official
              intensity estimate. The wind score is uncalibrated — read the class-head disagreement and gate features together with the wind value.
            </p>
          ) : (
            <p>{obs.message || 'The gate did not accept this frame, so no wind estimate was produced.'}</p>
          )}
        </div>

        {accepted ? (
          <div className="grid grid-cols-2 gap-px border-b border-white/[0.06] bg-white/[0.05] lg:grid-cols-4">
            <div className="bg-ink-850 px-4 py-3">
              <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Estimated max wind</p>
              <p className="mono mt-1 text-2xl font-semibold leading-none text-slate-50">
                {obs.wind_kt != null ? Number(obs.wind_kt).toFixed(1) : '—'}
                <span className="ml-1 text-[11px] font-normal text-slate-400">kt</span>
              </p>
              <p className="mono mt-1 text-[10px] text-slate-500">{obs.wind_kmh != null ? `${Number(obs.wind_kmh).toFixed(0)} km/h` : ''}</p>
            </div>
            <div className="bg-ink-850 px-4 py-3">
              <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Wind-based category</p>
              <p className="mt-1 text-sm font-semibold text-slate-50">{obs.category_label || ident.class_label || '—'}</p>
              <p className="mt-1 text-[10px] leading-snug text-slate-500">CYCLONE-X knot grouping (17/34/48/64/91 kt)</p>
            </div>
            <div className="bg-ink-850 px-4 py-3">
              <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Wind score</p>
              <p className="mono mt-1 text-2xl font-semibold leading-none text-slate-50">
                {obs.confidence != null ? `${(Number(obs.confidence) * 100).toFixed(0)}%` : '—'}
              </p>
              <p className="mt-1 text-[10px] text-slate-500">MC-dropout spread ±{obs.dropout_std_kt != null ? Number(obs.dropout_std_kt).toFixed(2) : '—'} kt · uncalibrated</p>
            </div>
            <div className="bg-ink-850 px-4 py-3">
              <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Gate score</p>
              <p className="mono mt-1 text-2xl font-semibold leading-none text-slate-50">
                {gate?.score != null ? Number(gate.score).toFixed(2) : '—'}
              </p>
              <p className="mt-1 text-[10px] leading-snug text-slate-500">Hard threshold screen before inference</p>
            </div>
          </div>
        ) : (
          <div className="border-b border-white/[0.06] px-4 py-3">
            <p className="eyebrow mb-1.5 text-rose-200">Gate rejection reason</p>
            <p className="text-xs leading-relaxed text-slate-300">{obs.reason || 'Unsupported frame.'}</p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-0 lg:grid-cols-2">
          <div className="border-b border-white/[0.06] p-4 lg:border-b-0 lg:border-r">
            <p className="eyebrow mb-1.5">Identification · what is in the frame?</p>
            {ident.available ? (
              <>
                <p className="flex items-center gap-2 text-base font-semibold text-slate-50">
                  {ident.class_code === 'no_identifiable_cyclone' ? (
                    <XCircle className="h-4 w-4 text-rose-300" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-sky-300" />
                  )}
                  {ident.class_label}
                </p>
                {ident.confidence != null && (
                  <p className="mono mt-1 text-[11px] text-slate-400">
                    confidence {(Number(ident.confidence) * 100).toFixed(1)}% · {String(ident.confidence_status || '').replace(/_/g, ' ')}
                  </p>
                )}
                {Array.isArray(ident.characteristics) && ident.characteristics.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5 text-[11px] leading-relaxed text-slate-300">
                    {ident.characteristics.map((c: string, i: number) => (
                      <li key={i} className="flex gap-2">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                        {c}
                      </li>
                    ))}
                  </ul>
                )}
                {ident.reason && <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{ident.reason}</p>}
                {distribution && (
                  <div className="mt-3">
                    <p className="eyebrow mb-2">Auxiliary class head · 5 classes</p>
                    <div className="space-y-1.5">
                      {Object.entries(distribution).map(([k, v]) => {
                        const val = Number(v);
                        const isMax = obs.class_argmax === k;
                        return (
                          <div key={k} className="flex items-center gap-2">
                            <span className={`w-[150px] shrink-0 truncate text-[10px] ${isMax ? 'text-amber-200' : 'text-slate-400'}`} title={CLASS_LABEL[k] || k}>
                              {CLASS_LABEL[k] || k}
                            </span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                              <div className="h-full rounded-full" style={{ width: `${Math.max(1, (Number.isFinite(val) ? val : 0) * 100)}%`, backgroundColor: isMax ? '#fbbf24' : '#38bdf8' }} />
                            </div>
                            <span className="mono w-10 shrink-0 text-right text-[10px] text-slate-400">{(val * 100).toFixed(1)}%</span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                      {obs.class_head_note || 'The class-head probabilities are shown for transparency. The category label uses the regressed wind and CYCLONE-X knot grouping.'}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-400">{ident.reason || 'Identification is unavailable for this frame.'}</p>
            )}
          </div>

          <div className="p-4">
            <p className="eyebrow mb-1.5">Gate diagnostics · structural screening</p>
            {gate ? (
              <>
                <p className={`mb-3 flex items-start gap-2 rounded-md border px-2.5 py-2 text-[11px] leading-snug ${gate.accepted ? 'border-emerald-400/25 bg-emerald-400/[0.05] text-slate-300' : 'border-rose-400/25 bg-rose-400/[0.05] text-slate-300'}`}>
                  {gate.accepted ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />}
                  <span>{gate.reason}</span>
                </p>
                <GateBars features={features} />
                <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                  Polarity: {gate.polarity === 'high' ? 'cold cloud is bright (high values treated as cold)' : 'cold cloud is dark (low values treated as cold)'}.
                  Gate thresholds are configured in the backend; they are a screening heuristic, not a physical measurement.
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-400">No gate diagnostics are available.</p>
            )}
          </div>
        </div>

        <div className="border-t border-white/[0.06] bg-ink-900/60 px-4 py-3 text-[10px] leading-relaxed text-slate-500">
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Clock className="h-3 w-3" />
            <span>Analysed: <span className="mono text-slate-400">{fmtTime(result.provenance?.retrieved_at)}</span></span>
            {obs.input && (
              <span className="mono">
                Input: {obs.input.width}×{obs.input.height} · {obs.input.format} · {obs.input.mode}
              </span>
            )}
          </span>
          <p className="mt-1.5">{obs.preprocessing}</p>
          <p className="mt-1.5">
            Model: {obs.model?.model || 'Cloudie'} · {obs.model?.version || ''} · licence {obs.model?.license || 'MIT'}. {obs.model?.notes}
          </p>
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="panel-head">
          <div>
            <p className="eyebrow text-sky-300">Classification · observable characteristics</p>
            <h2 className="mt-0.5 text-sm font-semibold text-slate-50">Separate dimensions, not one forced label</h2>
          </div>
          <span className="chip">Single-frame analysis</span>
        </div>
        {cls.available ? (
          <div className="grid grid-cols-1 gap-px bg-white/[0.05] sm:grid-cols-2 xl:grid-cols-3">
            {Object.entries(cls.dims || {}).map(([key, d]) => (
              <div key={key} className="bg-ink-850 p-3.5">
                <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">{key.replace(/_/g, ' ')}</p>
                <p className="mt-1 text-sm font-semibold text-slate-50">{d.label}</p>
                {d.value != null && Number.isFinite(Number(d.value)) && (
                  <p className="mono mt-1 text-[11px] text-sky-200">
                    {Number(d.value).toFixed(2)} {d.unit || ''}
                  </p>
                )}
                <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">{d.explanation}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 text-xs leading-relaxed text-slate-400">{cls.reason || 'Classification is unavailable because the gate rejected the frame.'}</div>
        )}
        {cls.note && <div className="border-t border-white/[0.06] bg-ink-900/60 px-4 py-2.5 text-[10px] text-slate-500">{cls.note}</div>}
      </section>

      <div>
        <div className="mb-2 flex items-end justify-between gap-3 px-0.5">
          <div>
            <p className="eyebrow text-sky-300">Prediction · what happens next?</p>
            <p className="mt-0.5 text-xs text-slate-400">A single image has no track or temporal history. These modules refuse rather than guess.</p>
          </div>
        </div>
        <PredictionCards predictions={result.predictions} />
      </div>
    </div>
  );
}

export default function ObservationAnalyzer() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LabAnalyzeResponse | null>(null);
  useEffect(()=>{const last=sessionStorage.getItem("cx.observation");if(last)setResult(JSON.parse(last))},[])
  const previewRef = useRef<string | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  // On phones and tablets the result sits below the upload panel. Bring it into view when it arrives.
  useEffect(() => {
    if (!result || typeof window === 'undefined' || !window.matchMedia('(max-width: 1279px)').matches) return;
    const timer = window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    return () => window.clearTimeout(timer);
  }, [result]);

  function setPreview(file: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
    setPreviewUrl(previewRef.current);
  }

  async function runFile(file: File, label = 'Analysing frame with Cloudie ResNet-18 on CPU…') {
    setError(null);
    sessionStorage.removeItem("cx.observation");setResult(null);
    setFileName(file.name);
    setPreview(file);
    if (!file.type.startsWith('image/')) {
      setError(`Unsupported file type "${file.type || 'unknown'}". Upload a PNG, JPEG, WebP or TIFF greyscale infrared image.`);
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('This image is larger than 8 MB. Upload a smaller greyscale infrared frame.');
      return;
    }
    setLoading(true);
    setLoadingLabel(label);
    try {
      const form = new FormData();
      form.append('file', file, file.name);
      const res = await apiPostForm<LabAnalyzeResponse>('/lab/analyze', form);
      sessionStorage.setItem("cx.observation",JSON.stringify(res));setResult(res);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  async function loadSample(file: string, label: string) {
    setError(null);
    sessionStorage.removeItem("cx.observation");setResult(null);
    setLoading(true);
    setLoadingLabel('Loading bundled sample image…');
    try {
      const r = await fetch(`/samples/${file}`);
      if (!r.ok) throw new Error(`Sample image not found (HTTP ${r.status}).`);
      const blob = await r.blob();
      const f = new File([blob], file, { type: blob.type || 'image/png' });
      await runFile(f);
    } catch (e) {
      setError(errorMessage(e));
      setLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-[340px_minmax(0,1fr)]">
      <div className="space-y-3">
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <div>
              <p className="eyebrow text-sky-300">Observation analysis</p>
              <h2 className="mt-0.5 text-sm font-semibold text-slate-50">Analyse a satellite frame</h2>
            </div>
            <FileImage className="h-4 w-4 text-slate-400" />
          </div>
          <div className="space-y-4 p-4">
            <div>
              <label
                htmlFor="obs-file"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void runFile(f);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-7 text-center transition-colors ${
                  dragging ? 'border-sky-400 bg-sky-400/[0.08]' : 'border-white/15 bg-white/[0.02] hover:border-sky-400/50 hover:bg-sky-400/[0.04]'
                }`}
              >
                <Upload className="mb-2 h-5 w-5 text-sky-300" />
                <span className="text-xs font-semibold text-slate-100">Drop an infrared image here</span>
                <span className="mt-1 text-[11px] text-slate-400">or click to choose a file</span>
                <span className="mt-2 text-[10px] text-slate-500">PNG · JPEG · WebP · TIFF · up to 8 MB</span>
                <input
                  id="obs-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/tiff"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void runFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {previewUrl && (
              <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-ink-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt={fileName || 'Uploaded observation preview'} className="mx-auto max-h-60 w-auto object-contain" />
                <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-ink-900/70 px-3 py-1.5">
                  <span className="truncate text-[10px] text-slate-400">{fileName}</span>
                  <span className="chip !px-2 !py-0.5 !text-[9px]">Preview</span>
                </div>
              </div>
            )}

            {loading && (
              <div className="flex items-center gap-2.5 rounded-lg border border-sky-400/25 bg-sky-400/[0.06] px-3 py-2.5 text-[11px] text-sky-100">
                <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-sky-300" />
                {loadingLabel}
              </div>
            )}
            {error && (
              <div className="rounded-lg border border-rose-400/30 bg-rose-400/[0.06] p-3 text-[11px] leading-relaxed text-rose-100">
                <p className="font-semibold text-rose-200">Could not analyse this input</p>
                <p className="mt-1">{error}</p>
              </div>
            )}

            <div>
              <p className="eyebrow mb-2">Bundled real infrared samples</p>
              <div className="space-y-1.5">
                {SAMPLES.slice(0,process.env.NEXT_PUBLIC_EXTRA_SAMPLES==='1'?3:1).map((s) => (
                  <button
                    key={s.file}
                    type="button"
                    disabled={loading}
                    onClick={() => void loadSample(s.file, s.label)}
                    className="w-full rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-left transition-colors hover:border-sky-400/35 hover:bg-sky-400/[0.06] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${s.tone}`}>
                      <FlaskConical className="h-3 w-3" /> {s.label}
                    </span>
                    <span className="mt-0.5 block text-[10px] leading-snug text-slate-500">{s.note}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="panel p-4 text-[11px] leading-relaxed text-slate-400">
          <p className="eyebrow mb-2 text-slate-300">What this model accepts</p>
          <ul className="space-y-1.5">
            <li>• A single greyscale infrared frame centred on a tropical system (for example NRL Infrared-Gray or a clean IR satellite crop).</li>
            <li>• Geography overlays, colour enhancement, visible-light photos and arbitrary photographs are outside the validated input domain.</li>
            <li>• A gate screens every frame before inference. If it rejects the frame, the interface says so and shows no wind number.</li>
            <li>• Identification and classification are model outputs; genesis, track and intensity prediction are refused for a single image with explicit reasons.</li>
          </ul>
        </section>
      </div>

      <div ref={resultsRef} className="min-w-0 scroll-mt-16">
        {loading && !result && (
          <section className="panel flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center">
            <RefreshCw className="h-6 w-6 animate-spin text-sky-300" />
            <p className="text-sm font-medium text-slate-200">Running Cloudie inference…</p>
            <p className="max-w-sm text-xs leading-relaxed text-slate-500">
              The backend loads the checkpoint once, resizes the frame to 366×366, normalizes it with the training statistics and runs 16 Monte Carlo
              dropout passes. CPU inference usually takes a few seconds.
            </p>
          </section>
        )}

        {!loading && !result && !error && (
          <section className="panel flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-sky-400/25 bg-sky-400/10">
              <FileImage className="h-5 w-5 text-sky-300" />
            </span>
            <p className="text-base font-semibold text-slate-100">No observation analysed yet</p>
            <p className="max-w-md text-xs leading-relaxed text-slate-400">
              Upload a greyscale infrared frame, or load the real NRL Invest 96E sample, to see the Cloudie intensity estimate, gate diagnostics,
              separate classification dimensions and the prediction modules&apos; refusal reasons.
            </p>
            <button type="button" className="btn-primary mt-1" disabled={loading} onClick={() => void loadSample(SAMPLES[0].file, SAMPLES[0].label)}>
              <FlaskConical className="h-4 w-4" /> Load real IR sample · Invest 96E
            </button>
          </section>
        )}

        {result && <><div className="panel mb-3 p-4 text-sm text-sky-200">Experimental morphology screen · ResNet estimates intensity. No geographic centre or detection probability. Wind bands use the checkpoint scale. <a className="btn" download="observation.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(result,null,2))}>Export report ↓</a></div><ObservationResults result={result} /></>}
      </div>
    </div>
  );
}
