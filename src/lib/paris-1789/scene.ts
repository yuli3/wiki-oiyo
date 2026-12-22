/**
 * 3D view for the Paris 1789 walk: Verniquet's streets with generated houses, the Bastille, the Seine,
 * gardens, boats and people, lit for the hour of each step. Loaded on demand by Paris1789.astro.
 *
 * Frame: three.js x = east, z = south (so plan y maps to -z), y = up, all in metres.
 * Two ways of looking: the step camera (orbit around a point, eased between steps, nudged by dragging)
 * and the street-level walk (eye at 1.65 m, kept on walkable ground).
 */
import * as THREE from "three";
import { PLAN, STEPS } from "./index.ts";
import {
  BOUNDS,
  FORTRESS,
  HALF_WIDTH,
  WALLS,
  along,
  blendCamera,
  inFortressGround,
  insidePolygon,
  lengthOf,
  makeGround,
  makeHouses,
  makeTrees,
  rng,
  sunAt,
  walkable,
} from "./logic.ts";
import type { Camera, Street, XY } from "./types.ts";

const FLIGHT_MS = 2200;
const EYE = 1.65;
const WALKERS = 1600;
const CROWD = 2600;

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
}

const v3 = (p: XY, y = 0) => new THREE.Vector3(p[0], y, -p[1]);

function canvasOf(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** One window bay, 3 m by 3.1 m: plaster, a tall window with a stone frame and shutters. */
function facadeTexture(): THREE.Texture {
  const c = canvasOf(64, 64);
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4efe4";
  g.fillRect(0, 0, 64, 64);
  const r = rng(7);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${90 + r() * 60},${80 + r() * 50},${60 + r() * 40},${0.04 + r() * 0.05})`;
    g.fillRect(r() * 64, r() * 64, 2 + r() * 6, 1 + r() * 3);
  }
  // string course under the window
  g.fillStyle = "rgba(120,105,80,.18)";
  g.fillRect(0, 60, 64, 2);
  // shutters
  g.fillStyle = "#6f7f6a";
  g.fillRect(13, 14, 7, 38);
  g.fillRect(44, 14, 7, 38);
  // frame and glass
  g.fillStyle = "#cdbf9f";
  g.fillRect(19, 12, 26, 42);
  g.fillStyle = "#2e3a44";
  g.fillRect(21, 14, 22, 38);
  g.fillStyle = "rgba(190,210,220,.35)";
  g.fillRect(21, 32, 22, 1.5);
  g.fillRect(31.2, 14, 1.5, 38);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function stoneTexture(): THREE.Texture {
  const c = canvasOf(128, 128);
  const g = c.getContext("2d")!;
  g.fillStyle = "#b9ad96";
  g.fillRect(0, 0, 128, 128);
  const r = rng(11);
  for (let y = 0; y < 128; y += 8) {
    const shift = (y / 8) % 2 ? 0 : 10;
    for (let x = -20; x < 128; x += 20) {
      const k = 160 + r() * 40;
      g.fillStyle = `rgb(${k},${k - 10},${k - 28})`;
      g.fillRect(x + shift + 1, y + 1, 18, 6);
    }
  }
  for (let i = 0; i < 400; i++) {
    g.fillStyle = `rgba(60,50,40,${r() * 0.12})`;
    g.fillRect(r() * 128, r() * 128, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The ground: fields and gardens, with the surveyed ways painted on as beaten earth and cobbles. */
function groundTexture(): THREE.Texture {
  const W = 2048;
  const H = Math.round((W * (BOUNDS.north - BOUNDS.south)) / (BOUNDS.east - BOUNDS.west));
  const c = canvasOf(W, H);
  const g = c.getContext("2d")!;
  const sx = W / (BOUNDS.east - BOUNDS.west);
  const P = (p: XY): [number, number] => [(p[0] - BOUNDS.west) * sx, (BOUNDS.north - p[1]) * sx];
  g.fillStyle = "#8f9a68";
  g.fillRect(0, 0, W, H);
  const r = rng(3);
  // Garden and field patches.
  for (let i = 0; i < 1600; i++) {
    const x = r() * W;
    const y = r() * H;
    const tone = r();
    g.fillStyle = tone < 0.4 ? "rgba(120,134,78,.55)" : tone < 0.7 ? "rgba(150,150,96,.5)" : "rgba(104,118,70,.5)";
    g.save();
    g.translate(x, y);
    g.rotate(r() * Math.PI);
    g.fillRect(-10 - r() * 18, -6 - r() * 10, 20 + r() * 36, 12 + r() * 20);
    g.restore();
  }
  g.lineCap = "round";
  g.lineJoin = "round";
  const kinds = PLAN.streets.slice().sort((a, b) => HALF_WIDTH[b.kind] - HALF_WIDTH[a.kind]);
  for (const pass of [0, 1]) {
    for (const s of kinds) {
      const hw = HALF_WIDTH[s.kind];
      g.strokeStyle = pass === 0 ? "#a89878" : s.kind === "boulevard" ? "#b6a983" : s.kind === "main" || s.kind === "square" ? "#9d9282" : "#b8a988";
      g.lineWidth = Math.max(1.5, (hw * 2 + (pass === 0 ? 2.5 : 0)) * sx);
      g.beginPath();
      s.pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
      g.stroke();
    }
  }
  // The open ground round the fortress: the place and the outer court.
  g.fillStyle = "#a3967b";
  g.beginPath();
  g.arc(...P([-95, 20]), 55 * sx, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function shapeOf(poly: XY[]): THREE.Shape {
  const shape = new THREE.Shape();
  poly.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
  return shape;
}

/** A flat polygon lying on the ground at height y (Shape is drawn in x/y, then laid down). */
function flatMesh(poly: XY[], y: number, material: THREE.Material): THREE.Mesh {
  const geo = new THREE.ShapeGeometry(shapeOf(poly));
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

/** Unit gable roof: eaves along x at z = ±0.5, ridge at y = 1 over z = 0. */
function gableGeometry(): THREE.BufferGeometry {
  const p = [
    // two slopes
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0, -0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0,
    0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 0, -0.5, -0.5, 1, 0, 0.5, 1, 0,
    // gable ends
    0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0, -0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geo.computeVertexNormals();
  return geo;
}

export function createParisScene(host: HTMLElement): ParisScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const sky = new THREE.Color("#a9c4d8");
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 600, 3600);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.3, 9000);

  const hemi = new THREE.HemisphereLight("#dfe9f2", "#6d6a4f", 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff3dc", 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);

  // Ground.
  const ground = makeGround(PLAN);
  const houses = makeHouses(PLAN, ground);
  const trees = makeTrees(ground);
  const groundTex = groundTexture();
  const groundGeo = new THREE.PlaneGeometry(BOUNDS.east - BOUNDS.west, BOUNDS.north - BOUNDS.south);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMesh = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
  groundMesh.position.set((BOUNDS.east + BOUNDS.west) / 2, 0, -(BOUNDS.north + BOUNDS.south) / 2);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);
  // A wide plain beyond the plan so the horizon is not a cliff.
  const plain = new THREE.Mesh(new THREE.CircleGeometry(8000, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#7f8a5e", roughness: 1 }));
  plain.position.set(450, -0.6, 600);
  scene.add(plain);

  const waterMat = new THREE.MeshStandardMaterial({ color: "#4d6c76", roughness: 0.25, metalness: 0.15 });
  scene.add(flatMesh(PLAN.water, 0.15, waterMat));
  scene.add(flatMesh(PLAN.ditch, 0.12, new THREE.MeshStandardMaterial({ color: "#4a5c55", roughness: 0.6 })));
  scene.add(flatMesh(PLAN.island, 0.3, new THREE.MeshStandardMaterial({ color: "#8e7b5a", roughness: 1 })));

  // Houses: walls with a repeating window bay, scaled per instance so windows keep their size.
  const facade = facadeTexture();
  const wallGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const sizes = new Float32Array(houses.length * 3);
  const wallMat = new THREE.MeshStandardMaterial({ map: facade, roughness: 0.92 });
  wallMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aSize;")
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        vec2 faceSize = abs(normal.x) > 0.5 ? vec2(aSize.z, aSize.y) : (abs(normal.z) > 0.5 ? vec2(aSize.x, aSize.y) : vec2(0.0));
        vMapUv = uv * faceSize / vec2(3.0, 3.1) + vec2(0.0, -1.0 / 3.1);`,
      );
  };
  const walls = new THREE.InstancedMesh(wallGeo, wallMat, houses.length);
  const roofs = new THREE.InstancedMesh(gableGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), houses.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const wallColors = WALLS.map((c) => new THREE.Color(c));
  const slate = new THREE.Color("#596170");
  const tile = new THREE.Color("#a35a3e");
  const r = rng(42);
  houses.forEach((h, i) => {
    const yaw = Math.atan2(Math.cos(h.angle), -Math.sin(h.angle));
    q.setFromAxisAngle(up, yaw);
    m.compose(new THREE.Vector3(h.x, 0, -h.y), q, new THREE.Vector3(h.w, h.h, h.d));
    walls.setMatrixAt(i, m);
    sizes.set([h.w, h.h, h.d], i * 3);
    color.copy(wallColors[h.wall]).offsetHSL(0, 0, (r() - 0.5) * 0.06);
    walls.setColorAt(i, color);
    const brick = h.wall === WALLS.length - 1;
    const pitch = brick ? 0.85 : h.roof === 0 ? 0.5 : 0.38;
    m.compose(new THREE.Vector3(h.x, h.h, -h.y), q, new THREE.Vector3(h.w + 0.3, h.d * pitch, h.d + 0.7));
    roofs.setMatrixAt(i, m);
    color.copy(h.roof === 0 ? slate : tile).offsetHSL(0, (r() - 0.5) * 0.05, (r() - 0.5) * 0.08);
    roofs.setColorAt(i, color);
  });
  wallGeo.setAttribute("aSize", new THREE.InstancedBufferAttribute(sizes, 3));
  walls.castShadow = walls.receiveShadow = true;
  roofs.castShadow = roofs.receiveShadow = true;
  scene.add(walls, roofs);

  // Trees: gardens, orchards and the boulevard's rows.
  const treeGeo = new THREE.IcosahedronGeometry(1, 1);
  const crowns = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), trees.length);
  trees.forEach((t, i) => {
    m.compose(new THREE.Vector3(t.x, t.r * 1.5, -t.y), q.identity(), new THREE.Vector3(t.r, t.r * 1.15, t.r));
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, color.setHSL(0.22 + r() * 0.08, 0.32 + r() * 0.15, 0.24 + r() * 0.1));
  });
  crowns.castShadow = true;
  scene.add(crowns);

  // The fortress.
  const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), roughness: 0.95 });
  const fortress = new THREE.Group();
  const a = (FORTRESS.turnDeg * Math.PI) / 180;
  fortress.position.copy(v3(FORTRESS.at));
  fortress.rotation.y = -a; // local z (south) turns with the long axis; long axis = local -z
  const L = FORTRESS.long;
  const Wd = FORTRESS.wide;
  const H = FORTRESS.height;
  const towers: THREE.Mesh[] = [];
  // Stone courses keep their size: uv scaled to metres / 4 at full height, then the mesh is scaled in y.
  const metricUv = (geo: THREE.BufferGeometry, across: number, tall: number) => {
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (across / 4), uv.getY(i) * (tall / 4));
    return geo;
  };
  const towerU = [-L / 2, -L / 6, L / 6, L / 2];
  for (const u of towerU) {
    for (const v of [-Wd / 2, Wd / 2]) {
      const tower = new THREE.Mesh(metricUv(new THREE.CylinderGeometry(6, 6.6, 1, 20, 1).translate(0, 0.5, 0), 40, H + 2), stone);
      tower.position.set(v, -2, -u);
      tower.castShadow = tower.receiveShadow = true;
      fortress.add(tower);
      towers.push(tower);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(6.7, 6.7, 1.6, 20, 1), stone);
      cap.position.set(v, 0, -u);
      cap.castShadow = true;
      cap.userData.cap = true;
      fortress.add(cap);
      towers.push(cap);
    }
  }
  const curtain = (x: number, z: number, sx: number, sz: number) => {
    const wall = new THREE.Mesh(metricUv(new THREE.BoxGeometry(sx, 1, sz).translate(0, 0.5, 0), Math.max(sx, sz), H), stone);
    wall.position.set(x, -2, z);
    wall.castShadow = wall.receiveShadow = true;
    wall.userData.wall = true;
    fortress.add(wall);
    towers.push(wall);
  };
  curtain(-Wd / 2, 0, 3.2, L);
  curtain(Wd / 2, 0, 3.2, L);
  curtain(0, -L / 2, Wd, 3.2);
  curtain(0, L / 2, Wd, 3.2);
  // Inner courtyard dividing wing and the ditch with its water.
  curtain(0, L / 6, Wd, 8);
  const ditchMat = waterMat;
  const ditch = new THREE.Mesh(new THREE.PlaneGeometry(Wd + 2 * FORTRESS.ditch, L + 2 * FORTRESS.ditch).rotateX(-Math.PI / 2), ditchMat);
  ditch.position.y = 0.2;
  ditch.receiveShadow = true;
  fortress.add(ditch);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(FORTRESS.ditch + 4, 1, 4.5), new THREE.MeshStandardMaterial({ color: "#7a5f43", roughness: 0.9 }));
  bridge.position.set(-Wd / 2 - FORTRESS.ditch / 2, 0.5, L / 6 - 6);
  bridge.castShadow = true;
  fortress.add(bridge);
  scene.add(fortress);
  const setFortress = (share: number) => {
    for (const piece of towers) {
      const full = piece.userData.wall ? H - 2 : H;
      const h = Math.max(1.5, full * share);
      if (piece.userData.cap) {
        piece.position.y = h + 0.2;
        piece.visible = share > 0.95;
      } else {
        piece.scale.y = h + 2;
      }
    }
  };

  // Landmarks around: the abbey church, the Arsenal, the market hall.
  const box = (at: XY, w: number, d: number, h: number, turnDeg: number, mat: THREE.Material, roof = true) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), mat);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    if (roof) {
      const rf = new THREE.Mesh(gableGeometry(), new THREE.MeshStandardMaterial({ color: "#596170", roughness: 0.85, side: THREE.DoubleSide }));
      rf.scale.set(w + 0.6, d * 0.5, d + 0.8);
      rf.position.y = h;
      rf.castShadow = true;
      g.add(rf);
    }
    g.position.copy(v3(at));
    g.rotation.y = (-turnDeg * Math.PI) / 180;
    scene.add(g);
    return g;
  };
  const limestone = new THREE.MeshStandardMaterial({ color: "#e3d8bf", roughness: 0.9 });
  box([1000, -440], 62, 16, 20, 80, limestone);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(4, 22, 8).translate(0, 11, 0), new THREE.MeshStandardMaterial({ color: "#596170" }));
  spire.position.copy(v3([975, -436], 26));
  scene.add(spire);
  box([1010, -470], 46, 12, 11, -10, limestone);
  box([-330, -180], 120, 16, 14, 28, limestone);
  box([-370, -240], 90, 14, 12, 28, limestone);
  box([646, -470], 60, 18, 7, 30, new THREE.MeshStandardMaterial({ color: "#9a7a55", roughness: 1 }));
  // Réveillon's house, the Folie Titon, and his workshops behind it on the rue de Montreuil.
  box([1335, -262], 34, 16, 13, 0, limestone);
  box([1330, -232], 54, 12, 8, 0, new THREE.MeshStandardMaterial({ color: "#cdb994", roughness: 1 }));

  // Boats on the Seine and timber stacks on the île Louviers.
  const boatGeo = new THREE.BoxGeometry(5, 1.2, 22).translate(0, 0.6, 0);
  const boats = new THREE.InstancedMesh(boatGeo, new THREE.MeshStandardMaterial({ color: "#5b4532", roughness: 0.9 }), 40);
  const br = rng(99);
  let nb = 0;
  for (let tries = 0; tries < 4000 && nb < 40; tries++) {
    const p: XY = [-760 + br() * 1300, -1650 + br() * 1700];
    if (!insidePolygon(p, PLAN.water)) continue;
    if (!insidePolygon([p[0] + 12, p[1] + 12], PLAN.water) || !insidePolygon([p[0] - 12, p[1] - 12], PLAN.water)) continue;
    q.setFromAxisAngle(up, 0.66 + (br() - 0.5) * 0.3);
    m.compose(v3(p, 0.1), q, new THREE.Vector3(1, 1, 0.7 + br() * 0.6));
    boats.setMatrixAt(nb++, m);
  }
  boats.count = nb;
  boats.castShadow = true;
  scene.add(boats);
  const stacks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: "#a1855e", roughness: 1 }), 90);
  let ns = 0;
  for (let tries = 0; tries < 3000 && ns < 90; tries++) {
    const p: XY = [-700 + br() * 600, -800 + br() * 700];
    if (!insidePolygon(p, PLAN.island)) continue;
    q.setFromAxisAngle(up, 0.6);
    m.compose(v3(p, 0.3), q, new THREE.Vector3(6 + br() * 6, 2 + br() * 3, 3 + br() * 4));
    stacks.setMatrixAt(ns++, m);
  }
  stacks.count = ns;
  stacks.castShadow = true;
  scene.add(stacks);

  // People. Walkers keep to the streets; the crowd gathers where the step says.
  const clothes = ["#3b4a6b", "#6b4b33", "#e8e2d2", "#2f2f2f", "#7d2b24", "#56603d", "#8a7f6a", "#c9b48a", "#41556b"].map((c) => new THREE.Color(c));
  // Body (coat or dress, coloured per person) and a head sharing the same matrices.
  const personGeo = new THREE.CapsuleGeometry(0.24, 0.95, 2, 8).translate(0, 0.72, 0);
  const people = new THREE.InstancedMesh(personGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), WALKERS + CROWD);
  people.castShadow = true;
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8).translate(0, 1.56, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), WALKERS + CROWD);
  heads.instanceMatrix = people.instanceMatrix;
  scene.add(people, heads);
  const pr = rng(1714);
  const routes: Street[] = PLAN.streets.filter((s) => s.kind !== "gate" && s.kind !== "bridge" && lengthOf(s.pts) > 20);
  const weights = routes.map((s) => lengthOf(s.pts) * (s.kind === "main" ? 3 : s.kind === "alley" ? 0.5 : 1) * (s.pts[0][0] < 300 ? 1.6 : 1));
  const totalW = weights.reduce((x, y) => x + y, 0);
  const pick = () => {
    let k = pr() * totalW;
    for (let i = 0; i < routes.length; i++) if ((k -= weights[i]) <= 0) return i;
    return routes.length - 1;
  };
  const walkers = Array.from({ length: WALKERS }, () => {
    const route = pick();
    const len = lengthOf(routes[route].pts);
    return { route, len, s: pr() * len, speed: (0.8 + pr() * 0.8) * (pr() < 0.5 ? 1 : -1), lane: (pr() - 0.5) * 1.5 * HALF_WIDTH[routes[route].kind] };
  });
  const crowd = Array.from({ length: CROWD }, () => ({ a: pr() * Math.PI * 2, r: Math.sqrt(pr()), phase: pr() * 10, jitter: pr() }));
  const skin = ["#e3b796", "#c99472", "#f0cdb0", "#b07a55"].map((c) => new THREE.Color(c));
  const cap = new THREE.Color("#a3302a");
  for (let i = 0; i < WALKERS + CROWD; i++) {
    people.setColorAt(i, clothes[Math.floor(pr() * clothes.length)]);
    // Some red caps in the crowd from July on; the rest bare-headed or in hats, shown as skin or dark.
    heads.setColorAt(i, i >= WALKERS && pr() < 0.12 ? cap : pr() < 0.3 ? clothes[3] : skin[Math.floor(pr() * skin.length)]);
  }

  // Gun smoke.
  const smokeTex = (() => {
    const c = canvasOf(64, 64);
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, "rgba(235,232,226,.85)");
    grad.addColorStop(1, "rgba(235,232,226,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const puffs: THREE.Sprite[] = [];
  const smokeMat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0.7 });
  for (let i = 0; i < 46; i++) {
    const s = new THREE.Sprite(smokeMat);
    s.userData = { seed: pr(), u: (pr() - 0.5) * L, v: pr() < 0.6 ? -Wd / 2 - 4 - pr() * 30 : (pr() - 0.5) * Wd };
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
  let crowdAt: XY = [-62 - 58, 4];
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

  const crowdFront = (): XY => {
    // In front of the west gate, across the ditch.
    const ang = (FORTRESS.turnDeg * Math.PI) / 180;
    const vx = Math.cos(ang);
    const vy = -Math.sin(ang);
    const off = FORTRESS.wide / 2 + FORTRESS.ditch + 30;
    return [FORTRESS.at[0] - vx * off, FORTRESS.at[1] - vy * off];
  };

  const setLight = (h: number) => {
    const [e, n, u] = sunAt(h);
    const day = Math.max(0, u);
    const warm = 1 - Math.min(1, day * 2.2);
    sun.color.setRGB(1, 0.96 - warm * 0.25, 0.88 - warm * 0.45);
    sun.intensity = 0.4 + 2.4 * Math.min(1, day * 2.5);
    hemi.intensity = 0.45 + 0.6 * Math.min(1, day * 2);
    sky.setRGB(0.66 - warm * 0.1, 0.76 - warm * 0.12, 0.84 - warm * 0.2);
    (scene.fog as THREE.Fog).color.copy(sky);
    const tgt = walk ? new THREE.Vector3(walk.x, 0, -walk.y) : v3(cam.at);
    sun.target.position.copy(tgt);
    sun.position.copy(tgt).add(new THREE.Vector3(e, Math.max(0.12, u), -n).normalize().multiplyScalar(900));
    const span = walk ? 160 : Math.min(900, Math.max(220, cam.dist * 0.75));
    const sc = sun.shadow.camera;
    sc.left = -span;
    sc.right = span;
    sc.top = span;
    sc.bottom = -span;
    sc.near = 10;
    sc.far = 2200;
    sc.updateProjectionMatrix();
  };

  let cam: Camera = { ...STEPS[0].camera };
  const placeCamera = () => {
    if (walk) {
      const yaw = (walk.yaw * Math.PI) / 180;
      const pitch = (walk.pitch * Math.PI) / 180;
      camera.position.set(walk.x, EYE, -walk.y);
      camera.lookAt(walk.x + Math.sin(yaw) * Math.cos(pitch), EYE + Math.sin(pitch), -walk.y - Math.cos(yaw) * Math.cos(pitch));
      camera.near = 0.2;
      camera.far = 4000;
      camera.updateProjectionMatrix();
      return;
    }
    const step = blendCamera(STEPS[from].camera, STEPS[current].camera, (clock * 1000 - flightStart) / (calm ? 1 : FLIGHT_MS));
    cam = {
      at: step.at,
      dist: step.dist * nudge.zoom,
      tilt: Math.max(6, Math.min(85, step.tilt + nudge.tilt)),
      turn: step.turn + nudge.turn,
    };
    const tilt = (cam.tilt * Math.PI) / 180;
    const turn = (cam.turn * Math.PI) / 180;
    const target = v3(cam.at);
    camera.position.set(target.x - Math.sin(turn) * Math.cos(tilt) * cam.dist, Math.sin(tilt) * cam.dist, target.z + Math.cos(turn) * Math.cos(tilt) * cam.dist);
    camera.near = Math.max(0.5, cam.dist / 400);
    camera.far = 9000;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  };

  const tmp = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const zero = new THREE.Vector3(0, 0, 0);
  const crossX = Math.cos((FORTRESS.turnDeg * Math.PI) / 180);
  const crossY = -Math.sin((FORTRESS.turnDeg * Math.PI) / 180);
  const updatePeople = (dt: number) => {
    let i = 0;
    for (const w of walkers) {
      if (!calm && !frozen) {
        w.s += w.speed * dt;
        if (w.s < 0 || w.s > w.len) {
          w.speed = -w.speed;
          w.s = Math.max(0, Math.min(w.len, w.s));
        }
      }
      const { p, dir } = along(routes[w.route].pts, w.s);
      const x = p[0] + dir[1] * w.lane;
      const y = p[1] - dir[0] * w.lane;
      q.setFromAxisAngle(up, Math.atan2(dir[0], dir[1]) * (w.speed > 0 ? 1 : -1));
      const bob = calm ? 0 : Math.abs(Math.sin(clock * 6 + w.s)) * 0.05;
      m.compose(tmp.set(x, bob, -y), q, walk && Math.hypot(x - walk.x, y - walk.y) < 2.5 ? zero : one);
      people.setMatrixAt(i++, m);
    }
    const shown = Math.round(crowdShown * CROWD);
    const centre = crowdAt;
    const radius = 22 + 50 * crowdShown;
    for (let k = 0; k < shown; k++) {
      const c = crowd[k];
      const rr = c.r * radius;
      const sway = calm ? 0 : Math.sin(clock * (0.6 + c.jitter) + c.phase) * 0.8;
      let x = centre[0] + Math.cos(c.a) * rr + sway;
      let y = centre[1] + Math.sin(c.a) * rr * 0.75;
      // Keep the crowd out of the ditch: step back along the fortress's cross axis until clear.
      for (let n = 0; n < 30 && inFortressGround([x, y], 1); n++) {
        x -= crossX * 3;
        y -= crossY * 3;
      }
      const standing = walkable(ground, [x, y]) && !(walk && Math.hypot(x - walk.x, y - walk.y) < 2.5);
      m.compose(tmp.set(x, 0, -y), q.setFromAxisAngle(up, c.a + Math.PI), standing ? one : zero);
      people.setMatrixAt(i++, m);
    }
    people.count = i;
    heads.count = i;
    people.instanceMatrix.needsUpdate = true;
  };

  const updateSmoke = () => {
    for (const s of puffs) {
      if (!smokeOn) {
        s.visible = false;
        continue;
      }
      const d = s.userData as { seed: number; u: number; v: number };
      const life = ((clock * 0.12 + d.seed) % 1 + 1) % 1;
      const ang = (FORTRESS.turnDeg * Math.PI) / 180;
      const ux = Math.sin(ang);
      const uy = Math.cos(ang);
      const vx = Math.cos(ang);
      const vy = -Math.sin(ang);
      const x = FORTRESS.at[0] + ux * d.u + vx * d.v + life * 40;
      const y = FORTRESS.at[1] + uy * d.u + vy * d.v + life * 12;
      s.position.set(x, 6 + life * 34 + d.seed * 10, -y);
      const size = 8 + life * 30;
      s.scale.set(size, size, 1);
      s.material.opacity = 0.65 * (1 - life);
      s.visible = true;
    }
  };

  const draw = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!frozen) clock += dt;
    const k = calm ? 1 : Math.min(1, dt * 1.5);
    crowdShown += (crowdTarget - crowdShown) * k;
    fortressShare += (fortressTarget - fortressShare) * k;
    hour += (hourTarget - hour) * k;
    setFortress(fortressShare);
    placeCamera();
    setLight(hour);
    updatePeople(dt);
    updateSmoke();
    renderer.render(scene, camera);
    for (const fn of frameHooks) fn();
  };
  const loop = () => {
    frame = 0;
    if (!active) return;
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
    fortressTarget = step.fortress;
    smokeOn = step.smoke;
    hourTarget = step.hour;
    if (instant) {
      crowdShown = crowdTarget;
      fortressShare = fortressTarget;
      hour = hourTarget;
    }
  };
  go(0, true);
  crowdAt = crowdFront();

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
      let bestD = Infinity;
      for (const s of routes) {
        if (s.kind === "quay") continue;
        for (let k = 0; k < lengthOf(s.pts); k += 4) {
          const p = along(s.pts, k).p;
          const d = Math.hypot(p[0] - start[0], p[1] - start[1]);
          if (d < bestD && !inFortressGround(p, 4)) {
            bestD = d;
            best = p;
          }
        }
      }
      const toward = Math.atan2(target[0] - best[0], target[1] - best[1]);
      walk = { x: best[0], y: best[1], yaw: (toward * 180) / Math.PI, pitch: 4 };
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
  };
  frame = requestAnimationFrame(loop);
  return api;
}
