/**
 * The people of the Paris 1789 walk: five sculpted figures (scripts/paris-1789/bake-people.py), each in
 * four weights by distance, instanced with their own cloth colours and walking on the GPU. aPose = (gait phase, stride 0..1,
 * raised arm 0..1, colour seed).
 */
import * as THREE from "three";
import { HASH } from "./surfaces.ts";

export const FIGURES = 5;
const WEIGHTS = 4;
/** At most this many of each figure in full detail. */
const NEAR = 8;
export interface Person {
  kind: number;
  seed: number;
}

const POSE = /* glsl */ `
  float tag = aTag.x * 255.0 + 0.5;
  float limb = floor(tag / 16.0);
  vRegion = floor(mod(tag, 16.0));
  vShade = aTag.y;
  vSeed = aPose.w;
  float swing = sin(aPose.x + (limb == 1.0 || limb == 4.0 ? 0.0 : 3.14159)) * aPose.y;
  float ang = 0.0; float hinge = 0.88;
  if (limb == 1.0 || limb == 2.0) ang = swing * 0.42;
  else if (limb == 3.0 || limb == 4.0) { hinge = 1.31; ang = swing * 0.36; if (limb == 4.0) ang = mix(ang, -2.55 + 0.25 * sin(aPose.x * 0.7), aPose.z); }
  float ca = cos(ang), sa = sin(ang);
  mat2 rot = mat2(ca, -sa, sa, ca);
`;
const MOVE = /* glsl */ `
  if (ang != 0.0) { vec2 q = rot * vec2(transformed.y - hinge, transformed.z); transformed.y = q.x + hinge; transformed.z = q.y; }
  transformed.y += abs(cos(aPose.x)) * 0.03 * aPose.y;
  transformed.y *= 0.96 + 0.08 * fract(aPose.w * 7.31);
  transformed.xz *= 0.96 + 0.12 * fract(aPose.w * 3.77);
`;
const HEAD = "attribute vec2 aTag;\nattribute vec4 aPose;\nflat varying float vRegion;\nvarying float vShade;\nflat varying float vSeed;\n";

function material(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.88, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${HEAD}\nvarying vec3 vBody;`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${POSE}\nif (ang != 0.0) { vec2 nq = rot * objectNormal.yz; objectNormal.y = nq.x; objectNormal.z = nq.y; }`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvBody = position;\n${MOVE}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
flat varying float vRegion, vSeed; varying float vShade; varying vec3 vBody;
${HASH}
vec3 hexc(int h) { vec3 c = vec3(float((h >> 16) & 255), float((h >> 8) & 255), float(h & 255)) / 255.0; return pow(c, vec3(2.2)); }
vec3 pick(float k, int a, int b, int c, int d, int e, int f) { int i = int(floor(k * 6.0)); return hexc(i == 0 ? a : i == 1 ? b : i == 2 ? c : i == 3 ? d : i == 4 ? e : f); }
`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
{
  int r = int(vRegion + 0.5);
  float k1 = h11(vSeed + 0.13), k2 = h11(vSeed + 1.7), k3 = h11(vSeed + 2.9);
  bool guard = GUARD == 1;
  vec3 c;
  if (r == 0) c = pick(k3, 0xc99877, 0xd9ab8b, 0xb98563, 0xe0b898, 0xa8734f, 0xcf9f7e);
  else if (r == 1) c = guard ? hexc(0x25375f) : pick(k1, 0x5a4a38, 0x36465c, 0x6f6557, 0x3f4a38, 0x6b3d30, 0x2f2d2c);
  else if (r == 2) c = guard ? hexc(0xe0d9c8) : pick(k2, 0xb9a882, 0x7d5a46, 0xcabd9f, 0x5f6b5a, 0x8c3a30, 0xa3a08f);
  else if (r == 3) c = guard ? hexc(0xe0d9c8) : pick(k3, 0x5b5145, 0x7c7058, 0x3f434b, 0x8d8468, 0x4b3a2e, 0x6b6f72);
  else if (r == 4) c = hexc(0xd8d0bd) * (0.82 + 0.25 * k2);
  else if (r == 5) c = hexc(0x2b2320);
  else if (r == 6) c = mix(hexc(0x211f1f), hexc(0x4a3b2c), step(0.6, k2));
  else if (r == 7) c = guard ? hexc(0xc9c2b4) : pick(k2, 0x3a2a1e, 0x5b4129, 0x241d19, 0x7a6a58, 0x8a6a42, 0xb8b0a2);
  else if (r == 8) c = pick(k1, 0x6a4a3a, 0x3d5068, 0x7b3b35, 0x5d6048, 0x8b7a58, 0x4a4352);
  else if (r == 9) c = pick(k2, 0xc9bfa8, 0x8fa0ae, 0xb7a98a, 0xd3ccba, 0x7d8a74, 0xa89078);
  else if (r == 10) c = hexc(0x7a5c3a);
  else if (r == 11) c = KIND == 1 ? pick(k2, 0x5b4636, 0x6d6658, 0x3d4a5a, 0x8a3530, 0x4a4a3c, 0x7a5a40) : hexc(0x99302a);
  else c = hexc(0x8d8b84);
  // Striped skirts and stockings, woollen nap, a little dirt at the hem.
  if (r == 8 && k3 > 0.45) c *= 0.72 + 0.5 * smoothstep(-0.2, 0.2, sin(atan(vBody.x, vBody.z) * 46.0));
  if (r == 3 && KIND == 1 && k3 > 0.4) c = mix(c, hexc(0xcfc6b0), 0.55 * smoothstep(0.1, 0.3, sin(vBody.x * 190.0)));
  if (r != 0 && r != 12) c *= 0.86 + 0.28 * vnoise(vBody.xy * vec2(60.0, 45.0) + vBody.z * 50.0);
  float fy = vBody.y - (KIND == 2 ? 1.46 : 1.52);
  if (r == 0 && fy > -0.13) {
    // The face, painted on the sculpted head: flushed cheeks and nose, eyes, brows, lips, a day's beard.
    float ax = abs(vBody.x), front = smoothstep(0.045, 0.075, vBody.z);
    float px = max(0.0012, fwidth(vBody.x) + fwidth(vBody.y));
    c = mix(c, c * vec3(1.1, 0.74, 0.68), front * 0.55 * smoothstep(0.03, 0.006, length(vec2(ax - 0.037, fy + 0.018))));
    c = mix(c, c * vec3(1.08, 0.78, 0.72), front * 0.4 * smoothstep(0.02, 0.005, length(vec2(ax, fy + 0.012))));
    if (KIND != 2) c = mix(c, c * vec3(0.72, 0.7, 0.72), front * 0.5 * k1 * smoothstep(-0.03, -0.05, fy + ax * 0.25));
    vec2 e = vec2(ax - 0.0285, fy - 0.0155);
    float lid = length(e / vec2(0.0125, 0.0068));
    c = mix(c, c * 0.55, front * smoothstep(1.9, 1.0, lid) * 0.7);
    c = mix(c, vec3(0.62, 0.58, 0.52), front * smoothstep(1.0 + px * 80.0, 1.0 - px * 80.0, lid));
    vec3 iris = k2 < 0.6 ? vec3(0.06, 0.035, 0.02) : vec3(0.1, 0.14, 0.17);
    c = mix(c, iris, front * smoothstep(0.0056 + px, 0.0056 - px, length(e)) * step(lid, 1.15));
    c = mix(c, vec3(0.03, 0.02, 0.015), front * smoothstep(0.0022 + px, 0.0, abs(e.y - 0.0062 + 28.0 * e.x * e.x)) * step(abs(e.x), 0.014));
    vec3 hairc = KIND == 3 ? vec3(0.16, 0.1, 0.06) : vec3(0.09, 0.05, 0.03);
    c = mix(c, hairc, front * 0.75 * smoothstep(0.0034 + px, 0.0012, abs(fy - 0.038 + 14.0 * (ax - 0.028) * (ax - 0.028))) * smoothstep(0.047, 0.04, ax) * smoothstep(0.009, 0.015, ax));
    float lip = length(vec2(ax / 0.021, (fy + 0.0475) / 0.0078));
    c = mix(c, c * vec3(0.95, 0.52, 0.48), front * 0.8 * smoothstep(1.2, 0.75, lip));
    c = mix(c, vec3(0.09, 0.03, 0.025), front * 0.7 * smoothstep(0.0013 + px, 0.0, abs(fy + 0.047)) * smoothstep(0.021, 0.016, ax));
  }
  c *= mix(vec3(0.62, 0.56, 0.48), vec3(1.0), smoothstep(0.0, 0.45, vBody.y));
  diffuseColor.rgb = c * mix(0.35, 1.0, vShade);
}
`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = int(vRegion + 0.5) == 12 ? 0.35 : int(vRegion + 0.5) == 0 ? 0.6 : 0.92;");
  };
  return mat;
}

function depthMaterial(): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial();
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${HEAD}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${POSE}\n${MOVE}`);
  };
  return mat;
}

export interface People {
  group: THREE.Group;
  begin(): void;
  /** Queue one figure for this frame. */
  put(person: Person, x: number, y: number, yaw: number, phase: number, stride: number, raise: number): void;
  end(): void;
  eye: THREE.Vector3;
  /** What the camera takes in; set before the figures are queued. */
  view: THREE.Frustum;
}

export async function loadPeople(max: number, reach: number): Promise<People> {
  const buf = await (await fetch("/models/paris-1789/people.bin")).arrayBuffer();
  const data = new DataView(buf);
  const n = data.getUint32(0, true);
  let at = 4 + n * 8;
  const group = new THREE.Group();
  const depth = depthMaterial();
  const meshes: THREE.InstancedMesh[] = [];
  const poses: THREE.InstancedBufferAttribute[] = [];
  for (let i = 0; i < n; i++) {
    const nv = data.getUint32(4 + i * 8, true);
    const ni = data.getUint32(8 + i * 8, true);
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(nv * 3);
    const nor = new Float32Array(nv * 3);
    const tag = new Uint8Array(nv * 2);
    for (let v = 0; v < nv; v++) {
      const o = at + v * 12;
      for (let k = 0; k < 3; k++) {
        p[v * 3 + k] = data.getInt16(o + k * 2, true) / 1000;
        nor[v * 3 + k] = data.getInt8(o + 6 + k) / 127;
      }
      tag[v * 2] = data.getUint8(o + 9);
      tag[v * 2 + 1] = data.getUint8(o + 10);
    }
    at += nv * 12;
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("aTag", new THREE.BufferAttribute(tag, 2, true));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.slice(at, at + ni * 2)), 1));
    at += ni * 2 + (4 - ((ni * 2) % 4)) % 4;
    const cap = i % WEIGHTS === 0 ? NEAR : max;
    const pose = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    pose.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aPose", pose);
    const mat = material();
    mat.defines = { ...mat.defines, KIND: Math.floor(i / WEIGHTS), GUARD: Math.floor(i / WEIGHTS) === 3 ? 1 : 0 };
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.customDepthMaterial = depth;
    mesh.castShadow = i % WEIGHTS < 3;
    mesh.receiveShadow = i % WEIGHTS < 3;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.push(mesh);
    poses.push(pose);
  }
  const eye = new THREE.Vector3();
  const view = new THREE.Frustum();
  const body = new THREE.Sphere(new THREE.Vector3(), 4);
  const count = new Array<number>(n).fill(0);
  return {
    group,
    eye,
    view,
    begin: () => count.fill(0),
    put(person, x, y, yaw, phase, stride, raise) {
      const d = Math.hypot(x - eye.x, eye.y, y + eye.z);
      if (d > reach) return;
      // Out of the picture, and too far for its shadow to fall into it.
      body.center.set(x, 1, -y);
      if (!view.intersectsSphere(body)) return;
      let i = person.kind * WEIGHTS;
      if (d > 62) i += 3;
      else if (d > 17) i += 2;
      else if (d > 8 || count[i] >= NEAR) i++;
      const k = count[i];
      if (k >= meshes[i].instanceMatrix.count) return;
      count[i]++;
      const m = meshes[i].instanceMatrix.array as Float32Array;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      m.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, 0.03, -y, 1], k * 16);
      (poses[i].array as Float32Array).set([phase, stride, raise, person.seed], k * 4);
    },
    end() {
      meshes.forEach((mesh, i) => {
        mesh.count = count[i];
        mesh.visible = count[i] > 0;
        for (const a of [mesh.instanceMatrix, poses[i]]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, count[i] * a.itemSize);
          a.needsUpdate = true;
        }
      });
    },
  };
}
