/**
 * Ground of the Paris 1789 walk: one plane whose shader lays setts, trodden earth, garden beds and meadow by
 * mask, and ribbons along each surveyed street carrying the setts in courses across it with the gutter in the
 * middle (Paris streets then had no pavements). The dry ditch of the fortress is cut out of the plane.
 */
import * as THREE from "three";
import { SQUARE, SQUARE_MID, BOUNDS, COURTS, CELL, Cell, FORTRESS, GRID, HALF_WIDTH, builtDistance, fromFortress, type Ground } from "./logic.ts";
import { HASH, metric, type Surfaces } from "./surfaces.ts";
import type { Plan, Street, XY } from "./types.ts";

const W = 2048;
const paved = (s: Street) => s.kind !== "boulevard" && s.kind !== "quay" && s.kind !== "gate";

/** R = way, G = paved with setts; drawn smooth, then cut crisp in the shader. */
function wayMask(plan: Plan): THREE.Texture {
  const span = BOUNDS.east - BOUNDS.west;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = Math.round((W * (BOUNDS.north - BOUNDS.south)) / span);
  const g = c.getContext("2d")!;
  const k = W / span;
  const P = (p: XY): [number, number] => [(p[0] - BOUNDS.west) * k, (BOUNDS.north - p[1]) * k];
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, c.height);
  g.lineCap = g.lineJoin = "round";
  for (const pass of [false, true])
    for (const s of plan.streets) {
      if (paved(s) !== pass) continue;
      g.strokeStyle = pass ? "#ff0" : "#f00";
      g.lineWidth = (HALF_WIDTH[s.kind] * 2 + 1.4) * k;
      g.beginPath();
      s.pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
      g.stroke();
    }
  g.fillStyle = "#f00";
  g.beginPath();
  plan.island.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
  g.fill();
  for (const [u0, u1, v0, v1] of COURTS) {
    g.beginPath();
    ([[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as XY[]).forEach(([u, v], i) => (i ? g.lineTo(...P(fromFortress(u, v))) : g.moveTo(...P(fromFortress(u, v)))));
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

/** R = metres to the nearest building / 24. */
function yardMask(ground: Ground): THREE.Texture {
  const d = builtDistance(ground);
  const px = new Uint8Array(d.length);
  for (let i = 0; i < d.length; i++) px[i] = Math.min(255, (d[i] / 24) * 255);
  const t = new THREE.DataTexture(px, GRID.nx, GRID.ny, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export function buildGround(plan: Plan, ground: Ground, s: Surfaces): { group: THREE.Group; material: THREE.Material } {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.96 });
  mat.onBeforeCompile = (shader) => {
    const a = (FORTRESS.turnDeg * Math.PI) / 180;
    Object.assign(shader.uniforms, {
      tWay: { value: wayMask(plan) },
      tYard: { value: yardMask(ground) },
      tSetts: { value: s.tex.setts },
      tSettsN: { value: s.tex["setts-n"] },
      tEarth: { value: s.tex.earth },
      tEarthN: { value: s.tex["earth-n"] },
      tGrass: { value: s.tex.grass },
      uBox: { value: new THREE.Vector4(BOUNDS.west, BOUNDS.south, BOUNDS.east - BOUNDS.west, BOUNDS.north - BOUNDS.south) },
      uGrid: { value: new THREE.Vector2(GRID.nx * CELL, GRID.ny * CELL) },
      uFort: { value: new THREE.Vector4(FORTRESS.at[0], FORTRESS.at[1], Math.sin(a), Math.cos(a)) },
      uSquare: { value: new THREE.Vector4(...SQUARE_MID, (Math.hypot(SQUARE[3][0] - SQUARE[0][0], SQUARE[3][1] - SQUARE[0][1]) / 2) * 0.86, Math.atan2(SQUARE[3][1] - SQUARE[0][1], SQUARE[3][0] - SQUARE[0][0])) },
      uHalf: { value: new THREE.Vector2(FORTRESS.long / 2 + FORTRESS.ditch, FORTRESS.wide / 2 + FORTRESS.ditch) },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPlan;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlan = vec2((modelMatrix * vec4(position, 1.0)).x, -(modelMatrix * vec4(position, 1.0)).z);");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vPlan;
uniform sampler2D tWay, tYard, tSetts, tSettsN, tEarth, tEarthN, tGrass;
uniform vec4 uBox, uFort, uSquare; uniform vec2 uGrid, uHalf;
vec3 gN;
${HASH}`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
{
  vec2 p = vPlan;
  vec2 d = p - uFort.xy;
  vec2 uv = vec2(d.x * uFort.z + d.y * uFort.w, d.x * uFort.w - d.y * uFort.z);
  if (all(lessThan(abs(uv), uHalf))) discard;
  vec2 m = (p - uBox.xy) / uBox.zw;
  bool off = any(lessThan(m, vec2(0.0))) || any(greaterThan(m, vec2(1.0)));
  vec4 way = off ? vec4(0.0) : texture2D(tWay, m);
  float near = off ? 24.0 : texture2D(tYard, (p - uBox.xy) / uGrid).r * 24.0;
  float n = vnoise(p * 0.6) * 0.6 + vnoise(p * 2.7) * 0.4;

  vec3 earth = mix(texture2D(tEarth, p / 3.1).rgb, texture2D(tEarth, p.yx / 7.7 + 0.3).rgb, 0.4);
  vec3 earthN = texture2D(tEarthN, p / 3.1).xyz * 2.0 - 1.0;
  vec3 grass = mix(texture2D(tGrass, p / 2.3).rgb, texture2D(tGrass, p.yx / 6.1).rgb, 0.45);
  float big = vnoise(p * 0.021), mid = vnoise(p * 0.11 + 5.0);
  grass *= mix(vec3(0.72, 0.78, 0.66), vec3(1.2, 1.1, 0.86), mid);

  // Plots of 30 to 40 m: kitchen beds in rows, orchard grass, turned soil, stubble.
  float ang = floor(vnoise(p * 0.004) * 5.0) * 0.6;
  vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p;
  vec2 cell = floor(q / vec2(34.0, 27.0)), inC = fract(q / vec2(34.0, 27.0)) * vec2(34.0, 27.0);
  float k = h21(cell + 3.7);
  float edge = min(min(inC.x, 34.0 - inC.x), min(inC.y, 27.0 - inC.y));
  vec3 land = grass;
  float high = smoothstep(200.0, 900.0, length(vViewPosition));
  vec3 landN = vec3(0.0, 0.0, 1.0);
  if (k > 0.42) {
    float period = k > 0.8 ? 0.8 : 1.6;
    float ph = q.x / period;
    float fade = 1.0 - smoothstep(0.25, 0.7, fwidth(ph));
    // Plants stand in the rows one by one, round-headed and ragged; further off they close into stripes.
    vec2 sp = vec2(ph, q.y / (period * 0.5));
    vec2 pid = floor(sp), pin = fract(sp) - 0.5;
    pin += 0.22 * (vec2(h21(pid), h21(pid + 9.1)) - 0.5) + 0.18 * (vec2(vnoise(q * 9.0), vnoise(q * 9.0 + 40.0)) - 0.5);
    float head = 1.0 - smoothstep(0.24, 0.42, length(pin) / (0.75 + 0.45 * h21(pid + 3.0)));
    float row = mix(0.55, mix(smoothstep(0.18, 0.42, abs(fract(ph) - 0.5)) * 0.8, head, 1.0 - smoothstep(0.03, 0.1, fwidth(ph))), fade);
    float bed = h21(cell * 7.0 + floor(q.y / 6.5));
    vec3 leaf = mix(vec3(0.2, 0.3, 0.1), vec3(0.42, 0.5, 0.22), bed) * (0.35 + 1.1 * texture2D(tGrass, q / 0.9).g * 2.2) * mix(0.6, 1.1, head);
    vec3 soil = earth * vec3(0.62, 0.54, 0.46);
    float cover = k > 0.8 ? 0.35 : 0.85;
    land = mix(soil, leaf, row * max(cover, 0.7 * head) * smoothstep(0.25, 0.5, vnoise(q * 0.8) + 0.25));
    landN = normalize(vec3(pin * 1.8 * head * fade, 1.0));
    float path = min(edge, abs(mod(q.y, 6.5) - 3.25) < 3.0 ? 9.0 : 0.0);
    land = mix(earth * 0.92, land, smoothstep(0.3, 0.6, path));
  } else if (k < 0.1) land = mix(earth * vec3(1.05, 0.98, 0.8), grass * vec3(1.35, 1.2, 0.8), 0.5 + 0.3 * mid);
  land = mix(grass * 0.75, land, max(smoothstep(0.4, 1.1, edge), high));
  // From far up the plots settle towards one summer green, as they do through a mile of air.
  land = mix(land, mix(vec3(0.17, 0.2, 0.075), vec3(0.27, 0.26, 0.12), big), 0.55 * high);

  // The Place Royale: gravel, and four mown lawns within the railing, parted by walks.
  vec2 sq0 = p - uSquare.xy;
  vec2 pr = abs(vec2(sq0.x * cos(uSquare.w) + sq0.y * sin(uSquare.w), sq0.y * cos(uSquare.w) - sq0.x * sin(uSquare.w)));
  float inside = max(pr.x, pr.y) - uSquare.z;
  if (inside < 9.0) {
    float lawn = min(min(pr.x, pr.y) - 3.0, min(-inside - 6.5, length(sq0) - 11.0));
    float mown = step(0.5, fract((pr.x + pr.y) / 5.0));
    vec3 gravel = earth * vec3(1.1, 1.08, 1.05);
    land = mix(gravel, grass * (0.92 + 0.13 * mown), smoothstep(-0.12, 0.12, lawn + (n - 0.5) * 0.25));
    land *= mix(1.0, 0.72, smoothstep(0.3, 0.0, abs(lawn)));
    landN = lawn > 0.0 ? vec3(0.0, 0.0, 1.0) : earthN;
  }

  // Yards round the buildings are trodden earth, wearing out into the gardens.
  float yard = 1.0 - smoothstep(4.0, 9.0, near + (n - 0.5) * 6.0);
  vec3 col = mix(land, earth * 0.95, yard);
  gN = normalize(mix(landN, earthN, yard));

  float wayK = smoothstep(0.42, 0.58, way.r + (n - 0.5) * 0.14);
  float setK = smoothstep(0.42, 0.58, way.g + (n - 0.5) * 0.1);
  vec3 road = earth * mix(0.86, 1.12, mid);
  col = mix(col, road, wayK);
  gN = normalize(mix(gN, earthN, wayK));
  // Trodden ground up close: grit, pebbles and straw.
  float fine = 1.0 - smoothstep(0.02, 0.09, max(fwidth(p.x), fwidth(p.y)));
  float bare = max(yard, wayK) * fine;
  float peb = vnoise(p * 41.0) * vnoise(p * 23.0 + 4.0);
  col *= 1.0 + bare * (0.5 * (vnoise(p * 33.0) - 0.5) + 0.42 * smoothstep(0.5, 0.62, peb) - 0.22 * smoothstep(0.42, 0.5, peb) * (1.0 - smoothstep(0.5, 0.56, peb)));
  vec2 sq = mat2(0.8, -0.6, 0.6, 0.8) * p;
  col = mix(col, vec3(0.42, 0.34, 0.17), bare * 0.6 * smoothstep(0.84, 0.9, vnoise(sq * vec2(7.0, 95.0))) * smoothstep(0.45, 0.7, vnoise(p * 0.5)));
  vec3 st = texture2D(tSetts, p / 2.88).rgb * mix(0.85, 1.1, mid);
  col = mix(col, st, setK);
  gN = normalize(mix(gN, texture2D(tSettsN, p / 2.88).xyz * 2.0 - 1.0, setK));

  // Contact shade at the foot of the buildings.
  col *= mix(0.6, 1.0, smoothstep(0.0, 3.2, near));
  
  diffuseColor.rgb = col;
}
`,
      )
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(gN.x, gN.z, -gN.y, 0.0)).xyz);");
  };
  // Many small faces: on two kilometre-long triangles the depth drifts by centimetres and swallows feet.
  const plane = new THREE.PlaneGeometry(14000, 14000, 160, 160).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(plane, mat);
  mesh.position.set(450, 0, 600);
  mesh.receiveShadow = true;
  group.add(mesh);
  group.add(streets(plan, ground, s));
  return { group, material: mat };
}

/** Street ribbons: u across (metres from the middle), v along. */
function streets(plan: Plan, ground: Ground, s: Surfaces): THREE.Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const half: number[] = [];
  const idx: number[] = [];
  const order = plan.streets.filter(paved).sort((a, b) => HALF_WIDTH[a.kind] - HALF_WIDTH[b.kind]);
  order.forEach((street, n) => {
    const hw = HALF_WIDTH[street.kind] + 0.7;
    const y = 0.015 + (n / order.length) * 0.03;
    // Walk the line in short steps so the ribbon can stop where it would run over water or the fortress.
    let v = 0;
    for (let i = 1; i < street.pts.length; i++) {
      const [ax, ay] = street.pts[i - 1];
      const [bx, by] = street.pts[i];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.2) continue;
      const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
      if (street.kind !== "bridge" && ground.at([(ax + bx) / 2, (ay + by) / 2]) === Cell.Water) continue;
      const base = pos.length / 3;
      for (const [t, vv] of [[0, v], [len, v + len]])
        for (const side of [-1, 1]) {
          pos.push(ax + ux * t + uy * side * hw, y, -(ay + uy * t - ux * side * hw));
          uv.push(side * hw, vv);
          half.push(hw);
        }
      idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
      v += len;
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("aHalf", new THREE.Float32BufferAttribute(half, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: metric(s.tex.setts, 2.88), normalMap: metric(s.tex["setts-n"], 2.88), roughness: 0.82, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tEarth = { value: s.tex.earth };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aHalf;\nvarying vec2 vWay;\nvarying float vHalf;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvWay = uv;\nvHalf = aHalf;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D tEarth;\nvarying vec2 vWay;\nvarying float vHalf;\nfloat gWet;\n${HASH}`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `#include <map_fragment>
{
  float u = vWay.x, v = vWay.y, e = vHalf - abs(u);
  float n = vnoise(vWay * 0.55) * 0.6 + vnoise(vWay * 2.3) * 0.4;
  vec3 mud = mix(texture2D(tEarth, vWay / 3.1).rgb, texture2D(tEarth, vWay.yx / 7.0).rgb, 0.4) * vec3(0.72, 0.66, 0.58);
  float gutter = 1.0 - smoothstep(0.16, 0.42, abs(u + (vnoise(vec2(v * 0.35, 3.0)) - 0.5) * 0.3));
  float silt = max(smoothstep(1.7, 0.2, e + (n - 0.5) * 2.0) * 0.85, smoothstep(0.5, 0.75, n) * 0.5);
  float ruts = smoothstep(0.35, 0.1, abs(abs(u) - 0.95)) * step(3.0, vHalf);
  vec3 c = diffuseColor.rgb * mix(0.84, 1.16, vnoise(vWay * 0.23));
  c = mix(c, mud, silt);
  c *= 1.0 + 0.12 * ruts;
  c = mix(c, vec3(0.075, 0.068, 0.058), gutter * 0.8);
  c *= mix(0.5, 1.0, smoothstep(0.3, 2.6, e));
  gWet = max(gutter, smoothstep(0.72, 0.8, vnoise(vWay * 0.4 + 7.0)) * (1.0 - smoothstep(1.2, 2.2, abs(u))));
  diffuseColor.rgb = mix(c, c * 0.62, gWet * 0.7);
}
`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.42, gWet);");
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
