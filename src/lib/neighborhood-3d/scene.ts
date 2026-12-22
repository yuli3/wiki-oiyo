/**
 * 3D view for the neighbourhood series: real building footprints, streets, water and parks from
 * the open Overture Maps release (baked by scripts/neighborhood-3d/bake.py), lit by a moving sun.
 *
 * Facades are drawn in the shader from each wall's own size (floors, window bays, brick or glass),
 * so nothing is a photo texture and the whole district stays one small download. Loaded on demand
 * by Neighborhood3D.astro, and bundled as-is by scripts/neighborhood-3d/shorts/ to film the shorts.
 *
 * Axes: three.js x = east, y = up, z = south (local metres from the bake origin).
 */
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { blendCamera, blendLight, ease, eyeOf, hash01, sunVector, toLocal } from "./logic";
import type { Baked, Camera, LatLon, Light, Neighborhood } from "./types";

export interface ViewOffset {
  turn: number;
  tilt: number;
  zoom: number;
}

export interface SceneOptions {
  /** 4x MSAA and a 4096 shadow map. On for the shorts and large screens. */
  quality?: "high" | "normal";
  /** Device pixel ratio cap. */
  maxPixelRatio?: number;
  /** Vertical field of view in degrees (default 42; the 9:16 shorts use a wider one). */
  fov?: number;
}

export interface NeighborhoodScene {
  canvas: HTMLCanvasElement;
  /** Draw moment `t` (0..1) of the move from step `from` to `to`; `clock` (seconds) drives trains and water. */
  view(from: number, to: number, t: number, offset?: ViewOffset, clock?: number): void;
  project(at: LatLon): { left: number; top: number } | null;
  camera(): Camera;
  resize(): void;
  dispose(): void;
}

// Facade styles, chosen per building in buildingGeometry().
const STYLE = { brick: 0, apartment: 1, glass: 2, shop: 3, factory: 4, plaster: 5 } as const;
const FLOOR_M = 3.3;

const BRICKS = [0x8e4a35, 0x9a5a40, 0x7d3f2f, 0xa46a4f, 0x8a5745];
const PLASTER = [0xcfc3ad, 0xb8a58a, 0xd9d2c5, 0xa89a86, 0xc7b08e, 0xbdb5a8, 0x9e958a, 0xd2c1a2, 0xb39b7f];
const APARTMENT = [0xe2ddd2, 0xd6d0c4, 0xe8e2d6, 0xcfc8bb];
const GLASS = [0x55697a, 0x4a5f70, 0x667887, 0x3f5466, 0x6f7a80];
const FACTORY = [0x9c9a94, 0x8f8a82, 0xa8a39a, 0x8e4a35];
const ROOF_GREEN = 0x58806a; // the green waterproof paint on Seoul's flat roofs
const ROOF_GREY = [0x8d8c88, 0x9a9893, 0x7e7d79, 0xa5a39d];

function srgb(hex: number, jitter = 0, seed = 0): THREE.Color {
  const c = new THREE.Color(hex);
  if (jitter) c.offsetHSL(0, 0, (hash01(seed) - 0.5) * jitter);
  return c;
}

/** Walls and roofs of every building in one geometry, with per-vertex facade data. */
function buildingGeometry(data: Baked, roofBoxes: number[][]) {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const facade: number[] = []; // style, bay width, seed, isWall

  data.buildings.forEach(([ring, hdm, kind, flags], index) => {
    const h = hdm / 10;
    const n = ring.length / 2;
    const xs: number[] = [];
    const zs: number[] = [];
    for (let i = 0; i < n; i++) {
      xs.push(ring[i * 2] / 10);
      zs.push(-ring[i * 2 + 1] / 10);
    }
    const seed = index * 7.13;
    const r = hash01(seed);
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += xs[i] * -zs[j] - xs[j] * -zs[i];
    }
    area = Math.abs(area / 2);
    const tall = h > 24;
    // kind: 0 house, 1 apartments, 2 commercial, 3 industrial, 4 school, 5 office, 6 other, 7 station, 8 religious
    let style: number;
    let wall: THREE.Color;
    if (kind === 1) {
      style = STYLE.apartment;
      wall = srgb(APARTMENT[Math.floor(r * APARTMENT.length)], 0.04, seed);
    } else if (kind === 5 || (tall && kind !== 4)) {
      style = r < 0.75 ? STYLE.glass : STYLE.plaster;
      wall = style === STYLE.glass ? srgb(GLASS[Math.floor(r * 40) % GLASS.length], 0.05, seed) : srgb(PLASTER[Math.floor(r * 70) % PLASTER.length], 0.05, seed);
    } else if (kind === 3 || (area > 900 && h < 10)) {
      style = STYLE.factory;
      wall = srgb(FACTORY[Math.floor(r * FACTORY.length)], 0.06, seed);
    } else if (kind === 2 || kind === 7) {
      style = r < 0.4 ? STYLE.brick : STYLE.shop;
      wall = style === STYLE.brick ? srgb(BRICKS[Math.floor(r * 50) % BRICKS.length], 0.06, seed) : srgb(PLASTER[Math.floor(r * 70) % PLASTER.length], 0.06, seed);
    } else if (kind === 4) {
      style = STYLE.plaster;
      wall = srgb(0xd8cbb3, 0.04, seed);
    } else {
      // Houses and small walk-ups: Seongsu's red brick, with painted plaster mixed in.
      style = r < 0.62 ? STYLE.brick : STYLE.plaster;
      wall = style === STYLE.brick ? srgb(BRICKS[Math.floor(r * 50) % BRICKS.length], 0.07, seed) : srgb(PLASTER[Math.floor(r * 70) % PLASTER.length], 0.06, seed);
    }
    const bay = style === STYLE.glass ? 1.6 : style === STYLE.apartment ? 3.0 : style === STYLE.factory ? 6.0 : 3.2;

    // Walls
    let along = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = xs[i], az = zs[i], bx = xs[j], bz = zs[j];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      // Ring is counter-clockwise seen from above (x east, y north) -> outward normal to the right.
      const nx = (bz - az) / len;
      const nz = -(bx - ax) / len;
      const quad = [
        [ax, 0, az, along, 0],
        [bx, 0, bz, along + len, 0],
        [bx, h, bz, along + len, h],
        [ax, 0, az, along, 0],
        [bx, h, bz, along + len, h],
        [ax, h, az, along, h],
      ];
      for (const [x, y, z, u, v] of quad) {
        pos.push(x, y, z);
        nor.push(nx, 0, nz);
        uv.push(u, v);
        col.push(wall.r, wall.g, wall.b);
        facade.push(style, bay, r, 1);
      }
      along += len;
    }

    // Roof
    const roof =
      style === STYLE.apartment || style === STYLE.glass
        ? srgb(ROOF_GREY[Math.floor(r * 90) % ROOF_GREY.length], 0.05, seed + 1)
        : hash01(seed + 3) < 0.4
          ? srgb(ROOF_GREEN, 0.08, seed + 2)
          : srgb(ROOF_GREY[Math.floor(r * 90) % ROOF_GREY.length], 0.06, seed + 1);
    const contour = xs.map((x, i) => new THREE.Vector2(x, -zs[i]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const tri of tris) {
      // Counter-clockwise from above in (x, north) -> in three.js (x, -z) the winding faces up.
      for (const k of tri) {
        pos.push(xs[k], h, zs[k]);
        nor.push(0, 1, 0);
        uv.push(xs[k], zs[k]);
        col.push(roof.r, roof.g, roof.b);
        facade.push(style, bay, r, 0);
      }
    }

    // Rooftop clutter (water tanks, plant rooms) on bigger flat roofs.
    if (area > 160 && h < 60 && !(flags & 2)) {
      let cx = 0;
      let cz = 0;
      xs.forEach((x, i) => {
        cx += x;
        cz += zs[i];
      });
      cx /= n;
      cz /= n;
      const count = area > 900 ? 3 : area > 400 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const ox = (hash01(seed + k * 3.1) - 0.5) * Math.sqrt(area) * 0.35;
        const oz = (hash01(seed + k * 5.7) - 0.5) * Math.sqrt(area) * 0.35;
        const s = 1.6 + hash01(seed + k) * 2.6;
        roofBoxes.push([cx + ox, h, cz + oz, s, 1 + hash01(seed + k * 9.1) * 1.8, s * (0.7 + hash01(seed + k * 2.3) * 0.6)]);
      }
    }
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("facade", new THREE.Float32BufferAttribute(facade, 4));
  g.computeBoundingSphere();
  return g;
}

/** Tileable grey noise (two octaves), used as surface grain on walls and roofs. */
function grainTexture() {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const img = g.createImageData(size, size);
  const coarse = new Float32Array(32 * 32).map(() => Math.random());
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = (x / 8) % 32;
      const cy = (y / 8) % 32;
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const fx = cx - x0;
      const fy = cy - y0;
      const at = (i: number, j: number) => coarse[((j + 32) % 32) * 32 + ((i + 32) % 32)];
      const smooth = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
      const v = 128 + (smooth - 0.5) * 70 + (Math.random() - 0.5) * 40;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  return t;
}

/** MeshStandardMaterial with windows, floors, brick and night lights drawn from the facade data. */
function facadeMaterial(night: { value: number }) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  const grain = grainTexture();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = night;
    shader.uniforms.uGrain = { value: grain };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 facade;
varying vec4 vFacade;
varying vec2 vWallUv;`,
      )
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
vFacade = facade;
vWallUv = uv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uNight;
uniform sampler2D uGrain;
varying vec4 vFacade;
varying vec2 vWallUv;
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Box-filtered pulse: share of [a,b] inside each repeating cell, antialiased by the pixel footprint.
float pulse(float x, float a, float b, float w) {
  float lo = clamp((fract(x) - a) / max(w, 1e-4) + 0.5, 0.0, 1.0);
  float hi = clamp((fract(x) - b) / max(w, 1e-4) + 0.5, 0.0, 1.0);
  return lo - hi;
}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float glassMask = 0.0;
float lit = 0.0;
float style = vFacade.x;
float isWall = vFacade.w;
vec3 base = diffuseColor.rgb;
if (isWall > 0.5) {
  float bay = vFacade.y;
  vec2 cell = vec2(vWallUv.x / bay, vWallUv.y / ${FLOOR_M.toFixed(1)});
  vec2 w = fwidth(cell) * 1.2;
  float fade = smoothstep(0.35, 0.9, max(w.x, w.y));
  vec2 id = floor(cell);
  float floorIndex = id.y;
  float ww = 0.45; float wh = 0.48; float wy = 0.32;
  if (style < 0.5) { ww = 0.36; wh = 0.42; wy = 0.34; }            // brick walk-up
  else if (style < 1.5) { ww = 0.62; wh = 0.42; wy = 0.30; }       // apartment slab
  else if (style < 2.5) { ww = 0.86; wh = 0.74; wy = 0.14; }       // glass curtain wall
  else if (style < 3.5) { ww = 0.5; wh = 0.45; wy = 0.32; }        // shop + flats
  else if (style < 4.5) { ww = 0.7; wh = 0.18; wy = 0.62; }        // factory clerestory
  else { ww = 0.48; wh = 0.46; wy = 0.3; }
  float x0 = 0.5 - ww * 0.5;
  float mx = pulse(cell.x, x0, x0 + ww, w.x);
  float my = pulse(cell.y, wy, wy + wh, w.y);
  // Ground floor shop windows (wider, taller) on shops, brick walk-ups and glass towers.
  if (floorIndex < 0.5 && (style < 0.5 || (style > 1.5 && style < 3.5))) {
    mx = pulse(cell.x, 0.06, 0.94, w.x);
    my = pulse(cell.y, 0.06, 0.82, w.y);
  }
  float mask = mx * my;
  float coverage = ww * wh;
  glassMask = mix(mask, coverage, fade);
  // Wall surface: brick courses and slab lines fade out with distance.
  float shade = 1.0;
  if (style < 0.5 || (style > 3.5 && style < 4.5 && vFacade.z > 0.75)) {
    vec2 bc = vec2(vWallUv.x / 0.24 + floor(vWallUv.y / 0.075) * 0.5, vWallUv.y / 0.075);
    vec2 bw = fwidth(bc);
    float mortar = 1.0 - pulse(bc.x, 0.06, 1.0, bw.x) * pulse(bc.y, 0.12, 1.0, bw.y);
    float near = 1.0 - smoothstep(0.3, 0.8, max(bw.x, bw.y));
    shade *= 1.0 - mortar * 0.28 * near;
    shade *= 0.93 + 0.14 * hash2(floor(bc) + vFacade.z * 31.0) * near;
  }
  // Floor slab line on apartments and plaster.
  if (style > 0.5 && style < 1.5 || style > 4.5) {
    float slab = pulse(cell.y, 0.0, 0.07, w.y);
    shade *= 1.0 - slab * 0.18 * (1.0 - fade);
  }
  // Weathering: darker towards the street, a soft rain streak per bay.
  shade *= mix(0.62, 1.0, smoothstep(0.0, 5.0, vWallUv.y));
  shade *= 0.94 + 0.06 * hash2(vec2(id.x, vFacade.z * 13.0));
  // Surface grain (plaster, stains), 4 m tile, two scales.
  float gr = texture2D(uGrain, vWallUv / 4.0 + vFacade.z * 7.0).r * 0.6 + texture2D(uGrain, vWallUv / 17.0).r * 0.4;
  shade *= 0.8 + gr * 0.4;
  base *= shade;
  vec3 glassCol = (style > 1.5 && style < 2.5) ? vec3(0.12, 0.16, 0.2) : vec3(0.07, 0.085, 0.1);
  diffuseColor.rgb = mix(base, glassCol, glassMask);
  // Lit windows at night: about 55% of rooms, warm or cool, never on the ground floor of factories.
  float on = step(0.62, hash2(id + vFacade.z * 97.0));
  lit = mix(mask * on, coverage * 0.05, fade) * uNight * (floorIndex < 0.5 && style > 3.5 && style < 4.5 ? 0.0 : 1.0);
} else {
  // Roof: soft noise so big roofs don't read as flat cards.
  float gr = texture2D(uGrain, vWallUv / 6.0).r * 0.6 + texture2D(uGrain, vWallUv / 23.0).r * 0.4;
  diffuseColor.rgb *= 0.78 + gr * 0.44;
}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.12, glassMask);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, 0.55, glassMask * step(1.5, style) * step(style, 2.5));`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
vec3 warmLight = vec3(1.0, 0.72, 0.42);
vec3 coolLight = vec3(0.75, 0.85, 1.0);
float warmShare = step(0.3, hash2(floor(vec2(vWallUv.x / vFacade.y, vWallUv.y / ${FLOOR_M.toFixed(1)})) * 1.7 + 3.1));
totalEmissiveRadiance += lit * mix(coolLight, warmLight, mix(warmShare, 0.7, clamp(fwidth(vWallUv.x) * 0.6, 0.0, 1.0))) * 2.2;`,
      );
  };
  return material;
}

/** Ground: land use, roads with kerbs and lane marks, painted into one canvas texture. */
function groundCanvas(data: Baked, box: [number, number, number, number], scale: number, detail: boolean) {
  const [x0, y0, x1, y1] = box;
  const w = Math.round((x1 - x0) * scale);
  const h = Math.round((y1 - y0) * scale);
  const day = document.createElement("canvas");
  day.width = w;
  day.height = h;
  const ctx = day.getContext("2d")!;
  const P = (f: number[]) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < f.length; i += 2) pts.push([(f[i] / 10 - x0) * scale, (y1 - f[i + 1] / 10) * scale]);
    return pts;
  };
  const path = (f: number[], close: boolean) => {
    const p = new Path2D();
    P(f).forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    if (close) p.closePath();
    return p;
  };

  // Base: pale concrete and pavement, with grain.
  ctx.fillStyle = "#7f7b74";
  ctx.fillRect(0, 0, w, h);
  const grain = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < grain.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    grain.data[i] += n;
    grain.data[i + 1] += n;
    grain.data[i + 2] += n;
  }
  ctx.putImageData(grain, 0, 0);

  const AREA_FILL = ["#2f4a57", "#55703f", "#6c8650", "#a89a82", "#647f48", "#b3ab9e", "#77726a"];
  // Parks first, then smaller uses, water last so river banks stay crisp.
  const order = [...data.areas].sort((a, b) => (a[1] === 0 ? 1 : 0) - (b[1] === 0 ? 1 : 0));
  for (const [ring, kind] of order) {
    const p = path(ring, true);
    ctx.fillStyle = AREA_FILL[kind];
    ctx.fill(p);
    if (kind === 1 || kind === 2) {
      // Mottled grass and planting beds.
      ctx.save();
      ctx.clip(p);
      for (let k = 0; k < (detail ? 2200 : 300); k++) {
        const r = Math.random();
        ctx.fillStyle = r < 0.5 ? "rgba(60,90,45,0.18)" : "rgba(150,170,100,0.14)";
        ctx.beginPath();
        const pts = P(ring);
        const [ax, ay] = pts[Math.floor(Math.random() * pts.length)];
        ctx.arc(ax + (Math.random() - 0.5) * 400 * scale, ay + (Math.random() - 0.5) * 400 * scale, (2 + Math.random() * 10) * scale, 0, 7);
        ctx.fill();
      }
      ctx.restore();
    }
    if (kind === 4) {
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 0.25 * scale;
      ctx.stroke(p);
    }
  }

  // Roads: kerb/sidewalk band, asphalt, then markings.
  const roads = [...data.roads].filter((r) => detail || r[2] <= 3).sort((a, b) => b[2] - a[2]);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [line, wdm, kind] of roads) {
    if (kind >= 6) continue;
    ctx.strokeStyle = "#8a857c";
    ctx.lineWidth = (wdm / 10 + (kind <= 3 ? 7 : 2.5)) * scale;
    ctx.stroke(path(line, false));
  }
  for (const [line, wdm, kind] of roads) {
    const p = path(line, false);
    if (kind >= 6) {
      ctx.strokeStyle = kind === 7 ? "#7f5a4f" : "#a39b8d";
      ctx.lineWidth = (wdm / 10) * scale;
      ctx.stroke(p);
      continue;
    }
    ctx.strokeStyle = kind <= 3 ? "#2e3033" : kind === 4 ? "#3b3c3e" : "#48494a";
    ctx.lineWidth = (wdm / 10) * scale;
    ctx.stroke(p);
  }
  // Lane marks on the big roads: yellow centre line, dashed white lanes.
  for (const [line, wdm, kind] of roads) {
    if (kind > 3 || !detail) continue;
    const p = path(line, false);
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(226,180,60,0.85)";
    ctx.lineWidth = 0.35 * scale;
    ctx.stroke(p);
    ctx.setLineDash([3 * scale, 5 * scale]);
    ctx.strokeStyle = "rgba(235,235,230,0.55)";
    ctx.lineWidth = 0.2 * scale;
    ctx.save();
    ctx.translate(0, 0);
    ctx.stroke(p);
    ctx.restore();
    void wdm;
  }
  ctx.setLineDash([]);

  // Contact shadow: a soft dark rim where walls meet the ground (cheap ambient occlusion).
  // Footprints are drawn once onto a half-size layer, blurred once, then laid over the ground.
  const ao = document.createElement("canvas");
  ao.width = Math.ceil(w / 2);
  ao.height = Math.ceil(h / 2);
  const a = ao.getContext("2d")!;
  a.scale(0.5, 0.5);
  a.fillStyle = "#000";
  const all = new Path2D();
  for (const [ring] of data.buildings) all.addPath(path(ring, true));
  a.fill(all);
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.filter = `blur(${Math.max(1, 2.4 * scale)}px)`;
  ctx.drawImage(ao, 0, 0, w, h);
  ctx.restore();

  // Night glow: street lights along roads, brighter on the main roads.
  const glow = document.createElement("canvas");
  glow.width = Math.round(w / 2);
  glow.height = Math.round(h / 2);
  const g = glow.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, glow.width, glow.height);
  g.scale(0.5, 0.5);
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const [line, wdm, kind] of roads) {
    if (kind >= 6) continue;
    g.strokeStyle = kind <= 3 ? "rgba(255,196,130,0.5)" : "rgba(255,206,160,0.22)";
    g.lineWidth = (wdm / 10) * (kind <= 3 ? 0.9 : 0.7) * scale;
    g.stroke(path(line, false));
  }
  for (const [x, y, kind] of data.spots) {
    if (kind > 2 || !detail) continue;
    const cx = (x / 10 - x0) * scale;
    const cy = (y1 - y / 10) * scale;
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, 14 * scale);
    grad.addColorStop(0, "rgba(255,170,90,0.45)");
    grad.addColorStop(1, "rgba(255,170,90,0)");
    g.fillStyle = grad;
    g.fillRect(cx - 14 * scale, cy - 14 * scale, 28 * scale, 28 * scale);
  }
  return { day, glow };
}

/** A flat ribbon geometry along a polyline at height y (for bridges and the viaduct deck). */
function ribbon(points: THREE.Vector3[], width: number, depth: number) {
  const pos: number[] = [];
  const idx: number[] = [];
  const side = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    side.subVectors(b, a).setY(0).normalize().cross(up).multiplyScalar(width / 2);
    pos.push(p.x + side.x, p.y, p.z + side.z, p.x - side.x, p.y, p.z - side.z);
    pos.push(p.x + side.x, p.y - depth, p.z + side.z, p.x - side.x, p.y - depth, p.z - side.z);
  });
  for (let i = 0; i < points.length - 1; i++) {
    const a = i * 4;
    const b = a + 4;
    idx.push(a, b, a + 1, a + 1, b, b + 1); // top
    idx.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2); // bottom
    idx.push(a, a + 2, b, b, a + 2, b + 2); // side 1
    idx.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3); // side 2
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function pointsOf(flat: number[], y: number) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector3(flat[i] / 10, y, -flat[i + 1] / 10));
  return pts;
}

/** Evenly spaced samples (position and heading) along a polyline. */
function along(pts: THREE.Vector3[], step: number) {
  const out: { p: THREE.Vector3; dir: THREE.Vector3 }[] = [];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = a.distanceTo(b);
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    for (let d = carry; d < len; d += step) out.push({ p: a.clone().addScaledVector(dir, d), dir });
    carry = (carry - len) % step;
    if (carry < 0) carry += step;
  }
  return out;
}

export async function createNeighborhoodScene(host: HTMLElement, hood: Neighborhood, options: SceneOptions = {}): Promise<NeighborhoodScene> {
  const data: Baked = await fetch(hood.data).then((r) => {
    if (!r.ok) throw new Error(`could not load ${hood.data}`);
    return r.json();
  });
  const high = options.quality === "high";
  const renderer = new THREE.WebGLRenderer({ antialias: !high, powerPreference: "high-performance", preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options.maxPixelRatio ?? 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(options.fov ?? 42, 1, 2, 40000);
  const [x0, y0, x1, y1] = data.extent;
  const width = x1 - x0;
  const depth = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cz = -(y0 + y1) / 2;

  const sunDir = new THREE.Vector3(0, 1, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  // Sky: a gradient dome (blue above, city haze at the horizon, warm sun glow). The same dome is
  // baked into the environment map for reflections in glass and water. (three's physical Sky
  // shader gives NaNs in the half-float environment map, so it is not used.)
  const envScene = new THREE.Scene();
  const envU = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
  };
  const skyMaterial = new THREE.ShaderMaterial({
        uniforms: envU,
        vertexShader: "varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSun; uniform vec3 uSunColor; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = d.y > 0.0 ? mix(uHorizon, uZenith, pow(d.y, 0.38)) : mix(uHorizon, uGround, pow(-d.y, 0.35));
  float s = max(dot(d, normalize(uSun)), 0.0);
  c += uSunColor * (pow(s, 600.0) * 30.0 + pow(s, 8.0) * 0.6);
  gl_FragColor = vec4(c, 1.0);
}`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial));
  const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), skyMaterial);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let envKey = "";

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(high ? 4096 : 2048, high ? 4096 : 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x6b6150, 0.9);
  scene.add(hemi);

  // Ground: a detailed texture for the district, a coarser one for the context around it,
  // and a plain plane beyond that fades into the haze.
  const night = { value: 0 };
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const groundMats: THREE.MeshStandardMaterial[] = [];
  const addGround = (box: [number, number, number, number], scalePx: number, detail: boolean, y: number) => {
    const g = groundCanvas(data, box, scalePx, detail);
    const map = new THREE.CanvasTexture(g.day);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAniso;
    const glowMap = new THREE.CanvasTexture(g.glow);
    glowMap.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.96, emissive: 0xffffff, emissiveMap: glowMap, emissiveIntensity: 0 });
    groundMats.push(mat);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(box[2] - box[0], box[3] - box[1]), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((box[0] + box[2]) / 2, y, -(box[1] + box[3]) / 2);
    mesh.receiveShadow = true;
    scene.add(mesh);
  };
  const [ax0, ay0, ax1, ay1] = data.around;
  addGround(data.extent, Math.min(1.6, 8192 / Math.max(width, depth)), true, 0);
  addGround(data.around, Math.min(0.5, 4096 / Math.max(ax1 - ax0, ay1 - ay0)), false, -0.08);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.set(cx, -0.3, cz);
  scene.add(outer);

  // Water: river and ponds, with moving ripples and sky reflection.
  const waterShapes: THREE.Shape[] = [];
  for (const [ring, kind] of data.areas) {
    if (kind !== 0) continue;
    waterShapes.push(new THREE.Shape(pointsOf(ring, 0).map((p) => new THREE.Vector2(p.x, -p.z))));
  }
  const waterUniforms = { uTime: { value: 0 } };
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2c4a58, roughness: 0.08, metalness: 0.1 });
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vWorldXZ;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec2 vWorldXZ;")
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
vec2 q = vWorldXZ * 0.08;
float t = uTime * 0.6;
vec2 d = vec2(sin(q.x * 1.3 + t) + sin(q.y * 1.7 - t * 1.3) * 0.6 + sin((q.x + q.y) * 3.1 + t * 2.0) * 0.25,
              cos(q.y * 1.1 - t * 0.8) + cos(q.x * 2.3 + t * 1.1) * 0.5 + cos((q.x - q.y) * 2.7 - t * 1.7) * 0.25);
normal = normalize(normal + (viewMatrix * vec4(d.x, 0.0, d.y, 0.0)).xyz * 0.06);`,
      );
  };
  const water = new THREE.Mesh(new THREE.ShapeGeometry(waterShapes), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.15;
  water.receiveShadow = true;
  scene.add(water);

  // Buildings.
  const roofBoxes: number[][] = [];
  const buildings = new THREE.Mesh(buildingGeometry(data, roofBoxes), facadeMaterial(night));
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  scene.add(buildings);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const boxes = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ color: 0xb8b6b0, roughness: 0.8 }), roofBoxes.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s3 = new THREE.Vector3();
  const p3 = new THREE.Vector3();
  roofBoxes.forEach(([x, y, z, sx, sy, sz], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash01(i) * Math.PI);
    m4.compose(p3.set(x, y, z), q, s3.set(sx, sy, sz));
    boxes.setMatrixAt(i, m4);
  });
  boxes.castShadow = true;
  boxes.receiveShadow = true;
  scene.add(boxes);

  // Occupancy grid (2 m) so trees never grow inside buildings.
  const occW = Math.ceil(width / 2);
  const occH = Math.ceil(depth / 2);
  const occCanvas = document.createElement("canvas");
  occCanvas.width = occW;
  occCanvas.height = occH;
  const occ = occCanvas.getContext("2d")!;
  occ.fillStyle = "#000";
  occ.fillRect(0, 0, occW, occH);
  occ.fillStyle = "#fff";
  for (const [ring] of data.buildings) {
    occ.beginPath();
    for (let i = 0; i < ring.length; i += 2) occ.lineTo((ring[i] / 10 - x0) / 2, (y1 - ring[i + 1] / 10) / 2);
    occ.fill();
  }
  occ.strokeStyle = "#fff";
  occ.lineWidth = 3;
  for (const [ring, kind] of data.areas) {
    if (kind !== 0 && kind !== 4) continue;
    occ.beginPath();
    for (let i = 0; i < ring.length; i += 2) occ.lineTo((ring[i] / 10 - x0) / 2, (y1 - ring[i + 1] / 10) / 2);
    occ.closePath();
    occ.fill();
  }
  for (const [line, wdm, kind] of data.roads) {
    if (kind >= 6) continue;
    occ.lineWidth = wdm / 10 / 2;
    occ.beginPath();
    for (let i = 0; i < line.length; i += 2) occ.lineTo((line[i] / 10 - x0) / 2, (y1 - line[i + 1] / 10) / 2);
    occ.stroke();
  }
  const occData = occ.getImageData(0, 0, occW, occH).data;
  const free = (x: number, y: number) => {
    const i = Math.floor((x - x0) / 2);
    const j = Math.floor((y1 - y) / 2);
    if (i < 0 || j < 0 || i >= occW || j >= occH) return false;
    return occData[(j * occW + i) * 4] < 128;
  };

  // Trees: in parks, and street trees along the bigger roads.
  const trees: [number, number, number][] = [];
  const parkCanvas = document.createElement("canvas");
  parkCanvas.width = occW;
  parkCanvas.height = occH;
  const pk = parkCanvas.getContext("2d")!;
  pk.fillStyle = "#fff";
  for (const [ring, kind] of data.areas) {
    if (kind !== 1) continue;
    pk.beginPath();
    for (let i = 0; i < ring.length; i += 2) pk.lineTo((ring[i] / 10 - x0) / 2, (y1 - ring[i + 1] / 10) / 2);
    pk.fill();
  }
  const parkData = pk.getImageData(0, 0, occW, occH).data;
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 160000 && trees.length < 9000; k++) {
    const x = x0 + rand() * width;
    const y = y0 + rand() * depth;
    const i = Math.floor((x - x0) / 2);
    const j = Math.floor((y1 - y) / 2);
    if (parkData[(j * occW + i) * 4 + 3] > 0 && free(x, y) && rand() < 0.55) trees.push([x, y, 0.8 + rand() * 0.6]);
  }
  for (const [line, wdm, kind] of data.roads) {
    if (kind > 4 || kind === 0) continue;
    const pts = pointsOf(line, 0);
    const spacing = kind <= 3 ? 9 : 14;
    for (const { p, dir } of along(pts, spacing)) {
      for (const sideSign of kind <= 3 ? [1, -1] : [1]) {
        const off = wdm / 20 + 1.6;
        const x = p.x + dir.z * off * sideSign;
        const y = -(p.z - dir.x * off * sideSign);
        if (free(x, y) && rand() < 0.85) trees.push([x, y, 0.6 + rand() * 0.35]);
      }
    }
  }
  const canopyGeo = new THREE.IcosahedronGeometry(1, 2);
  const cp = canopyGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(cp, i);
    const n = 0.82 + 0.3 * hash01(Math.round(v.x * 10) * 3 + Math.round(v.y * 10) * 7 + Math.round(v.z * 10) * 11);
    v.multiplyScalar(n);
    v.y *= 0.85;
    cp.setXYZ(i, v.x, v.y, v.z);
  }
  canopyGeo.computeVertexNormals();
  canopyGeo.translate(0, 1, 0);
  const canopy = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), trees.length);
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 1, 5);
  trunkGeo.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x4b3a2c, roughness: 1 }), trees.length);
  const leaf = new THREE.Color();
  trees.forEach(([x, y, s], i) => {
    const r = 2.6 * s + 1.2;
    const trunkH = 2.4 * s + 0.8;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash01(i * 3.3) * 6.28);
    m4.compose(p3.set(x, trunkH - r * 0.35, -y), q, s3.set(r, r * (1 + hash01(i) * 0.3), r));
    canopy.setMatrixAt(i, m4);
    leaf.setHSL(0.22 + hash01(i * 1.7) * 0.08, 0.3 + hash01(i * 2.9) * 0.15, 0.12 + hash01(i * 5.1) * 0.07);
    canopy.setColorAt(i, leaf);
    m4.compose(p3.set(x, 0, -y), q, s3.set(1, trunkH, 1));
    trunks.setMatrixAt(i, m4);
  });
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  trunks.castShadow = true;
  scene.add(canopy, trunks);

  // Bridges and the elevated Line 2: decks, piers, and moving trains.
  const concrete = new THREE.MeshStandardMaterial({ color: 0xa9a59d, roughness: 0.85 });
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x4a4b4d, roughness: 0.9 });
  const pierGeo = new THREE.BoxGeometry(1, 1, 1);
  pierGeo.translate(0, 0.5, 0);
  const piers: THREE.Matrix4[] = [];
  const addPiers = (pts: THREE.Vector3[], top: number, w: number) => {
    for (const { p, dir } of along(pts, 32)) {
      const mat = new THREE.Matrix4();
      q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(dir.z, 0, -dir.x));
      mat.compose(new THREE.Vector3(p.x, 0, p.z), q.clone(), new THREE.Vector3(Math.min(w * 0.55, 6), top, 1.6));
      piers.push(mat);
    }
  };
  for (const [line, wdm, , level] of data.decks) {
    const top = Math.min(4, level) * 4.5 + 2;
    const pts = pointsOf(line, top);
    const deck = new THREE.Mesh(ribbon(pts, wdm / 10 + 1.5, 1.6), concrete);
    deck.castShadow = true;
    deck.receiveShadow = true;
    const road = new THREE.Mesh(ribbon(pointsOf(line, top + 0.05), wdm / 10, 0.05), asphalt);
    road.receiveShadow = true;
    scene.add(deck, road);
    addPiers(pts, top - 1.6, wdm / 10);
  }
  const trainLines: THREE.Vector3[][] = [];
  for (const [line, level, kind] of data.rails) {
    const top = level >= 3 ? 11 : level >= 2 ? 8 : 6;
    const pts = pointsOf(line, top);
    const deck = new THREE.Mesh(ribbon(pts, 10, 1.8), concrete);
    deck.castShadow = true;
    deck.receiveShadow = true;
    scene.add(deck);
    addPiers(pts, top - 1.8, 10);
    if (kind === 0) trainLines.push(pts);
  }
  const pierMesh = new THREE.InstancedMesh(pierGeo, concrete, piers.length);
  piers.forEach((mat, i) => pierMesh.setMatrixAt(i, mat));
  pierMesh.castShadow = true;
  scene.add(pierMesh);

  // Trains: 10 cars, white with the Line 2 green band, running both ways on each elevated stretch.
  const carGeo = new THREE.BoxGeometry(19, 3.4, 3.1);
  carGeo.translate(0, 1.7, 0);
  const carMat = new THREE.MeshStandardMaterial({ color: 0xe8ebe9, roughness: 0.35, metalness: 0.4 });
  carMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vCarY;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCarY = position.y;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vCarY;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
if (vCarY > 0.9 && vCarY < 1.25) diffuseColor.rgb = vec3(0.1, 0.55, 0.25);
if (vCarY > 1.6 && vCarY < 2.6) diffuseColor.rgb = vec3(0.08, 0.1, 0.12);`,
      );
  };
  const longest = trainLines
    .map((pts) => ({ pts, len: pts.reduce((sum, p, i) => (i ? sum + p.distanceTo(pts[i - 1]) : 0), 0) }))
    .filter((t) => t.len > 250);
  const cars = new THREE.InstancedMesh(carGeo, carMat, Math.max(1, longest.length * 2 * 10));
  cars.castShadow = true;
  cars.count = longest.length * 2 * 10;
  scene.add(cars);
  const pointAt = (pts: THREE.Vector3[], dist: number) => {
    let d = dist;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = pts[i].distanceTo(pts[i + 1]);
      if (d <= len) {
        const dir = new THREE.Vector3().subVectors(pts[i + 1], pts[i]).normalize();
        return { p: pts[i].clone().addScaledVector(dir, d), dir };
      }
      d -= len;
    }
    const n = pts.length - 1;
    return { p: pts[n].clone(), dir: new THREE.Vector3().subVectors(pts[n], pts[n - 1]).normalize() };
  };
  const placeTrains = (clock: number) => {
    let k = 0;
    longest.forEach(({ pts, len }, li) => {
      for (const way of [1, -1]) {
        const cycle = len + 400;
        const head = ((clock * 16 + li * 170 + (way > 0 ? 0 : cycle / 2)) % cycle) - 200;
        for (let c = 0; c < 10; c++) {
          const d = head - c * 19.6;
          const along2 = way > 0 ? d : len - d;
          const visible = d > 0 && d < len;
          const { p, dir } = pointAt(pts, Math.min(len, Math.max(0, along2)));
          q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(dir.x, 0, dir.z).normalize());
          const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(2.2 * way);
          m4.compose(p.add(side), q, visible ? s3.set(1, 1, 1) : s3.set(0, 0, 0));
          cars.setMatrixAt(k++, m4);
        }
      }
    });
    cars.instanceMatrix.needsUpdate = true;
  };

  // Cafés, bars and restaurants as warm points of light with a soft halo (shown in the café step).
  const spotList = data.spots.filter((s) => s[2] <= 1);
  const spotGeo = new THREE.SphereGeometry(1, 10, 8);
  const spotMat = new THREE.MeshBasicMaterial({ color: 0xffb35c, transparent: true, opacity: 0, depthWrite: false });
  // Dots grow with camera distance so they stay readable from high up.
  const spotScale = { value: 1 };
  spotMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSpotScale = spotScale;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uSpotScale;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed *= uSpotScale * 1.6;");
  };
  const spots = new THREE.InstancedMesh(spotGeo, spotMat, spotList.length);
  const haloMat = new THREE.SpriteMaterial({
    map: (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d")!;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "rgba(255,200,120,1)");
      grad.addColorStop(0.2, "rgba(255,170,80,0.6)");
      grad.addColorStop(1, "rgba(255,140,50,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })(),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const halos = new THREE.Group();
  spotList.forEach(([x, y, kind], i) => {
    m4.compose(p3.set(x / 10, 4, -y / 10), q.identity(), s3.setScalar(1.2));
    spots.setMatrixAt(i, m4);
    spots.setColorAt(i, new THREE.Color(kind === 0 ? 0xffb35c : 0xff7aa8));
    const sprite = new THREE.Sprite(haloMat);
    sprite.position.set(x / 10, 4, -y / 10);
    sprite.scale.setScalar(16);
    halos.add(sprite);
  });
  spots.renderOrder = 2;
  halos.renderOrder = 3;
  scene.add(spots, halos);

  scene.fog = new THREE.Fog(0xc9d6df, 1500, 9000);

  // Post: bloom for lit windows and street light at night. (Screen-space AO was tried and dropped:
  // at city scale it darkened whole facades; contact shadows are painted into the ground instead.)
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: high ? 4 : 0 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0, 0.5, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let last: Camera = hood.steps[0].camera;

  const nightZenith = new THREE.Color(0.006, 0.01, 0.028);
  const nightHorizon = new THREE.Color(0.07, 0.06, 0.075);
  const applyLight = (light: Light) => {
    const [sx, sy, sz] = sunVector(light);
    const dir = new THREE.Vector3(sx, sz, -sy);
    sunDir.copy(dir);
    envU.uSun.value.copy(dir);
    const n = light.night;
    night.value = n;
    const dayK = Math.max(0, Math.min(1, light.sunHeight / 25)) * (1 - n);
    const golden = Math.max(0, 1 - Math.abs(light.sunHeight - 5) / 13) * (1 - n);
    sun.color.setRGB(1, 0.93 - golden * 0.22, 0.85 - golden * 0.42);
    sun.intensity = (0.5 + 3.0 * dayK + golden * 1.2) * (1 - n);
    hemi.intensity = 0.15 + 0.5 * (1 - n) + 0.12 * n;
    hemi.color.setRGB(0.72 - n * 0.5, 0.8 - n * 0.48, 1 - n * 0.35);
    hemi.groundColor.setRGB(0.36 - n * 0.3, 0.33 - n * 0.28, 0.28 - n * 0.22);
    for (const m of groundMats) m.emissiveIntensity = n * 0.9;
    renderer.toneMappingExposure = 0.82 - n * 0.1;
    bloom.strength = 0.1 + n * 0.55;
    bloom.radius = 0.4;
    bloom.threshold = 0.9 - n * 0.25;
    // Sky colours (the visible dome and the reflections share them); fog matches the horizon.
    const g = golden;
    envU.uZenith.value.setRGB(0.05 + g * 0.08, 0.15 + g * 0.05, 0.5 - g * 0.12).lerp(nightZenith, n);
    envU.uHorizon.value.setRGB(0.56 + g * 0.36, 0.64 + g * 0.1, 0.78 - g * 0.3).lerp(nightHorizon, n);
    envU.uGround.value.setRGB(0.24, 0.23, 0.21).lerp(new THREE.Color(0.015, 0.015, 0.02), n);
    envU.uSunColor.value.setRGB(1, 0.85 - g * 0.25, 0.7 - g * 0.4).multiplyScalar(Math.max(0, Math.min(1, (light.sunHeight + 2) / 4)) * (1 - n));
    (scene.fog as THREE.Fog).color.copy(envU.uHorizon.value);
    renderer.setClearColor(envU.uHorizon.value);
    // Rebuild the reflection only when the light moves noticeably.
    const key = `${Math.round(light.sunTurn / 4)}:${Math.round(light.sunHeight / 2)}:${Math.round(n * 8)}`;
    if (key !== envKey) {
      envKey = key;
      envTarget?.dispose();
      envTarget = pmrem.fromScene(envScene);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.8 * (1 - n * 0.8);
    }
  };

  const setCamera = (c: Camera) => {
    const [ex, ey, ez] = eyeOf(c);
    cam.position.set(ex, Math.max(ez, 1.7), -ey);
    cam.lookAt(c.at[0], 0, -c.at[1]);
    cam.near = Math.max(0.5, c.dist / 400);
    cam.far = 40000;
    const fogNear = Math.max(900, c.dist * 1.3);
    (scene.fog as THREE.Fog).near = fogNear;
    (scene.fog as THREE.Fog).far = fogNear + Math.max(2500, c.dist * 1.8);
    cam.updateProjectionMatrix();
    // Fit the shadow camera around what is in view.
    const r = Math.min(2600, Math.max(140, c.dist * 1.15));
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -r;
    sc.right = r;
    sc.top = r;
    sc.bottom = -r;
    sc.near = 1;
    sc.far = 8000;
    sc.updateProjectionMatrix();
    sun.target.position.set(c.at[0], 0, -c.at[1]);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 3000);
    sky.position.copy(cam.position);
  };

  const resize = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  resize();
  applyLight(hood.steps[0].light);
  placeTrains(0);

  return {
    canvas,
    view(from, to, t, offset, clock = performance.now() / 1000) {
      const a = hood.steps[from];
      const b = hood.steps[to];
      const c = blendCamera(a.camera, b.camera, t);
      if (offset) {
        c.turn += offset.turn;
        c.tilt = Math.max(8, Math.min(89, c.tilt + offset.tilt));
        c.dist *= offset.zoom;
      }
      last = c;
      applyLight(blendLight(a.light, b.light, t));
      const spotsOn = a.spots + (b.spots - a.spots) * ease(t);
      spotMat.opacity = spotsOn;
      haloMat.opacity = spotsOn * 0.9;
      spots.visible = halos.visible = spotsOn > 0.01;
      if (spots.visible) {
        const k = Math.max(1, c.dist / 500);
        halos.children.forEach((h) => h.scale.setScalar(14 * k));
        spots.scale.set(1, 1, 1);
        spotMat.color.setRGB(2.2, 1.5, 0.8);
        spotScale.value = k;
      }
      waterUniforms.uTime.value = clock;
      placeTrains(clock);
      setCamera(c);
      composer.render();
    },
    project(at) {
      const [x, y] = toLocal(hood.origin, at);
      const v = new THREE.Vector3(x, 6, -y).project(cam);
      if (v.z > 1 || v.z < -1) return null;
      return { left: ((v.x + 1) / 2) * host.clientWidth, top: ((1 - v.y) / 2) * host.clientHeight };
    },
    camera: () => last,
    resize,
    dispose() {
      composer.dispose();
      pmrem.dispose();
      envTarget?.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
