/**
 * 3D view for the city timelapse: real terrain as a small diorama, the built-up area as
 * rows of little blocks that rise and sink with the years, and the landmarks as simple
 * models that go up in the year they were built.
 *
 * Loaded on demand by CityTimelapse.astro (three.js stays out of the first page load).
 * Sizes are symbolic: a palace is drawn hundreds of metres wide so it can be seen on a
 * map 20 km across, and terrain height is exaggerated.
 */
import * as THREE from "three";

export type ModelKind =
  | "palace"
  | "gate"
  | "hall"
  | "church"
  | "pagoda"
  | "tower"
  | "mast"
  | "stadium"
  | "bridge"
  | "mound"
  | "stele"
  | "temple"
  | "dome"
  | "arena"
  | "obelisk"
  | "fort"
  | "plaza";

export interface SceneLandmark {
  id: string;
  /** 0..1 map units, x right and y down. */
  x: number;
  y: number;
  kind: ModelKind;
  /** Relative size, 1 = default. */
  size: number;
  /** Degrees clockwise from north for long models. */
  turn: number;
}

export interface SceneData {
  id: string;
  aspect: number;
  widthM: number;
  terrainMaxM: number;
  /** Year of each built-up keyframe and its circles in map units (r as a fraction of the width). */
  extents: { year: number; circles: { x: number; y: number; r: number }[] }[];
  walls: { id: string; closed: boolean; line: [number, number][] }[];
  landmarks: SceneLandmark[];
  /** Rivers, moats and lakes drawn by hand (cities whose water the elevation data cannot show). */
  waterways?: { line: [number, number][]; width: number }[];
  /** True when `<id>-water.webp` is published. */
  water?: boolean;
  /** True when `<id>-buildings.png` (today's real building grid) is published. */
  buildings?: boolean;
  /** True when `<id>-years.png` (when today's buildings went up, per neighbourhood) is published. */
  buildingYears?: boolean;
}

export interface SceneFrame {
  year: number;
  /** Index of the earlier keyframe and blend toward the next. */
  extentIndex: number;
  extentT: number;
  walls: Record<string, { progress: number; old: boolean; gone: boolean }>;
  landmarks: Record<string, "hidden" | "standing" | "ruin">;
}

export interface CityScene {
  canvas: HTMLCanvasElement;
  update(frame: SceneFrame): void;
  resize(): void;
  /** Screen position (px inside the canvas box) of a point on the ground, or of a landmark's top. */
  project(x: number, y: number, landmarkId?: string): { left: number; top: number };
  onMove(listener: () => void): void;
  dispose(): void;
}

const W = 100;
const EXAGGERATION = 2.4;
const TEX_W = 1024;
const MASK_W = 256;
const BUILT = "rgb(196, 106, 72)";

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = src;
  });

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

/** Small repeatable random numbers so the block pattern is the same on every visit. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function box(w: number, h: number, d: number, color: number, y = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  mesh.position.y = y + h / 2;
  return mesh;
}

function roof(w: number, h: number, d: number, color: number, y: number) {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.72, h, 4, 1), new THREE.MeshLambertMaterial({ color, flatShading: true }));
  mesh.rotation.y = Math.PI / 4;
  mesh.scale.set(w, 1, d);
  mesh.position.y = y + h / 2;
  return mesh;
}

const STONE = 0xd9d2c0;
const TILE = 0x5f6d73;
const RED = 0xa8452f;
const BRICK = 0xb0583c;
const GLASS = 0x9fb6c4;
const STEEL = 0xe4e7ea;
const GRASS = 0x9db183;

/** Unit-sized models (about 1 wide); the caller scales them. */
function buildModel(kind: ModelKind): THREE.Group {
  const g = new THREE.Group();
  switch (kind) {
    case "palace": {
      g.add(box(1.5, 0.12, 1.1, STONE));
      g.add(box(1.1, 0.34, 0.62, RED, 0.12));
      g.add(roof(1.45, 0.36, 0.95, TILE, 0.46));
      g.add(box(0.5, 0.2, 0.3, RED, 0.12).translateZ(0.62));
      g.add(roof(0.7, 0.22, 0.48, TILE, 0.32).translateZ(0.62));
      break;
    }
    case "gate": {
      g.add(box(1.1, 0.42, 0.5, STONE));
      g.add(box(0.8, 0.2, 0.36, RED, 0.42));
      g.add(roof(1.15, 0.3, 0.62, TILE, 0.62));
      break;
    }
    case "hall": {
      g.add(box(1.3, 0.5, 0.7, STONE));
      g.add(box(0.36, 0.2, 0.36, STONE, 0.5));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x6f8f86 }));
      dome.position.y = 0.7;
      g.add(dome);
      break;
    }
    case "church": {
      g.add(box(0.5, 0.5, 1.1, BRICK));
      g.add(roof(0.56, 0.3, 1.2, TILE, 0.5));
      g.add(box(0.3, 1.0, 0.3, BRICK).translateZ(0.5));
      g.add(roof(0.36, 0.6, 0.36, TILE, 1.0).translateZ(0.5));
      break;
    }
    case "pagoda": {
      for (let i = 0; i < 5; i++) {
        const w = 0.6 - i * 0.09;
        g.add(box(w, 0.16, w, STONE, i * 0.24));
        g.add(roof(w + 0.22, 0.1, w + 0.22, TILE, i * 0.24 + 0.15));
      }
      break;
    }
    case "tower": {
      g.add(box(0.5, 2.6, 0.5, GLASS));
      g.add(box(0.36, 0.5, 0.36, GLASS, 2.6));
      g.add(box(0.06, 0.4, 0.06, STEEL, 3.1));
      break;
    }
    case "mast": {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, 2.0, 10), new THREE.MeshLambertMaterial({ color: STEEL }));
      shaft.position.y = 1.0;
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.24, 14), new THREE.MeshLambertMaterial({ color: 0xcfd6da }));
      pod.position.y = 1.5;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.05, 0.9, 6), new THREE.MeshLambertMaterial({ color: RED }));
      tip.position.y = 2.45;
      g.add(shaft, pod, tip);
      break;
    }
    case "stadium": {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.6, 0.32, 28, 1, true), new THREE.MeshLambertMaterial({ color: STEEL, side: THREE.DoubleSide }));
      bowl.position.y = 0.16;
      bowl.scale.z = 0.8;
      const pitch = new THREE.Mesh(new THREE.CircleGeometry(0.58, 28), new THREE.MeshLambertMaterial({ color: 0x7fa36a }));
      pitch.rotation.x = -Math.PI / 2;
      pitch.position.y = 0.03;
      pitch.scale.y = 0.8;
      g.add(bowl, pitch);
      break;
    }
    case "bridge": {
      g.add(box(0.1, 0.05, 2.6, 0x7b8790, 0.14));
      for (const z of [-1, -0.5, 0, 0.5, 1]) g.add(box(0.12, 0.14, 0.08, STONE).translateZ(z));
      break;
    }
    case "mound": {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: GRASS }));
      hill.scale.y = 0.3;
      g.add(hill);
      break;
    }
    case "stele": {
      g.add(box(0.3, 0.1, 0.3, STONE));
      g.add(box(0.18, 0.7, 0.1, 0xb9b3a4, 0.1));
      break;
    }
    case "temple": {
      g.add(box(1.0, 0.14, 1.5, STONE));
      g.add(box(0.7, 0.4, 1.1, 0xcfc6b0, 0.14));
      for (const x of [-0.42, 0.42]) for (const z of [-0.6, -0.2, 0.2, 0.6]) g.add(box(0.08, 0.44, 0.08, STONE, 0.14).translateX(x).translateZ(z));
      g.add(roof(1.0, 0.24, 1.5, 0xb98a6a, 0.58));
      break;
    }
    case "dome": {
      g.add(box(1.0, 0.4, 1.3, STONE));
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.3, 18), new THREE.MeshLambertMaterial({ color: STONE }));
      drum.position.y = 0.55;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8fa3a8 }));
      cap.position.y = 0.7;
      cap.scale.y = 1.25;
      g.add(drum, cap, box(0.07, 0.16, 0.07, STONE, 1.14));
      break;
    }
    case "arena": {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.5, 30, 1, true), new THREE.MeshLambertMaterial({ color: 0xd8cdb4, side: THREE.DoubleSide }));
      ring.position.y = 0.25;
      ring.scale.z = 0.82;
      const seats = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.36, 0.44, 30, 1, true), new THREE.MeshLambertMaterial({ color: 0xbfb49c, side: THREE.DoubleSide }));
      seats.position.y = 0.24;
      seats.scale.z = 0.82;
      const sand = new THREE.Mesh(new THREE.CircleGeometry(0.38, 24), new THREE.MeshLambertMaterial({ color: 0xd9c48f }));
      sand.rotation.x = -Math.PI / 2;
      sand.position.y = 0.03;
      sand.scale.y = 0.82;
      g.add(ring, seats, sand);
      break;
    }
    case "obelisk": {
      g.add(box(0.36, 0.14, 0.36, STONE));
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 1.3, 4), new THREE.MeshLambertMaterial({ color: 0xcdbfa3, flatShading: true }));
      shaft.position.y = 0.79;
      shaft.rotation.y = Math.PI / 4;
      g.add(shaft, roof(0.12, 0.14, 0.12, 0xcdbfa3, 1.44));
      break;
    }
    case "fort": {
      g.add(box(1.3, 0.3, 1.3, 0xb7ad9a));
      g.add(box(1.0, 0.08, 1.0, GRASS, 0.3));
      for (const x of [-0.6, 0.6]) for (const z of [-0.6, 0.6]) g.add(box(0.26, 0.44, 0.26, 0xa39a88).translateX(x).translateZ(z));
      g.add(box(0.44, 0.3, 0.34, 0xe9e4d8, 0.38));
      g.add(roof(0.6, 0.2, 0.48, TILE, 0.68));
      break;
    }
    case "plaza": {
      g.add(box(1.4, 0.06, 1.0, 0xe6dfcf));
      g.add(box(0.22, 0.22, 0.22, STONE, 0.06));
      g.add(box(0.1, 0.3, 0.1, 0xb9b3a4, 0.28));
      break;
    }
  }
  return g;
}

export async function createCityScene(host: HTMLElement, data: SceneData): Promise<CityScene> {
  const D = W / data.aspect;
  const base = `/images/city-timelapse/${data.id}`;
  const [relief, heightImg, water, buildingImg, yearsImg] = await Promise.all([
    loadImage(`${base}.webp`),
    loadImage(`${base}-height.png`),
    data.water ? loadImage(`${base}-water.webp`).catch(() => null) : Promise.resolve(null),
    data.buildings ? loadImage(`${base}-buildings.png`).catch(() => null) : Promise.resolve(null),
    data.buildings && data.buildingYears ? loadImage(`${base}-years.png`).catch(() => null) : Promise.resolve(null),
  ]);
  const waterways = data.waterways ?? [];

  // --- terrain heights -------------------------------------------------------------
  const hw = heightImg.naturalWidth;
  const hh = heightImg.naturalHeight;
  const hCanvas = canvasOf(hw, hh);
  const hCtx = hCanvas.getContext("2d", { willReadFrequently: true });
  if (!hCtx) throw new Error("2d canvas unavailable");
  hCtx.drawImage(heightImg, 0, 0);
  const hPixels = hCtx.getImageData(0, 0, hw, hh).data;
  const unitsPerMetre = (W / data.widthM) * EXAGGERATION;
  const heightAt = (u: number, v: number) => {
    const fx = Math.min(hw - 1, Math.max(0, u * (hw - 1)));
    const fy = Math.min(hh - 1, Math.max(0, v * (hh - 1)));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(hw - 1, x0 + 1);
    const y1 = Math.min(hh - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const at = (x: number, y: number) => hPixels[(y * hw + x) * 4];
    const value = (at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty) + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty;
    return (value / 255) * data.terrainMaxM * unitsPerMetre;
  };

  // --- water mask (where no block may stand) ----------------------------------------
  const maskH = Math.round(MASK_W / data.aspect);
  let waterAlpha: Uint8ClampedArray | null = null;
  if (water) {
    const wCanvas = canvasOf(MASK_W, maskH);
    const wCtx = wCanvas.getContext("2d", { willReadFrequently: true });
    if (wCtx) {
      wCtx.drawImage(water, 0, 0, MASK_W, maskH);
      waterAlpha = wCtx.getImageData(0, 0, MASK_W, maskH).data;
    }
  }
  // Hand-drawn rivers and lakes join the same mask.
  let wayAlpha: Uint8ClampedArray | null = null;
  if (waterways.length) {
    const wCanvas = canvasOf(MASK_W, maskH);
    const wCtx = wCanvas.getContext("2d", { willReadFrequently: true });
    if (wCtx) {
      wCtx.lineJoin = "round";
      wCtx.lineCap = "round";
      wCtx.strokeStyle = "#000";
      for (const way of waterways) {
        wCtx.lineWidth = way.width * MASK_W * 1.25;
        wCtx.beginPath();
        way.line.forEach(([x, y], i) => (i === 0 ? wCtx.moveTo(x * MASK_W, y * maskH) : wCtx.lineTo(x * MASK_W, y * maskH)));
        wCtx.stroke();
      }
      wayAlpha = wCtx.getImageData(0, 0, MASK_W, maskH).data;
    }
  }

  // --- today's real buildings: share of each cell that is built, and how tall -----------
  let real: { w: number; h: number; px: Uint8ClampedArray } | null = null;
  if (buildingImg) {
    const bCanvas = canvasOf(buildingImg.naturalWidth, buildingImg.naturalHeight);
    const bCtx = bCanvas.getContext("2d", { willReadFrequently: true });
    if (bCtx) {
      bCtx.drawImage(buildingImg, 0, 0);
      real = { w: bCanvas.width, h: bCanvas.height, px: bCtx.getImageData(0, 0, bCanvas.width, bCanvas.height).data };
    }
  }
  /** [covered share 0..1, typical height in metres] of the cell under a point. */
  const realAt = (u: number, v: number): [number, number] => {
    if (!real) return [0, 0];
    const x = Math.min(real.w - 1, Math.max(0, Math.floor(u * real.w)));
    const y = Math.min(real.h - 1, Math.max(0, Math.floor(v * real.h)));
    const i = (y * real.w + x) * 4;
    const mean = real.px[i + 1];
    const tallest = real.px[i + 2] * 3;
    return [real.px[i] / 255, mean * 0.55 + tallest * 0.45];
  };

  const isWater = (u: number, v: number) => {
    const x0 = Math.min(MASK_W - 1, Math.max(0, Math.round(u * (MASK_W - 1))));
    const y0 = Math.min(maskH - 1, Math.max(0, Math.round(v * (maskH - 1))));
    if (wayAlpha && wayAlpha[(y0 * MASK_W + x0) * 4 + 3] > 90) return true;
    if (!waterAlpha) return false;
    const x = Math.min(MASK_W - 1, Math.max(0, Math.round(u * (MASK_W - 1))));
    const y = Math.min(maskH - 1, Math.max(0, Math.round(v * (maskH - 1))));
    return waterAlpha[(y * MASK_W + x) * 4 + 3] > 90;
  };

  // --- built-up masks: one soft-edged blob image per keyframe -------------------------
  const masks = data.extents.map((extent) => {
    const canvas = canvasOf(MASK_W, maskH);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("2d canvas unavailable");
    ctx.globalCompositeOperation = "lighter";
    for (const circle of extent.circles) {
      const cx = circle.x * MASK_W;
      const cy = circle.y * maskH;
      const r = circle.r * MASK_W;
      const gradient = ctx.createRadialGradient(cx, cy, r * 0.45, cx, cy, r * 1.45);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
      ctx.fill();
    }
    const image = ctx.getImageData(0, 0, MASK_W, maskH);
    const alpha = new Uint8Array(MASK_W * maskH);
    for (let i = 0; i < alpha.length; i++) {
      // Threshold the summed glow so neighbouring circles merge into one blob.
      const a = smooth(0.42, 0.6, image.data[i * 4 + 3] / 255);
      alpha[i] = Math.round(a * 255);
      image.data[i * 4] = 196;
      image.data[i * 4 + 1] = 106;
      image.data[i * 4 + 2] = 72;
      image.data[i * 4 + 3] = alpha[i];
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.putImageData(image, 0, 0);
    return { canvas, alpha };
  });
  const maskAt = (index: number, u: number, v: number) => {
    const x = Math.min(MASK_W - 1, Math.max(0, Math.round(u * (MASK_W - 1))));
    const y = Math.min(maskH - 1, Math.max(0, Math.round(v * (maskH - 1))));
    return masks[index].alpha[y * MASK_W + x] / 255;
  };

  // --- ground texture: relief + built-up tint + water + walls -------------------------
  const texH = Math.round(TEX_W / data.aspect);
  const ground = canvasOf(TEX_W, texH);
  const gCtx = ground.getContext("2d");
  if (!gCtx) throw new Error("2d canvas unavailable");
  const texture = new THREE.CanvasTexture(ground);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  function paintGround(frame: SceneFrame) {
    const ctx = gCtx!;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.drawImage(relief, 0, 0, TEX_W, texH);
    ctx.globalCompositeOperation = "multiply";
    const weights: [number, number][] = [[frame.extentIndex, 1 - frame.extentT]];
    if (frame.extentIndex + 1 < masks.length) weights.push([frame.extentIndex + 1, frame.extentT]);
    for (const [index, weight] of weights) {
      if (weight <= 0.001) continue;
      ctx.globalAlpha = weight * 0.42;
      ctx.drawImage(masks[index].canvas, 0, 0, TEX_W, texH);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    if (water) ctx.drawImage(water, 0, 0, TEX_W, texH);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const [color, grow] of [["rgb(120,160,186)", 1.35], ["rgb(176,212,228)", 1]] as const) {
      ctx.strokeStyle = color;
      for (const way of waterways) {
        ctx.lineWidth = way.width * TEX_W * grow;
        ctx.beginPath();
        way.line.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * TEX_W, y * texH) : ctx.lineTo(x * TEX_W, y * texH)));
        ctx.stroke();
      }
    }
    for (const wall of data.walls) {
      const state = frame.walls[wall.id];
      if (!state || state.progress <= 0 || state.gone) continue;
      const points = wall.closed ? [...wall.line, wall.line[0]] : wall.line;
      let total = 0;
      for (let i = 1; i < points.length; i++) total += Math.hypot((points[i][0] - points[i - 1][0]) * TEX_W, (points[i][1] - points[i - 1][1]) * texH);
      ctx.setLineDash([total * state.progress, total]);
      ctx.strokeStyle = state.old ? "rgba(60,40,30,0.3)" : "rgba(60,40,30,0.92)";
      ctx.lineWidth = state.old ? 3 : 5;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * TEX_W, y * texH) : ctx.lineTo(x * TEX_W, y * texH)));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    texture.needsUpdate = true;
  }

  // --- three.js scene -----------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 2.1));
  const sun = new THREE.DirectionalLight(0xfff2dc, 1.5);
  sun.position.set(-60, 90, -40);
  scene.add(sun);

  const cols = 200;
  const rows = Math.round(cols / data.aspect);
  const terrainGeometry = new THREE.PlaneGeometry(W, D, cols, rows);
  terrainGeometry.rotateX(-Math.PI / 2);
  const position = terrainGeometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    position.setY(i, heightAt(position.getX(i) / W + 0.5, position.getZ(i) / D + 0.5));
  }
  terrainGeometry.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeometry, new THREE.MeshLambertMaterial({ map: texture }));
  scene.add(terrain);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(W, 1.6, D), new THREE.MeshLambertMaterial({ color: 0x8a7a66 }));
  slab.position.y = -0.82;
  scene.add(slab);

  // --- city blocks ---------------------------------------------------------------------
  // --- when today's buildings went up: years by which 10 / 50 / 90 % of the neighbourhood stood ---
  let years: { w: number; h: number; px: Uint8ClampedArray } | null = null;
  if (yearsImg && real) {
    const yCanvas = canvasOf(yearsImg.naturalWidth, yearsImg.naturalHeight);
    const yCtx = yCanvas.getContext("2d", { willReadFrequently: true });
    if (yCtx) {
      yCtx.drawImage(yearsImg, 0, 0);
      years = { w: yCanvas.width, h: yCanvas.height, px: yCtx.getImageData(0, 0, yCanvas.width, yCanvas.height).data };
    }
  }
  /** The year one block at this point went up, drawn from its neighbourhood's spread; 0 where unknown. */
  const builtAt = (u: number, v: number): number => {
    if (!years) return 0;
    const x = Math.min(years.w - 1, Math.max(0, Math.floor(u * years.w)));
    const y = Math.min(years.h - 1, Math.max(0, Math.floor(v * years.h)));
    const i = (y * years.w + x) * 4;
    if (!years.px[i + 1]) return 0;
    const q10 = 1900 + years.px[i];
    const q50 = 1900 + years.px[i + 1];
    const q90 = 1900 + years.px[i + 2];
    const noise = Math.sin(u * 127.1 + v * 311.7) * 43758.5453;
    const p = noise - Math.floor(noise);
    if (p < 0.1) return q10 - 12 * (1 - p / 0.1);
    if (p < 0.5) return q10 + ((q50 - q10) * (p - 0.1)) / 0.4;
    if (p < 0.9) return q50 + ((q90 - q50) * (p - 0.5)) / 0.4;
    return Math.min(2026, q90 + (8 * (p - 0.9)) / 0.1);
  };
  const random = seeded(data.id.length * 7919 + 17);
  const step = 1.12;
  const spots: { u: number; v: number; y: number; w: number; d: number; low: number; tall: number; turn: number; when: number; cover: number; realH: number; built: number; now: number; present: Float32Array }[] = [];
  for (let z = -D / 2 + step; z < D / 2 - step; z += step) {
    for (let x = -W / 2 + step; x < W / 2 - step; x += step) {
      const px = x + (random() - 0.5) * step * 0.6;
      const pz = z + (random() - 0.5) * step * 0.6;
      const u = px / W + 0.5;
      const v = pz / D + 0.5;
      const spot = {
        u,
        v,
        y: heightAt(u, v),
        w: 0.5 + random() * 0.36,
        d: 0.5 + random() * 0.36,
        low: 0.14 + random() * 0.16,
        tall: Math.max(0, (random() - 0.95) / 0.05) ** 1.5,
        turn: (random() - 0.5) * 0.5,
        when: random() * 0.6,
        cover: 0,
        realH: 0,
        built: 0,
        now: 0,
        present: new Float32Array(masks.length),
      };
      if (isWater(u, v)) continue;
      // Leave a clearing around each landmark so its model can be seen.
      if (data.landmarks.some((mark) => Math.hypot((mark.x - u) * W, (mark.y - v) * D) < 1.5 * mark.size + 0.5)) continue;
      let ever = false;
      for (let k = 0; k < masks.length; k++) {
        spot.present[k] = maskAt(k, u, v) > 0.55 ? 1 : 0;
        if (spot.present[k]) ever = true;
      }
      if (!ever) continue;
      if (real) {
        const [cover, metres] = realAt(u, v);
        spot.cover = cover;
        // Symbolic scale: a 7 m house is still a visible block, a 300 m tower about ten times that.
        spot.realH = cover > 0.05 ? 0.1 + 0.045 * metres ** 0.75 : 0;
        spot.built = builtAt(u, v);
        spot.w *= 0.72 + 0.5 * Math.min(1, cover / 0.35);
        spot.d *= 0.72 + 0.5 * Math.min(1, cover / 0.35);
      }
      spots.push(spot);
    }
  }
  const blockGeometry = new THREE.BoxGeometry(1, 1, 1);
  blockGeometry.translate(0, 0.5, 0);
  const blocks = new THREE.InstancedMesh(blockGeometry, new THREE.MeshLambertMaterial(), spots.length);
  blocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(blocks);
  const current = new Float32Array(spots.length);
  const target = new Float32Array(spots.length);
  const dummy = new THREE.Object3D();
  const OLD_ROOF = new THREE.Color(0x9a8672);
  const NEW_ROOF = new THREE.Color(0xefe9de);
  const TALL_ROOF = new THREE.Color(0xb9cad4);
  const tint = new THREE.Color();
  let modern = 0;
  let today = 0;

  function writeBlocks() {
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      const h = current[i];
      dummy.position.set((spot.u - 0.5) * W, spot.y - 0.02, (spot.v - 0.5) * D);
      dummy.rotation.set(0, spot.turn, 0);
      if (h < 0.004) dummy.scale.set(0, 0, 0);
      else dummy.scale.set(spot.w, h, spot.d);
      dummy.updateMatrix();
      blocks.setMatrixAt(i, dummy.matrix);
      tint.copy(OLD_ROOF).lerp(NEW_ROOF, modern * (0.55 + spot.when * 0.6)).lerp(TALL_ROOF, (real ? (spot.realH > 0.95 ? spot.now : 0) : 0) + (spot.tall > 0 && !spot.built ? modern * 0.85 * (1 - spot.now) : 0));
      blocks.setColorAt(i, tint);
    }
    blocks.instanceMatrix.needsUpdate = true;
    if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
  }

  // --- landmarks -----------------------------------------------------------------------
  const marks = data.landmarks.map((mark) => {
    const group = buildModel(mark.kind);
    const size = 2.3 * mark.size;
    const y = heightAt(mark.x, mark.y);
    group.position.set((mark.x - 0.5) * W, y, (mark.y - 0.5) * D);
    group.rotation.y = (-mark.turn * Math.PI) / 180;
    group.scale.set(size, 0.0001, size);
    group.visible = false;
    scene.add(group);
    const top = new THREE.Box3().setFromObject(buildModel(mark.kind)).max.y * size;
    return { mark, group, size, y, top, current: 0, target: 0, ruin: 0, ruinTarget: 0 };
  });
  const byId = new Map(marks.map((m) => [m.mark.id, m]));

  // --- camera ---------------------------------------------------------------------------
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 600);
  let azimuth = -0.16;
  const elevation = 0.6;
  const focus = new THREE.Vector3(0, 0, D * 0.1);
  function placeCamera() {
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    camera.aspect = aspect;
    // Far enough that the whole width fits, however narrow the box is.
    const distance = (W * 0.56) / Math.tan((camera.fov * Math.PI) / 360) / Math.max(0.9, aspect) + D * 0.05;
    camera.position.set(
      focus.x + Math.sin(azimuth) * Math.cos(elevation) * distance,
      Math.sin(elevation) * distance,
      focus.z + Math.cos(azimuth) * Math.cos(elevation) * distance,
    );
    camera.lookAt(focus);
    camera.updateProjectionMatrix();
  }

  const moveListeners: (() => void)[] = [];
  let raf = 0;
  let lastTime = 0;
  let disposed = false;
  function draw(now: number) {
    raf = 0;
    if (disposed) return;
    const dt = Math.min(0.05, lastTime ? (now - lastTime) / 1000 : 0.016);
    lastTime = now;
    const ease = 1 - Math.exp(-dt * 5);
    let busy = false;
    for (let i = 0; i < spots.length; i++) {
      const diff = target[i] - current[i];
      if (Math.abs(diff) > 0.004) {
        current[i] += diff * ease;
        busy = true;
      } else current[i] = target[i];
    }
    writeBlocks();
    for (const m of marks) {
      for (const key of ["current", "ruin"] as const) {
        const goal = key === "current" ? m.target : m.ruinTarget;
        const diff = goal - m[key];
        if (Math.abs(diff) > 0.004) {
          m[key] += diff * ease;
          busy = true;
        } else m[key] = goal;
      }
      m.group.visible = m.current > 0.002;
      m.group.scale.y = Math.max(0.0001, m.size * m.current * (1 - m.ruin * 0.55));
    }
    renderer.render(scene, camera);
    for (const listener of moveListeners) listener();
    if (busy) request();
    else lastTime = 0;
  }
  function request() {
    if (!raf && !disposed) raf = requestAnimationFrame(draw);
  }

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    placeCamera();
    request();
  }

  // Drag sideways to turn the diorama; vertical drags stay with the page scroll.
  let dragX: number | null = null;
  const onDown = (event: PointerEvent) => {
    dragX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  };
  const onDrag = (event: PointerEvent) => {
    if (dragX === null) return;
    azimuth = Math.min(0.75, Math.max(-0.75, azimuth - (event.clientX - dragX) * 0.006));
    dragX = event.clientX;
    placeCamera();
    request();
  };
  const onUp = () => {
    dragX = null;
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onDrag);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);

  let lastPaint = "";
  const vector = new THREE.Vector3();

  return {
    canvas,
    update(frame) {
      modern = smooth(1950, 2010, frame.year);
      // From the 1980s the blocks settle into today's real pattern, where that grid is published.
      today = real ? smooth(1985, 2020, frame.year) : 0;
      const growth = 1 + smooth(1880, 1960, frame.year) * 0.5;
      const a = frame.extentIndex;
      const b = Math.min(masks.length - 1, a + 1);
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i];
        const presence = spot.present[a] * (1 - frame.extentT) + spot.present[b] * frame.extentT;
        // Each block appears at its own moment of the blend, so a district fills in house by house.
        const on = smooth(spot.when, spot.when + 0.4, presence);
        // A block with a known year stays a low house until then: no symbolic tower before the real one.
        const drawn = spot.low * growth + modern * 0.12 + (spot.tall > 0 && !spot.built ? 0.5 + spot.tall * 1.9 : 0) * modern;
        // Where the register says when a neighbourhood was built, each block turns real in its own year.
        spot.now = spot.built ? smooth(spot.built - 2, spot.built + 3, frame.year) : today;
        target[i] = on * (drawn * (1 - spot.now) + spot.realH * spot.now);
      }
      for (const m of marks) {
        const state = frame.landmarks[m.mark.id] ?? "hidden";
        m.target = state === "hidden" ? 0 : 1;
        m.ruinTarget = state === "ruin" ? 1 : 0;
      }
      const key = JSON.stringify([frame.extentIndex, frame.extentT.toFixed(2), frame.walls]);
      if (key !== lastPaint) {
        lastPaint = key;
        paintGround(frame);
      }
      request();
    },
    resize,
    project(x, y, landmarkId) {
      const m = landmarkId ? byId.get(landmarkId) : undefined;
      const height = m ? m.y + m.top * m.current * (1 - m.ruin * 0.55) : heightAt(x, y);
      vector.set((x - 0.5) * W, height, (y - 0.5) * D).project(camera);
      return { left: ((vector.x + 1) / 2) * canvas.clientWidth, top: ((1 - vector.y) / 2) * canvas.clientHeight };
    },
    onMove(listener) {
      moveListeners.push(listener);
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onDrag);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      renderer.dispose();
      canvas.remove();
    },
  };
}
