/**
 * 3D view for the Paris 1789 walk: Verniquet's streets with generated houses, the Bastille, the Seine,
 * gardens, boats and people, lit for the hour of each step. Loaded on demand by Paris1789.astro.
 *
 * Frame: three.js x = east, z = south (so plan y maps to -z), y = up, all in metres.
 * Two ways of looking: the step camera (orbit around a point, eased between steps, nudged by dragging)
 * and the street-level walk (eye at 1.65 m, kept on walkable ground).
 * What it must look like is written down in scripts/paris-1789/QUALITY.md and checked by verify.mjs there.
 */
import * as THREE from "three";
import { buildBastille } from "./bastille.ts";
import { buildGround } from "./ground.ts";
import { FAR_ISLES, FAR_RIVER, buildFarCity, buildHouses, type Landmark } from "./houses.ts";
import { PLAN, STEPS } from "./index.ts";
import { Cell, FORTRESS, HALF_WIDTH, along, blendCamera, fromFortress, inFortressGround, lengthOf, makeAvenue, makeGround, makeHouses, makeTrees, makeWalls, markWalls, squareRailings, squareTrees, rng, sunAt, walkable } from "./logic.ts";
import { buildBoats, buildSky, buildTrees, skyTurn, waterMaterial } from "./nature.ts";
import { FIGURES, loadPeople } from "./people.ts";
import { buildProps } from "./props.ts";
import { loadSurfaces } from "./surfaces.ts";
import type { Camera, Street, XY } from "./types.ts";

const FLIGHT_MS = 2200;
const EYE = 1.65;
const WALKERS = 2600;
const CROWD = 2400;
/** People further than this from the eye are under a pixel. */
const SEEN = 1100;

export interface Nudge {
  turn: number;
  tilt: number;
  zoom: number;
}

export interface WalkInput {
  /** -1..1 forward/back, -1..1 strafe right/left. */
  forward: number;
  side: number;
}

export interface ParisScene {
  canvas: HTMLCanvasElement;
  go(step: number, instant?: boolean): void;
  nudge(n: Nudge): void;
  /** Street level on/off. Starts on the nearest street to the step's point. */
  setWalk(on: boolean): void;
  walking(): boolean;
  look(dYawDeg: number, dPitchDeg: number): void;
  move(input: WalkInput): void;
  project(at: XY, height?: number): { left: number; top: number } | null;
  onFrame(fn: () => void): void;
  setActive(on: boolean): void;
  resize(): void;
  dispose(): void;
  /** For tests and filming: stop the clock and draw one frame at time t seconds. */
  renderAt(seconds: number): void;
  /** For tests and filming: stand at a point of the plan, looking `yaw` degrees clockwise from north. */
  stand(at: XY, yaw: number, pitch?: number): void;
  /** Where the walker stands, and whether that spot is free ground. */
  spot(): { at: XY; yaw: number; free: boolean } | null;
  /** Heaviest meshes: kind, triangles, instances. */
  parts(): [string, number, number][];
  /** Cost of the last frame. */
  stats(): { triangles: number; calls: number; textures: number };
}

const v3 = (p: XY, y = 0) => new THREE.Vector3(p[0], y, -p[1]);

/** Buildings known from the record, blocked out at their place and size. */
const LANDMARKS: Landmark[] = [
  { at: [1000, -440], w: 62, d: 17, h: 19, turnDeg: 80, tower: 30 }, // abbey church
  { at: [1010, -480], w: 46, d: 12, h: 11, turnDeg: -10, house: true },
  { at: [-330, -180], w: 120, d: 16, h: 13, turnDeg: 28, house: true }, // the Arsenal
  { at: [-370, -240], w: 90, d: 14, h: 10, turnDeg: 28, house: true },
  { at: [646, -470], w: 60, d: 18, h: 6.5, turnDeg: 30, roof: "tile" }, // market hall
  { at: [1335, -262], w: 34, d: 14, h: 13, turnDeg: 0, house: true }, // Réveillon's house and works
  { at: [1330, -232], w: 54, d: 12, h: 7, turnDeg: 0, house: true, roof: "tile" },
];
/** The governor's lodging and the sheds of the outer courts, in the fortress's frame [u, v, w, d, h]. */
const COURT_HOUSES: [number, number, number, number, number][] = [
  [-98, 14, 34, 9, 7.3],
  [-16, -68, 9, 5.5, 4.2],
  [-40, -68, 9, 5.5, 4.2],
];

/** A polygon laid on the ground at height y. */
function flatMesh(poly: XY[], y: number, material: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  poly.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
  const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

/** A sloping stone bank along a polygon's edge, from the ground down to the water. */
function quayWall(poly: XY[], top: number, material: THREE.Material): THREE.Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  let run = 0;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const quad = (h0: number, h1: number) => {
      pos.push(a[0], h0, -a[1], b[0], h0, -b[1], b[0], h1, -b[1], a[0], h0, -a[1], b[0], h1, -b[1], a[0], h1, -a[1]);
      uv.push(run, h0, run + len, h0, run + len, h1, run, h0, run + len, h1, run, h1);
    };
    quad(-1, top);
    run += len;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

function smokeTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const r = rng(17);
  for (let i = 0; i < 90; i++) {
    const a = r() * 6.283;
    const d = Math.sqrt(r()) * 72;
    const [x, y, rad] = [128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 18 + r() * 38];
    const tone = Math.round(196 + r() * 40 - (y - 128) * 0.35);
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, `rgba(${tone},${tone - 4},${tone - 12},.2)`);
    grad.addColorStop(1, `rgba(${tone},${tone - 4},${tone - 12},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function createParisScene(host: HTMLElement): Promise<ParisScene> {
  const [surfaces, people] = await Promise.all([loadSurfaces(), loadPeople(WALKERS + CROWD, SEEN)]);
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.75 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  const canvas = renderer.domElement;
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const haze = new THREE.Color("#b9c6d2");
  scene.fog = new THREE.FogExp2(haze, 0.0003);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.3, 9000);
  const time = { value: 0 };

  // Sky, and the light it sheds: the photograph with the ground's colour below, blurred for reflections.
  const sky = buildSky(surfaces);
  {
    const studio = new THREE.Scene();
    const dome = sky.dome.clone();
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4000, 32).rotateX(-Math.PI / 2).translate(0, -60, 0), new THREE.MeshBasicMaterial({ color: "#6f6656" }));
    studio.add(dome, floor);
    sky.uniforms.uHaze.value.copy(haze);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const before = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    scene.environment = pmrem.fromScene(studio, 0, 1, 9000).texture;
    renderer.toneMapping = before;
    pmrem.dispose();
  }
  scene.add(sky.dome);
  const sun = new THREE.DirectionalLight("#fff3dc", 3);
  sun.castShadow = true;
  const shadowSize = small ? 2048 : 3072;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  scene.add(sun, sun.target);

  // Town.
  const ground = makeGround(PLAN);
  const occupied = COURT_HOUSES.map(([u, v, w, d, h]): Landmark => ({ at: fromFortress(u, v), w, d, h, turnDeg: FORTRESS.turnDeg + (v < -50 ? 90 : 0), house: true, roof: h < 5 ? "tile" : "slate" }));
  const landmarks = [...LANDMARKS, ...occupied];
  for (const l of landmarks) markWalls(ground, [{ x: l.at[0], y: l.at[1], len: l.w, angle: (-l.turnDeg * Math.PI) / 180, h: l.h }], l.d / 2, Cell.Built);
  const houses = makeHouses(PLAN, ground);
  const walls = makeWalls(PLAN, ground);
  const trees = [...makeTrees(ground), ...makeAvenue(PLAN, ground), ...squareTrees()];
  markWalls(ground, [...walls, ...squareRailings()], 0.2, Cell.Wall);
  const land = buildGround(PLAN, ground, surfaces);
  scene.add(land.group);
  const town = buildHouses(surfaces, houses, walls, landmarks);
  scene.add(town.group);
  const wood = buildTrees(surfaces, trees, time);
  scene.add(wood.group);
  const bastille = buildBastille(surfaces);
  scene.add(bastille.group);
  const props = buildProps(surfaces, PLAN, ground, houses);
  scene.add(props.group);

  // Water lies at the level of the ground plane; the bank is drawn as a low stone kerb.
  scene.add(flatMesh(PLAN.water, 0.06, waterMaterial(surfaces, time)));
  scene.add(flatMesh(PLAN.ditch, 0.06, waterMaterial(surfaces, time, "#3f4a3a")));
  const kerb = new THREE.MeshStandardMaterial({ map: surfaces.tex.ashlar.clone(), color: "#a99f8c", roughness: 1, side: THREE.DoubleSide });
  kerb.map!.repeat.set(1 / 4.8, 1 / 4.8);
  scene.add(quayWall(PLAN.water, 0.8, kerb), quayWall(PLAN.ditch, 0.7, kerb), quayWall(PLAN.island, 0.5, kerb));
  scene.add(flatMesh(PLAN.island, 0.5, land.material));
  const far = new THREE.Group();
  far.add(buildFarCity(surfaces), flatMesh(FAR_RIVER, 0.06, waterMaterial(surfaces, time)), flatMesh(FAR_ISLES, 0.5, land.material));
  scene.add(far);
  const boats = buildBoats(surfaces, PLAN);
  scene.add(boats.group);
  const reaches = [...town.reaches, ...props.reaches, ...boats.reaches];

  // People. Walkers keep to the streets; the crowd gathers where the step says.
  scene.add(people.group);
  const pr = rng(1714);
  const routes: Street[] = PLAN.streets.filter((s) => s.kind !== "gate" && s.kind !== "bridge" && lengthOf(s.pts) > 20);
  const lengths = routes.map((s) => lengthOf(s.pts));
  const weights = routes.map((s, i) => lengths[i] * (s.kind === "main" ? 6 : s.kind === "square" ? 2 : s.kind === "alley" ? 0.5 : 1) * (s.pts[0][0] < 300 ? 1.6 : 1));
  const totalW = weights.reduce((x, y) => x + y, 0);
  const pick = () => {
    let k = pr() * totalW;
    for (let i = 0; i < routes.length; i++) if ((k -= weights[i]) <= 0) return i;
    return routes.length - 1;
  };
  // In the street: burghers, journeymen, women, porters. In the crowd: mostly working men, some guards.
  const kindOf = (crowd: boolean) => {
    const k = pr();
    return crowd ? (k < 0.52 ? 1 : k < 0.68 ? 0 : k < 0.83 ? 2 : k < 0.93 ? 3 : 4) : k < 0.27 ? 0 : k < 0.52 ? 1 : k < 0.88 ? 2 : k < 0.91 ? 3 : 4;
  };
  const walkers = Array.from({ length: WALKERS }, () => {
    const route = pick();
    const hw = HALF_WIDTH[routes[route].kind];
    return { kind: kindOf(false), seed: pr() * 100, route, len: lengths[route], s: pr() * lengths[route], speed: (0.75 + pr() * 0.6) * (pr() < 0.5 ? 1 : -1), lane: (pr() - 0.5) * 2 * (hw - 0.8), still: pr() < 0.22, turn: pr() * 6.283 };
  });
  const crowd = Array.from({ length: CROWD }, () => ({ kind: kindOf(true), seed: pr() * 100, a: pr() * Math.PI * 2, r: Math.sqrt(pr()), phase: pr() * 10, jitter: pr(), shout: pr() }));
  if (FIGURES !== 5) throw new Error("figure kinds out of step with people.bin");

  // Gun smoke.
  const puffs: THREE.Sprite[] = [];
  const smokeMap = smokeTexture();
  for (let i = 0; i < 24; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeMap, transparent: true, depthWrite: false, opacity: 0, rotation: pr() * 6.28, fog: true }));
    // Half from the wall-walk, half from the courts below.
    const high = pr() < 0.45;
    s.userData = { seed: pr(), u: high ? (pr() - 0.5) * FORTRESS.long : -100 + pr() * 130, v: high ? (pr() < 0.7 ? -1 : 1) * (FORTRESS.wide / 2 + 4) : -70 + pr() * 40, y: high ? FORTRESS.height + 1 : 1.6 };
    s.visible = false;
    scene.add(s);
    puffs.push(s);
  }

  // State.
  let current = 0;
  let from = 0;
  let flightStart = -1e9;
  let crowdShown = 0;
  let crowdTarget = 0;
  const crowdFront = (): XY => fromFortress(8, -(FORTRESS.wide / 2 + FORTRESS.ditch + 22));
  let crowdAt: XY = crowdFront();
  let atFortress = true;
  let fortressShare = 1;
  let fortressTarget = 1;
  let smokeOn = false;
  let hour = STEPS[0].hour;
  let hourTarget = hour;
  const nudge: Nudge = { turn: 0, tilt: 0, zoom: 1 };
  let walk: { x: number; y: number; yaw: number; pitch: number } | null = null;
  let active = true;
  let frame = 0;
  let last = performance.now();
  let clock = 0;
  let frozen = false;
  const frameHooks: (() => void)[] = [];
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let cam: Camera = { ...STEPS[0].camera };
  const placeCamera = () => {
    if (walk) {
      const yaw = (walk.yaw * Math.PI) / 180;
      const pitch = (walk.pitch * Math.PI) / 180;
      camera.fov = camera.aspect < 1.2 ? 68 : 58;
      camera.position.set(walk.x, EYE, -walk.y);
      camera.near = 0.15;
      camera.far = 6000;
      camera.updateProjectionMatrix();
      camera.lookAt(walk.x + Math.sin(yaw) * Math.cos(pitch), EYE + Math.sin(pitch), -walk.y - Math.cos(yaw) * Math.cos(pitch));
      return;
    }
    const step = blendCamera(STEPS[from].camera, STEPS[current].camera, (clock * 1000 - flightStart) / (calm ? 1 : FLIGHT_MS));
    cam = {
      at: step.at,
      dist: step.dist * nudge.zoom,
      tilt: Math.max(5, Math.min(85, step.tilt + nudge.tilt)),
      turn: step.turn + nudge.turn,
    };
    const tilt = (cam.tilt * Math.PI) / 180;
    const turn = (cam.turn * Math.PI) / 180;
    const target = v3(cam.at, step.dist < 500 ? 8 : 0);
    camera.fov = 45;
    camera.position.set(target.x - Math.sin(turn) * Math.cos(tilt) * cam.dist, target.y + Math.sin(tilt) * cam.dist, target.z + Math.cos(turn) * Math.cos(tilt) * cam.dist);
    camera.near = Math.max(0.5, cam.dist / 300);
    camera.far = 9000;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  };

  const toSun = new THREE.Vector3();
  const right = new THREE.Vector3();
  const over = new THREE.Vector3();
  const setLight = (h: number) => {
    const [e, n, u] = sunAt(h);
    toSun.set(e, Math.max(0.14, u), -n).normalize();
    const low = 1 - Math.min(1, Math.max(0, u) * 1.6);
    sun.color.setRGB(1, 0.94 - low * 0.2, 0.84 - low * 0.4);
    sun.intensity = 1.6 + 2.7 * Math.min(1, u * 2);
    scene.environmentIntensity = (walk ? 0.8 : 0.62) + 0.42 * Math.min(1, u * 1.6);
    haze.setRGB(0.6 + low * 0.1, 0.68 - low * 0.02, 0.76 - low * 0.16);
    sky.uniforms.uHaze.value.copy(haze);
    sky.uniforms.uTint.value.setRGB(1.05 + low * 0.12, 1.06 - low * 0.06, 1.12 - low * 0.26);
    sky.uniforms.uTurn.value = skyTurn(Math.atan2(e, n));
    scene.environmentRotation.y = -(Math.atan2(e, n) - 0.595 * 2 * Math.PI);
    (scene.fog as THREE.FogExp2).color.copy(haze);
    (scene.fog as THREE.FogExp2).density = walk ? 0.00075 : Math.min(0.0006, 0.32 / Math.max(500, cam.dist));

    // Shadows cover what is in view; the box moves in whole texels so edges do not crawl.
    const span = walk ? 62 : Math.min(1000, Math.max(120, cam.dist * 0.72));
    const focus = walk ? new THREE.Vector3(walk.x + Math.sin((walk.yaw * Math.PI) / 180) * 42, 0, -walk.y - Math.cos((walk.yaw * Math.PI) / 180) * 42) : v3(cam.at);
    right.set(0, 1, 0).cross(toSun).normalize();
    over.crossVectors(toSun, right);
    const texel = (span * 2) / shadowSize;
    const snap = (axis: THREE.Vector3) => focus.addScaledVector(axis, Math.round(focus.dot(axis) / texel) * texel - focus.dot(axis));
    snap(right);
    snap(over);
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(toSun, 1200);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -span;
    sc.right = sc.top = span;
    sc.near = walk ? 950 : 50;
    sc.far = walk ? 1450 : 2600;
    sc.updateProjectionMatrix();
    sun.shadow.bias = walk ? -0.00004 : -0.00012;
    sun.shadow.normalBias = walk ? 0.03 : Math.max(0.03, texel * 1.4);
  };

  const [ax, ay] = [Math.cos((FORTRESS.turnDeg * Math.PI) / 180), -Math.sin((FORTRESS.turnDeg * Math.PI) / 180)];
  const lens = new THREE.Matrix4();
  const updatePeople = (dt: number) => {
    people.eye.copy(camera.position);
    camera.updateMatrixWorld();
    people.view.setFromProjectionMatrix(lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    people.begin();
    const tooClose = (x: number, y: number) => walk !== null && Math.hypot(x - walk.x, y - walk.y) < 1.7;
    for (const w of walkers) {
      const moving = !w.still && !calm;
      if (moving && !frozen) {
        w.s += w.speed * dt;
        if (w.s < 0 || w.s > w.len) {
          w.speed = -w.speed;
          w.s = Math.max(0, Math.min(w.len, w.s));
        }
      }
      const { p, dir } = along(routes[w.route].pts, w.s);
      const x = p[0] + dir[1] * w.lane;
      const y = p[1] - dir[0] * w.lane;
      if (tooClose(x, y) || !walkable(ground, [x, y])) continue;
      const k = w.speed > 0 ? 1 : -1;
      // The figure faces +z, so a heading (dx, dy) on the plan is atan2(dx, -dy) in the scene.
      const yaw = moving ? Math.atan2(dir[0] * k, -dir[1] * k) : w.turn;
      people.put(w, x, y, yaw, moving ? w.s * k * 4.4 + w.seed : w.seed, moving ? 1 : 0.06, 0);
    }
    const shown = Math.round(crowdShown * CROWD);
    const radius = 14 + 40 * crowdShown;
    for (let k = 0; k < shown; k++) {
      const c = crowd[k];
      const rr = c.r * radius;
      const sway = calm ? 0 : Math.sin(clock * (0.6 + c.jitter) + c.phase) * 0.35;
      let x = crowdAt[0] + Math.cos(c.a) * rr * 0.8 + sway;
      let y = crowdAt[1] + Math.sin(c.a) * rr * 1.25;
      if (atFortress && k % 5 < 3) {
        // Three in five press into the south court, before the drawbridge.
        const [px, py] = fromFortress(-61 - c.r * c.r * 40, -4 + (((c.a / 6.283) * 2 - 1) * (22 + 40 * c.jitter) + sway));
        x = px;
        y = py;
      }
      // Keep out of the ditch: step back along the fortress's cross axis until clear.
      for (let n = 0; n < 30 && inFortressGround([x, y], 1.5); n++) {
        x -= ax * 3;
        y -= ay * 3;
      }
      if (tooClose(x, y) || !walkable(ground, [x, y])) continue;
      const goal = atFortress ? FORTRESS.at : crowdAt;
      const face = Math.atan2(goal[0] - x, -(goal[1] - y)) + (c.jitter - 0.5) * 1.2;
      people.put(c, x, y, face, clock * (2 + c.jitter * 2) + c.phase, 0.12, c.kind !== 0 && c.shout < 0.26 ? 0.7 + 0.3 * Math.sin(clock * 2 + c.phase) : 0);
    }
    people.end();
  };

  const updateSmoke = () => {
    for (const s of puffs) {
      s.visible = smokeOn;
      if (!smokeOn) continue;
      const d = s.userData as { seed: number; u: number; v: number; y: number };
      const life = ((((clock * 0.11 + d.seed) % 1) + 1) % 1);
      const [x, y] = fromFortress(d.u, d.v);
      s.position.set(x + life * 22, d.y + 0.5 + life * 13, -(y + life * 9));
      const size = 5 + life * 26;
      s.scale.set(size, size, 1);
      s.material.opacity = 0.85 * Math.min(1, life * 10) * (1 - life) ** 1.3;
    }
  };

  const draw = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!frozen) clock += dt;
    time.value = clock;
    const k = calm ? 1 : Math.min(1, dt * 1.5);
    crowdShown += (crowdTarget - crowdShown) * k;
    fortressShare += (fortressTarget - fortressShare) * k;
    hour += (hourTarget - hour) * k;
    bastille.stand(fortressShare);
    placeCamera();
    sky.dome.position.copy(camera.position);
    // From the street the far city shows only down by the river and at the western edge.
    far.visible = !walk || walk.y < -600 || walk.x < -350;
    for (const r of reaches) r.update(camera.position);
    wood.near(camera.position, walk ? 70 : 160);
    setLight(hour);
    updatePeople(dt);
    updateSmoke();
    renderer.render(scene, camera);
    for (const fn of frameHooks) fn();
  };
  // On a slow device give up sharpness before smoothness: fewer pixels each time a run of frames drags.
  let slow = 0;
  let counted = 0;
  const pace = (ms: number) => {
    if (ms > 400) return; // a pause, not a slow frame
    slow += ms;
    if (++counted < 40) return;
    const ratio = renderer.getPixelRatio();
    if (slow / counted > 36 && ratio > 0.8) {
      renderer.setPixelRatio(Math.max(0.75, ratio * 0.75));
      resize();
    }
    slow = counted = 0;
  };
  const loop = () => {
    frame = 0;
    if (!active) return;
    pace(performance.now() - last);
    draw();
    frame = requestAnimationFrame(loop);
  };

  const resize = () => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();

  const go = (index: number, instant = false) => {
    from = instant ? index : current;
    current = index;
    flightStart = instant ? -1e9 : clock * 1000;
    nudge.turn = 0;
    nudge.tilt = 0;
    nudge.zoom = 1;
    const step = STEPS[index];
    crowdTarget = step.crowd;
    crowdAt = step.crowdAt ?? crowdFront();
    atFortress = !step.crowdAt;
    fortressTarget = step.fortress;
    smokeOn = step.smoke;
    props.guns(step.guns ?? false);
    hourTarget = step.hour;
    if (instant) {
      crowdShown = crowdTarget;
      fortressShare = fortressTarget;
      hour = hourTarget;
    }
  };
  go(0, true);

  const api: ParisScene = {
    canvas,
    go,
    nudge(n) {
      nudge.turn = n.turn;
      nudge.tilt = n.tilt;
      nudge.zoom = Math.max(0.15, Math.min(3, n.zoom));
    },
    setWalk(on) {
      if (!on) {
        walk = null;
        return;
      }
      // Come down where the camera hangs, onto the nearest way, facing what the step looks at.
      const view = STEPS[current].camera;
      const turn = ((view.turn + nudge.turn) * Math.PI) / 180;
      const back = view.dist * nudge.zoom * Math.cos(((view.tilt + nudge.tilt) * Math.PI) / 180) * 0.5;
      const target = view.at;
      const start: XY = [target[0] - Math.sin(turn) * back, target[1] - Math.cos(turn) * back];
      let best: XY = start;
      let heading: XY = [0, 1];
      let bestD = Infinity;
      for (const s of routes) {
        if (s.kind === "quay") continue;
        for (let k = 0; k < lengthOf(s.pts); k += 4) {
          const { p, dir } = along(s.pts, k);
          const d = Math.hypot(p[0] - start[0], p[1] - start[1]);
          if (d < bestD && walkable(ground, p)) {
            bestD = d;
            best = p;
            heading = dir;
          }
        }
      }
      // Look down the street, whichever way leads towards the step's subject.
      const k = heading[0] * (target[0] - best[0]) + heading[1] * (target[1] - best[1]) < 0 ? -1 : 1;
      walk = { x: best[0], y: best[1], yaw: (Math.atan2(heading[0] * k, heading[1] * k) * 180) / Math.PI, pitch: 3 };
    },
    walking: () => walk !== null,
    look(dYaw, dPitch) {
      if (!walk) return;
      walk.yaw += dYaw;
      walk.pitch = Math.max(-40, Math.min(60, walk.pitch + dPitch));
    },
    move({ forward, side }) {
      if (!walk) return;
      const yaw = (walk.yaw * Math.PI) / 180;
      const speed = 1.8;
      const dx = (Math.sin(yaw) * forward + Math.cos(yaw) * side) * speed;
      const dy = (Math.cos(yaw) * forward - Math.sin(yaw) * side) * speed;
      if (walkable(ground, [walk.x + dx, walk.y + dy])) {
        walk.x += dx;
        walk.y += dy;
      } else if (walkable(ground, [walk.x + dx, walk.y])) walk.x += dx;
      else if (walkable(ground, [walk.x, walk.y + dy])) walk.y += dy;
    },
    project(at, height = 0) {
      const p = v3(at, height).project(camera);
      if (p.z > 1 || p.z < -1) return null;
      return { left: ((p.x + 1) / 2) * host.clientWidth, top: ((1 - p.y) / 2) * host.clientHeight };
    },
    onFrame(fn) {
      frameHooks.push(fn);
    },
    setActive(on) {
      active = on;
      if (on && !frame) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    },
    resize,
    dispose() {
      active = false;
      cancelAnimationFrame(frame);
      renderer.dispose();
      canvas.remove();
    },
    renderAt(seconds) {
      frozen = true;
      active = false;
      cancelAnimationFrame(frame);
      frame = 0;
      clock = seconds;
      crowdShown = crowdTarget;
      fortressShare = fortressTarget;
      hour = hourTarget;
      last = performance.now();
      draw();
    },
    stand(at, yaw, pitch = 3) {
      walk = { x: at[0], y: at[1], yaw, pitch };
    },
    spot: () => (walk ? { at: [walk.x, walk.y], yaw: walk.yaw, free: walkable(ground, [walk.x, walk.y]) } : null),
    parts() {
      const out: [string, number, number][] = [];
      scene.traverse((m) => {
        if (!(m instanceof THREE.Mesh) || !m.visible) return;
        const g = m.geometry as THREE.BufferGeometry;
        const t = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
        const n = m instanceof THREE.InstancedMesh ? m.count : 1;
        out.push([g.type, t, n]);
      });
      return out.sort((a, b) => b[1] * b[2] - a[1] * a[2]).slice(0, 14);
    },
    stats: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, textures: renderer.info.memory.textures }),
  };
  frame = requestAnimationFrame(loop);
  return api;
}
