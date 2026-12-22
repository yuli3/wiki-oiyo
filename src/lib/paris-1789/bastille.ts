/**
 * The Bastille of the Paris 1789 walk: eight battered towers joined by curtain walls of the same height, a
 * crenellated wall-walk, two courts inside, the dry ditch with its retaining walls, and the drawbridges on the
 * south side. Built in the fortress's own frame (local x = across, local -z = long axis). Demolition squashes
 * every course above a ragged line, so the walls come down as stumps with solid tops.
 */
import * as THREE from "three";
import { COURTS, FORTRESS, rng } from "./logic.ts";
import { HASH, metric, type Surfaces } from "./surfaces.ts";

const { long: L, wide: Wd, height: H, ditch: D } = FORTRESS;
const FLOOR_Y = -7;
const WALK = H - 1.4;

class Mesher {
  pos: number[] = [];
  uv: number[] = [];
  /** First vertex of each round wall and its axis, to light it as a curve instead of facets. */
  private curves: { from: number; to: number; cx: number; cz: number }[] = [];
  tri(a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[]) {
    this.pos.push(...a, ...b, ...c);
    this.uv.push(...ua, ...ub, ...uc);
  }
  quad(a: number[], b: number[], c: number[], d: number[], w: number, h: number, u = 0, v = 0) {
    this.tri(a, b, c, [u, v], [u + w, v], [u + w, v + h]);
    this.tri(a, c, d, [u, v], [u + w, v + h], [u, v + h]);
  }
  /** Axis box from (x0,y0,z0) to (x1,y1,z1), courses split every 2 m so it can crumble. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, step = 2) {
    const n = Math.max(1, Math.ceil((y1 - y0) / step));
    for (let i = 0; i < n; i++) {
      const a = y0 + ((y1 - y0) * i) / n;
      const b = y0 + ((y1 - y0) * (i + 1)) / n;
      const side = (p: [number, number], q: [number, number]) => {
        const w = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const m = Math.max(1, Math.round(w / 3));
        for (let k = 0; k < m; k++) {
          const s = k / m;
          const e = (k + 1) / m;
          const P = (t: number) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
          const [ax, az] = P(s);
          const [bx, bz] = P(e);
          this.quad([ax, a, az], [bx, a, bz], [bx, b, bz], [ax, b, az], w / m, b - a, x0 + z0 + s * w, a);
        }
      };
      side([x0, z1], [x1, z1]);
      side([x1, z1], [x1, z0]);
      side([x1, z0], [x0, z0]);
      side([x0, z0], [x0, z1]);
    }
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], x1 - x0, z1 - z0, x0, z0);
  }
  /** Round tower from profile [radius, y]. */
  round(cx: number, cz: number, profile: [number, number][], seg = 40) {
    const from = this.pos.length / 3;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, y0] = profile[i];
      const [r1, y1] = profile[i + 1];
      const slant = Math.hypot(r1 - r0, y1 - y0);
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const b = ((k + 1) / seg) * Math.PI * 2;
        const P = (r: number, y: number, t: number) => [cx + Math.sin(t) * r, y, cz + Math.cos(t) * r];
        const w = (Math.PI * 2 * 6.5) / seg;
        this.quad(P(r0, y0, a), P(r0, y0, b), P(r1, y1, b), P(r1, y1, a), w, slant, k * w, y0);
      }
    }
    this.curves.push({ from, to: this.pos.length / 3, cx, cz });
  }
  /** A curved merlon on a round parapet: from angle `a`, `turn` radians wide. */
  arc(cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, a: number, turn: number) {
    const n = 3;
    const P = (r: number, y: number, t: number) => [cx + Math.sin(t) * r, y, cz + Math.cos(t) * r];
    for (let i = 0; i < n; i++) {
      const [b, c] = [a + (turn * i) / n, a + (turn * (i + 1)) / n];
      const w = r1 * (c - b);
      this.quad(P(r1, y0, b), P(r1, y0, c), P(r1, y1, c), P(r1, y1, b), w, y1 - y0, b * r1, y0);
      this.quad(P(r0, y0, c), P(r0, y0, b), P(r0, y1, b), P(r0, y1, c), w, y1 - y0, b * r1, y0);
      this.quad(P(r1, y1, b), P(r1, y1, c), P(r0, y1, c), P(r0, y1, b), w, r1 - r0, b * r1, 0);
    }
    for (const [t, i, o] of [[a, r0, r1], [a + turn, r1, r0]]) this.quad(P(i, y0, t), P(o, y0, t), P(o, y1, t), P(i, y1, t), r1 - r0, y1 - y0);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    const n = g.getAttribute("normal") as THREE.BufferAttribute;
    for (const { from, to, cx, cz } of this.curves)
      for (let i = from; i < to; i++) {
        const [x, z] = [this.pos[i * 3] - cx, this.pos[i * 3 + 2] - cz];
        const flat = Math.hypot(n.getX(i), n.getZ(i));
        const r = Math.hypot(x, z);
        const s = Math.sign(x * n.getX(i) + z * n.getZ(i)) || 1;
        if (flat > 0.3 && r > 0.02) n.setXYZ(i, (x / r) * flat * s, n.getY(i), (z / r) * flat * s);
      }
    return g;
  }
}

export interface Bastille {
  group: THREE.Group;
  /** 1 = whole, towards 0 = razed. */
  stand(share: number): void;
}

export function buildBastille(s: Surfaces): Bastille {
  const group = new THREE.Group();
  group.position.set(FORTRESS.at[0], 0, -FORTRESS.at[1]);
  group.rotation.y = -(FORTRESS.turnDeg * Math.PI) / 180;
  const share = { value: 1 };
  const r = rng(1370);

  const crumble = (mat: THREE.Material, depth = false) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uShare = share;
      shader.uniforms.tPlaster = { value: s.tex.plaster };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\nuniform float uShare;\nvarying vec3 vAt;\nvarying float vCut;\n${HASH}`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float cut = ${H.toFixed(1)} * uShare * (0.1 + 2.3 * vnoise(position.xz * 0.085 + 3.0)) + vnoise(position.xz * 0.35) * 5.0 + floor(vnoise(position.xz * 1.1) * 4.0) * 0.45 - 2.0;
          if (uShare > 0.98) cut = 99.0;
          vCut = step(cut, transformed.y);
          transformed.y = min(transformed.y, cut);
          vAt = transformed;`,
        );
      if (depth) return;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform sampler2D tPlaster;\nvarying vec3 vAt;\nvarying float vCut;\n${HASH}`)
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
{
  // Four centuries of weather: dark streaks from the parapet, damp foot, patches of newer stone.
  vec2 w = vMapUv * 4.8;
  float streak = texture2D(tPlaster, vec2(w.x / 3.7, w.y / 34.0)).g;
  float blot = texture2D(tPlaster, w / 17.0).g;
  vec3 c = diffuseColor.rgb * mix(0.86, 1.12, smoothstep(0.62, 0.95, blot));
  c *= mix(vec3(1.0), vec3(0.6, 0.58, 0.55), smoothstep(0.86, 0.66, streak) * smoothstep(2.0, 20.0, vAt.y + 4.0) * 0.8);
  c = mix(c * vec3(0.5, 0.52, 0.42), c, smoothstep(-7.0, 1.5, vAt.y + (vnoise(w * 0.7) - 0.5) * 4.0));
  diffuseColor.rgb = mix(c, texture2D(map, vAt.xz / 3.0).rgb * vec3(0.62, 0.57, 0.5) * (0.5 + 0.7 * vnoise(vAt.xz * 2.0)), vCut);
}`,
        );
    };
    return mat;
  };
  const stone = crumble(new THREE.MeshStandardMaterial({ map: metric(s.tex.ashlar, 4.8), normalMap: metric(s.tex["ashlar-n"], 4.8), color: "#fff6e4", roughness: 0.95, side: THREE.DoubleSide })) as THREE.MeshStandardMaterial;
  const depthMat = crumble(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), true);
  const add = (g: THREE.BufferGeometry, mat: THREE.Material, shadow = true) => {
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (mat === stone) mesh.customDepthMaterial = depthMat;
    return mesh;
  };

  // Towers and curtains with their parapets.
  const m = new Mesher();
  const towers: [number, number][] = [];
  for (const u of [-L / 2, -L / 6, L / 6, L / 2]) for (const v of [-Wd / 2, Wd / 2]) towers.push([v, -u]);
  const profile: [number, number][] = [[8.1, FLOOR_Y - 0.5], [7.5, -3], [7, 1.5], [6.75, 4]];
  for (let y = 6; y < H - 2.2; y += 2.2) profile.push([6.7 - y * 0.012, y]);
  profile.push([6.45, H - 2.1], [6.62, H - 1.95], [6.62, H - 1.7], [6.85, H - 1.45], [6.85, H - 0.3], [6.3, H - 0.3], [6.3, WALK], [0.01, WALK]);
  for (const [x, z] of towers) m.round(x, z, profile);
  const T = 2.9;
  const wx = Wd / 2;
  const wz = L / 2;
  m.box(-wx - T / 2, FLOOR_Y, -wz, -wx + T / 2, WALK, wz);
  m.box(wx - T / 2, FLOOR_Y, -wz, wx + T / 2, WALK, wz);
  m.box(-wx, FLOOR_Y, -wz - T / 2, wx, WALK, -wz + T / 2);
  m.box(-wx, FLOOR_Y, wz - T / 2, wx, WALK, wz + T / 2);
  // Parapet between the towers, outside edge.
  const span = L / 3;
  for (const x of [-wx - T / 2, wx + T / 2 - 0.55]) for (let k = -1; k <= 1; k++) m.box(x, WALK, k * span - span / 2 + 6, x + 0.55, H - 0.3, k * span + span / 2 - 6);
  for (const z of [-wz - T / 2, wz + T / 2 - 0.55]) m.box(-wx + 6, WALK, z, wx - 6, H - 0.3, z + 0.55);
  // Merlons.
  for (const [x, z] of towers)
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      m.arc(x, z, 6.3, 6.85, H - 0.35, H + 0.85, a, (Math.PI / 12) * 1.25);
    }
  for (const x of [-wx - T / 2, wx + T / 2 - 0.55]) for (let k = -1; k <= 1; k++) for (let i = -2; i <= 2; i++) m.box(x, H - 0.3, k * span + i * 2.3 - 0.65, x + 0.55, H + 0.85, k * span + i * 2.3 + 0.65);
  for (const z of [-wz - T / 2, wz + T / 2 - 0.55]) for (let i = -4; i <= 4; i++) m.box(i * 2.7 - 0.7, H - 0.3, z, i * 2.7 + 0.7, H + 0.85, z + 0.55);
  // The wing across the middle, parting the great court from the well court.
  m.box(-wx, FLOOR_Y, -wz + 17, wx, 15, -wz + 25);
  add(m.build(), stone);

  // Slits and barred lights, set just proud with a dark mouth and a stone hood.
  const slitGeo = new Mesher();
  const hood = new Mesher();
  const slit = (x: number, y: number, z: number, nx: number, nz: number, w: number, h: number) => {
    const [tx, tz] = [nz, -nx];
    const P = (a: number, b: number, o: number) => [x + tx * a + nx * o, y + b, z + tz * a + nz * o];
    slitGeo.quad(P(-w, 0, 0.05), P(w, 0, 0.05), P(w, h, 0.05), P(-w, h, 0.05), 1, 1);
    for (const [a0, b0, a1, b1] of [[-w - 0.22, -0.22, w + 0.22, 0], [-w - 0.22, h, w + 0.22, h + 0.24], [-w - 0.22, 0, -w, h], [w, 0, w + 0.22, h]]) {
      hood.quad(P(a0, b0, 0.14), P(a1, b0, 0.14), P(a1, b1, 0.14), P(a0, b1, 0.14), a1 - a0, b1 - b0, r() * 4, r() * 4);
      hood.quad(P(a0, b1, 0.14), P(a1, b1, 0.14), P(a1, b1, -0.1), P(a0, b1, -0.1), a1 - a0, 0.2);
      hood.quad(P(a0, b0, -0.1), P(a1, b0, -0.1), P(a1, b0, 0.14), P(a0, b0, 0.14), a1 - a0, 0.2);
      hood.quad(P(a0, b0, -0.1), P(a0, b0, 0.14), P(a0, b1, 0.14), P(a0, b1, -0.1), 0.2, b1 - b0);
      hood.quad(P(a1, b0, 0.14), P(a1, b0, -0.1), P(a1, b1, -0.1), P(a1, b1, 0.14), 0.2, b1 - b0);
    }
  };
  for (const [x, z] of towers) {
    const out = Math.atan2(x, Math.abs(z) > L / 3 ? z : 0);
    for (const [y, turn, w, h] of [[3.2, 0, 0.13, 1.5], [7.4, 0.5, 0.13, 1.5], [11.4, -0.45, 0.32, 0.85], [15.2, 0.25, 0.32, 0.85], [18.8, -0.1, 0.32, 0.85]]) {
      const a = out + turn;
      const rad = 6.7 - y * 0.012;
      slit(x + Math.sin(a) * rad, y, z + Math.cos(a) * rad, Math.sin(a), Math.cos(a), w, h);
    }
  }
  for (const side of [-1, 1])
    for (let k = -1; k <= 1; k++)
      for (const [y, dz] of [[9, 0], [14.5, -2], [14.5, 2]]) slit(side * (wx + T / 2), y, k * span + dz, side, 0, 0.35, 1);
  const hoodMesh = add(hood.build(), stone);
  const dark = new THREE.MeshStandardMaterial({ color: "#0c0b0a", roughness: 1, side: THREE.DoubleSide });
  const mouths = add(slitGeo.build(), dark, false);

  // Ditch: floor, retaining walls with a coping, ramp of fallen earth.
  const [hx, hz] = [Wd / 2 + D, L / 2 + D];
  const rub = new THREE.MeshStandardMaterial({ map: metric(s.tex.rubble, 3), normalMap: metric(s.tex["rubble-n"], 3), color: "#cfc6b2", roughness: 1, side: THREE.DoubleSide });
  const w = new Mesher();
  const R = (a: number[], b: number[]) => w.quad([a[0], FLOOR_Y, a[1]], [b[0], FLOOR_Y, b[1]], [b[0], 0.02, b[1]], [a[0], 0.02, a[1]], Math.hypot(b[0] - a[0], b[1] - a[1]), 7);
  R([hx, hz], [-hx, hz]);
  R([-hx, hz], [-hx, -hz]);
  R([-hx, -hz], [hx, -hz]);
  R([hx, -hz], [hx, hz]);
  add(w.build(), rub, false);
  const cope = new Mesher();
  cope.box(-hx - 0.35, 0, hz - 0.1, -4, 0.75, hz + 0.45);
  cope.box(4, 0, hz - 0.1, hx + 0.35, 0.75, hz + 0.45);
  cope.box(-hx - 0.35, 0, -hz - 0.45, hx + 0.35, 0.75, -hz + 0.1);
  cope.box(-hx - 0.45, 0, -hz, -hx + 0.1, 0.75, hz);
  cope.box(hx - 0.1, 0, -hz, hx + 0.45, 0.75, hz);
  const copeMat = new THREE.MeshStandardMaterial({ map: metric(s.tex.ashlar, 4.8), normalMap: metric(s.tex["ashlar-n"], 4.8), color: "#cdc3ae", roughness: 0.95 });
  add(cope.build(), copeMat);
  const bed = new THREE.PlaneGeometry(hx * 2, hz * 2, 40, 56).rotateX(-Math.PI / 2);
  const bp = bed.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) {
    const [x, z] = [bp.getX(i), bp.getZ(i)];
    const wall = Math.min(hx - Math.abs(x), hz - Math.abs(z));
    const fort = Math.max(Math.abs(x) - Wd / 2, Math.abs(z) - L / 2);
    bp.setY(i, FLOOR_Y + 1.1 * Math.exp(-Math.max(0, wall) / 3) + 1.2 * Math.exp(-Math.max(0, fort - 7) / 3) + Math.sin(x * 0.7) * Math.cos(z * 0.5) * 0.18);
  }
  const buv = bed.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < buv.count; i++) buv.setXY(i, bp.getX(i), bp.getZ(i));
  bed.computeVertexNormals();
  const bedMat = new THREE.MeshStandardMaterial({ map: metric(s.tex.earth, 3.1), normalMap: metric(s.tex["earth-n"], 3.1), roughness: 1 });
  bedMat.onBeforeCompile = (shader) => {
    shader.uniforms.tGrass = { value: s.tex.grass };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D tGrass;\n${HASH}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\n{ vec2 p = vMapUv * 3.1; float k = smoothstep(0.35, 0.6, vnoise(p * 0.12) * 0.6 + vnoise(p * 0.9) * 0.4);\n diffuseColor.rgb = mix(diffuseColor.rgb * 0.8, texture2D(tGrass, p / 2.4).rgb * 0.85, k); }`);
  };
  add(bed, bedMat, false);
  // Inner courts, paved.
  const court = new THREE.PlaneGeometry(Wd, L).rotateX(-Math.PI / 2);
  const cuv = court.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < cuv.count; i++) cuv.setXY(i, cuv.getX(i) * Wd, cuv.getY(i) * L);
  add(court, new THREE.MeshStandardMaterial({ map: metric(s.tex.setts, 2.88), normalMap: metric(s.tex["setts-n"], 2.88), color: "#c9bda4", roughness: 0.95 }), false).position.y = 0.6;

  // South side: gatehouse front, the bridge on its piers, the raised leaf.
  const wood = new THREE.MeshStandardMaterial({ map: metric(s.tex.wood, 1.6), color: "#a08a70", roughness: 0.9 });
  const gate = new Mesher();
  gate.box(-4.4, FLOOR_Y, wz + T / 2 - 0.2, 4.4, 10.5, wz + T / 2 + 1.1);
  gate.box(-4.9, 10.5, wz + T / 2 - 0.2, 4.9, 11.1, wz + T / 2 + 1.5);
  add(gate.build(), stone);
  const z0 = wz + T / 2 + 1.12;
  const mouth = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 5).translate(0, 2.9, z0 + 0.03), dark);
  const archTop = new THREE.Mesh(new THREE.CircleGeometry(1.8, 20, 0, Math.PI).translate(0, 5.4, z0 + 0.03), dark);
  group.add(mouth, archTop);
  const piers = new Mesher();
  for (const z of [z0 + 6.5, z0 + 13.5]) piers.box(-2.6, FLOOR_Y, z, 2.6, -0.45, z + 1.6);
  piers.box(-3.2, FLOOR_Y, hz - 3, 3.2, -0.05, hz);
  add(piers.build(), copeMat);
  const deck = new Mesher();
  deck.box(-2.2, -0.45, z0 + 5.4, 2.2, 0.05, hz + 0.6);
  for (const x of [-2.2, 2.05]) {
    deck.box(x, 1.0, z0 + 5.4, x + 0.15, 1.15, hz + 0.6);
    for (let z = z0 + 5.4; z < hz; z += 1.9) deck.box(x, 0, z, x + 0.15, 1.05, z + 0.15);
  }
  add(deck.build(), wood);
  // The drawbridge leaf: hinged at the gate, up while the garrison holds out.
  const leaf = new Mesher();
  leaf.box(-1.9, 0, -0.1, 1.9, 5.2, 0.12);
  leaf.box(-2.0, 1.6, -0.02, 2.0, 1.8, 0.2);
  leaf.box(-2.0, 3.7, -0.02, 2.0, 3.9, 0.2);
  const draw = add(leaf.build(), wood);
  draw.position.set(0, 0.1, z0 + 0.15);
  for (const x of [-1.7, 1.7]) {
    const beam = add(new THREE.BoxGeometry(0.3, 0.34, 6.5).translate(0, 0, 1.6), wood);
    beam.position.set(x, 7.6, z0 + 0.4);
    beam.rotation.x = -0.05;
  }

  // Outer courts: enclosing wall with a gate to the street, pent-roofed sheds against it.
  const outer = new Mesher();
  const [c0, c1] = COURTS;
  const V = (u: number, v: number): [number, number] => [v, -u];
  const wallRun = (a: [number, number], b: [number, number]) => outer.box(Math.min(a[0], b[0]) - 0.3, 0, Math.min(a[1], b[1]) - 0.3, Math.max(a[0], b[0]) + 0.3, 4.2, Math.max(a[1], b[1]) + 0.3, 9);
  wallRun(V(c0[0], c0[2]), V(c0[1] - 6, c0[2]));
  wallRun(V(c1[0], c1[2]), V(c1[0], c1[3]));
  wallRun(V(c1[0], c1[3]), V(c1[1], c1[3]));
  add(outer.build(), rub);

  // Fallen stone round the foot during the demolition.
  const heap = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: s.tex.ashlar, color: "#c9bea6", roughness: 1 }), 1500);
  const o = new THREE.Object3D();
  for (let i = 0; i < 1500; i++) {
    const side = r();
    const t = r() * 2 - 1;
    const off = Math.abs(r() + r() - 1) * 9;
    const edge = side < 0.66 ? [(side < 0.33 ? -1 : 1) * (Wd / 2 + 5 + off), t * (L / 2 + 6)] : [t * (Wd / 2 + 6), (side < 0.83 ? -1 : 1) * (L / 2 + 5 + off)];
    o.position.set(edge[0], FLOOR_Y + 1 + (9 - off) * 0.42 * r(), edge[1]);
    o.rotation.set(r() * 3, r() * 3, r() * 3);
    o.scale.set(0.5 + r() * 0.9, 0.35 + r() * 0.35, 0.4 + r() * 0.5);
    o.updateMatrix();
    heap.setMatrixAt(i, o.matrix);
  }
  heap.castShadow = heap.receiveShadow = true;
  group.add(heap);

  return {
    group,
    stand(v) {
      share.value = v;
      const whole = v > 0.98;
      heap.visible = !whole;
      mouths.visible = hoodMesh.visible = whole;
      mouth.visible = archTop.visible = v > 0.6;
      for (const child of group.children) if (child instanceof THREE.Mesh && child.material === wood) child.visible = v > 0.6 || child.geometry === undefined;
      draw.rotation.x = 0;
    },
  };
}
