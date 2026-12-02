/**
 * Shared shapes for the city timelapse series. Coordinates are [latitude, longitude].
 * Walls and built-up areas are simplified sketches (약도), not surveyed lines.
 */
import type { PopulationPoint } from "./logic";
import type { ModelKind } from "./scene";

export type LatLon = [number, number];

/** Map window. Must match the city's entry in scripts/city-timelapse/bake.py. */
export interface MapWindow {
  south: number;
  north: number;
  west: number;
  east: number;
}

export interface Era {
  from: number;
  name: string;
  summary: string;
}

export interface TimelineEvent {
  year: number;
  text: string;
}

export interface Wall {
  id: string;
  name: string;
  /** Year building starts. */
  from: number;
  /** Years the line takes to draw in on screen (longer than the real works so it is visible). */
  draw: number;
  /** Year the wall stops defending the city (or is pulled down) and fades. */
  fade?: number;
  /** Year nothing of it is left above ground; the line leaves the map. */
  gone?: number;
  closed: boolean;
  line: LatLon[];
}

export interface Circle {
  at: LatLon;
  /** Radius in metres. */
  r: number;
}

/** Built-up area keyframe; the map cross-fades between neighbours. */
export interface Extent {
  year: number;
  circles: Circle[];
}

export interface Landmark {
  id: string;
  name: string;
  at: LatLon;
  from: number;
  /** Year it falls out of use and survives as a ruin. */
  ruin?: number;
  /** Year a ruin is rebuilt and used again. */
  back?: number;
  /** Year it disappears from the map. */
  gone?: number;
  note: string;
  /** Shape in the 3D view; `size` 1 is the default footprint, `turn` is degrees clockwise from north. */
  model?: { kind: ModelKind; size?: number; turn?: number };
}

export interface Place {
  name: string;
  at: LatLon;
}

export interface CityData {
  id: string;
  /** Korean city name used in headings, e.g. "로마". */
  name: string;
  map: MapWindow;
  /** Width / height of the baked relief image. */
  aspect: number;
  reliefAlt: string;
  /** Length of the scale bar in km. */
  scaleKm: number;
  eras: Era[];
  events: TimelineEvent[];
  /** Rounded estimates for early years, census or register counts for modern ones. */
  population: PopulationPoint[];
  /** Label above the population figure, e.g. "인구(추정)". */
  populationLabel: string;
  walls: Wall[];
  /** What the thick lines are called in the legend; defaults to "성벽". */
  lineWord?: string;
  extents: Extent[];
  landmarks: Landmark[];
  places: Place[];
  /** Rivers drawn as vectors over the relief, in 0..1 map units. Water baked into the relief needs none. */
  rivers?: [number, number][][];
  /** True when scripts/city-timelapse/buildings.py has baked `<id>-buildings.png` (today's real building grid). */
  buildingGrid?: boolean;
  /** True when scripts/city-timelapse/building-years.py has baked `<id>-years.png` (when today's buildings went up). */
  buildingYears?: boolean;
  /** Set when bake.py wrote `<id>-height.png`: the height in metres that its white stands for. Turns on the 3D view. */
  terrainMaxM?: number;
  /** True when bake.py wrote `<id>-water.webp`; it is drawn over the built-up area. */
  waterOverlay?: boolean;
  /** Hand-sketched rivers, canals and lakes in [lat, lon], for water the elevation data cannot show. */
  waterways?: { line: LatLon[]; thin?: boolean }[];
  /** One-line data credit shown under the map. */
  credit: string;
}

export const circle = (lat: number, lon: number, r: number): Circle => ({ at: [lat, lon], r });

/** Circles on a square grid covering a lat/lon box, for built-up areas that fill a whole district. */
export function grid(south: number, north: number, west: number, east: number, stepM: number): Circle[] {
  const out: Circle[] = [];
  const dLat = stepM / 111320;
  const dLon = stepM / (111320 * Math.cos((((south + north) / 2) * Math.PI) / 180));
  const round = (n: number) => Math.round(n * 1e4) / 1e4;
  for (let lat = south + dLat / 2; lat < north; lat += dLat)
    for (let lon = west + dLon / 2; lon < east; lon += dLon) out.push(circle(round(lat), round(lon), Math.round(stepM * 0.72)));
  return out;
}

/** Closed rectangle as a wall line, clockwise from the north-west corner. */
export const rect = (north: number, south: number, west: number, east: number): LatLon[] => [
  [north, west], [north, east], [south, east], [south, west],
];
