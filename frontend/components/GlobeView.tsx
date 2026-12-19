'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type {GridResponse} from '@/lib/types'
import {atmosphere} from '@/lib/atmosphere'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Home, Minus, Plus, RotateCcw } from 'lucide-react';

export interface GlobeOverlayPoint {
  lat: number;
  lng: number;
  color: string;
  radius: number;
  label?: string;
}

export interface GlobeMarker {
  wind?:number|null
  eye?:number|null
  radii?:(number|null)[]
  id: string;
  name: string;
  lat: number;
  lng: number;
  color: string;
  kind?: string;
  selected?: boolean;
  sublabel?: string;
  radius?: number;
}

export interface GlobePath {
  id: string;
  name?: string;
  points: [number, number][];
  color: string;
  stroke?: number;
  dashLength?: number;
  dashGap?: number;
  animateDash?: boolean;
  kind?: string;
}

export interface GlobeCone {
  id: string;
  ring: [number, number][];
  color?: string;
  label?: string;
}

export interface GlobeFocus {
  lat: number;
  lng: number;
  altitude: number;
  token: number;
}

interface Props {
  field?: GridResponse|null
  clouds?:boolean
  cover?:number|null
  onOcean?:(lat:number,lon:number)=>void
  countries: any[];
  selectedCountryName?: string | null;
  onSelectCountry?: (feature: any) => void;
  markers?: GlobeMarker[];
  onSelectMarker?: (id: string) => void;
  overlayPoints?: GlobeOverlayPoint[];
  paths?: GlobePath[];
  cones?: GlobeCone[];
  textureUrl?: string | null;
  focus?: GlobeFocus | null;
  className?: string;
  showControls?: boolean;
}

function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
}

const BASE_TEXTURE = '/textures/earth-blue-marble.jpg';
const HOME_POV = { lat: 18, lng: 80, altitude: 2.35 };

export default function GlobeView({
  countries, field, clouds=true,cover,onOcean,
  selectedCountryName,
  onSelectCountry,
  markers = [],
  onSelectMarker,
  overlayPoints = [],
  paths = [],
  cones = [],
  textureUrl,
  focus,
  className = '',
  showControls = true,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [quality,setQuality]=useState("Auto")
  const [density,setDensity]=useState(850)
  const [resolution,setResolution]=useState(1600)
  const [fps,setFps]=useState(0)
  const [failure,setFailure]=useState(false)
  const live=useRef({storms:markers,field,clouds,cover})
  live.current={storms:markers,field,clouds,cover}
  useEffect(()=>{
    if(ready && globeRef.current)return atmosphere(globeRef.current,live,quality,density,resolution,setFps)
  },[quality,density,resolution,ready])
  const cbRef = useRef({ onSelectCountry, onSelectMarker,onOcean });
  cbRef.current = { onSelectCountry, onSelectMarker,onOcean };

  // Initialise the globe once. globe.gl is loaded in the browser only.
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    const el = containerRef.current;
    if (!el) return;
    (async () => {
      try {
        const mod = await import('globe.gl');
        if (cancelled || !containerRef.current) return;
        const Globe = mod.default;
        const g = new Globe(containerRef.current,{animateIn:false});
        globeRef.current = g;
        g.width(el.clientWidth || 640)
          .height(el.clientHeight || 480)
          .onGlobeClick(({lat,lng}:any)=>cbRef.current.onOcean?.(lat,lng))
          .pointsTransitionDuration(0)
          .polygonsTransitionDuration(0)
          .backgroundColor('rgba(0,0,0,0)')
          .globeImageUrl(BASE_TEXTURE)
          .bumpImageUrl('/textures/earth-topology.png')
          .showAtmosphere(true)
          .atmosphereColor('#67c7ff')
          .atmosphereAltitude(0.17)
          .polygonsData([])
          .pathsData([])
          .pointsData([])
          .ringsData([])
          .labelsData([])
          .polygonAltitude((d: any) => (d.__kind === 'cone' ? 0.006 : 0.004))
          .polygonCapColor(() => 'rgba(20,44,74,0.05)')
          .polygonSideColor(() => 'rgba(38,80,120,0.06)')
          .polygonStrokeColor(() => 'rgba(125,170,210,0.45)')
          .polygonLabel((d: any) =>
            d.__kind === 'country'
              ? `<div style="font:600 12px ui-sans-serif,system-ui;padding:4px 2px;color:#e2e8f0">${esc(d.properties?.name || 'Unknown')}</div>`
              : '',
          )
          .onPolygonClick((d: any) => {
            if (d && d.__kind === 'country') cbRef.current.onSelectCountry?.(d);
          })
          .pointLat('lat')
          .pointLng('lng')
          .pointColor((d: any) => d.color)
          .pointAltitude((d: any) => (d.__kind === 'marker' ? (d.selected ? 0.026 : 0.016) : 0.006))
          .pointRadius((d: any) => (d.__kind === 'marker' ? (d.selected ? 0.95 : 0.6) : d.radius))
          .pointResolution(10)
          .pointLabel((d: any) =>
            d.__kind === 'marker'
              ? `<div style="font:600 12px ui-sans-serif,system-ui;padding:5px 7px;background:#0b1526;border:1px solid rgba(125,163,204,.3);border-radius:6px;color:#e2e8f0">${esc(d.name)}${d.sublabel ? `<div style="font-weight:400;color:#94a3b8;margin-top:2px">${esc(d.sublabel)}</div>` : ''}</div>`
              : d.label
                ? `<div style="font:500 11px ui-sans-serif,system-ui;padding:3px 6px;background:#0b1526;border:1px solid rgba(125,163,204,.25);border-radius:5px;color:#dbe7f5">${esc(d.label)}</div>`
                : '',
          )
          .onPointClick((d: any) => {
            if (d && d.__kind === 'marker') cbRef.current.onSelectMarker?.(d.id);
          })
          .pointOfView({ lat: 18, lng: 80, altitude: 2.35 }, 0)
          .ringColor(() => (t: number) => `rgba(251,191,36,${Math.max(0, 1 - t)})`)
          .ringMaxRadius(4.2)
          .ringPropagationSpeed(1.8)
          .ringRepeatPeriod(1000)
          .ringAltitude(0.011)
          .labelLat('lat')
          .labelLng('lng')
          .labelText('name')
          .labelSize(0.5)
          .labelColor(() => '#e8f0fa')
          .labelDotRadius(0)
          .labelAltitude(0.045)
          .labelResolution(2)
          .pathPoints('points')
          .pathPointLat((p: any) => p[0])
          .pathPointLng((p: any) => p[1])
          .pathPointAlt(0.013)
          .pathColor((d: any) => d.color)
          .pathStroke((d: any) => d.stroke ?? 1.2)
          .pathResolution(2)
          .pathTransitionDuration(0)
          .pathDashLength((d: any) => d.dashLength ?? 1)
          .pathDashGap((d: any) => d.dashGap ?? 0)
          .pathDashAnimateTime((d: any) => (d.animateDash ? 26000 : 0))
          .pathLabel((d: any) =>
            d.name
              ? `<div style="font:600 11px ui-sans-serif,system-ui;padding:4px 7px;background:#0b1526;border:1px solid rgba(125,163,204,.3);border-radius:5px;color:#e2e8f0">${esc(d.name)}</div>`
              : '',
          );

        const controls = g.controls();
        controls.enableDamping = true;
        controls.dampingFactor = 0.09;
        controls.rotateSpeed = 0.55;
        controls.zoomSpeed = 0.75;
        controls.enablePan = false;
        controls.minDistance = 108;
        controls.maxDistance = 700;
        controls.autoRotate = false;

        observer = new ResizeObserver(() => {
          if (!globeRef.current || !containerRef.current) return;
          const w = containerRef.current.clientWidth;
          const h = containerRef.current.clientHeight;
          if (w > 0 && h > 0) globeRef.current.width(w).height(h);
        });
        observer.observe(el);
        if (!cancelled) setReady(true);
      } catch (err) {
        setFailure(true);console.error('Globe initialisation failed', err);
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      const g = globeRef.current;
      if (g && typeof g._destructor === 'function') {
        try {
          g._destructor();
        } catch {
          // ignore cleanup failure
        }
      }
      if (containerRef.current) containerRef.current.innerHTML = '';
      globeRef.current = null;
    };
  }, []);

  // Polygons: countries plus forecast cones.
  const polygonData = useMemo(() => {
    const countryPolys = (countries || []).map((f: any) => ({ ...f, __kind: 'country', __name: f.properties?.name || 'Unknown' }));
    const conePolys = (cones || [])
      .filter((c) => c.ring && c.ring.length >= 3)
      .map((c) => ({
        type: 'Feature',
        __kind: 'cone',
        __name: c.label || 'Forecast cone',
        properties: { __kind: 'cone', name: c.label || 'Forecast cone', color: c.color || 'rgba(245,158,11,0.15)' },
        geometry: { type: 'Polygon', coordinates: [c.ring] },
      }));
    return [...countryPolys, ...conePolys];
  }, [countries, cones]);

  useEffect(() => {
    const g = globeRef.current;
    if (!g || !ready) return;
    g.polygonsData(polygonData)
      .polygonAltitude((d: any) => (d.__kind === 'cone' ? 0.007 : 0.004))
      .polygonCapColor((d: any) => {
        if (d.__kind === 'cone') return d.properties?.color || 'rgba(245,158,11,0.15)';
        return d.__name === selectedCountryName ? 'rgba(56,189,248,0.24)' : 'rgba(20,44,74,0.04)';
      })
      .polygonSideColor((d: any) => (d.__name === selectedCountryName ? 'rgba(56,189,248,0.2)' : 'rgba(38,80,120,0.05)'))
      .polygonStrokeColor((d: any) => {
        if (d.__kind === 'cone') return 'rgba(251,191,36,0.65)';
        return d.__name === selectedCountryName ? 'rgba(125,211,252,0.95)' : 'rgba(125,170,210,0.42)';
      });
  }, [polygonData, selectedCountryName, ready]);

  // Points: weather grid samples and cyclone markers.
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !ready) return;
    const points = [
      ...overlayPoints.map((p) => ({ ...p, __kind: 'overlay' })),
      ...markers.map((m) => ({ ...m, __kind: 'marker' })),
    ];
    g.pointsData(points)
      .pointAltitude((d: any) => (d.__kind === 'marker' ? (d.selected ? 0.026 : 0.016) : 0.006))
      .pointRadius((d: any) =>
        d.__kind === 'marker' ? d.radius ?? (d.selected ? 0.95 : 0.6) : d.radius,
      );
  }, [overlayPoints, markers, ready]);

  // Markers labels and selection pulse rings.
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !ready) return;
    g.labelsData(markers.filter(m=>m.name)).ringColor(() => (t: number) => `rgba(251,191,36,${Math.max(0, 1 - t)})`).ringsData(markers.filter((m) => m.selected));
  }, [markers, ready]);

  // Cyclone and model paths.
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !ready) return;
    g.pathsData(paths)
      .pathStroke((d: any) => d.stroke ?? 1.2)
      .pathColor((d: any) => d.color)
      .pathDashLength((d: any) => d.dashLength ?? 1)
      .pathDashGap((d: any) => d.dashGap ?? 0)
      .pathDashAnimateTime((d: any) => (d.animateDash ? 26000 : 0));
  }, [paths, ready]);

  // Base / satellite texture.
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !ready) return;
    g.globeImageUrl(textureUrl || BASE_TEXTURE);
  }, [textureUrl, ready]);

  // Smooth focus transition.
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !ready || !focus) return;
    g.pointOfView({ lat: focus.lat, lng: focus.lng, altitude: focus.altitude }, 900);
  }, [focus, ready]);

  function getPov() {
    const g = globeRef.current;
    const pov = g?.pointOfView?.() || HOME_POV;
    return { lat: Number(pov.lat) || 0, lng: Number(pov.lng) || 0, altitude: Number(pov.altitude) || 2.35 };
  }

  function rotateBy(dLat: number, dLng: number) {
    const g = globeRef.current;
    if (!g) return;
    const p = getPov();
    g.pointOfView(
      { lat: Math.max(-85, Math.min(85, p.lat + dLat)), lng: p.lng + dLng, altitude: Math.max(0.25, Math.min(4.2, p.altitude)) },
      420,
    );
  }

  function zoomBy(factor: number) {
    const g = globeRef.current;
    if (!g) return;
    const p = getPov();
    g.pointOfView({ lat: p.lat, lng: p.lng, altitude: Math.max(0.25, Math.min(4.2, p.altitude * factor)) }, 420);
  }

  function resetOrientation() {
    const g = globeRef.current;
    if (!g) return;
    const p = getPov();
    g.pointOfView({ lat: HOME_POV.lat, lng: HOME_POV.lng, altitude: p.altitude }, 600);
  }

  function goHome() {
    globeRef.current?.pointOfView(HOME_POV, 800);
  }

  const ctrlBtn =
    'globe-ctrl flex shrink-0 items-center justify-center rounded-md border border-white/10 bg-ink-900/95 text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-sky-400/15 hover:text-white';

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      <div ref={containerRef} className="globe-container absolute inset-0" />
      <div className="globe-vignette pointer-events-none absolute inset-0" />

      {failure && <div className="absolute inset-14 text-amber-200">WebGL failed. Enable browser graphics acceleration and reload.</div>}
      {ready && <details className="quality-panel absolute bottom-2 left-2 z-20 rounded-lg border border-white/15 bg-ink-950/95 px-3 py-2 text-xs text-sky-100">
        <summary className="cursor-pointer">{quality} · {fps||'…'} FPS</summary>
        <label className="block py-2">Quality <select className="bg-slate-900" value={quality} onChange={e=>setQuality(e.target.value)}>{['Auto','Low','Medium','High'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="block">Wind · {density}<br/><input type="range" min="100" max="2200" step="50" value={density} onChange={e=>setDensity(+e.target.value)}/></label>
        <label className="block">Cloud detail · {resolution}<br/><input type="range" min="400" max="3200" step="100" value={resolution} onChange={e=>setResolution(+e.target.value)}/></label>
      </details>}
      {!ready && !failure && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-ink-950/60 text-xs uppercase tracking-[0.2em] text-slate-400">
          Initialising 3D globe…
        </div>
      )}

      {showControls && (
        <div className="camera-tools absolute bottom-3 right-3 z-20 flex flex-col items-end gap-2">
          <div className="flex flex-col items-center gap-1.5 rounded-lg border border-white/[0.07] bg-ink-900/70 p-1.5 backdrop-blur-sm">
            <button type="button" className={ctrlBtn} onClick={() => rotateBy(14, 0)} title="Tilt view up" aria-label="Tilt view up">
              <ChevronUp className="h-4 w-4" />
            </button>
            <div className="flex gap-1.5">
              <button type="button" className={ctrlBtn} onClick={() => rotateBy(0, -24)} title="Rotate Earth left" aria-label="Rotate Earth left">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button type="button" className={ctrlBtn} onClick={() => rotateBy(0, 24)} title="Rotate Earth right" aria-label="Rotate Earth right">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <button type="button" className={ctrlBtn} onClick={() => rotateBy(-14, 0)} title="Tilt view down" aria-label="Tilt view down">
              <ChevronDown className="h-4 w-4" />
            </button>
            <div className="my-0.5 h-px bg-white/10" />
            <div className="flex gap-1.5">
              <button type="button" className={ctrlBtn} onClick={() => zoomBy(0.75)} title="Zoom in" aria-label="Zoom in">
                <Plus className="h-4 w-4" />
              </button>
              <button type="button" className={ctrlBtn} onClick={() => zoomBy(1.33)} title="Zoom out" aria-label="Zoom out">
                <Minus className="h-4 w-4" />
              </button>
            </div>
            <div className="flex gap-1.5">
              <button type="button" className={ctrlBtn} onClick={resetOrientation} title="Reset orientation" aria-label="Reset orientation">
                <RotateCcw className="h-4 w-4" />
              </button>
              <button type="button" className={ctrlBtn} onClick={goHome} title="Home / global view" aria-label="Home / global view">
                <Home className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden rounded-md border border-white/[0.06] bg-ink-950/70 px-2.5 py-1.5 text-[10px] tracking-wide text-slate-400 backdrop-blur-sm sm:block">
        Drag to rotate · Scroll or pinch to zoom · Click a country
      </div>
    </div>
  );
}
