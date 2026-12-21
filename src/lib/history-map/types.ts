/**
 * Shared shapes for the 3D history map series (src/components/mdx/HistoryMap3D.astro).
 * Coordinates are [latitude, longitude]. Territories are rough sketches (약도) of the kind
 * school atlases draw, not surveyed borders: they are drawn past the coast and clipped to land.
 */
export type LatLon = [number, number];

/** Map window. Must match the map's entry in scripts/history-map/bake.py. */
export interface MapWindow {
  south: number;
  north: number;
  west: number;
  east: number;
}

export interface Power {
  id: string;
  name: string;
  /** Fill colour of its territory, as "r, g, b". */
  rgb: string;
}

export interface Territory {
  power: string;
  /** One or more closed outlines. */
  shapes: LatLon[][];
  /** Where the power's name sits in this step. */
  label: LatLon;
}

export interface Camera {
  /** Point the camera looks at. */
  at: LatLon;
  /** Distance in map widths (1 = the whole map fills the view). */
  dist: number;
  /** Degrees above the horizon. */
  tilt: number;
  /** Degrees clockwise from north that the camera faces. */
  turn: number;
}

export interface Source {
  label: string;
  url?: string;
}

export interface Step {
  /** Year shown on the badge; omitted for the opening "land" step. */
  year?: number;
  title: string;
  text: string;
  territories: Territory[];
  /** Ids of places marked in this step. */
  places: string[];
  camera: Camera;
  /** Where the facts in `text` come from. */
  sources: Source[];
}

export interface Place {
  id: string;
  name: string;
  at: LatLon;
  kind: "capital" | "battle" | "stele" | "port" | "pass" | "river";
  note: string;
}

export interface HistoryMap {
  id: string;
  title: string;
  map: MapWindow;
  /** Width / height of the baked images (printed by bake.py). */
  aspect: number;
  /** Metres that white stands for in `<id>-height.png` (height_max in bake.py). */
  terrainMaxM: number;
  imageAlt: string;
  powers: Power[];
  places: Place[];
  steps: Step[];
  /** Data credits always shown on the map, one per line. */
  credits: Source[];
}
