/**
 * Surfaces for the Paris 1789 walk: loads the baked textures (scripts/paris-1789/bake-textures.py) and builds
 * the masonry material shared by houses, dormers, chimneys, garden walls and landmarks.
 *
 * Everything is mapped in metres. The masonry shader takes the size of a block from its instance matrix, so a
 * window keeps its real size on any house; one bay of the facade sheet is 2.6 m wide and 3.1 m high.
 */
import * as THREE from "three";

const DIR = "/images/paris-1789/";

/** What a masonry block is; read by the shader from aLook.w. */
export const Kind = { House: 0, Dormer: 1, Rubble: 2, Landmark: 3, Chimney: 4, Yard: 5, Stone: 6 } as const;

export interface Surfaces {
  tex: Record<TextureName, THREE.Texture>;
  bays: THREE.DataArrayTexture;
  bayDetail: THREE.DataArrayTexture;
}

const COLOUR = ["setts", "ashlar", "rubble", "slate", "tile", "earth", "grass", "plaster", "wood", "leaves", "sky"] as const;
const NORMAL = ["setts-n", "ashlar-n", "rubble-n", "slate-n", "tile-n", "earth-n", "plaster-n", "water-n"] as const;
type TextureName = (typeof COLOUR)[number] | (typeof NORMAL)[number];

const image = (name: string) => new THREE.ImageLoader().loadAsync(`${DIR}${name}.webp`);

/** The three facade sheets (colour, normal + occlusion, masks), cut into one layer per bay. */
async function loadBays(): Promise<[THREE.DataArrayTexture, THREE.DataArrayTexture]> {
  const sheets = await Promise.all(["bays", "bays-n", "bays-m"].map(image));
  const size = 512;
  const layers = 12;
  const [colour, normal, mask] = sheets.map((img) => {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    return (layer: number) => g.getImageData((layer % 4) * size, Math.floor(layer / 4) * size, size, size).data;
  });
  const a = new Uint8Array(size * size * 4 * layers);
  const b = new Uint8Array(size * size * 4 * layers);
  for (let layer = 0; layer < layers; layer++) {
    const [c, n, m] = [colour(layer), normal(layer), mask(layer)];
    const base = layer * size * size * 4;
    for (let i = 0; i < size * size * 4; i += 4) {
      a[base + i] = c[i];
      a[base + i + 1] = c[i + 1];
      a[base + i + 2] = c[i + 2];
      a[base + i + 3] = m[i]; // wall
      b[base + i] = n[i];
      b[base + i + 1] = n[i + 1];
      b[base + i + 2] = m[i + 2]; // height
      // Painted wood high, glass low, everything else in the middle, so the two never blend into each other.
      const deep = m[i + 2] > 66 && m[i + 2] < 86 && m[i] < 40 && m[i + 1] < 40 && c[i] < 96;
      b[base + i + 3] = deep ? 0 : 128 + (m[i + 1] >> 1);
    }
  }
  const make = (data: Uint8Array, colorSpace: string) => {
    const t = new THREE.DataArrayTexture(data, size, size, layers);
    t.format = THREE.RGBAFormat;
    t.colorSpace = colorSpace as THREE.ColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  return [make(a, THREE.SRGBColorSpace), make(b, THREE.NoColorSpace)];
}

export async function loadSurfaces(): Promise<Surfaces> {
  const names = [...COLOUR, ...NORMAL];
  const [images, [bays, bayDetail]] = await Promise.all([Promise.all(names.map(image)), loadBays()]);
  const tex = {} as Record<TextureName, THREE.Texture>;
  names.forEach((name, i) => {
    const t = new THREE.Texture(images[i]);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = (COLOUR as readonly string[]).includes(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.needsUpdate = true;
    tex[name] = t;
  });
  tex.sky.wrapT = THREE.ClampToEdgeWrapping;
  tex.leaves.wrapS = tex.leaves.wrapT = THREE.ClampToEdgeWrapping;
  return { tex, bays, bayDetail };
}

/** A square texture repeated every `metres` over uv given in metres. */
export function metric(t: THREE.Texture, metres: number): THREE.Texture {
  const c = t.clone();
  c.repeat.set(1 / metres, 1 / metres);
  c.needsUpdate = true;
  return c;
}

export const HASH = /* glsl */ `
float h11(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
`;

/**
 * Instanced blocks and roofs mapped in metres. Vertex part: from the instance matrix take the size, the local
 * metric position and the flat face's own axes (along, up the slope).
 */
const FACE_VERTEX = /* glsl */ `
  vec3 iSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec3 mPos = position * iSize;
  vec3 mNor = normalize(normal / iSize);
  vec3 mTan = abs(mNor.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), mNor));
  vec3 mUp = cross(mNor, mTan);
  mat3 iRot = mat3(instanceMatrix[0].xyz / iSize.x, instanceMatrix[1].xyz / iSize.y, instanceMatrix[2].xyz / iSize.z);
  vF = vec2(dot(mPos, mTan), dot(mPos, mUp));
  vSize = iSize;
  vLocal = mNor;
  vTan = normalMatrix * (iRot * mTan);
  vBit = normalMatrix * (iRot * mUp);
  vLook = aLook;
`;

const FACE_VARYINGS = /* glsl */ `
varying vec2 vF;
varying vec3 vSize;
varying vec3 vLocal;
varying vec3 vTan;
varying vec3 vBit;
flat varying vec4 vLook;
`;

type Patch = Parameters<THREE.Material["onBeforeCompile"]>[0];

function patchFaces(shader: Patch, head: string, colour: string, normal: string, rough: string, light = "") {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nattribute vec4 aLook;\n${FACE_VARYINGS}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${FACE_VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${FACE_VARYINGS}\n${HASH}\n${head}`)
    .replace("#include <map_fragment>", colour)
    .replace("#include <roughnessmap_fragment>", `float roughnessFactor = roughness;\n${rough}`)
    .replace("#include <normal_fragment_maps>", normal)
    .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${light}`);
}

/** Walls of every kind. aLook = (seed 0..1, style, storeys, Kind). Instance colour = the wash on the plaster. */
export function masonryMaterial(s: Surfaces): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.94 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      tBays: { value: s.bays },
      tBayN: { value: s.bayDetail },
      tPlaster: { value: s.tex.plaster },
      tPlasterN: { value: s.tex["plaster-n"] },
      tAshlar: { value: s.tex.ashlar },
      tAshlarN: { value: s.tex["ashlar-n"] },
      tRubble: { value: s.tex.rubble },
      tRubbleN: { value: s.tex["rubble-n"] },
    });
    patchFaces(
      shader,
      /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tBays, tBayN;
uniform sampler2D tPlaster, tPlasterN, tAshlar, tAshlarN, tRubble, tRubbleN;
const vec2 BAY = vec2(2.6, 3.1);
vec3 surfN; float surfGlass; float surfShade; vec4 bayB; vec3 bayAt; vec2 bayDx, bayDy;
`,
      /* glsl */ `
{
  float seed = vLook.x, style = vLook.y, floors = vLook.z, kind = vLook.w;
  vec3 wash = diffuseColor.rgb;
  bool front = abs(vLocal.z) > 0.5;
  bool faceUp = vLocal.y > 0.5;
  float W = front ? vSize.x : vSize.z, H = vSize.y;
  vec2 f = vec2(vF.x + W * 0.5, vF.y);
  vec2 at = f + seed * vec2(37.0, 11.0);
  vec2 fdx = dFdx(vF), fdy = dFdy(vF);
  surfN = vec3(0.0, 0.0, 1.0); surfGlass = 0.0; surfShade = 1.0;
  bayB = vec4(0.5, 0.5, 0.7, 0.5); bayAt = vec3(0.0, 0.0, -1.0);

  // The bare wall.
  vec3 pl = texture2D(tPlaster, at / 3.0).rgb;
  float blot = texture2D(tPlaster, at / 13.0).g;
  float streak = texture2D(tPlaster, vec2(at.x / 2.4, at.y / 26.0)).g;
  float soot = vnoise(at * vec2(0.5, 0.13)) * 0.6 + vnoise(at * vec2(1.7, 0.3)) * 0.4;
  vec3 wall = wash * pl * 1.34 * mix(0.88, 1.06, smoothstep(0.62, 0.95, blot)) * mix(0.78, 1.06, smoothstep(0.2, 0.75, soot));
  vec3 wn = texture2D(tPlasterN, at / 3.0).xyz * 2.0 - 1.0;
  bool stone = kind == ${Kind.Landmark}.0 || kind == ${Kind.Stone}.0 || (kind == 0.0 && style > 0.78);
  if (stone) {
    vec3 st = texture2D(tAshlar, at / 4.8).rgb;
    wall = st * mix(vec3(1.0), wash * 1.25, 0.6) * mix(0.8, 1.08, smoothstep(0.6, 0.95, blot)) * mix(0.8, 1.05, smoothstep(0.6, 0.95, streak));
    wn = texture2D(tAshlarN, at / 4.8).xyz * 2.0 - 1.0;
  }
  if (kind == ${Kind.Rubble}.0 || kind == ${Kind.Yard}.0) {
    // Rubble showing through lime render.
    vec3 rb = texture2D(tRubble, at / 3.0).rgb;
    float bare = kind == ${Kind.Yard}.0 ? 1.0 : smoothstep(0.42, 0.56, vnoise(at * 0.45) * 0.6 + vnoise(at * 1.9) * 0.3 + 0.12 * (1.0 - f.y / H));
    wall = mix(wall, rb * 1.05, bare);
    wn = normalize(mix(wn, texture2D(tRubbleN, at / 3.0).xyz * 2.0 - 1.0, bare));
  }
  if (kind == 0.0 && !stone && style < 0.42) {
    // Old render fallen away in patches, mostly low down.
    float gone = smoothstep(0.66, 0.7, vnoise(at * 0.42) * 0.62 + vnoise(at * 1.6) * 0.26 + vnoise(at * 6.0) * 0.12 + 0.1 * smoothstep(5.0, 0.0, f.y) - 0.04);
    wall = mix(wall, texture2D(tRubble, at / 3.0).rgb * mix(0.55, 1.0, smoothstep(0.0, 0.5, gone)), gone);
    wn = normalize(mix(wn, texture2D(tRubbleN, at / 3.0).xyz * 2.0 - 1.0, gone));
  }
  if (kind == ${Kind.Chimney}.0) {
    vec3 br = texture2D(tAshlar, at / vec2(1.3, 0.95)).rgb;
    wall = style > 0.5 ? br * vec3(0.86, 0.5, 0.38) : wall;
    wn = texture2D(tAshlarN, at / vec2(1.3, 0.95)).xyz * 2.0 - 1.0;
    wall *= mix(1.0, 0.45, smoothstep(H - 0.7, H, f.y));
  }

  float G = H - 0.55 - 3.1 * (floors - 1.0);
  if (kind == 0.0 && front) {
    // Dressed corners.
    float edge = min(f.x, W - f.x);
    float q = floor(f.y / 0.4);
    if (!stone && style > 0.3 && edge < 0.28 + 0.16 * mod(q, 2.0)) {
      wall = texture2D(tAshlar, vec2(f.x, f.y * 0.98) / 4.8).rgb * 1.02;
      wn = texture2D(tAshlarN, vec2(f.x, f.y * 0.98) / 4.8).xyz * 2.0 - 1.0;
    }
    float n = max(1.0, floor(W / 2.45));
    float bw = W / n;
    float col = clamp(floor(f.x / bw), 0.0, n - 1.0);
    bool ground = f.y < G;
    float fl = ground ? 0.0 : 1.0 + floor((f.y - G) / 3.1);
    float y = ground ? f.y / min(1.12, G / 3.1) : mod(f.y - G, 3.1);
    float x = f.x - (col + 0.5) * bw + 1.3;
    if (fl < floors - 0.5 + step(2.0, floors) * 0.0 || ground) {
      float r = h21(vec2(col + seed * 91.0, fl + seed * 53.0));
      float house = h11(seed * 17.0 + 3.0);
      float layer;
      if (ground) {
        float door = floor(h11(seed * 7.0) * n);
        bool shops = vLook.z > 0.0 && style < 2.0 && h11(seed * 3.0 + 1.0) < 0.72 && vLocal.z > 0.0;
        if (abs(style - 0.5) < 1e-5) layer = 5.0; // the arcade of the Place Royale
        else if (vLocal.z < 0.0) layer = r < 0.3 ? 7.0 : r < 0.5 ? 9.0 : 4.0;
        else if (col == door) layer = W > 8.4 && house > 0.5 ? 8.0 : 7.0;
        else if (shops) layer = house < 0.38 ? 5.0 : house < 0.74 ? 6.0 : 9.0;
        else layer = r < 0.5 ? 4.0 : r < 0.75 ? 9.0 : 5.0;
      } else {
        bool poor = style < 0.3;
        float pickRow = h21(vec2(fl, seed * 77.0));
        layer = poor ? 4.0 : house < 0.45 ? 0.0 : 1.0;
        if (r < 0.14) layer = 2.0;
        else if (r < 0.24) layer = 3.0;
        else if (r > 0.95) layer = 10.0;
        if (!poor && fl > 2.5 && layer == 1.0) layer = 3.0 * step(r, 0.4);
      }
      vec2 uv = vec2(clamp(x / BAY.x, 0.004, 0.996), 1.0 - clamp(y / BAY.y, 0.002, 0.998));
      bayAt = vec3(uv, layer);
      bayDx = vec2(fdx.x, -fdx.y) / BAY; bayDy = vec2(fdy.x, -fdy.y) / BAY;
      vec4 A = textureGrad(tBays, bayAt, bayDx, bayDy);
      bayB = textureGrad(tBayN, bayAt, bayDx, bayDy);
      float p = h11(seed * 29.0 + (ground ? 5.0 + col * 0.0 : 0.0));
      vec3 paint = p < 0.2 ? vec3(0.34, 0.40, 0.33) : p < 0.36 ? vec3(0.47, 0.50, 0.50) : p < 0.52 ? vec3(0.40, 0.26, 0.17) : p < 0.66 ? vec3(0.24, 0.31, 0.38) : p < 0.8 ? vec3(0.62, 0.57, 0.46) : p < 0.9 ? vec3(0.42, 0.15, 0.11) : vec3(0.21, 0.27, 0.22);
      // Daylight reaches a little way into the open shops.
      if (ground) A.rgb = mix(pow(A.rgb, vec3(0.74)) + vec3(0.012, 0.01, 0.007), A.rgb, smoothstep(0.03, 0.25, A.g));
      vec3 c = A.rgb * mix(vec3(1.0), paint * 1.35, smoothstep(0.55, 0.95, bayB.a));
      wall = mix(c, wall * mix(0.72, 1.0, smoothstep(0.45, 0.6, A.g)), A.a);
      vec3 bn = vec3(bayB.rg * 2.0 - 1.0, 0.0);
      bn.z = sqrt(max(0.05, 1.0 - dot(bn.xy, bn.xy)));
      wn = normalize(vec3(bn.xy + wn.xy * A.a, bn.z));
      surfGlass = smoothstep(0.42, 0.12, bayB.a);
    }
    // Rain and mud: dark foot, soot under the eaves.
    wall *= mix(vec3(0.6, 0.54, 0.47), vec3(1.0), smoothstep(-0.1, 1.3, f.y + (vnoise(at * 2.2) - 0.5) * 0.9));
    wall *= mix(0.62, 1.0, smoothstep(0.0, 1.0, H - f.y));
  } else if (kind == 0.0) {
    wall *= mix(vec3(0.6, 0.54, 0.47), vec3(1.0), smoothstep(-0.1, 1.6, f.y));
  } else if (kind == ${Kind.Dormer}.0 && vLocal.z > 0.5) {
    vec2 uv = vec2(f.x / W, 1.0 - f.y / H);
    bayAt = vec3(uv, 11.0);
    bayDx = vec2(fdx.x / W, -fdx.y / H); bayDy = vec2(fdy.x / W, -fdy.y / H);
    vec4 A = textureGrad(tBays, bayAt, bayDx, bayDy);
    bayB = textureGrad(tBayN, bayAt, bayDx, bayDy);
    wall = A.rgb * 0.95;
    wn = vec3(bayB.rg * 2.0 - 1.0, 0.6);
    surfGlass = smoothstep(0.42, 0.12, bayB.a);
  } else if (kind == ${Kind.Dormer}.0) {
    wall = vec3(0.13, 0.14, 0.16) * (0.7 + 0.5 * pl.g);
  } else if (kind == ${Kind.Landmark}.0 && !faceUp) {
    // Tall arched windows between flat buttresses.
    float n = max(1.0, floor(W / 5.2)), bw = W / n;
    vec2 p = vec2(mod(f.x, bw) - bw * 0.5, f.y);
    float hw = 1.05, sp = H * 0.62;
    float d = max(p.y > sp ? length(vec2(p.x, p.y - sp)) - hw : abs(p.x) - hw, H * 0.24 - p.y);
    float px = max(fwidth(p.x), fwidth(p.y));
    float ring = smoothstep(px, -px, d - 0.28), hole = smoothstep(px, -px, d);
    float lead = max(smoothstep(0.05 + px, 0.03, abs(mod(p.x + 0.35, 0.7) - 0.35)), smoothstep(0.05 + px, 0.03, abs(mod(p.y, 0.8) - 0.4)));
    wall = mix(wall, wall * 1.16, ring);
    wall = mix(wall, mix(vec3(0.05, 0.065, 0.075), vec3(0.16, 0.15, 0.13), lead), hole);
    surfGlass = hole * (1.0 - lead);
    wall *= mix(1.0, 0.8, smoothstep(0.55, 0.7, abs(p.x) / (bw * 0.5)) * step(0.7, abs(p.x) / (bw * 0.5) + 0.02));
    wall *= mix(vec3(0.62, 0.57, 0.5), vec3(1.0), smoothstep(-0.2, 2.2, f.y));
  } else if (!faceUp) {
    wall *= mix(vec3(0.62, 0.57, 0.5), vec3(1.0), smoothstep(-0.1, 0.9, f.y));
  }
  diffuseColor.rgb = wall;
  surfN = wn;
}
`,
      /* glsl */ `normal = normalize(vTan * surfN.x + vBit * surfN.y + normal * max(0.25, surfN.z));`,
      /* glsl */ `roughnessFactor = mix(roughnessFactor, 0.09, surfGlass);`,
      /* glsl */ `
#if NUM_DIR_LIGHTS > 0
if (bayAt.z >= 0.0) {
  // Reveals throw their own shadow: walk from this point towards the sun over the bay's height map.
  vec3 L = directionalLights[0].direction;
  float lz = dot(L, normalize(vNormal));
  vec2 lt = vec2(dot(L, vTan), dot(L, vBit)) / max(0.15, lz);
  float h0 = bayB.b * 0.5 - 0.35, lit = 1.0;
  for (int i = 1; i <= 5; i++) {
    float t = float(i) / 5.0 * (0.15 - h0);
    vec2 o = lt * t / BAY;
    vec2 q = bayAt.xy + vec2(o.x, -o.y);
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) break;
    float h = textureGrad(tBayN, vec3(q, bayAt.z), bayDx, bayDy).b * 0.5 - 0.35;
    lit = min(lit, 1.0 - smoothstep(0.012, 0.05, h - h0 - t));
  }
  reflectedLight.directDiffuse *= lit;
  reflectedLight.directSpecular *= lit;
}
#endif
#ifdef USE_ENVMAP
reflectedLight.indirectSpecular += surfGlass * 0.55 * max(vec3(0.0), getIBLRadiance(geometryViewDir, normal, 0.12)) * (0.35 + 0.65 * pow(1.0 - abs(dot(normal, geometryViewDir)), 2.0));
#endif
`,
    );
  };
  return mat;
}

/** Roof slopes in slate or tile; the gable triangles are rendered wall. aLook = (seed, 0 slate | 1 tile, the house's style, its wall colour packed 0xrrggbb, linear). */
export function roofMaterial(s: Surfaces): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      tSlate: { value: s.tex.slate },
      tSlateN: { value: s.tex["slate-n"] },
      tTile: { value: s.tex.tile },
      tTileN: { value: s.tex["tile-n"] },
      tPlaster: { value: s.tex.plaster },
      tWood: { value: s.tex.wood },
      tAshlar: { value: s.tex.ashlar },
    });
    patchFaces(
      shader,
      /* glsl */ `uniform sampler2D tAshlar, tSlate, tSlateN, tTile, tTileN, tPlaster, tWood; vec3 surfN; float surfRough;`,
      /* glsl */ `
{
  float seed = vLook.x;
  vec2 at = vF + seed * vec2(31.0, 17.0);
  surfN = vec3(0.0, 0.0, 1.0); surfRough = 0.95;
  if (abs(vLocal.x) > 0.9) {
    // The gable carries on the wall below it: same wash, same stone.
    vec3 wash = vec3(floor(vLook.w / 65536.0), floor(mod(vLook.w, 65536.0) / 256.0), mod(vLook.w, 256.0)) / 255.0;
    float soot = vnoise(at * vec2(0.5, 0.13)) * 0.6 + vnoise(at * vec2(1.7, 0.3)) * 0.4;
    diffuseColor.rgb = vLook.z > 0.78
      ? texture2D(tAshlar, at / 4.8).rgb * mix(vec3(1.0), wash * 1.25, 0.6) * 0.96
      : wash * texture2D(tPlaster, at / 3.0).rgb * 1.3 * mix(0.78, 1.06, smoothstep(0.2, 0.75, soot));
  } else if (vLocal.y < 0.12) {
    diffuseColor.rgb = texture2D(tWood, at.yx / 1.2).rgb * 0.42;
  } else {
    vec3 a, n;
    if (vLook.y < 0.5) { a = texture2D(tSlate, at / 2.4).rgb; n = texture2D(tSlateN, at / 2.4).xyz; surfRough = 0.55; }
    else { a = texture2D(tTile, at / 2.2).rgb; n = texture2D(tTileN, at / 2.2).xyz; surfRough = 0.86; }
    float age = vnoise(at * 0.35) * 0.6 + vnoise(at * 1.3) * 0.4;
    a *= mix(0.86, 1.1, age);
    float lichen = smoothstep(0.5, 0.9, vnoise(at * 1.7 + 9.0) * vnoise(at * 0.5) * 1.6) * 0.22;
    a = mix(a, vec3(0.3, 0.29, 0.2), lichen);
    a *= mix(0.72, 1.0, smoothstep(0.0, 1.6, vF.y + vSize.y * 0.5));
    diffuseColor.rgb *= a;
    surfN = n * 2.0 - 1.0;
  }
}
`,
      /* glsl */ `normal = normalize(vTan * surfN.x + vBit * surfN.y + normal * surfN.z);`,
      /* glsl */ `roughnessFactor = surfRough;`,
    );
  };
  return mat;
}
