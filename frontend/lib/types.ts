export type Json = Record<string, any>;

export interface WeatherParam {
  key: string;
  label: string;
  value: number | null;
  display: string | null;
  unit: string;
  available: boolean;
  kind: string;
  source: string;
  valid_at: string | null;
  min: number | null;
  max: number | null;
  note: string | null;
  direction_text: string | null;
  unavailable_reason: string | null;
}

export interface WeatherResponse {
  history?:Record<string,number[]>
  location: { name: string; lat: number; lon: number; ocean: boolean; resolved_lat?: number; resolved_lon?: number; elevation_m?: number | null };
  provider: string;
  provenance: { weather_url: string; marine_url: string | null; retrieved_at: string; kind: string; attribution: string; stale: boolean };
  time: { valid_at: string | null; retrieved_at: string; timezone: string; kind: string; forecast_horizon_hours: number };
  parameters: WeatherParam[];
  trend: { time: string[]; temperature_c: (number | null)[]; precipitation_mm: (number | null)[]; wind_kmh: (number | null)[]; cloud_cover_pct: (number | null)[] };
  stale: boolean;
  note: string;
}

export interface GridPoint {
  sst_c?:number|null;
  lat: number; lon: number;
  temperature_c: number | null; wind_kmh: number | null; wind_direction_deg: number | null;
  precipitation_mm: number | null; pressure_hpa: number | null; cloud_cover_pct: number | null; humidity_pct: number | null;
}

export interface GridResponse {
  bbox: { lat_min: number; lat_max: number; lon_min: number; lon_max: number };
  grid: { cols: number; rows: number };
  points: GridPoint[];
  valid_at: string | null; retrieved_at: string; stale: boolean; source: string;
  layers: Record<string, { unit: string; label: string; min: number; max: number }>;
  note: string;
}

export interface ActiveSystem {
  id: string; episode_id: number | null; eventname: string; name: string; source: string | null;
  alert_level: string | null; lat: number | null; lon: number | null;
  max_wind_kmh: number | null; max_wind_kt: number | null; severity_text: string | null;
  category: { code: string; label: string; min_kt?: number | null; max_kt?: number | null };
  updated_at: string | null; from: string | null; to: string | null;
  report_url: string | null; geometry_url: string | null; countries: string[];
}

export interface ActiveListResponse {
  systems: ActiveSystem[];
  retrieved_at: string; stale: boolean;
  provenance: { source: string; url: string; kind: string; coverage: string; note: string };
}

export interface TrackPoint {
  r34_km?:(number|null)[]; eye_km?:number|null; standard?:string; period?:string; agency?:string; wind_source?:string;
  index?: number; time: string | null; lat: number; lon: number; kind?: string; label?: string | null; source?: string;
}

export interface ActiveCycloneDetail {
  experimental_track?:PredictionBlock
  id: string; episode_id: number | null; eventname: string; name: string; source: string | null;
  alert_level: string | null; report_url: string | null;
  current: {
    lat: number; lon: number; valid_at: string | null; wind_kmh: number | null; wind_kt: number | null;
    category: { code: string; label: string }; severity_text: string | null; pressure_hpa: number | null;
    pressure_note: string; kind: string;
  };
  movement: { direction_deg: number; direction_text: string; speed_kmh: number; speed_kt: number; from_time: string; to_time: string; note: string } | null;
  observed_track: TrackPoint[];
  forecast_track: TrackPoint[];
  cones: { type: string; coordinates: any }[];
  provenance: { source: string; list_url: string; event_url: string; geometry_url: string; retrieved_at: string; updated_at: string | null; kind: string; note: string; stale: boolean; warnings: string[] };
}

export interface StormSummary {
  sid: string; name: string; season: number | null; basin: string; basin_label: string;
  subbasin: string; subbasin_label: string | null; start: string; end: string;
  max_wind_kt: number; min_pressure_hpa: number | null; peak_category: string; peak_category_label: string;
  points: number; is_indian_ocean: boolean;
}

export interface HistoricalListResponse {
  storms: StormSummary[];
  retrieved_at: string;
  provenance: { source: string; url: string; kind: string; note: string };
  stale: boolean;
}

export interface ModelMeta {
  provider: string; model: string; version: string; kind: string; license: string;
  source_url: string | null; calibrated: boolean; notes: string | null; metrics: Json; disclaimer?: string;
}

export interface PredictionBlock {
  available: boolean;
  reason?: string;
  kind?: string;
  model?: ModelMeta;
  horizon_hours?: number;
  horizons?: any[];
  probability?: number | null;
  probability_percent?: number | null;
  note?: string;
  [key: string]: any;
}

export interface HistoricalDetail {
  meta: StormSummary & { peak_category: { code: string; label: string }; peak_time: string | null; peak_category_label?: string };
  track: (TrackPoint & { wind_kt: number | null; wind_kmh: number | null; pressure_hpa: number | null; category: string; category_label: string; nature?: string })[];
  default_analysis_index: number;
  analysis_indices: number[];
  analysis_index: number;
  analysis: {
    data_kind: string;
    analysis_point: TrackPoint & { wind_kt: number | null; wind_kmh: number | null; category: string; category_label: string; pressure_hpa: number | null };
    observed: { identification: Json; classification: Json };
    predictions: { genesis: PredictionBlock; track: PredictionBlock; intensity: PredictionBlock };
    provenance: { kind: string; note: string; retrieved_at: string };
    disclaimer: string;
  };
  provenance: { archive_downloaded?:string; source: string; url: string; kind: string; note: string; stale: boolean };
}

export interface LabObservation {
  filename: string | null; ok: boolean; status: string; reason: string | null; message: string | null;
  wind_kt: number | null; wind_kmh: number | null; category_code: string | null; category_label: string | null;
  class_probs: Record<string, number> | null; class_argmax: string | null; class_head_note?: string | null;
  dropout_std_kt: number | null; confidence: number | null; confidence_status: string | null;
  gate: Json | null; preprocessing: string | null; input: Json | null; model: ModelMeta | null; retrieved_at: string | null;
}

export interface LabAnalyzeResponse {
  data_kind: string;
  observation: LabObservation;
  identification: Json;
  classification: { available: boolean; dims: Record<string, { code: string; label: string; value: number | null; unit?: string; explanation: string }>; summary?: string; note?: string; reason?: string; model?: ModelMeta };
  predictions: { genesis: PredictionBlock; track: PredictionBlock; intensity: PredictionBlock };
  provenance: Json;
  disclaimer: string;
}
