/** Types for the 3D neighbourhood series (wiki 「3D로 걷는 우리 동네」). */

/** [lat, lon] in degrees. */
export type LatLon = [number, number];

/** Where the camera looks from, in local metres (x east, y north) around the baked box centre. */
export interface Camera {
  /** Point on the ground the camera looks at. */
  at: [number, number];
  /** Distance from that point in metres. */
  dist: number;
  /** Degrees above the horizon (90 = straight down). */
  tilt: number;
  /** Compass heading the camera faces, degrees (0 = looking north, 90 = looking east). */
  turn: number;
}

export interface Light {
  /** Sun compass direction (degrees, 0 = north, 90 = east) and height above the horizon. */
  sunTurn: number;
  sunHeight: number;
  /** 0 = day, 1 = full night (lit windows, street glow). */
  night: number;
}

export interface Source {
  label: string;
  url?: string;
}

export interface Step {
  title: string;
  /** Short badge over the map, e.g. "서울숲". */
  badge: string;
  text: string;
  camera: Camera;
  light: Light;
  /** 0..1: how strongly the café and bar dots show. */
  spots: number;
  /** Place labels (ids from `places`) to show in this step. */
  places: string[];
  sources: Source[];
}

export interface Place {
  id: string;
  name: string;
  at: LatLon;
  kind: "landmark" | "station" | "street" | "water";
}

export interface Neighborhood {
  id: string;
  title: string;
  /** Baked file under public/data/neighborhood-3d/ (scripts/neighborhood-3d/bake.py). */
  data: string;
  /** Box centre used by the bake, [lat, lon]. */
  origin: LatLon;
  /** Still image shown before the 3D view loads and when WebGL is missing. */
  poster: string;
  posterAlt: string;
  places: Place[];
  steps: Step[];
  credits: Source[];
}

/** The baked file (see bake.py for the layout of each list). */
export interface Baked {
  name: string;
  release: string;
  origin: [number, number];
  extent: [number, number, number, number];
  /** Context box around the district: bigger buildings, main roads, water and parks only. */
  around: [number, number, number, number];
  buildings: [number[], number, number, number][];
  roads: [number[], number, number][];
  rails: [number[], number, number][];
  decks: [number[], number, number, number][];
  areas: [number[], number][];
  spots: [number, number, number][];
}
