'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Navigation,ChevronRight,Activity, Cloud, CloudRain, Eye, EyeOff, Flame, Gauge, Globe2, Layers, MapPin, RefreshCw, Thermometer,
  TriangleAlert, Waves, Wind,
} from 'lucide-react';
import SiteNav from '@/components/SiteNav';
import GlobeView, { type GlobeCone, type GlobeFocus, type GlobeMarker, type GlobeOverlayPoint, type GlobePath } from '@/components/GlobeView';
import WeatherPanel from '@/components/WeatherPanel';
import CyclonePanel from '@/components/CyclonePanel';
import { ApiError, apiGet, errorMessage } from '@/lib/api';
import {
  LAYER_META, LAYER_ORDER, clamp, colorForValue, fmtTime, isWeatherLayer, windCategoryColor,
  type ExploreLayer,
} from '@/lib/scales';
import type { ActiveCycloneDetail, ActiveListResponse, GridResponse, WeatherResponse } from '@/lib/types';

type BBox = [number, number, number, number]; // latMin, latMax, lonMin, lonMax

interface Region {
  id: string;
  name: string;
  lat: number;
  lon: number;
  altitude: number;
  ocean: boolean;
  bbox: BBox;
  countryName: string | null;
  type: 'preset' | 'country';
  kicker: string;
}

const PRESETS: Region[] = [
  { id: 'india', name: 'India', lat: 22.5, lon: 79.5, altitude: 1.15, ocean: false, bbox: [7, 36, 67, 98], countryName: 'India', type: 'preset', kicker: 'Priority region' },
  { id: 'bob', name: 'Bay of Bengal', lat: 15, lon: 88, altitude: 0.95, ocean: true, bbox: [3, 24, 78, 99], countryName: null, type: 'preset', kicker: 'North Indian Ocean' },
  { id: 'arabian', name: 'Arabian Sea', lat: 15, lon: 66.5, altitude: 0.95, ocean: true, bbox: [3, 26, 50, 77], countryName: null, type: 'preset', kicker: 'North Indian Ocean' },
  { id: 'indian', name: 'Indian Ocean', lat: -12, lon: 79, altitude: 1.7, ocean: true, bbox: [-42, 16, 40, 116], countryName: null, type: 'preset', kicker: 'Basin view' },
  { id: 'global', name: 'Global view', lat: 18, lon: 80, altitude: 2.35, ocean: true, bbox: [-38, 42, 22, 142], countryName: null, type: 'preset', kicker: 'Indo-Pacific grid' },
];

const LAYER_ICON: Record<ExploreLayer, any> = {
  base: Globe2,
  satellite: Eye,
  infrared: Eye,
  sst: Thermometer,
  temperature: Thermometer,
  wind: Wind,
  precipitation: CloudRain,
  pressure: Gauge,
  cloud: Cloud,
};

const LAYER_SWATCH: Record<ExploreLayer, string> = {
  base: '#1e3a5f',
  satellite: 'linear-gradient(135deg,#0b3b5e,#5bb6d9)',
  infrared: 'linear-gradient(135deg,#312e81,#a78bfa,#f0abfc)',
  sst:'linear-gradient(90deg,#2356b3,#13d8df,#f42d35)',
  temperature: 'linear-gradient(90deg,#1d4ed8,#22d3ee,#a3e635,#facc15,#dc2626)',
  wind: 'linear-gradient(90deg,#0e7490,#22d3ee,#86efac,#fde047,#fb923c,#ef4444)',
  precipitation: 'linear-gradient(90deg,#1e3a8a,#2563eb,#38bdf8,#a5f3fc,#f0f9ff)',
  pressure: 'linear-gradient(90deg,#7c3aed,#2563eb,#0891b2,#34d399,#facc15,#f97316)',
  cloud: 'linear-gradient(90deg,#0c1627,#64748b,#f8fafc)',
};

function featureBBox(f: any): BBox {
  const center: [number, number] = f?.properties?.center || [0, 0];
  let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
  const walk = (c: any) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      minLon = Math.min(minLon, c[0]);
      maxLon = Math.max(maxLon, c[0]);
      minLat = Math.min(minLat, c[1]);
      maxLat = Math.max(maxLat, c[1]);
      return;
    }
    c.forEach(walk);
  };
  walk(f?.geometry?.coordinates);
  if (!Number.isFinite(minLat) || minLon > maxLon || maxLon - minLon > 180 || maxLat - minLat > 80) {
    return [clamp(center[0] - 14, -55, 55), clamp(center[0] + 14, -55, 55), center[1] - 18, center[1] + 18];
  }
  const padLat = Math.max(1.5, (maxLat - minLat) * 0.05);
  const padLon = Math.max(1.5, (maxLon - minLon) * 0.05);
  return [clamp(minLat - padLat, -60, 60), clamp(maxLat + padLat, -60, 60), minLon - padLon, maxLon + padLon];
}

function gdacsCones(detail: ActiveCycloneDetail): GlobeCone[] {
  const out: GlobeCone[] = [];
  let n = 0;
  for (const geom of detail.cones || []) {
    const g: any = geom;
    const addRing = (ring: any) => {
      if (Array.isArray(ring) && ring.length >= 4) {
        out.push({ id: `cone-${n++}`, ring: ring as [number, number][], color: 'rgba(251,191,36,0.13)', label: 'Official GDACS forecast cone' });
      }
    };
    if (g?.type === 'Polygon') addRing(g.coordinates?.[0]);
    if (g?.type === 'MultiPolygon') (g.coordinates || []).forEach((poly: any) => addRing(poly?.[0]));
  }
  return out;
}

const INDIA = PRESETS[0];

export default function ExplorePage() {
  const [countries, setCountries] = useState<any[]>([]);
  const [countriesError, setCountriesError] = useState<string | null>(null);
  const [region, setRegion] = useState<Region>(INDIA);
  const [selectedCountryName, setSelectedCountryName] = useState<string | null>('India');
  const [focus, setFocus] = useState<GlobeFocus | null>({ lat: INDIA.lat, lng: INDIA.lon, altitude: 2.08, token: 1 });
  const [curl,setCurl]=useState<{vorticity:number|null,valid_at:string,stale:boolean}|null>(null)
  useEffect(()=>{
    const c=new AbortController()
    setCurl(null)
    const timer=setTimeout(()=>apiGet<NonNullable<typeof curl>>('/environment?lat='+region.lat+'&lon='+region.lon,c.signal).then(setCurl).catch(()=>{}),550)
    return ()=>{clearTimeout(timer);c.abort()}
  },[region])
  const [night,setNight]=useState(false)
  const [clouds,setClouds]=useState(true)
  const [flow,setFlow]=useState(false)
  function ocean(lat:number,lon:number,name="Ocean selection"){
    setRegion({id:'ocean',lat,lon,name,altitude:.65,countryName:null,type:'preset',ocean:true,kicker:'Selected coordinates',bbox:[Math.max(-80,lat-8),Math.min(80,lat+8),Math.max(-180,lon-10),Math.min(180,lon+10)]})
    setFocus(f=>({lat,lng:lon,altitude:.65,token:(f?.token??0)+1}))
  }
  const [layer, setLayer] = useState<ExploreLayer>('base');
  const [showTracks, setShowTracks] = useState(true);

  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherNonce, setWeatherNonce] = useState(0);

  const [grid, setGrid] = useState<GridResponse | null>(null);
  const [gridLoading, setGridLoading] = useState(false);
  const [gridError, setGridError] = useState<string | null>(null);

  const [activeSystems, setActiveSystems] = useState<ActiveListResponse | null>(null);
  const [activeLoading, setActiveLoading] = useState(true);
  const [activeError, setActiveError] = useState<string | null>(null);
  const [activeNonce, setActiveNonce] = useState(0);
  const [selectedCycloneId, setSelectedCycloneId] = useState<string | null>(null);
  const [cycloneDetail, setCycloneDetail] = useState<ActiveCycloneDetail | null>(null);
  const [cycloneLoading, setCycloneLoading] = useState(false);
  const [cycloneError, setCycloneError] = useState<string | null>(null);
  const [cycloneNonce, setCycloneNonce] = useState(0);

  const [textureUrl, setTextureUrl] = useState<string | null>(null);
  const [satState, setSatState] = useState<{ loading: boolean; error: string | null; date: string | null; active: boolean }>({ loading: false, error: null, date: null, active: false });

  const regionRef = useRef(region);
  regionRef.current = region;
  const rightPanelRef = useRef<HTMLElement | null>(null);
  const [drawer,open]=useState('')
  const toggle=(name:string)=>open(d=>d===name?'':name)
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')open('')}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[])
  const scrollToDetailsOnMobile = useCallback(()=>open(''),[])

  // Countries (static asset from Natural Earth 110m).
  useEffect(() => {
    let cancelled = false;
    fetch('/geo/countries.json')
      .then((r) => {
        if (!r.ok) throw new Error(`Country boundaries failed to load (HTTP ${r.status}).`);
        return r.json();
      })
      .then((d) => {
        if (!cancelled) setCountries(Array.isArray(d?.features) ? d.features : []);
      })
      .catch((e) => {
        if (!cancelled) setCountriesError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Weather for the selected location (always land context, ocean only for presets).
  useEffect(() => {
    let cancelled = false;
    const controller=new AbortController()
    setWeather(null);
    setWeatherError(null);
    setWeatherLoading(true);
    apiGet<WeatherResponse>(`/weather?lat=${region.lat}&lon=${region.lon}&name=${encodeURIComponent(region.name)}&ocean=${region.ocean}`,controller.signal)
      .then((d) => {
        if (!cancelled) setWeather(d);
      })
      .catch((e) => {
        if (!cancelled) setWeatherError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setWeatherLoading(false);
      });
    return () => {
      cancelled = true;controller.abort();
    };
  }, [region, weatherNonce]);

  // Active systems list.
  useEffect(() => {
    let cancelled = false;
    setActiveLoading(true);
    setActiveError(null);
    apiGet<ActiveListResponse>('/cyclones/active')
      .then((d) => {
        if (!cancelled) setActiveSystems(d);
      })
      .catch((e) => {
        if (!cancelled) setActiveError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setActiveLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeNonce]);

  // Selected active-cyclone advisory detail.
  useEffect(() => {
    if (!selectedCycloneId) {
      setCycloneDetail(null);
      setCycloneError(null);
      setCycloneLoading(false);
      return;
    }
    let cancelled = false;
    setCycloneDetail(null);
    setCycloneError(null);
    setCycloneLoading(true);
    apiGet<ActiveCycloneDetail>(`/cyclones/active/${encodeURIComponent(selectedCycloneId)}`)
      .then((d) => {
        if (!cancelled) setCycloneDetail(d);
      })
      .catch((e) => {
        if (!cancelled) setCycloneError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setCycloneLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCycloneId, cycloneNonce]);

  // Weather grid layer data.
  const bboxKey = region.bbox.map((v) => v.toFixed(1)).join(',');
  useEffect(() => {
    if (!isWeatherLayer(layer)&&!flow) return;
    const controller=new AbortController()
    setGrid(null)
    let cancelled = false;
    setGridLoading(true);
    setGridError(null);
    const b = regionRef.current.bbox;
    apiGet<GridResponse>(
      `/weather/grid?lat_min=${b[0]}&lat_max=${b[1]}&lon_min=${b[2]}&lon_max=${b[3]}&cols=8&rows=6&marine=${layer==="sst"}`,controller.signal,
    )
      .then((d) => {
        if (!cancelled) setGrid(d);
      })
      .catch((e) => {
        if (!cancelled) {
          setGrid(null);
          setGridError(errorMessage(e));
        }
      })
      .finally(() => {
        if (!cancelled) setGridLoading(false);
      });
    return () => {
      cancelled = true;controller.abort();
    };
  }, [bboxKey, layer,flow]);

  // Satellite / infrared global texture, loaded via the backend proxy so failures are visible.
  useEffect(() => {
    if (layer !== 'satellite' && layer !== 'infrared') {
      setTextureUrl(null);
      setSatState({ loading: false, error: null, date: null, active: false });
      return;
    }
    const kind = layer === 'satellite' ? 'truecolor' : 'infrared';
    let cancelled = false;
    const controller=new AbortController()
    setTextureUrl(null)
    let objectUrl: string | null = null;
    setSatState({ loading: true, error: null, date: null, active: true });
    fetch(`/api/py/satellite/global?kind=${kind}`,{signal:controller.signal})
      .then(async (r) => {
        if (!r.ok) {
          let msg = `Satellite layer is unavailable (HTTP ${r.status}).`;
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
        setTextureUrl(objectUrl);
        setSatState({ loading: false, error: null, date, active: true });
      })
      .catch((e) => {
        if (!cancelled) setSatState({ loading: false, error: errorMessage(e), date: null, active: true });
      });
    return () => {
      cancelled = true;controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [layer]);

  const selectPreset = useCallback((p: Region) => {
    setRegion(p);
    setSelectedCountryName(p.countryName);
    setSelectedCycloneId(null);
    setFocus((f) => ({ lat: p.lat, lng: p.lon, altitude: p.altitude, token: (f?.token ?? 0) + 1 }));
    scrollToDetailsOnMobile();
  }, [scrollToDetailsOnMobile]);

  const handleSelectCountry = useCallback((feature: any) => {
    const name: string = feature?.properties?.name || 'Selected country';
    const center: [number, number] = feature?.properties?.center || [0, 0];
    const next: Region = {
      id: `country-${name}`,
      name,
      lat: center[0],
      lon: center[1],
      altitude: 1.25,
      ocean: false,
      bbox: featureBBox(feature),
      countryName: name,
      type: 'country',
      kicker: 'Country boundary · land weather',
    };
    open('');setRegion(next);
    setSelectedCountryName(name);
    setSelectedCycloneId(null);
    setFocus((f) => ({ lat: next.lat, lng: next.lon, altitude: next.altitude, token: (f?.token ?? 0) + 1 }));
  }, []);

  const selectCyclone = useCallback((id: string, scrollOnMobile = false) => {
    setSelectedCycloneId(id);
    const system = activeSystems?.systems.find((s) => s.id === id);
    if (system && system.lat != null && system.lon != null) {
      ocean(system.lat,system.lon,system.name);
      setFocus((f) => ({ lat: system.lat as number, lng: system.lon as number, altitude: 0.9, token: (f?.token ?? 0) + 1 }));
    }
    open('Weather');
  }, [activeSystems, scrollToDetailsOnMobile]);

  const handleSelectMarker = useCallback((id: string) => selectCyclone(id, false), [selectCyclone]);

  // Overlay dots for the active weather layer.
  const overlayPoints = useMemo<GlobeOverlayPoint[]>(() => {
    if (!grid || !isWeatherLayer(layer)) return [];
    const meta = LAYER_META[layer];
    const prop = meta.property;
    if (!prop) return [];
    const alpha = layer === 'cloud' ? 0.82 : 0.88;
    const out: GlobeOverlayPoint[] = [];
    for (const p of grid.points) {
      const v = p[prop] as number | null;
      if (v == null || !Number.isFinite(v)) continue;
      out.push({
        lat: p.lat,
        lng: p.lon,
        color: colorForValue(layer, v, alpha),
        radius: layer==='wind'?.24:meta.radius ?? 2,
        label: `${p.lat.toFixed(1)}°, ${p.lon.toFixed(1)}° · ${meta.short}: ${Math.abs(v) >= 100 ? Math.round(v) : v.toFixed(1)} ${meta.unit} · valid ${fmtTime(grid.valid_at)}`,
      });
    }
    return out;
  }, [grid, layer]);

  const detailForSelected = cycloneDetail && cycloneDetail.id === selectedCycloneId ? cycloneDetail : null;

  const markers = useMemo<GlobeMarker[]>(() => {
    const list: GlobeMarker[] = [];
    for (const s of activeSystems?.systems || []) {
      if (s.lat == null || s.lon == null) continue;
      if (selectedCycloneId === s.id && detailForSelected) continue;
      const selected = selectedCycloneId === s.id;
      list.push({
        id: s.id,
        name: s.name,
        lat: s.lat,
        lng: s.lon,
        color: windCategoryColor(s.category?.code),
        kind: 'live', wind:s.max_wind_kt,
        selected,
        radius: selected ? 0.14 : 0.27,
        sublabel: `${s.category?.label || s.severity_text || 'Active system'}${s.max_wind_kt != null ? ` · ${Math.round(s.max_wind_kt)} kt` : ''}`,
      });
    }
    if (detailForSelected) {
      list.push({
        id: detailForSelected.id,
        name: detailForSelected.name, wind:detailForSelected.current.wind_kt,
        lat: detailForSelected.current.lat,
        lng: detailForSelected.current.lon,
        color: windCategoryColor(detailForSelected.current.category.code),
        kind: 'live',
        selected: true,
        radius: 0.14,
        sublabel: `${detailForSelected.current.category.label} · ${detailForSelected.current.wind_kt != null ? `${Math.round(detailForSelected.current.wind_kt)} kt` : 'wind n/a'}`,
      });
    }
    return list;
  }, [activeSystems, selectedCycloneId, detailForSelected, showTracks]);

  const paths = useMemo<GlobePath[]>(() => {
    if (!detailForSelected || !showTracks) return [];
    const obs = detailForSelected.observed_track.map((p) => [p.lat, p.lon] as [number, number]);
    const fc = detailForSelected.forecast_track.map((p) => [p.lat, p.lon] as [number, number]);
    const out: GlobePath[] = [];
    if (obs.length > 1) {
      out.push({ id: `obs-${detailForSelected.id}`, name: 'Observed track · official advisory', points: obs, color: '#38bdf8', stroke: 1.7, kind: 'observed' });
    }
    if (fc.length > 0) {
      const from = obs.length > 0 ? [obs[obs.length - 1]] : [];
      out.push({
        id: `fc-${detailForSelected.id}`,
        name: 'Official forecast track · GDACS',
        points: [...from, ...fc],
        color: '#fbbf24',
        stroke: 1.5,
        dashLength: 0.34,
        dashGap: 0.24,
        animateDash: true,
        kind: 'forecast',
      });
    }
    return out;
  }, [detailForSelected, showTracks]);

  const cones = useMemo<GlobeCone[]>(() => (detailForSelected && showTracks ? gdacsCones(detailForSelected) : []), [detailForSelected, showTracks]);

  const meta = LAYER_META[layer];
  const isSatLayer = layer === 'satellite' || layer === 'infrared';

  return (
    <div className="atlas">
      <SiteNav />
      <main className="atlas-world">
        <div className="star-field absolute inset-0 opacity-60"/>
        <nav className="map-dock" aria-label="Earth tools">
          {([['Regions',Navigation],['Layers',Layers],['Wind',Wind],['Storms',Activity],['Weather',Cloud]] as const).map(([name,Icon])=>
            <button key={name} aria-pressed={name==='Wind'?flow:drawer===name} onClick={()=>{if(name==='Wind'){setLayer(flow?'base':'wind');setFlow(!flow);setNight(false);open('')}else toggle(name)}}><Icon size={19}/>{name}</button>)}
        </nav>
        {drawer&&drawer!=='Weather'&&<aside className="map-sheet" key={drawer}>
          <header><h2>{drawer}</h2><button aria-label="Close panel" onClick={()=>open('')}><X/></button></header>
          <div className="sheet-body">
            {drawer==='Regions'&&
            <div className="px-3 pb-3 pt-3">
              <p className="eyebrow mb-2 px-1">Regions</p>
              <div className="grid grid-cols-2 gap-1.5">
                {PRESETS.map((p) => {
                  const active = region.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectPreset(p)}
                      className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        p.id === 'india' ? 'col-span-2' : ''
                      } ${active ? 'border-sky-400/60 bg-sky-400/[0.12]' : 'border-white/[0.07] bg-white/[0.02] hover:border-sky-400/30 hover:bg-white/[0.05]'}`}
                    >
                      <span className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-100">
                        {p.ocean ? <Waves className="h-3 w-3 text-sky-300" /> : <MapPin className="h-3 w-3 text-sky-300" />}
                        {p.name}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-slate-500">{p.kicker}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 px-1 text-[10px] leading-snug text-slate-500">
                Click any country boundary on the globe to select it. Ocean presets enable marine fields (sea-surface temperature, wave height).
              </p>
            </div>}
            {drawer==='Layers'&&<div className="p-3">
              <div className="mb-3 space-y-2 text-xs text-slate-300">
                <label className="block"><input type="checkbox" checked={night} onChange={()=>{setLayer('base');setNight(!night)}}/> Night lights · static</label>
                <label className="block"><input type="checkbox" checked={flow} onChange={()=>{if(layer==='sst')setLayer('wind');setFlow(!flow)}}/> Interpolated wind · km/h</label>
                {flow&&<p>{gridError|| (gridLoading?'Loading vectors…':'Bright tips show motion · longer = faster · regional grid '+fmtTime(grid?.valid_at??null))}</p>}
                <label className="block"><input type="checkbox" checked={clouds} onChange={()=>setClouds(!clouds)}/> Storm clouds · estimated size</label>
                <p>Data-driven atmospheric reconstruction. Satellite layers show daily observations.</p>
              </div>
              <p className="eyebrow mb-2 px-1">Visualization layers</p>
              <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1 lg:gap-1">
                {LAYER_ORDER.map((id) => {
                  const lm = LAYER_META[id];
                  const Icon = LAYER_ICON[id];
                  const active = layer === id;
                  const isImagery = id === 'base' || id === 'satellite' || id === 'infrared';
                  return (
                    <button
                      key={id}
                      type="button"
                      title={lm.label}
                      onClick={() => {open("");setNight(false);setLayer(id);setFlow(id==="wind")}}
                      className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors lg:gap-2.5 ${
                        active ? 'border-sky-400/55 bg-sky-400/[0.12]' : 'border-transparent hover:border-white/10 hover:bg-white/[0.04]'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[12px] font-medium ${active ? 'text-sky-100' : 'text-slate-200'}`}>
                          <span className="lg:hidden">{lm.short}</span>
                          <span className="hidden lg:inline">{lm.label}</span>
                        </span>
                        <span className="hidden truncate text-[10px] text-slate-500 lg:block">{isImagery ? 'NASA imagery' : 'Open-Meteo grid · 48 cells'}</span>
                      </span>
                      <span className="hidden h-3 w-7 shrink-0 rounded-sm border border-white/10 sm:block" style={{ background: LAYER_SWATCH[id] }} />
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setShowTracks((v) => !v)}
                className={`mt-2 flex min-h-[44px] w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  showTracks ? 'border-amber-400/35 bg-amber-400/[0.07]' : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]'
                }`}
                aria-pressed={showTracks}
              >
                <span className="flex items-center gap-2 text-[12px] font-medium text-slate-200">
                  <Activity className="h-3.5 w-3.5 text-amber-300" /> Cyclone tracks & cones
                </span>
                {showTracks ? <Eye className="h-3.5 w-3.5 text-amber-300" /> : <EyeOff className="h-3.5 w-3.5 text-slate-500" />}
              </button>
            </div>}
            {drawer==='Storms'&&<div className="p-3">
              <a href="/lab" className="btn mb-4 w-full">Historical storm replay ↗</a>
              <div className="mb-2 flex items-center justify-between px-1">
                <p className="eyebrow">Live systems · GDACS</p>
                {activeLoading && <RefreshCw className="h-3 w-3 animate-spin text-slate-400" />}
              </div>
              {activeError && (
                <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-2.5 text-[11px] text-amber-200">
                  <p className="flex gap-1.5">
                    <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {activeError}
                  </p>
                  <button type="button" className="btn mt-2 !px-2 !py-1 text-[11px]" onClick={() => setActiveNonce((n) => n + 1)}>
                    Retry
                  </button>
                </div>
              )}
              {!activeError && !activeLoading && activeSystems && activeSystems.systems.length === 0 && (
                <p className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-[11px] leading-relaxed text-slate-400">
                  GDACS currently reports no active tropical cyclones. Historical storms remain available in the Cyclone Lab.
                </p>
              )}
              {!activeError && activeSystems && activeSystems.systems.length > 0 && (
                <div className="space-y-1.5">
                  {activeSystems.systems.map((s) => {
                    const active = selectedCycloneId === s.id;
                    const color = windCategoryColor(s.category?.code);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => selectCyclone(s.id, true)}
                        className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          active ? 'border-amber-400/50 bg-amber-400/[0.08]' : 'border-white/[0.07] bg-white/[0.02] hover:border-amber-400/30 hover:bg-white/[0.05]'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-slate-100">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                            <span className="truncate">{s.name}</span>
                          </span>
                          <span className="mono shrink-0 text-[11px] font-semibold text-slate-200">{s.max_wind_kt != null ? `${Math.round(s.max_wind_kt)} kt` : '—'}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-slate-500">{s.category?.label}{s.source ? ` · ${s.source}` : ''}</span>
                        <span className="mono mt-0.5 block truncate text-[10px] text-slate-500">
                          {s.lat != null && s.lon != null ? `${s.lat.toFixed(1)}°, ${s.lon.toFixed(1)}°` : 'position n/a'} · {fmtTime(s.updated_at)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {activeSystems && (
                <p className="mt-2 px-1 text-[10px] leading-snug text-slate-500">
                  Official advisory data from GDACS (UN/EC JRC), retrieved {fmtTime(activeSystems.retrieved_at)}.
                  {activeSystems.stale ? ' Showing a cached copy because the upstream request failed.' : ''} Not a CYCLONE-X forecast.
                </p>
              )}
            </div>}
          </div>
        </aside>}
        <section className="map-stage">
          <GlobeView
            countries={countries}
            selectedCountryName={selectedCountryName}
            onSelectCountry={handleSelectCountry}
            markers={markers}
            onSelectMarker={handleSelectMarker}
            overlayPoints={overlayPoints}
            paths={paths}
            cones={cones}
            textureUrl={night?'/textures/earth-night.jpg':textureUrl}
            field={flow&&layer!=='sst'?grid:null} clouds={clouds&&!isSatLayer} cover={weather?.parameters.find(p=>p.key==='cloud_cover')?.value}
            onOcean={(lat,lon)=>{setSelectedCycloneId(null);ocean(lat,lon)}}
            focus={focus}
          />

          <div className="place">
            <button onClick={()=>toggle('Regions')}><span className="kicker"><i/> Explore Earth</span>
            <h1>{region.name} <ChevronRight/></h1></button>
            <p>{Math.abs(region.lat).toFixed(2)}° {region.lat<0?'S':'N'} &nbsp; {Math.abs(region.lon).toFixed(2)}° {region.lon<0?'W':'E'}</p>
            <button className="reading" onClick={()=>toggle('Weather')}>{weatherLoading?'Reading atmosphere…':weatherError?'Weather unavailable':weather?.parameters.filter(p=>['temperature_2m','wind_speed_10m'].includes(p.key)).map(p=><span key={p.key}>{p.available?p.display+' '+p.unit:'Unavailable'}</span>)}<ChevronRight size={15}/></button>
          </div>
          {layer==='base'?<button className="layer-tag" onClick={()=>toggle('Layers')}><Layers size={17}/>{night?'Night lights':'Blue Marble'}</button>:<div className="legend">
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-300">Legend · {meta.short}</p>
            {meta.stops.length > 1 ? (
              <>
                <div className="mt-1.5 h-2 w-full rounded-sm border border-white/10" style={{ background: `linear-gradient(to right, ${meta.stops.join(',')})` }} />
                <div className="mono mt-1 flex justify-between text-[9px] text-slate-400">
                  {meta.legendTicks.map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>
                <p className="mt-0.5 text-[10px] font-medium text-slate-300">{meta.unit}</p>
                <p className="mt-1 hidden text-[10px] leading-snug text-slate-500 xl:block">{meta.description}</p>
              </>
            ) : (
              <p className="mt-1 hidden text-[10px] leading-snug text-slate-400 xl:block">{meta.description}</p>
            )}
            {isSatLayer && satState.active && (
              <p className="mono mt-1.5 border-t border-white/10 pt-1.5 text-[9px] leading-snug text-slate-400">
                {satState.loading ? 'Loading NASA GIBS composite…' : satState.error ? 'Composite unavailable' : `MODIS Aqua · ${satState.date || 'latest'} · daily`}
              </p>
            )}
            {isWeatherLayer(layer) && grid && (
              <p className="mono mt-1.5 border-t border-white/10 pt-1.5 text-[9px] leading-snug text-slate-400">
                48 model cells · valid {fmtTime(grid.valid_at)}
              </p>
            )}
            {isWeatherLayer(layer) && gridError && (
              <p className="mt-1.5 border-t border-white/10 pt-1.5 text-[9px] leading-snug text-amber-300">Layer unavailable: {gridError}</p>
            )}
          </div>}

          {/* Layer loading / error banners */}
          {isWeatherLayer(layer) && gridLoading && (
            <div className="pointer-events-none absolute bottom-14 left-1/2 z-10 -translate-x-1/2 rounded-full border border-white/10 bg-ink-950/85 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur-sm">
              Loading {meta.short.toLowerCase()} field…
            </div>
          )}
          {isSatLayer && satState.error && (
            <div className="pointer-events-none absolute bottom-14 left-1/2 z-10 w-[70%] max-w-sm -translate-x-1/2 rounded-lg border border-amber-400/30 bg-ink-950/90 px-3 py-2 text-center text-[11px] leading-snug text-amber-200">
              Satellite composite unavailable — showing base Earth. {satState.error}
            </div>
          )}
          {countriesError && (
            <div className="pointer-events-none absolute left-1/2 top-20 z-10 w-[70%] max-w-sm -translate-x-1/2 rounded-lg border border-amber-400/30 bg-ink-950/90 px-3 py-2 text-center text-[11px] text-amber-200">
              Country boundaries unavailable: {countriesError}
            </div>
          )}
        </section>

        {/* RIGHT: weather + selected cyclone */}
        {drawer==='Weather'&&<aside ref={rightPanelRef} className="map-sheet weather-sheet">
          <header><h2>Conditions</h2><button aria-label="Close panel" onClick={()=>open('')}><X/></button></header>
          <div className="sheet-body">
          {selectedCycloneId && (
            <><a className="btn" href={'/lab?active='+encodeURIComponent(selectedCycloneId)}>Open active system in Lab ↗</a>
            <CyclonePanel
              detail={detailForSelected}
              loading={cycloneLoading}
              error={cycloneError}
              onClose={() => setSelectedCycloneId(null)}
              onRetry={() => setCycloneNonce((n) => n + 1)}
            /></>
          )}
          <WeatherPanel weather={weather&&curl&&curl.vorticity!=null?{...weather,parameters:weather.parameters.map(p=>p.key!=="vorticity"?p:{...p,available:true,value:curl.vorticity,display:curl.vorticity?.toExponential(2)??null,kind:'derived',source:'Open-Meteo · derived 10 m curl'+(curl.stale?' (stale)':''),valid_at:curl.valid_at,unavailable_reason:null})}:weather} loading={weatherLoading} error={weatherError} onRetry={() => setWeatherNonce((n) => n + 1)} />
          </div>
        </aside>}
      </main>
    </div>
  )
}
