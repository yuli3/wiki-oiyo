/**
 * 3D view for the history map series: the baked satellite mosaic draped over real terrain,
 * with each power's territory painted on top and cross-faded between steps.
 *
 * Loaded on demand by HistoryMap3D.astro (three.js stays out of the first page load), and
 * bundled as-is by scripts/history-map/shorts/ to film the shorts, so both show the same map.
 * Terrain height is exaggerated (EXAGGERATION) so mountain ranges read at this scale.
 */
import * as THREE from "three";
import { blendCamera, ease, toMap, widthKm } from "./logic";
import type { Camera, HistoryMap, LatLon, Step } from "./types";

export const EXAGGERATION = 14;
const W = 100;
const SEGMENTS = 256;
const OVERLAY_W = 1024;
const SKY = 0x0f2133;

export interface ViewOffset {
  /** Extra degrees of turn and tilt from dragging, and a zoom factor (1 = as the step sets). */
  turn: number;
  tilt: number;
  zoom: number;
}

export interface MapScene {
  canvas: HTMLCanvasElement;
  /** Draw the moment `t` (0..1) of the move from step `from` to step `to`. */
  view(from: number, to: number, t: number, offset?: ViewOffset): void;
  /** Screen position (px inside the canvas box) of a point on the ground, or null when it is behind the camera. */
  project(at: LatLon): { left: number; top: number } | null;
  /** The camera last drawn. */
  camera(): Camera;
  resize(): void;
  dispose(): void;
}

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

/** Paint one step's territories onto a 2D context sized to the overlay, at the given strength. */
export function paintTerritories(ctx: CanvasRenderingContext2D, data: HistoryMap, step: Step, strength: number): void {
  if (strength <= 0) return;
  const { width, height } = ctx.canvas;
  const line = Math.max(2, width / 380);
  for (const territory of step.territories) {
    const power = data.powers.find((p) => p.id === territory.power);
    if (!power) continue;
    const path = new Path2D();
    for (const shape of territory.shapes) {
      shape.forEach((point, i) => {
        const [x, y] = toMap(data.map, point);
        if (i === 0) path.moveTo(x * width, y * height);
        else path.lineTo(x * width, y * height);
      });
      path.closePath();
    }
    ctx.save();
    ctx.fillStyle = `rgba(${power.rgb}, ${0.34 * strength})`;
    ctx.fill(path);
    // A soft band just inside the border, then the border itself.
    ctx.clip(path);
    ctx.strokeStyle = `rgba(${power.rgb}, ${0.32 * strength})`;
    ctx.lineWidth = line * 6;
    ctx.stroke(path);
    ctx.restore();
    ctx.strokeStyle = `rgba(${power.rgb}, ${0.95 * strength})`;
    ctx.lineWidth = line;
    ctx.lineJoin = "round";
    ctx.stroke(path);
  }
}

export async function createMapScene(
  host: HTMLElement,
  data: HistoryMap,
  options: { base?: string; keepFrames?: boolean; /** Move the point looked at this share of the height down the frame (room for captions above or below). */ shiftY?: number } = {},
): Promise<MapScene> {
  const base = `${options.base ?? ""}/images/history-map/${data.id}`;
  const [photo, heightImg, landImg] = await Promise.all([
    loadImage(`${base}.webp`),
    loadImage(`${base}-height.png`),
    loadImage(`${base}-land.png`),
  ]);
  const D = W / data.aspect;

  // --- heights -------------------------------------------------------------------------
  const hw = heightImg.naturalWidth;
  const hh = heightImg.naturalHeight;
  const hCtx = canvasOf(hw, hh).getContext("2d", { willReadFrequently: true });
  if (!hCtx) throw new Error("2d canvas unavailable");
  hCtx.drawImage(heightImg, 0, 0);
  const hPixels = hCtx.getImageData(0, 0, hw, hh).data;
  const unitsPerMetre = (W / (widthKm(data.map) * 1000)) * EXAGGERATION;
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
  const toWorld = (at: LatLon) => {
    const [u, v] = toMap(data.map, at);
    return new THREE.Vector3((u - 0.5) * W, heightAt(u, v), (v - 0.5) * D);
  };

  // --- renderer ------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: options.keepFrames === true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, W * 1.4, W * 3.2);
  const cam = new THREE.PerspectiveCamera(34, 1, 0.5, W * 6);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.6));
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.5);
  sun.position.set(-W, W * 0.9, -W * 0.6);
  scene.add(sun);

  // --- terrain ---------------------------------------------------------------------------
  const segY = Math.round(SEGMENTS / data.aspect);
  const geometry = new THREE.PlaneGeometry(W, D, SEGMENTS, segY);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / W + 0.5;
    const v = pos.getZ(i) / D + 0.5;
    pos.setY(i, heightAt(u, v));
  }
  geometry.computeVertexNormals();

  const photoTex = new THREE.Texture(photo);
  photoTex.colorSpace = THREE.SRGBColorSpace;
  photoTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  photoTex.needsUpdate = true;
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: photoTex }));
  scene.add(ground);

  // A dark slab under the map so the edges read as a model, not a cut.
  const slabDepth = 2.2;
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(W, slabDepth, D),
    new THREE.MeshLambertMaterial({ color: 0x14283b }),
  );
  slab.position.y = -slabDepth / 2 - 0.02;
  scene.add(slab);

  // --- territory overlay -------------------------------------------------------------------
  const overlay = canvasOf(OVERLAY_W, Math.round(OVERLAY_W / data.aspect));
  const octx = overlay.getContext("2d");
  if (!octx) throw new Error("2d canvas unavailable");
  const overlayTex = new THREE.CanvasTexture(overlay);
  overlayTex.colorSpace = THREE.SRGBColorSpace;
  overlayTex.anisotropy = photoTex.anisotropy;
  const veil = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: overlayTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  veil.renderOrder = 1;
  scene.add(veil);

  let painted = "";
  const paint = (from: number, to: number, t: number) => {
    const e = from === to ? 1 : ease(t);
    const key = `${from}:${to}:${Math.round(e * 60)}`;
    if (key === painted) return;
    painted = key;
    octx.globalCompositeOperation = "source-over";
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (from !== to) paintTerritories(octx, data, data.steps[from], 1 - e);
    paintTerritories(octx, data, data.steps[to], from === to ? 1 : e);
    octx.globalCompositeOperation = "destination-in";
    octx.drawImage(landImg, 0, 0, overlay.width, overlay.height);
    octx.globalCompositeOperation = "source-over";
    overlayTex.needsUpdate = true;
  };

  // --- camera ------------------------------------------------------------------------------
  let last: Camera = data.steps[0].camera;
  const place = (c: Camera) => {
    const target = toWorld(c.at);
    target.y *= 0.5;
    const d = c.dist * W * 1.35;
    const tilt = (Math.max(12, Math.min(85, c.tilt)) * Math.PI) / 180;
    const turn = (c.turn * Math.PI) / 180;
    const forward = new THREE.Vector3(Math.sin(turn), 0, -Math.cos(turn));
    cam.position.copy(target).addScaledVector(forward, -d * Math.cos(tilt));
    cam.position.y += d * Math.sin(tilt);
    cam.lookAt(target);
  };

  const resize = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    cam.aspect = w / h;
    // Narrow (portrait) boxes need a wider lens to keep the same map in view.
    cam.fov = cam.aspect < 1 ? 34 / Math.max(0.62, cam.aspect) : 34;
    if (options.shiftY) cam.setViewOffset(w, h, 0, -h * options.shiftY, w, h);
    cam.updateProjectionMatrix();
  };
  resize();

  const view = (from: number, to: number, t: number, offset: ViewOffset = { turn: 0, tilt: 0, zoom: 1 }) => {
    paint(from, to, t);
    const blended = from === to ? data.steps[to].camera : blendCamera(data.steps[from].camera, data.steps[to].camera, t);
    last = {
      at: blended.at,
      dist: blended.dist / offset.zoom,
      tilt: blended.tilt + offset.tilt,
      turn: blended.turn + offset.turn,
    };
    place(last);
    renderer.render(scene, cam);
  };

  const project = (at: LatLon) => {
    const p = toWorld(at).project(cam);
    if (p.z > 1) return null;
    return { left: ((p.x + 1) / 2) * host.clientWidth, top: ((1 - p.y) / 2) * host.clientHeight };
  };

  return {
    canvas,
    view,
    project,
    camera: () => last,
    resize,
    dispose() {
      geometry.dispose();
      slab.geometry.dispose();
      photoTex.dispose();
      overlayTex.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
