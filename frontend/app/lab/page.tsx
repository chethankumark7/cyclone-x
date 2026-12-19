'use client';

import { useEffect, useState } from 'react';
import { Archive, BrainCircuit, Database, FlaskConical, ScanSearch, SlidersHorizontal } from 'lucide-react';
import SiteNav from '@/components/SiteNav';
import ActiveLab from '@/components/lab/ActiveLab'
import ReplayLab from '@/components/lab/ReplayLab';
import ObservationAnalyzer from '@/components/lab/ObservationAnalyzer';
import { apiGet, errorMessage } from '@/lib/api';
import type { Json } from '@/lib/types';

type Mode = 'historical' | 'observe' | 'simulate';

const MODES: { id: Mode; label: string; short: string; icon: any; copy: string }[] = [
  {
    id: 'historical', label: 'Historical analysis', short: 'Historical', icon: Archive,
    copy: 'Inspect a real IBTrACS storm, move along its timeline and compare experimental models with what actually happened.',
  },
  {
    id: 'observe', label: 'Observation analysis', short: 'Observe', icon: ScanSearch,
    copy: 'Upload a greyscale infrared frame. Cloudie estimates wind and the gate screens the image. No prediction without a track.',
  },
  {
    id: 'simulate', label: 'Simulation / replay', short: 'Simulate', icon: SlidersHorizontal,
    copy: 'Replay a historical storm step by step. Environmental perturbation is disabled until a physically valid model is integrated.',
  },
];

const TASK_COPY: Record<string, { title: string; note: string }> = {
  identification: { title: 'Identification', note: 'Is an organized tropical cyclone present, and what intensity group?' },
  classification: { title: 'Classification', note: 'Separate structural and developmental dimensions.' },
  genesis: { title: 'Genesis prediction', note: 'Probability of reaching 34 kt within 24 h.' },
  track: { title: 'Track prediction', note: 'Positions at +24 h and +48 h with mean held-out error.' },
  intensity: { title: 'Intensity prediction', note: 'Wind at +24 h and +48 h with held-out MAE.' },
};

interface RegistryProvider {
  kind?: string;
  description?: string;
}

interface RegistryTask {
  active: string;
  providers: Record<string, RegistryProvider>;
}

interface Registry {
  tasks: Record<string, RegistryTask>;
  model_loaded: boolean;
  model_load_error: string | null;
  disclaimer: string;
}

export default function LabPage() {
  const [activeId,setActive]=useState('')
  useEffect(()=>setActive(new URLSearchParams(location.search).get('active')||''),[])
  const [mode, setMode] = useState<Mode>('historical');
  const [registry, setRegistry] = useState<Registry | null>(null);
  const [registryError, setRegistryError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<Registry>('/providers')
      .then((d) => {
        if (!cancelled) setRegistry(d);
      })
      .catch((e) => {
        if (!cancelled) setRegistryError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const active = MODES.find((m) => m.id === mode) || MODES[0];

  return (
    <div className="science">
      <SiteNav />
      <main>
        <header className="lab-head">
         <div><p className="kicker"><i/> Research workspace</p><h1>Cyclone Lab</h1></div>
         <div role="tablist" aria-label="Cyclone Lab modes">
          {MODES.map(m=><button key={m.id} type="button" role="tab" aria-label={m.label} aria-selected={!activeId&&mode===m.id} onClick={()=>{setActive("");setMode(m.id)}}><m.icon size={18}/>{m.id==='observe'?'Infrared':m.id==='simulate'?'Simulation':'Historical'}</button>)}
         </div>
        </header>
        <ActiveLab id={activeId} pick={setActive}/>
        {!activeId && mode === 'historical' && <ReplayLab key="historical" variant="historical" />}
        {!activeId && mode === 'observe' && <ObservationAnalyzer />}
        {!activeId && mode === 'simulate' && <ReplayLab key="simulation" variant="simulation" />}

        <details className="models"><summary>Model registry &amp; limitations</summary>
        <section className="panel overflow-hidden">
          <div className="panel-head flex-wrap">
            <div>
              <p className="eyebrow flex items-center gap-1.5 text-sky-300">
                <BrainCircuit className="h-3.5 w-3.5" /> Model registry · replaceable providers
              </p>
              <h2 className="mt-0.5 text-sm font-semibold text-slate-50">The frontend calls tasks, not models</h2>
            </div>
            {registry && (
              <span className={`chip ${registry.model_loaded ? 'border-emerald-400/30 text-emerald-200' : 'border-rose-400/35 text-rose-200'}`}>
                <Database className="h-3 w-3" /> Cloudie checkpoint {registry.model_loaded ? 'loaded' : 'not loaded'}
              </span>
            )}
          </div>
          <div className="p-4">
            {registryError && <p className="text-xs text-rose-200">Registry unavailable: {registryError}</p>}
            {!registry && !registryError && <p className="text-xs text-slate-400">Loading provider registry…</p>}
            {registry && (
              <>
                <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-white/[0.06] bg-white/[0.05] md:grid-cols-2 xl:grid-cols-5">
                  {Object.entries(registry.tasks).map(([task, info]) => {
                    const activeInfo = info.providers?.[info.active] || {};
                    const others = Object.entries(info.providers || {}).filter(([slug]) => slug !== info.active);
                    return (
                      <div key={task} className="flex flex-col bg-ink-850 p-3.5">
                        <p className="eyebrow text-sky-300">{TASK_COPY[task]?.title || task}</p>
                        <p className="mt-1 text-[10px] leading-snug text-slate-500">{TASK_COPY[task]?.note}</p>
                        <div className="mt-2.5 rounded-md border border-emerald-400/20 bg-emerald-400/[0.04] px-2.5 py-2">
                          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Active provider
                          </p>
                          <p className="mono mt-1 break-words text-[11px] font-semibold text-slate-100">{info.active}</p>
                          <p className="mt-1 text-[10px] leading-snug text-slate-400">{activeInfo.description || '—'}</p>
                          <p className="mt-1 text-[10px] text-slate-500">Kind: {String(activeInfo.kind || '—').replace(/_/g, ' ')}</p>
                        </div>
                        {others.length > 0 && (
                          <div className="mt-2.5 space-y-1.5">
                            <p className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Also registered</p>
                            {others.map(([slug, p]) => (
                              <p key={slug} className="text-[10px] leading-snug text-slate-500">
                                <span className="mono text-slate-400">{slug}</span>{' '}
                                <span className={p.kind === 'planned_internal' ? 'text-amber-300/80' : ''}>({String(p.kind || 'provider').replace(/_/g, ' ')})</span>
                                {p.description ? ` — ${p.description}` : ''}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
                  Each task returns the same application-level contract whatever provider is registered. Swapping Cloudie for an internal detector, or the
                  statistical baselines for CYCLONE-X temporal models, requires a provider adapter and a registry change — not a frontend rewrite.
                  {registry.model_load_error ? ` Model load error: ${registry.model_load_error}` : ''}
                </p>
              </>
            )}
          </div>
        </section>
        </details><footer>CYCLONE-X &nbsp; / &nbsp; Research demonstration only. Use official services for warnings.</footer>
      </main>
    </div>
  );
}
