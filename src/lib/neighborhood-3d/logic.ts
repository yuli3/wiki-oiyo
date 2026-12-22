/** Pure helpers for the 3D neighbourhoods (no DOM, no three.js). */
import type { Camera, LatLon, Light } from "./types.ts";

const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LON = 111_320;

/** Degrees to local metres (x east, y north) around the bake origin. Good to well under 1 m across a few km. */
export function toLocal(origin: LatLon, [lat, lon]: LatLon): [number, number] {
  return [(lon - origin[1]) * M_PER_DEG_LON * Math.cos((origin[0] * Math.PI) / 180), (lat - origin[0]) * M_PER_DEG_LAT];
}

/** Smooth start and stop for camera flights and fades. */
export function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Shortest turn from a to b in degrees. */
export function turnDelta(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

export function blendCamera(a: Camera, b: Camera, t: number): Camera {
  const e = ease(t);
  const mix = (x: number, y: number) => x + (y - x) * e;
  // Long moves rise a little mid-flight, so they read as a flight over the roofs.
  const span = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
  const lift = Math.sin(Math.PI * e) * Math.min(900, span * 0.35);
  // Distance blends in log space so a zoom from 3 km to 150 m feels even.
  const dist = Math.exp(mix(Math.log(a.dist), Math.log(b.dist))) + lift;
  return {
    at: [mix(a.at[0], b.at[0]), mix(a.at[1], b.at[1])],
    dist,
    tilt: mix(a.tilt, b.tilt),
    turn: a.turn + turnDelta(a.turn, b.turn) * e,
  };
}

export function blendLight(a: Light, b: Light, t: number): Light {
  const e = ease(t);
  return {
    sunTurn: a.sunTurn + turnDelta(a.sunTurn, b.sunTurn) * e,
    sunHeight: a.sunHeight + (b.sunHeight - a.sunHeight) * e,
    night: a.night + (b.night - a.night) * e,
  };
}

/** Camera eye in local metres, [x east, y north, z up]. */
export function eyeOf(camera: Camera): [number, number, number] {
  const tilt = (camera.tilt * Math.PI) / 180;
  const turn = (camera.turn * Math.PI) / 180;
  const flat = Math.cos(tilt) * camera.dist;
  return [camera.at[0] - Math.sin(turn) * flat, camera.at[1] - Math.cos(turn) * flat, Math.sin(tilt) * camera.dist];
}

/** Unit vector towards the sun, [x east, y north, z up]. */
export function sunVector(light: Light): [number, number, number] {
  const h = (light.sunHeight * Math.PI) / 180;
  const t = (light.sunTurn * Math.PI) / 180;
  return [Math.sin(t) * Math.cos(h), Math.cos(t) * Math.cos(h), Math.sin(h)];
}

/** Small deterministic hash in 0..1, so the same building always gets the same look. */
export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Counter-clockwise test on a flat [x0, y0, x1, y1, ...] ring. */
export function ringArea(flat: number[]): number {
  let a = 0;
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    a += flat[i] * flat[j + 1] - flat[j] * flat[i + 1];
  }
  return a / 2;
}
