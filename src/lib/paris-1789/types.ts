/**
 * Shapes for the Paris 1789 walk (src/components/mdx/Paris1789.astro).
 * The local frame is in metres: x east, y north, (0, 0) at the July Column on today's place de la Bastille.
 * Streets come from Verniquet's survey (verniquet.json, baked by scripts/paris-1789/bake.py); houses are
 * generated along them (logic.ts) and are a reconstruction, not surveyed buildings.
 */
export type XY = [number, number];

export type StreetKind = "main" | "street" | "alley" | "square" | "quay" | "boulevard" | "bridge" | "gate";

export interface Street {
  name: string;
  kind: StreetKind;
  pts: XY[];
}

export interface Plan {
  origin: [number, number];
  source: string;
  streets: Street[];
  water: XY[];
  island: XY[];
  ditch: XY[];
}

export interface Source {
  label: string;
  url?: string;
}

export interface Place {
  id: string;
  name: string;
  at: XY;
  note: string;
}

export interface Camera {
  /** Point looked at. */
  at: XY;
  /** Distance from that point, metres. */
  dist: number;
  /** Degrees above the horizon. */
  tilt: number;
  /** Degrees clockwise from north that the camera faces. */
  turn: number;
}

export interface Step {
  /** Badge, e.g. "7월 14일 오후 1시 30분". */
  when: string;
  /** Short chip label. */
  chip: string;
  title: string;
  text: string;
  /** Hour of day for the light (0-24). */
  hour: number;
  /** 0 = ordinary street life, 1 = the whole faubourg at the fortress. */
  crowd: number;
  /** Where the crowd gathers; the fortress front when omitted. */
  crowdAt?: XY;
  /** Gun smoke over the fortress. */
  smoke: boolean;
  /** The guns of the French Guards are drawn up before the gate. */
  guns?: boolean;
  /** Share of the fortress still standing (1 = whole, 0 = razed). */
  fortress: number;
  places: string[];
  camera: Camera;
  sources: Source[];
}

/** One generated house: a block with a pitched roof. */
export interface House {
  x: number;
  y: number;
  /** Frontage along the street, metres. */
  w: number;
  /** Depth back from the street, metres. */
  d: number;
  /** Eaves height, metres. */
  h: number;
  /** Radians, the facade's direction (the street side faces +d). */
  angle: number;
  /** Wall colour index into WALLS. */
  wall: number;
  /** 0 slate, 1 clay tile. */
  roof: number;
}

export interface Tree {
  x: number;
  y: number;
  r: number;
}
