// Colour scales and text helpers shared by the Explore layers and legend.

export const WEATHER_LAYERS = ['temperature', 'sst', 'wind', 'precipitation', 'pressure', 'cloud'] as const;
export type WeatherLayer = (typeof WEATHER_LAYERS)[number];
export type ExploreLayer = 'base' | 'satellite' | 'infrared' | WeatherLayer;

export function isWeatherLayer(layer: ExploreLayer): layer is WeatherLayer {
  return (WEATHER_LAYERS as readonly string[]).includes(layer);
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rampColor(t: number, stops: string[], alpha = 0.85): string {
  const x = Math.max(0, Math.min(1, t));
  const scaled = x * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(scaled));
  const f = scaled - i;
  const a = hexToRgb(stops[i]);
  const b = hexToRgb(stops[i + 1]);
  return `rgba(${Math.round(lerp(a[0], b[0], f))},${Math.round(lerp(a[1], b[1], f))},${Math.round(lerp(a[2], b[2], f))},${alpha})`;
}

export const LAYER_META: Record<ExploreLayer, {
  label: string; short: string; unit: string; min: number; max: number; stops: string[];
  property?: keyof import('./types').GridPoint; radius?: number; description: string; legendTicks: string[];
}> = {
  base: { label: 'Blue Marble Earth', short: 'Base Earth', unit: '', min: 0, max: 1, stops: ['#1e3a5f'], description: 'NASA Blue Marble surface imagery with shaded relief.', legendTicks: [] },
  satellite: { label: 'Satellite · true colour', short: 'Satellite', unit: 'daily composite', min: 0, max: 1, stops: ['#1e3a5f'], description: 'NASA GIBS MODIS Aqua corrected reflectance (true colour), latest available daily global composite.', legendTicks: [] },
  infrared: { label: 'Infrared · cloud-top temperature', short: 'Infrared', unit: 'daily composite', min: 0, max: 1, stops: ['#312e81'], description: 'NASA GIBS MODIS Aqua cloud-top temperature (day), a global daily infrared proxy composite.', legendTicks: [] },
  sst: { label:'Sea surface temperature', short:'Ocean SST',unit:'°C',min:0,max:35,stops:['#2356b3','#13d8df','#facc15','#f42d35'],property:'sst_c',radius:1.25,description:'Marine model cells only',legendTicks:['0','12','23','35'] },
  temperature: { label: 'Temperature (2 m)', short: 'Temperature', unit: '°C', min: -10, max: 45, stops: ['#1d4ed8', '#22d3ee', '#a3e635', '#facc15', '#fb923c', '#dc2626'], property: 'temperature_c', radius: 1.3, description: 'Open-Meteo model temperature at 2 m on a sampled grid. Dots are grid cells, not station observations.', legendTicks: ['-10', '7', '24', '45'] },
  wind: { label: 'Wind speed (10 m)', short: 'Wind', unit: 'km/h', min: 0, max: 120, stops: ['#0e7490', '#22d3ee', '#86efac', '#fde047', '#fb923c', '#ef4444'], property: 'wind_kmh', radius: 1.3, description: 'Open-Meteo model 10 m wind speed. Streaks follow interpolated motion. Length scales with speed.', legendTicks: ['0', '30', '60', '120'] },
  precipitation: { label: 'Precipitation (current)', short: 'Precipitation', unit: 'mm', min: 0, max: 20, stops: ['#1e3a8a', '#2563eb', '#38bdf8', '#a5f3fc', '#f0f9ff'], property: 'precipitation_mm', radius: 1.35, description: 'Open-Meteo current precipitation field. Dry grid cells are shown in deep blue.', legendTicks: ['0', '5', '10', '20'] },
  pressure: { label: 'Surface pressure', short: 'Pressure', unit: 'hPa', min: 980, max: 1035, stops: ['#7c3aed', '#2563eb', '#0891b2', '#34d399', '#facc15', '#f97316'], property: 'pressure_hpa', radius: 1.3, description: 'Open-Meteo model surface pressure. Lower values are purple, higher values are orange.', legendTicks: ['980', '1000', '1020', '1035'] },
  cloud: { label: 'Cloud cover', short: 'Cloud cover', unit: '%', min: 0, max: 100, stops: ['#0c1627', '#334155', '#64748b', '#cbd5e1', '#f8fafc'], property: 'cloud_cover_pct', radius: 1.35, description: 'Open-Meteo model total cloud cover. Dark dots are clear, pale dots are overcast.', legendTicks: ['0', '50', '100'] },
};

export const LAYER_ORDER: ExploreLayer[] = ['base', 'satellite', 'infrared', 'temperature', 'sst', 'wind', 'precipitation', 'pressure', 'cloud'];

export function layerOpacity(layer: ExploreLayer): number {
  return layer === 'cloud' ? 0.8 : 0.86;
}

export function colorForValue(layer: ExploreLayer, value: number | null, alpha = 0.86): string {
  const meta = LAYER_META[layer];
  if (value === null || !Number.isFinite(value)) return 'rgba(100,116,139,0.25)';
  const t = (value - meta.min) / (meta.max - meta.min);
  return rampColor(t, meta.stops, alpha);
}

export function windCategoryColor(code: string | undefined): string {
  switch (code) {
    case 'disturbance': return '#38bdf8';
    case 'depression': return '#22d3ee';
    case 'tropical_storm': return '#a3e635';
    case 'severe': return '#facc15';
    case 'very_severe': return '#fb923c';
    case 'extreme': return '#fb7185';
    default: return '#94a3b8';
  }
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return 'Unavailable';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }) + ' UTC';
}

export function fmtShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function kmCircleRing(lat: number, lon: number, radiusKm: number, steps = 48): [number, number][] {
  const ring: [number, number][] = [];
  const latRad = (lat * Math.PI) / 180;
  const angle = radiusKm/6371
  for(let i=0;i<steps;i++){
    const bearing = 2*Math.PI*i/steps
    const phi = Math.asin(Math.sin(latRad)*Math.cos(angle)+Math.cos(latRad)*Math.sin(angle)*Math.cos(bearing))
    const delta = Math.atan2(Math.sin(bearing)*Math.sin(angle)*Math.cos(latRad), Math.cos(angle)-Math.sin(latRad)*Math.sin(phi))
    ring.push([((lon+delta*180/Math.PI+540)%360)-180,phi*180/Math.PI])
  }
  ring.push(ring[0])
  return ring
}
