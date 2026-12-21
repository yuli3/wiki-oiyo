/** Pure helpers for the 3D history maps (no DOM). */
import type { Camera, LatLon, MapWindow } from "./types.ts";

/** Plate carrée into 0..1 map units (x right, y down), matching bake.py's lat/lon grid. */
export function toMap(map: MapWindow, [lat, lon]: LatLon): [number, number] {
  return [(lon - map.west) / (map.east - map.west), (map.north - lat) / (map.north - map.south)];
}

/** Ground width of the window in kilometres at its middle latitude. */
export function widthKm(map: MapWindow): number {
  const mid = (((map.south + map.north) / 2) * Math.PI) / 180;
  return (map.east - map.west) * 111.32 * Math.cos(mid);
}

export function inside(map: MapWindow, [lat, lon]: LatLon): boolean {
  return lat >= map.south && lat <= map.north && lon >= map.west && lon <= map.east;
}

/** Smooth start and stop for camera flights and colour fades. */
export function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Shortest turn from a to b in degrees, so the camera never spins the long way round. */
export function turnDelta(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

export function blendCamera(a: Camera, b: Camera, t: number): Camera {
  const e = ease(t);
  const mix = (x: number, y: number) => x + (y - x) * e;
  // Pull back a little mid-flight so long moves read as a flight, not a slide.
  const lift = Math.sin(Math.PI * e) * Math.min(0.35, Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) * 0.12);
  return {
    at: [mix(a.at[0], b.at[0]), mix(a.at[1], b.at[1])],
    dist: mix(a.dist, b.dist) + lift,
    tilt: mix(a.tilt, b.tilt),
    turn: a.turn + turnDelta(a.turn, b.turn) * e,
  };
}

export function formatYear(year: number): string {
  return year < 0 ? `기원전 ${-year}년` : `${year}년`;
}
