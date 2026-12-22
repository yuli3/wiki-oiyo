/** Sky, water, trees and boats of the Paris 1789 walk. */
import * as THREE from "three";
import { along, lengthOf, insidePolygon, rng } from "./logic.ts";
import { HASH, metric, type Surfaces } from "./surfaces.ts";
import { reach, type Reach } from "./reach.ts";
import type { Plan, Tree, XY } from "./types.ts";

/** Where the sun sits in the sky photograph, as a share of its width. */
const SUN_U = 0.595;

export interface Sky {
  dome: THREE.Mesh;
  uniforms: { uTurn: { value: number }; uTint: { value: THREE.Color }; uHaze: { value: THREE.Color } };
}

export function buildSky(s: Surfaces): Sky {
  const uniforms = { tSky: { value: s.tex.sky }, uTurn: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) }, uHaze: { value: new THREE.Color(1, 1, 1) } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }",
    fragmentShader: /* glsl */ `
uniform sampler2D tSky; uniform float uTurn; uniform vec3 uTint, uHaze; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float az = atan(d.x, -d.z) / 6.2831853 + uTurn;
  float el = asin(clamp(d.y, -1.0, 1.0)) / 3.14159265;
  vec3 c = textureGrad(tSky, vec2(az, clamp(el * 1.97 + 0.0154, 0.004, 0.996)), vec2(0.0004, 0.0), vec2(0.0, 0.0008)).rgb * uTint;
  c = mix(uHaze, c, smoothstep(-0.005, 0.075, el));
  c = mix(vec3(dot(c, vec3(0.3, 0.5, 0.2))), c, 0.78) * 1.12;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  return { dome, uniforms };
}

/** Turn the photograph so its bright side faces the sun; azimuth in radians clockwise from north. */
export const skyTurn = (azimuth: number) => SUN_U - azimuth / (2 * Math.PI);

export function waterMaterial(s: Surfaces, time: { value: number }, colour = "#46524a"): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.07, metalness: 0.02, envMapIntensity: 1.5 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tWave = { value: s.tex["water-n"] };
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D tWave; uniform float uTime; varying vec3 vW;\n${HASH}`)
      .replace("#include <map_fragment>", "diffuseColor.rgb *= mix(0.8, 1.25, vnoise(vW.xz * 0.02));")
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
vec2 flow = vec2(-0.62, 0.78) * uTime;
vec3 w1 = texture2D(tWave, (vW.xz + flow * 0.5) / 9.0).xyz * 2.0 - 1.0;
vec3 w2 = texture2D(tWave, (vW.zx * 1.1 - flow.yx * 0.3) / 23.0).xyz * 2.0 - 1.0;
vec3 w3 = texture2D(tWave, (vW.xz + flow * 0.8) / 71.0).xyz * 2.0 - 1.0;
float far = 1.0 / (1.0 + length(vViewPosition) / 260.0);
vec2 tilt = (w1.xy * 0.5 * far + w2.xy * 0.5 * mix(0.35, 1.0, far) + w3.xy * 0.2) * 0.34;
normal = normalize((viewMatrix * vec4(tilt.x, 1.0, -tilt.y, 0.0)).xyz);`,
      );
  };
  return mat;
}

/** A tree of unit crown radius: trunk, limbs, and sprays of leaves set round a broken crown. */
function treeGeometry(cards: number, size: number, seed: number, limbs = true): { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry } {
  const r = rng(seed);
  const wood: number[] = [];
  const woodN: number[] = [];
  const limb = (a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, seg = 6) => {
    const dir = b.clone().sub(a).normalize();
    const side = new THREE.Vector3(1, 0, 0.3).cross(dir).normalize();
    const up = dir.clone().cross(side);
    for (let i = 0; i < seg; i++) {
      const at = (k: number, p: THREE.Vector3, rad: number) => {
        const n = side.clone().multiplyScalar(Math.cos((k / seg) * 6.2832)).add(up.clone().multiplyScalar(Math.sin((k / seg) * 6.2832)));
        return { p: p.clone().add(n.clone().multiplyScalar(rad)), n };
      };
      const [q0, q1, q2, q3] = [at(i, a, ra), at(i + 1, a, ra), at(i + 1, b, rb), at(i, b, rb)];
      for (const q of [q0, q1, q2, q0, q2, q3]) {
        wood.push(q.p.x, q.p.y, q.p.z);
        woodN.push(q.n.x, q.n.y, q.n.z);
      }
    }
  };
  const fork = new THREE.Vector3((r() - 0.5) * 0.08, 0.85, (r() - 0.5) * 0.08);
  limb(new THREE.Vector3(0, -0.05, 0), fork, 0.082, 0.056, limbs ? 9 : 4);
  if (limbs) limb(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0, 0.14, 0), 0.13, 0.078, 9);
  const lobes: { c: THREE.Vector3; r: number }[] = [{ c: new THREE.Vector3(0, 1.75, 0), r: 0.62 }];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283 + r() * 0.7;
    const c = new THREE.Vector3(Math.cos(a) * (0.45 + r() * 0.16), 1.2 + r() * 0.75, Math.sin(a) * (0.45 + r() * 0.16));
    lobes.push({ c, r: 0.42 + r() * 0.14 });
    if (limbs) limb(fork, c, 0.045, 0.014, 4);
  }
  if (limbs) limb(fork, new THREE.Vector3(0, 1.8, 0), 0.055, 0.012, 5);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const shade: number[] = [];
  const o = new THREE.Object3D();
  const v = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const lobe = lobes[i % lobes.length];
    const y = r() * 1.7 - 0.7;
    const a = r() * 6.283;
    const flat = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y)));
    const n = new THREE.Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat).normalize();
    o.position.copy(lobe.c).addScaledVector(n, lobe.r * (0.55 + r() * 0.45));
    o.lookAt(o.position.clone().add(n).add(new THREE.Vector3(r() - 0.5, r() * 0.8, r() - 0.5)));
    o.rotateZ(r() * 6.283);
    o.updateMatrix();
    const k = size * (0.8 + r() * 0.5);
    const crown = o.position.clone().sub(new THREE.Vector3(0, 1.35, 0));
    const depth = Math.min(1, crown.length() / 0.95);
    for (const [x, yy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      v.set(x * k, yy * k, x * yy * k * 0.12).applyMatrix4(o.matrix);
      pos.push(v.x, v.y, v.z);
      const nn = v.clone().sub(new THREE.Vector3(0, 1.2, 0)).normalize().add(n.clone().multiplyScalar(0.7)).normalize();
      nor.push(nn.x, nn.y, nn.z);
      uv.push(x * 0.5 + 0.5, yy * 0.5 + 0.5);
      shade.push((0.42 + 0.58 * depth) * (0.72 + 0.28 * Math.min(1, Math.max(0, (v.y - 0.7) / 1.3))));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("aShade", new THREE.Float32BufferAttribute(shade, 1));
  const wg = new THREE.BufferGeometry();
  wg.setAttribute("position", new THREE.Float32BufferAttribute(wood, 3));
  wg.setAttribute("normal", new THREE.Float32BufferAttribute(woodN, 3));
  return { wood: wg, leaves: g };
}

export interface Trees {
  group: THREE.Group;
  /** Sort the trees near the eye into the full version. */
  near(at: THREE.Vector3, radius: number): void;
}

export function buildTrees(s: Surfaces, trees: Tree[], time: { value: number }): Trees {
  const group = new THREE.Group();
  const leafMat = new THREE.MeshStandardMaterial({ map: s.tex.leaves, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 });
  const sway = (shader: Parameters<THREE.Material["onBeforeCompile"]>[0]) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute float aShade;\nvarying float vShade;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvShade = aShade;\nfloat ph = instanceMatrix[3].x * 0.3 + instanceMatrix[3].z * 0.2;\ntransformed.xz += (sin(uTime * 0.9 + ph + position.y * 2.0) * 0.015 + sin(uTime * 2.3 + ph + position.x * 7.0) * 0.008) * position.y;");
  };
  leafMat.onBeforeCompile = (shader) => {
    sway(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vShade;")
      // Cards are lit by the crown's own normal on both sides, and mips keep their cover.
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;")
      .replace("#include <map_fragment>", "vec4 leaf = texture2D(map, vMapUv);\nleaf.a *= 1.0 + 0.5 * max(0.0, log2(max(fwidth(vMapUv.x), fwidth(vMapUv.y)) * 512.0));\ndiffuseColor *= vec4(leaf.rgb * vShade * 1.35, leaf.a);")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\nreflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.5, 0.55, 0.12) * directionalLights[0].color * 0.12 * pow(max(0.0, dot(-geometryViewDir, directionalLights[0].direction)), 2.0) * vShade;\n#endif");
  };
  const barkMat = new THREE.MeshStandardMaterial({ color: "#5d5142", roughness: 1 });
  barkMat.onBeforeCompile = (shader) => {
    shader.uniforms.tWood = { value: s.tex.wood };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBark;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBark = position * length(instanceMatrix[1].xyz);");
    // Furrowed bark: the plank grain run up the trunk, broken into plates, mossy on one side.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D tWood;\nvarying vec3 vBark;\n${HASH}`)
      .replace("#include <map_fragment>", `{ vec2 q = vec2(atan(vBark.x, vBark.z) * 0.5, vBark.y);
float plate = vnoise(q * vec2(26.0, 5.0)) * 0.6 + vnoise(q * vec2(60.0, 14.0)) * 0.4;
diffuseColor.rgb *= (0.45 + 1.5 * texture2D(tWood, q.yx / vec2(1.7, 0.8)).r) * mix(0.35, 1.25, smoothstep(0.3, 0.6, plate));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.12, 0.05), 0.35 * smoothstep(0.0, 1.0, vBark.x) * smoothstep(3.0, 0.0, vBark.y)); }`);
  };
  const colour = new THREE.Color();
  const o = new THREE.Object3D();
  const r = rng(8);
  const matrices: THREE.Matrix4[] = [];
  const colours: number[] = [];
  for (const t of trees) {
    o.position.set(t.x, 0, -t.y);
    o.rotation.set(0, r() * 6.283, 0);
    const k = t.r * 1.05;
    o.scale.set(k, k * (0.92 + r() * 0.3), k);
    o.updateMatrix();
    matrices.push(o.matrix.clone());
    colour.setHSL(0.2 + r() * 0.07, 0.12 + r() * 0.2, 0.72 + r() * 0.2);
    colours.push(colour.r, colour.g, colour.b);
  }
  const make = (cards: number, size: number, max: number, limbs = true) => {
    const g = treeGeometry(cards, size, 3, limbs);
    const leaves = new THREE.InstancedMesh(g.leaves, leafMat, max);
    const wood = new THREE.InstancedMesh(g.wood, barkMat, max);
    leaves.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    for (const mesh of [leaves, wood]) {
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      group.add(mesh);
    }
    return { leaves, wood };
  };
  const close = make(900, 0.125, 8);
  const full = make(230, 0.22, 60);
  const thin = make(28, 0.5, trees.length, false);
  let last = new THREE.Vector3(1e9, 0, 0);
  const near = (at: THREE.Vector3, radius: number) => {
    if (at.distanceTo(last) < 4) return;
    last = at.clone();
    const sets = [close, full, thin];
    const count = [0, 0, 0];
    matrices.forEach((m, i) => {
      const d = Math.hypot(m.elements[12] - at.x, m.elements[14] - at.z, at.y);
      const which = d < radius * 0.4 && count[0] < 8 ? 0 : d < radius && count[1] < 60 ? 1 : 2;
      const set = sets[which];
      const k = count[which]++;
      set.leaves.setMatrixAt(k, m);
      set.wood.setMatrixAt(k, m);
      (set.leaves.instanceColor!.array as Float32Array).set(colours.slice(i * 3, i * 3 + 3), k * 3);
    });
    sets.forEach((set, which) => {
      for (const mesh of [set.leaves, set.wood]) {
        mesh.count = count[which];
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    });
  };
  near(new THREE.Vector3(0, 1e6, 0), 0);
  return { group, near };
}

/** River boats: a flat-bottomed plank hull with cordwood, casks or hay, some with a mast. */
export function buildBoats(s: Surfaces, plan: Plan): { group: THREE.Group; reaches: Reach[] } {
  const group = new THREE.Group();
  const r = rng(99);
  const hull = (() => {
    const p: number[] = [];
    const uv: number[] = [];
    const N = 14;
    const half = (t: number) => 2.5 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 4)), 0.6) + 0.12;
    const sheer = (t: number) => 1.25 + 0.7 * t * t * t * t;
    const at = (t: number, side: number, top: number) => [side * half(t) * (top ? 1 : 0.8), top ? sheer(t) : -0.4 + 0.5 * t ** 6, t * 11];
    const quad = (a: number[], b: number[], c: number[], d: number[], w: number, h: number, u: number) => {
      p.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(u, 0, u + w, 0, u + w, h, u, 0, u + w, h, u, h);
    };
    for (let i = 0; i < N; i++) {
      const [a, b] = [(i / N) * 2 - 1, ((i + 1) / N) * 2 - 1];
      for (const side of [-1, 1]) quad(at(a, side, 0), at(b, side, 0), at(b, side, 1), at(a, side, 1), 1.6, 1.6, i * 1.6);
      const deck = (t: number, side: number) => [side * half(t) * 0.97, sheer(t) - 0.35 + 0.0, t * 11];
      quad(deck(a, -1), deck(b, -1), deck(b, 1), deck(a, 1), 1.6, 4, i * 1.6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  })();
  const plank = new THREE.MeshStandardMaterial({ map: metric(s.tex.wood, 1.6), color: "#8a7258", roughness: 0.9, side: THREE.DoubleSide });
  const max = 90;
  const hulls = new THREE.InstancedMesh(hull, plank, max);
  const logs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.15, 3.6, 6).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#8d7350", roughness: 1 }), max * 60);
  const casks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 10, 8).scale(0.9, 0.9, 1.25), new THREE.MeshStandardMaterial({ map: s.tex.wood, color: "#8c6a48", roughness: 0.9 }), max * 30);
  const masts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.14, 11, 7).translate(0, 5.5, 0), new THREE.MeshStandardMaterial({ color: "#7d6549", roughness: 1 }), max);
  const o = new THREE.Object3D();
  const base = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  let [n, nl, nc, nm] = [0, 0, 0, 0];
  // First those moored along the quays, bow to stern, then those out on the river.
  const berths = plan.streets
    .filter((q) => q.kind === "quay")
    .flatMap((q) => Array.from({ length: Math.floor(lengthOf(q.pts) / 31) }, (_, i) => along(q.pts, 16 + i * 31)))
    .flatMap(({ p, dir }) => [-1, 1].map((k) => ({ p: [p[0] + dir[1] * k * 5, p[1] - dir[0] * k * 5] as XY, dir })))
    .filter(({ p, dir }) => [-11, 0, 11].every((t) => insidePolygon([p[0] + dir[0] * t, p[1] + dir[1] * t], plan.water)));
  for (let tries = 0; tries < 4000 && n < max; tries++) {
    const berth = berths[tries];
    if (berth && r() < 0.2) continue;
    const p: XY = berth ? berth.p : [-760 + r() * 1300, -1650 + r() * 1700];
    if (!berth && ![[0, 0], [13, 13], [-13, -13], [9, -9], [-9, 9]].every(([x, y]) => insidePolygon([p[0] + x, p[1] + y], plan.water))) continue;
    o.position.set(p[0], 0.1, -p[1]);
    o.rotation.set(0, 0.66 + (r() - 0.5) * 0.3 + (r() < 0.5 ? Math.PI : 0), 0);
    if (berth) o.rotation.y = Math.atan2(berth.dir[0], -berth.dir[1]) + (r() - 0.5) * 0.06;
    o.scale.setScalar(0.75 + r() * 0.5);
    o.updateMatrix();
    base.copy(o.matrix);
    hulls.setMatrixAt(n++, base);
    const put = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, turn = 0) => {
      o.position.set(x, y, z);
      o.rotation.set(0, turn, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      mesh.setMatrixAt(i, local.multiplyMatrices(base, o.matrix));
    };
    const load = r();
    if (load < 0.5) for (let row = 0; row < 5; row++) for (let i = 0; i < 12; i++) put(logs, nl++, (r() - 0.5) * 0.2, 1.1 + row * 0.27, -3.4 + i * 0.58 + (row % 2) * 0.27);
    else if (load < 0.85) for (let row = 0; row < 3; row++) for (let i = 0; i < 7; i++) put(casks, nc++, -1.2 + row * 1.2, 1.35, -4 + i * 1.35);
    if (r() < 0.45) put(masts, nm++, 0, 0.6, 5);
  }
  hulls.count = n;
  logs.count = nl;
  casks.count = nc;
  masts.count = nm;
  for (const mesh of [hulls, logs, casks, masts]) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, reaches: [reach(logs, 600), reach(casks, 600)] };
}
