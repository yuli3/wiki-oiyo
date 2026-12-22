/**
 * Street life of the Paris 1789 walk: oil lanterns slung over the street on ropes, shop signs, market stalls
 * under canvas, handcarts, barrels and crates, guard stones, stacked timber, and the guns of 14 July.
 */
import * as THREE from "three";
import { Cell, HALF_WIDTH, SQUARE_MID, along, fromFortress, insidePolygon, lengthOf, rng, squareRailings, type Ground } from "./logic.ts";
import { reach, type Reach } from "./reach.ts";
import type { Surfaces } from "./surfaces.ts";
import type { House, Plan, XY } from "./types.ts";

type Part = { g: THREE.BufferGeometry; c: THREE.ColorRepresentation; grain?: number };

/** Merge parts into one geometry with vertex colours; `aGrain` mixes in the plank photograph. */
function merge(parts: Part[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const grain: number[] = [];
  const colour = new THREE.Color();
  for (const { g, c, grain: w = 1 } of parts) {
    const n = g.index ? g.toNonIndexed() : g;
    colour.set(c);
    const p = n.getAttribute("position");
    const m = n.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(m.getX(i), m.getY(i), m.getZ(i));
      const [ax, ay, az] = [Math.abs(m.getX(i)), Math.abs(m.getY(i)), Math.abs(m.getZ(i))];
      uv.push(...(ay > ax && ay > az ? [p.getX(i), p.getZ(i)] : ax > az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)]));
      col.push(colour.r, colour.g, colour.b);
      grain.push(w);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  out.setAttribute("aGrain", new THREE.Float32BufferAttribute(grain, 1));
  return out;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const rod = (r: number, len: number, seg = 8) => new THREE.CylinderGeometry(r, r, len, seg);
const OAK = "#8a6a48";
const IRON = "#26231f";

function wheel(radius: number, x: number, y: number, z: number): Part[] {
  const parts: Part[] = [
    { g: new THREE.TorusGeometry(radius, 0.045, 5, 22).rotateY(Math.PI / 2).translate(x, y, z), c: "#5c452e" },
    { g: rod(0.09, 0.26).rotateZ(Math.PI / 2).translate(x, y, z), c: "#4a3725" },
  ];
  for (let i = 0; i < 5; i++) parts.push({ g: box(0.035, radius * 2, 0.05).rotateX((i * Math.PI) / 5).translate(x, y, z), c: "#6b5238" });
  return parts;
}

const barrel = () => {
  const pts = [0.26, 0.31, 0.335, 0.31, 0.26].map((r, i) => new THREE.Vector2(r, i * 0.22));
  const parts: Part[] = [{ g: new THREE.LatheGeometry(pts, 14), c: "#9a7650" }, { g: new THREE.CircleGeometry(0.26, 14).rotateX(-Math.PI / 2).translate(0, 0.84, 0), c: "#7d5d3c" }];
  for (const [y, r] of [[0.1, 0.29], [0.3, 0.325], [0.58, 0.325], [0.78, 0.29]]) parts.push({ g: new THREE.CylinderGeometry(r, r, 0.045, 14, 1, true), c: IRON, grain: 0 }), parts[parts.length - 1].g.translate(0, y, 0);
  return merge(parts);
};

const crate = () => {
  const parts: Part[] = [{ g: box(0.7, 0.46, 0.5, 0, 0.23), c: "#a5865f" }];
  for (const x of [-0.33, 0.33]) for (const z of [-0.26, 0.26]) parts.push({ g: box(0.07, 0.5, 0.05, x, 0.25, z), c: "#8c6f4b" });
  const r = rng(4);
  for (let i = 0; i < 16; i++) parts.push({ g: new THREE.IcosahedronGeometry(0.075, 1).translate((r() - 0.5) * 0.54, 0.48 + r() * 0.05, (r() - 0.5) * 0.36), c: i % 3 ? "#8fa04a" : "#b9843c", grain: 0 });
  return merge(parts);
};

const cart = () => {
  const parts: Part[] = [...wheel(0.62, -0.72, 0.62, 0), ...wheel(0.62, 0.72, 0.62, 0), { g: box(1.15, 0.07, 2.1, 0, 0.82), c: OAK }, { g: rod(0.04, 1.5).rotateZ(Math.PI / 2).translate(0, 0.62, 0), c: IRON, grain: 0 }];
  for (const x of [-0.5, 0.5]) parts.push({ g: box(0.08, 0.08, 4, x, 0.82, 0.9), c: "#7a5c3d" }, { g: box(0.06, 0.4, 2.1, x * 1.12, 1.04), c: OAK });
  parts.push({ g: box(1.1, 0.4, 0.05, 0, 1.04, -1.02), c: OAK }, { g: box(0.06, 0.8, 0.06, 0.5, 0.42, 2.2), c: "#7a5c3d" }, { g: box(0.06, 0.8, 0.06, -0.5, 0.42, 2.2), c: "#7a5c3d" });
  const r = rng(6);
  for (let i = 0; i < 11; i++) parts.push({ g: new THREE.SphereGeometry(0.3, 8, 6).scale(1, 0.62, 0.8).rotateY(r() * 3).translate((r() - 0.5) * 0.6, 1.08 + (i > 6 ? 0.26 : 0), (r() - 0.5) * 1.5), c: ["#b9a57e", "#a99368", "#c4b48f"][i % 3], grain: 0.25 });
  return merge(parts);
};

const stall = (cloth: string) => {
  const parts: Part[] = [{ g: box(2.3, 0.07, 0.95, 0, 0.82, 0.1), c: OAK }, { g: box(2.2, 0.5, 0.04, 0, 0.55, 0.55), c: "#a58a66" }];
  for (const x of [-1.15, 1.15]) for (const [z, h] of [[-0.6, 2.35], [0.75, 1.98]]) parts.push({ g: rod(0.035, h, 6).translate(x, h / 2, z), c: "#7b6143" });
  // Canvas sagging between its poles.
  const c = new THREE.PlaneGeometry(2.7, 1.75, 10, 6);
  const p = c.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, y] = [p.getX(i), p.getY(i)];
    const t = y / 1.75 + 0.5;
    const sag = 0.1 * (1 - (x / 1.35) ** 2) * Math.sin(Math.PI * t);
    p.setXYZ(i, x, 2.0 + t * 0.4 - sag + Math.sin(x * 6) * 0.012, 0.95 - t * 1.75);
  }
  c.computeVertexNormals();
  parts.push({ g: c, c: cloth, grain: 0.15 });
  const val = new THREE.PlaneGeometry(2.7, 0.26, 26, 1);
  const vp = val.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < vp.count; i++) vp.setXYZ(i, vp.getX(i), 1.87 + vp.getY(i) + (vp.getY(i) < 0 ? 0.045 * Math.sin(vp.getX(i) * 14) : 0), 0.95 + 0.02 * Math.sin(vp.getX(i) * 9));
  val.computeVertexNormals();
  parts.push({ g: val, c: cloth, grain: 0.15 });
  const r = rng(12);
  const goods = ["#8a9c46", "#c2702d", "#b5483a", "#d8c08a", "#6d7f3a", "#a9743c"];
  for (let bin = 0; bin < 4; bin++) {
    const x = -0.82 + bin * 0.55;
    parts.push({ g: new THREE.CylinderGeometry(0.25, 0.2, 0.16, 12).translate(x, 0.93, 0.15), c: "#8d6c43" });
    for (let i = 0; i < 14; i++) parts.push({ g: new THREE.IcosahedronGeometry(0.062, 1).translate(x + (r() - 0.5) * 0.32, 1.0 + r() * 0.09, 0.15 + (r() - 0.5) * 0.32), c: goods[(bin * 2 + (i % 2)) % goods.length], grain: 0 });
  }
  return merge(parts);
};

const lantern = () => {
  const parts: Part[] = [
    { g: new THREE.CylinderGeometry(0.2, 0.13, 0.36, 6, 1).translate(0, -0.5, 0), c: "#cfc59a", grain: 0 },
    { g: new THREE.ConeGeometry(0.27, 0.2, 6).translate(0, -0.22, 0), c: IRON, grain: 0 },
    { g: new THREE.CylinderGeometry(0.15, 0.11, 0.06, 6).translate(0, -0.71, 0), c: IRON, grain: 0 },
    { g: rod(0.012, 0.26, 4).translate(0, 0, 0), c: IRON, grain: 0 },
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    parts.push({ g: box(0.02, 0.37, 0.02, Math.sin(a) * 0.17, -0.5, Math.cos(a) * 0.17), c: IRON, grain: 0 });
  }
  return merge(parts);
};

/** Hanging sign on an iron bracket, z = out from the wall. Shapes stand for the trade: no lettering. */
const sign = (kind: number) => {
  const parts: Part[] = [{ g: box(0.03, 0.04, 1.05, 0, 0.42, 0.52), c: IRON, grain: 0 }, { g: box(0.025, 0.03, 0.9, 0, 0.14, 0.4).rotateX(0.0), c: IRON, grain: 0 }];
  for (const z of [0.4, 0.95]) parts.push({ g: rod(0.008, 0.16, 4).translate(0, 0.33, z), c: IRON, grain: 0 });
  if (kind === 0) parts.push({ g: box(0.05, 0.6, 0.7, 0, -0.05, 0.68), c: "#5b2620" }, { g: box(0.062, 0.48, 0.58, 0, -0.05, 0.68), c: "#7d352b" }, { g: new THREE.TorusGeometry(0.14, 0.03, 6, 18).rotateY(Math.PI / 2).translate(0, -0.05, 0.68), c: "#c7a04d", grain: 0 });
  if (kind === 1) parts.push({ g: box(0.05, 0.5, 0.75, 0, 0, 0.68), c: "#27384a" }, { g: new THREE.CylinderGeometry(0.17, 0.17, 0.07, 20).rotateZ(Math.PI / 2).translate(0, 0, 0.68), c: "#c7a04d", grain: 0 });
  if (kind === 2) parts.push({ g: new THREE.CylinderGeometry(0.3, 0.3, 0.05, 24).rotateZ(Math.PI / 2).translate(0, -0.04, 0.68), c: "#2f4a35" }, { g: box(0.065, 0.1, 0.4, 0, -0.04, 0.68), c: "#c7a04d", grain: 0 }, { g: box(0.065, 0.4, 0.09, 0, -0.04, 0.68), c: "#c7a04d", grain: 0 });
  return merge(parts);
};

const guardStone = () => merge([{ g: new THREE.CylinderGeometry(0.13, 0.24, 0.75, 9).translate(0, 0.37, 0), c: "#a89d89", grain: 0.2 }, { g: new THREE.SphereGeometry(0.13, 9, 5).translate(0, 0.74, 0), c: "#a89d89", grain: 0.2 }]);

const cannon = () => {
  const pts = [[0.001, -0.95], [0.07, -0.93], [0.09, -0.86], [0.17, -0.82], [0.17, -0.55], [0.15, -0.5], [0.14, 0.1], [0.12, 0.15], [0.105, 0.95], [0.14, 1.02], [0.14, 1.1], [0.06, 1.1], [0.055, 0.7]].map(([r, y]) => new THREE.Vector2(r, y));
  const parts: Part[] = [...wheel(0.66, -0.62, 0.66, 0), ...wheel(0.66, 0.62, 0.66, 0), { g: new THREE.LatheGeometry(pts, 18).rotateX(Math.PI / 2 - 0.06).translate(0, 0.98, 0.35), c: "#7c6a3c", grain: 0 }, { g: rod(0.05, 1.3).rotateZ(Math.PI / 2).translate(0, 0.66, 0), c: IRON, grain: 0 }];
  for (const x of [-0.2, 0.2]) parts.push({ g: box(0.1, 0.3, 2.5, x, 0.62, -0.75).rotateX(0.0), c: "#5d6f74" });
  parts.push({ g: box(0.5, 0.14, 0.3, 0, 0.5, -1.9), c: "#5d6f74" });
  return merge(parts);
};

/** One 2 m bay of the square's iron railing on its stone kerb, running along x. */
const railing = () => {
  const parts: Part[] = [{ g: box(2, 0.3, 0.34, 0, 0.15), c: "#b3a88f", grain: 0.2 }, { g: box(0.09, 2.3, 0.09, -1, 1.2), c: IRON, grain: 0 }];
  for (const y of [0.45, 1.85]) parts.push({ g: box(2, 0.045, 0.04, 0, y), c: IRON, grain: 0 });
  for (let i = 0; i < 12; i++) parts.push({ g: box(0.024, 1.85, 0.024, -0.92 + i * 0.165, 1.2), c: IRON, grain: 0 }, { g: new THREE.ConeGeometry(0.035, 0.13, 4).translate(-0.92 + i * 0.165, 2.18, 0), c: "#a98a45", grain: 0 });
  return merge(parts);
};

/** The bronze king on horseback that stood here until 1792, on a marble pedestal. Only its mass and pose. */
const horseman = () => {
  const bronze = "#4c5a48";
  const parts: Part[] = [];
  for (const [w, h, d, y] of [[3.6, 0.35, 5.6, 0.17], [3, 0.3, 5, 0.5], [2.3, 2.7, 4.2, 2], [2.8, 0.22, 4.7, 3.45], [2.5, 0.2, 4.4, 3.65]]) parts.push({ g: box(w, h, d, 0, y), c: "#d9d2c2", grain: 0.12 });
  const blob = (x: number, y: number, z: number, a: number, b: number, c: number, tilt = 0) => parts.push({ g: new THREE.SphereGeometry(1, 18, 12).scale(a, b, c).rotateX(tilt).translate(x, y + 3.75, z), c: bronze, grain: 0 });
  const limb = (a: [number, number, number], b: [number, number, number], ra: number, rb: number) => {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    parts.push({ g: new THREE.CylinderGeometry(rb, ra, p.distanceTo(q), 10).applyQuaternion(turn).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 3.75, (a[2] + b[2]) / 2), c: bronze, grain: 0 });
    blob(...b, rb, rb, rb);
  };
  blob(0, 1.75, 0, 0.5, 0.56, 1.15);
  blob(0, 1.85, -0.85, 0.5, 0.55, 0.55);
  blob(0, 1.85, 0.8, 0.46, 0.58, 0.5);
  limb([0, 1.95, 1], [0, 2.95, 1.6], 0.42, 0.22);
  blob(0, 2.95, 1.85, 0.17, 0.2, 0.46, 0.75);
  for (const [x, z, k] of [[0.27, 0.95, 1], [-0.27, 0.95, 0], [0.27, -1.05, 0], [-0.27, -1.05, 1]]) {
    limb([x, 1.5, z], [x, 0.85, z + (k ? 0.35 : -0.05)], 0.2, 0.11);
    limb([x, 0.85, z + (k ? 0.35 : -0.05)], [x, k ? 0.32 : 0.05, z + (k ? 0.15 : 0)], 0.11, 0.08);
  }
  limb([0, 2.1, -1.3], [0, 0.95, -1.75], 0.13, 0.2);
  blob(0, 2.75, 0, 0.36, 0.62, 0.28);
  limb([0, 3.3, 0.02], [0, 3.5, 0.03], 0.1, 0.1);
  blob(0, 3.68, 0.05, 0.17, 0.22, 0.19);
  for (const x of [-1, 1]) limb([x * 0.3, 2.3, 0.1], [x * 0.55, 1.65, 0.45], 0.2, 0.13), limb([x * 0.55, 1.65, 0.45], [x * 0.52, 1.0, 0.3], 0.13, 0.09);
  limb([-0.36, 3.1, 0], [-0.62, 2.7, 0.5], 0.14, 0.1);
  limb([0.36, 3.1, 0], [0.7, 2.95, 0.75], 0.14, 0.09);
  return merge(parts);
};

export interface Props {
  group: THREE.Group;
  reaches: Reach[];
  guns(on: boolean): void;
}

export function buildProps(s: Surfaces, plan: Plan, ground: Ground, houses: House[]): Props {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tWood = { value: s.tex.wood };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float aGrain;\nvarying float vGrain;\nvarying vec2 vMetre;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGrain = aGrain;\nvMetre = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D tWood;\nvarying float vGrain;\nvarying vec2 vMetre;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), texture2D(tWood, vMetre / 0.9).rgb * 1.7, vGrain);");
  };
  type Spot = { x: number; y: number; h?: number; yaw: number; k?: number };
  const r = rng(505);
  const o = new THREE.Object3D();
  const reaches: Reach[] = [];
  const instance = (geo: THREE.BufferGeometry, list: Spot[], radius = 0) => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    mesh.count = list.length;
    list.forEach((p, i) => {
      o.position.set(p.x, p.h ?? 0.02, -p.y);
      o.rotation.set(0, p.yaw, 0);
      o.scale.setScalar(p.k ?? 1);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    if (radius) reaches.push(reach(mesh, radius));
    return mesh;
  };
  const [signs, barrels, crates, stones]: [Spot[][], Spot[], Spot[], Spot[]] = [[[], [], []], [], [], []];

  // Along the house fronts.
  for (const h of houses) {
    const yaw = Math.atan2(Math.cos(h.angle), -Math.sin(h.angle));
    const [fx, fy] = [Math.sin(yaw), -Math.cos(yaw)];
    const [sx, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const at = (a: number, out: number): XY => [h.x + sx * a + fx * out, h.y + sy * a + fy * out];
    const front = at(0, h.d / 2 + 2.5);
    if (ground.at(front) !== Cell.Way) continue;
    if (r() < 0.4) {
      const [x, y] = at((r() - 0.5) * (h.w - 2), h.d / 2);
      signs[Math.floor(r() * 3)].push({ x, y, h: 3.35 + r() * 0.5, yaw });
    }
    if (r() < 0.28) {
      const a = (r() - 0.5) * (h.w - 1.4);
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const [x, y] = at(a + i * 0.66, h.d / 2 + 0.42 + r() * 0.08);
        (r() < 0.6 ? barrels : crates).push({ x, y, yaw: yaw + (r() - 0.5) * 0.4 });
      }
    }
    if (r() < 0.5) for (const side of [-1, 1]) {
      const [x, y] = at(side * (h.w / 2 - 0.12), h.d / 2 + 0.2);
      stones.push({ x, y, yaw: 0, k: 0.85 + r() * 0.25 });
    }
  }

  // Lanterns on ropes across the street; carts and stalls beside it.
  const [lamps, carts, stallsA, stallsB]: [Spot[], Spot[], Spot[], Spot[]] = [[], [], [], []];
  const rope: number[] = [];
  for (const street of plan.streets) {
    if (!["main", "street", "square"].includes(street.kind)) continue;
    const total = lengthOf(street.pts);
    const hw = HALF_WIDTH[street.kind];
    for (let t = 12 + r() * 14; t < total - 6; t += 46 + r() * 14) {
      const { p, dir } = along(street.pts, t);
      const [nx, ny] = [dir[1], -dir[0]];
      const ends = [-1, 1].map((k) => ground.at([p[0] + nx * k * (hw + 2.4), p[1] + ny * k * (hw + 2.4)]));
      if (ends.some((c) => c !== Cell.Built)) continue;
      lamps.push({ x: p[0], y: p[1], h: 5.05, yaw: r() * 6 });
      const N = 8;
      for (let i = 0; i < N; i++)
        for (const k of [i, i + 1]) {
          const u = (k / N) * 2 - 1;
          rope.push(p[0] + nx * u * (hw + 0.6), 5.18 + 0.85 * u * u, -(p[1] + ny * u * (hw + 0.6)));
        }
    }
    if (street.kind === "main") {
      for (let t = 18 + r() * 20; t < total - 8; t += 30 + r() * 46) {
        const { p, dir } = along(street.pts, t);
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (hw - 1.25);
        const spot = { x: p[0] + dir[1] * off, y: p[1] - dir[0] * off };
        if (ground.at([spot.x, spot.y]) !== Cell.Way) continue;
        const out = Math.atan2(-dir[1] * side, -dir[0] * side); // faces the middle of the street
        if (r() < 0.45) carts.push({ ...spot, yaw: Math.atan2(dir[0], -dir[1]) + (r() - 0.5) * 0.3 });
        else (r() < 0.5 ? stallsA : stallsB).push({ ...spot, yaw: out });
      }
    }
  }
  signs.forEach((list, i) => instance(sign(i), list, 150));
  instance(barrel(), barrels, 130);
  instance(crate(), crates, 110);
  instance(guardStone(), stones, 120);
  instance(lantern(), lamps, 200);
  instance(cart(), carts, 260);
  instance(stall("#c9bb98"), stallsA, 260);
  instance(stall("#a9604a"), stallsB, 260);
  const ropes = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(rope, 3)), new THREE.LineBasicMaterial({ color: "#2b2620" }));
  ropes.frustumCulled = false;
  group.add(ropes);

  // Cordwood stacks on the île Louviers.
  const stack = (() => {
    const parts: Part[] = [];
    const k = rng(31);
    for (let row = 0; row < 9; row++) for (let i = 0; i < 15; i++) parts.push({ g: new THREE.CylinderGeometry(0.17, 0.17, 3.4, 5).rotateX(Math.PI / 2).translate(-2.6 + i * 0.36 + (row % 2) * 0.18, 0.17 + row * 0.3, (k() - 0.5) * 0.25), c: ["#8a7354", "#776146", "#9a835f"][Math.floor(k() * 3)], grain: 0.4 });
    return merge(parts);
  })();
  const stacks: Spot[] = [];
  for (let tries = 0; tries < 6000 && stacks.length < 110; tries++) {
    const p: XY = [-700 + r() * 600, -800 + r() * 700];
    if (!insidePolygon(p, plan.island) || stacks.some((q) => Math.hypot(q.x - p[0], q.y - p[1]) < 8)) continue;
    stacks.push({ x: p[0], y: p[1], h: 0.5, yaw: 0.6 + (r() < 0.2 ? 1.57 : 0), k: 0.9 + r() * 0.5 });
  }
  instance(stack, stacks, 420);

  // The Place Royale: railing round the lawns (drawn in ground.ts), the horseman at the crossing.
  const bays: Spot[] = squareRailings().flatMap((w) => {
    const n = Math.floor(w.len / 2);
    return Array.from({ length: n }, (_, i) => {
      const t = (i + 0.5) * 2 - w.len / 2;
      return { x: w.x + Math.cos(w.angle) * t, y: w.y + Math.sin(w.angle) * t, yaw: w.angle };
    });
  });
  instance(railing(), bays, 350);
  instance(horseman(), [{ x: SQUARE_MID[0], y: SQUARE_MID[1], yaw: Math.PI + 0.27 }], 900);

  // Guns before the gate, trained on the drawbridge from the outer court.
  const yaw = Math.PI - (15 * Math.PI) / 180;
  const guns = instance(
    cannon(),
    [[-72, -7], [-72, 0.5], [-73, 7.5]].map(([u, v]) => {
      const [x, y] = fromFortress(u, v);
      return { x, y, yaw };
    }),
  );
  guns.visible = false;
  return { group, reaches, guns: (on) => void (guns.visible = on) };
}
