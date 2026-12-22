/** Houses, roofs, dormers, chimneys, cornices, garden walls and landmarks of the Paris 1789 walk. */
import * as THREE from "three";
import { BRICK, FLOOR, WALLS, insidePolygon, rng, type GardenWall } from "./logic.ts";
import { reach, type Reach } from "./reach.ts";
import { Kind, masonryMaterial, roofMaterial, type Surfaces } from "./surfaces.ts";
import type { House, XY } from "./types.ts";

type Look = [number, number, number, number];
/** Limewash for gables that belong to no tinted house, packed like a wall colour. */
const PLAIN = new THREE.Color("#e3d8bf").getHex(THREE.LinearSRGBColorSpace);

/** Collects instances, then builds one InstancedMesh with its aLook attribute. */
class Batch {
  private m: number[] = [];
  private look: number[] = [];
  private tint: number[] = [];
  private static o = new THREE.Object3D();
  private static c = new THREE.Color();
  add(x: number, y: number, z: number, yaw: number, w: number, h: number, d: number, look: Look, tint: THREE.ColorRepresentation = "#ffffff") {
    const o = Batch.o;
    o.position.set(x, y, z);
    o.rotation.set(0, yaw, 0);
    o.scale.set(w, h, d);
    o.updateMatrix();
    this.m.push(...o.matrix.elements);
    this.look.push(...look);
    const c = Batch.c.set(tint);
    this.tint.push(c.r, c.g, c.b);
  }
  build(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
    const n = this.look.length / 4;
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    (mesh.instanceMatrix.array as Float32Array).set(this.m);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.tint), 3);
    geo.setAttribute("aLook", new THREE.InstancedBufferAttribute(new Float32Array(this.look), 4));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** A prism along x from a z/y outline (counter-clockwise seen from +x), flat-shaded, with its ends. */
function prism(outline: [number, number][], ends = true): THREE.BufferGeometry {
  const p: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => p.push(...a, ...b, ...c, ...a, ...c, ...d);
  outline.forEach(([z, y], i) => {
    const [z2, y2] = outline[(i + 1) % outline.length];
    quad([0.5, y, z], [-0.5, y, z], [-0.5, y2, z2], [0.5, y2, z2]);
  });
  if (ends)
    for (let i = 1; i + 1 < outline.length; i++) {
      const [a, b, c] = [outline[0], outline[i], outline[i + 1]];
      p.push(0.5, a[1], a[0], 0.5, b[1], b[0], 0.5, c[1], c[0]);
      p.push(-0.5, a[1], a[0], -0.5, c[1], c[0], -0.5, b[1], b[0]);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Outline of unit roofs: z runs -0.5..0.5 back to front, y 0..1. */
const GABLE = (): THREE.BufferGeometry => prism([[-0.5, 0], [0, 1], [0.5, 0]]);
const MANSARD = (): THREE.BufferGeometry => prism([[-0.5, 0], [-0.4, 0.66], [0, 1], [0.4, 0.66], [0.5, 0]]);

/** Chimney pots: four clay pots on a unit stack top. */
function pots(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const z of [-0.33, -0.11, 0.11, 0.33]) parts.push(new THREE.CylinderGeometry(0.2, 0.26, 1, 7, 1, true).scale(1, 1, 0.42).translate(0, 0.5, z).toNonIndexed());
  const pos = parts.flatMap((g) => [...(g.getAttribute("position").array as Float32Array)]);
  const nor = parts.flatMap((g) => [...(g.getAttribute("normal").array as Float32Array)]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return geo;
}

export interface Landmark {
  at: XY;
  w: number;
  d: number;
  h: number;
  turnDeg: number;
  /** Plain house front (with storeys) instead of tall arched windows. */
  house?: boolean;
  roof?: "slate" | "tile";
  tower?: number;
}

export function buildHouses(s: Surfaces, houses: House[], walls: GardenWall[], landmarks: Landmark[]): { group: THREE.Group; reaches: Reach[] } {
  const group = new THREE.Group();
  const r = rng(42);
  const blocks = new Batch();
  const tops = new Batch();
  const hoods = new Batch();
  const gables = new Batch();
  const mansards = new Batch();
  const cornices = new Batch();
  const potTops = new Batch();
  const tint = new THREE.Color();

  for (const h of houses) {
    const yaw = Math.atan2(Math.cos(h.angle), -Math.sin(h.angle));
    const fx = Math.sin(yaw); // unit vector out of the front, in scene x/z
    const fz = Math.cos(yaw);
    const sx = Math.cos(yaw); // along the front
    const sz = -Math.sin(yaw);
    const at = (along: number, out: number): [number, number] => [h.x + sx * along + fx * out, -h.y + sz * along + fz * out];
    const seed = r();
    const style = r();
    const floors = Math.max(1, Math.round((h.h - 1) / FLOOR));
    const brick = h.wall === BRICK;
    tint.set(WALLS[h.wall]).offsetHSL((r() - 0.5) * 0.015, (r() - 0.5) * 0.06, (r() - 0.5) * 0.09);
    const wash = tint.getHex(THREE.LinearSRGBColorSpace);
    blocks.add(h.x, 0, -h.y, yaw, h.w, h.h, h.d, [seed, brick ? 0.5 : style, floors, Kind.House], tint);
    cornices.add(...pos(at(0, h.d / 2), h.h - 0.42), yaw, h.w + 0.02, 0.46, 0.42, [seed, 0, 0, Kind.Stone], "#d8ccb4");
    cornices.add(...pos(at(0, -h.d / 2), h.h - 0.3), yaw + Math.PI, h.w + 0.02, 0.32, 0.3, [seed, 0, 0, Kind.Stone], "#d0c4ac");

    const steep = brick || (h.x < 60 && h.roof === 0 && h.d > 9.5 && r() < 0.55);
    const rh = steep ? Math.min(5.2, h.d * 0.46) : h.d * (h.roof === 0 ? 0.48 : 0.42);
    const roofD = h.d + 0.75;
    const shade = 0.86 + r() * 0.26;
    (steep ? mansards : gables).add(h.x, h.h - 0.02, -h.y, yaw, h.w, rh, roofD, [seed, h.roof, brick ? 0.5 : style, wash], tint.setRGB(shade, shade * (0.97 + r() * 0.05), shade * (0.95 + r() * 0.08)));

    // Dormers in the street-side slope, over the window bays.
    if (h.roof === 0 && h.d > 9 && (steep || r() < 0.45)) {
      const n = Math.max(1, Math.floor(h.w / 2.45));
      const bw = h.w / n;
      for (let i = 0; i < n; i++) {
        if (n > 2 && r() < 0.25) continue;
        const x = (i + 0.5) * bw - h.w / 2;
        const out = steep ? h.d / 2 - 1.05 : h.d / 2 - 1.9;
        const base = steep ? h.h + 0.25 : h.h + 0.7;
        const [dx, dz] = at(x, out);
        tops.add(dx, base, dz, yaw, 1.25, 1.75, 2.1, [seed, 0, 0, Kind.Dormer]);
        hoods.add(dx, base + 1.72, dz, yaw + Math.PI / 2, 2.4, 0.55, 1.55, [r(), 0, 0, PLAIN], "#d8dbe0");
      }
    }
    // Chimneys: broad stacks on the party walls, rising clear of the ridge.
    const stacks = h.w > 7.5 ? [-1, 1] : [r() < 0.5 ? -1 : 1];
    for (const side of stacks) {
      if (r() < 0.15) continue;
      const out = (r() - 0.5) * h.d * 0.3;
      const slope = steep ? 0.82 : 1 - Math.abs(out) / (h.d / 2);
      const y0 = h.h + rh * slope * 0.6;
      const top = h.h + rh + 0.7 + r() * 0.9;
      const depth = 1.1 + r() * 1.3;
      const [cx, cz] = at(side * (h.w / 2 - 0.32), out);
      tops.add(cx, y0, cz, yaw, 0.56, top - y0, depth, [r(), r(), 0, Kind.Chimney], WALLS[Math.floor(r() * 3)]);
      cornices.add(cx, top, cz, yaw, 0.72, 0.14, depth + 0.16, [seed, 0, 1, Kind.Stone], "#b9ab92");
      potTops.add(cx, top + 0.12, cz, yaw, 0.6, 0.42 + r() * 0.2, depth, [0, 0, 0, 0], tint.setHSL(0.045 + r() * 0.02, 0.42, 0.34 + r() * 0.1));
    }
  }

  for (const w of walls) {
    const yaw = w.angle;
    blocks.add(w.x, 0, -w.y, yaw, w.len, w.h, 0.42, [r(), 0, 0, Kind.Rubble], WALLS[Math.floor(r() * 4)]);
    gables.add(w.x, w.h, -w.y, yaw, w.len, 0.2, 0.66, [r(), 1, 0, PLAIN], "#d9c6b4");
  }

  for (const l of landmarks) {
    const yaw = (-l.turnDeg * Math.PI) / 180;
    const floors = Math.max(1, Math.round((l.h - 1) / FLOOR));
    blocks.add(l.at[0], 0, -l.at[1], yaw, l.w, l.house ? 1 + floors * FLOOR : l.h, l.d, [r(), l.house ? 0.9 : 0.5, floors, l.house ? Kind.House : Kind.Landmark], "#e3d8bf");
    const top = l.house ? 1 + floors * FLOOR : l.h;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    for (const side of [1, -1]) cornices.add(l.at[0] + sn * side * (l.d / 2), top - 0.6, -l.at[1] + c * side * (l.d / 2), yaw + (side < 0 ? Math.PI : 0), l.w + 0.3, 0.66, 0.6, [0.3, 0, 0, Kind.Stone], "#ded2ba");
    gables.add(l.at[0], top - 0.02, -l.at[1], yaw, l.w + 0.4, l.d * 0.52, l.d + 1, [r(), l.roof === "tile" ? 1 : 0, 0.9, PLAIN], "#f2f2f2");
    if (l.tower) {
      const [tx, tz] = [l.at[0] - c * (l.w / 2 - 5), -l.at[1] + sn * (l.w / 2 - 5)];
      blocks.add(tx, 0, tz, yaw, 8, l.tower, 8, [0.7, 0.5, 1, Kind.Landmark], "#e3d8bf");
      const spire = new THREE.Mesh(new THREE.ConeGeometry(5.4, l.tower * 0.72, 8).toNonIndexed(), new THREE.MeshStandardMaterial({ map: s.tex.slate, color: "#c9ccd4", roughness: 0.6 }));
      spire.geometry.computeVertexNormals();
      spire.position.set(tx, l.tower * 1.36, tz);
      spire.castShadow = true;
      group.add(spire);
    }
  }

  const wall = masonryMaterial(s);
  const roof = roofMaterial(s);
  // A moulded eaves cornice: fillet, cove, corona.
  const cornice = prism([[0, 0], [0.22, 0.12], [0.3, 0.42], [0.72, 0.62], [1, 0.7], [1, 1], [0, 1]]);
  const mouldings = cornices.build(cornice, wall);
  const stacks = tops.build(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), wall);
  const hoodTops = hoods.build(GABLE(), roof);
  const clay = potTops.build(pots(), new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }));
  mouldings.castShadow = clay.castShadow = false;
  group.add(
    blocks.build(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), wall),
    gables.build(GABLE(), roof),
    mansards.build(MANSARD(), roof),
    stacks,
    hoodTops,
    mouldings,
    clay,
  );
  return { group, reaches: [reach(stacks, 720), reach(hoodTops, 520), reach(mouldings, 300), reach(clay, 260)] };
}

const pos = ([x, z]: [number, number], y: number): [number, number, number] => [x, y, z];

/** The Seine west of the surveyed sheet, and the two islands in it as one: outlines for the backdrop only. */
export const FAR_RIVER: XY[] = [[-746, -29], [-1250, 130], [-1900, 330], [-2600, 560], [-2600, 400], [-1900, 90], [-1650, -130], [-1250, -270], [-667, -321], [-829, -184]];
export const FAR_ISLES: XY[] = [[-838, -180], [-1250, 25], [-1650, 160], [-1900, 200], [-1650, -20], [-1250, -165]];

/**
 * The rest of Paris to the west, on both banks, beyond the surveyed sheet: a haze of roofs so the city does not stop
 * at the edge of the map, with the two towers of Notre-Dame at their true bearing and distance. Backdrop only.
 */
export function buildFarCity(s: Surfaces): THREE.Group {
  const group = new THREE.Group();
  const r = rng(1163);
  const blocks = new Batch();
  const roofs = new Batch();
  const tint = new THREE.Color();
  for (let i = 0; i < 9800; i++) {
    const x = -575 - r() * 1700;
    const y = -1150 + r() * 2600;
    const z = -y;
    // Leave the river's course; thin out with distance.
    if (r() < (-575 - x) / 2600 || (y < -20 && x > -690)) continue;
    if (insidePolygon([x, y], FAR_RIVER) && ![[0, 0], [9, 9], [-9, -9], [9, -9], [-9, 9]].every(([a, b]) => insidePolygon([x + a, y + b], FAR_ISLES))) continue;
    const yaw = Math.floor(r() * 4) * 1.5708 + 0.35 + (r() - 0.5) * 0.3;
    const [w, d, floors] = [8 + r() * 8, 9 + r() * 4, 3 + Math.floor(r() * 3)];
    const h = 1 + floors * FLOOR;
    tint.set(WALLS[Math.floor(r() * 4)]).offsetHSL(0, 0, (r() - 0.5) * 0.08);
    blocks.add(x, 0, z, yaw, w, h, d, [r(), r(), floors, Kind.House], tint);
    const k = 0.85 + r() * 0.25;
    roofs.add(x, h, z, yaw, w, d * 0.48, d + 0.7, [r(), r() < 0.85 ? 0 : 1, 0, PLAIN], tint.setRGB(k, k, k));
  }
  // Notre-Dame, 1.4 km west: nave and two square towers of 69 m, long axis a little south of east.
  const yaw = 0.42;
  const [nx, nz] = [-1400, 25];
  const at = (a: number, b: number): [number, number] => [nx + Math.cos(yaw) * a + Math.sin(yaw) * b, nz - Math.sin(yaw) * a + Math.cos(yaw) * b];
  const stone = "#d6cbb4";
  for (const b of [-14, 14]) {
    const [x, z] = at(-58, b);
    blocks.add(x, 0, z, yaw, 13, 69, 13, [0.4, 0.5, 1, Kind.Landmark], stone);
  }
  blocks.add(...([at(0, 0)[0], 0, at(0, 0)[1]] as [number, number, number]), yaw, 112, 33, 14, [0.2, 0.5, 1, Kind.Landmark], stone);
  blocks.add(...([at(0, 0)[0], 0, at(0, 0)[1]] as [number, number, number]), yaw, 104, 20, 38, [0.6, 0.5, 1, Kind.Landmark], stone);
  roofs.add(at(0, 0)[0], 33, at(0, 0)[1], yaw, 112, 11, 15, [0.1, 0, 0.9, PLAIN], "#cfd4da");
  const wall = masonryMaterial(s);
  const meshes = [blocks.build(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), wall), roofs.build(GABLE(), roofMaterial(s))];
  for (const m of meshes) m.castShadow = false;
  group.add(...meshes);
  return group;
}
