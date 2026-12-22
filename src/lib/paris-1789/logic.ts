/**
 * Pure geometry for the Paris 1789 walk: the street mask, the generated houses and garden trees, and the
 * walkable test used by the street-level view. No three.js here, so it runs under node --test.
 *
 * Houses are a reconstruction: they stand along Verniquet's surveyed streets, but their lots, heights and
 * colours are drawn by rule (denser and taller inside the old city, lower and with gardens out in the
 * faubourg), the way the 1780s descriptions and the plan's built-up blocks show it. They are not surveyed.
 */
import type { Camera, House, Plan, Street, StreetKind, Tree, XY } from "./types.ts";

export const BOUNDS = { west: -800, east: 1700, south: -1700, north: 520 } as const;
export const CELL = 2;
const NX = Math.ceil((BOUNDS.east - BOUNDS.west) / CELL);
const NY = Math.ceil((BOUNDS.north - BOUNDS.south) / CELL);

/** The fortress: centre, size (68 m by 37 m, towers 24 m) and the turn of its long axis from north. */
export const FORTRESS = { at: [-62, -8] as XY, long: 68, wide: 37, height: 24, turnDeg: 15, ditch: 24 };

/** Half the open width of each kind of way, metres (house fronts stand at this distance from the line). */
export const HALF_WIDTH: Record<StreetKind, number> = {
  main: 6,
  street: 4,
  alley: 2.5,
  square: 6,
  quay: 9,
  boulevard: 16,
  bridge: 5,
  gate: 7,
};

/** Wall colours: limestone, plaster, warm plaster, faded ochre, brick of the place Royale. */
export const WALLS = ["#e7dcc4", "#efe8da", "#e2cfae", "#d8bf91", "#93705f"] as const;
export const BRICK = WALLS.length - 1;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function insidePolygon([x, y]: XY, poly: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distToSegment([x, y]: XY, [ax, ay]: XY, [bx, by]: XY): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Point in the fortress's own frame: u along the long axis, v across it. */
export function fortressFrame([x, y]: XY): XY {
  const a = (FORTRESS.turnDeg * Math.PI) / 180;
  const dx = x - FORTRESS.at[0];
  const dy = y - FORTRESS.at[1];
  return [dx * Math.sin(a) + dy * Math.cos(a), dx * Math.cos(a) - dy * Math.sin(a)];
}

/** Inside the fortress or its ditch. */
export function inFortressGround(p: XY, pad = 0): boolean {
  const [u, v] = fortressFrame(p);
  return Math.abs(u) <= FORTRESS.long / 2 + FORTRESS.ditch + pad && Math.abs(v) <= FORTRESS.wide / 2 + FORTRESS.ditch + pad;
}

/**
 * The outer courts of the fortress, in its own frame [u0, u1, v0, v1]: from the rue Saint-Antoine down the west
 * side, then along the south, where the drawbridges stood. The outline is a sketch, not surveyed.
 */
export const COURTS: [number, number, number, number][] = [
  [-106, 62, -72, -42],
  [-106, -58, -72, 44],
];

export function inCourts(p: XY, pad = 0): boolean {
  const [u, v] = fortressFrame(p);
  return COURTS.some(([u0, u1, v0, v1]) => u > u0 - pad && u < u1 + pad && v > v0 - pad && v < v1 + pad);
}

/** A point given in the fortress's frame, back on the plan. */
export function fromFortress(u: number, v: number): XY {
  const a = (FORTRESS.turnDeg * Math.PI) / 180;
  return [FORTRESS.at[0] + u * Math.sin(a) + v * Math.cos(a), FORTRESS.at[1] + u * Math.cos(a) - v * Math.sin(a)];
}

export const Cell = { Free: 0, Way: 1, Water: 2, Built: 3, Fortress: 4, Tree: 5, Wall: 6 } as const;
export type Cell = (typeof Cell)[keyof typeof Cell];

export interface Ground {
  cells: Uint8Array;
  at(p: XY): Cell;
}

const index = (x: number, y: number) => {
  const i = Math.floor((x - BOUNDS.west) / CELL);
  const j = Math.floor((y - BOUNDS.south) / CELL);
  return i < 0 || j < 0 || i >= NX || j >= NY ? -1 : j * NX + i;
};

/** The Place Royale's garden inside its railing: the carriageway's middle line drawn in towards the centre. */
export const SQUARE: XY[] = [[-311.5, 351.3], [-342.4, 228.8], [-218.5, 195.2], [-183.7, 319.5]];
export const SQUARE_MID: XY = [-264, 273.7];
export const inSquare = (scale: number): XY[] => SQUARE.map(([x, y]) => [SQUARE_MID[0] + (x - SQUARE_MID[0]) * scale, SQUARE_MID[1] + (y - SQUARE_MID[1]) * scale]);

/** The railing, with a gateway in the middle of each side. */
export function squareRailings(): GardenWall[] {
  const q = inSquare(0.86);
  return q.flatMap((a, i) => {
    const b = q[(i + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const half = len / 2 - 3;
    const at = (t: number): XY => [a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    return [at(half / 2), at(len - half / 2)].map(([x, y]) => ({ x, y, len: half, angle, h: 2.2 }));
  });
}

/** Young limes along the inside of the railing, planted in 1783. */
export function squareTrees(seed = 1783): Tree[] {
  const rand = rng(seed);
  const q = inSquare(0.78);
  return q.flatMap((a, i) => {
    const b = q[(i + 1) % 4];
    const n = 11;
    return Array.from({ length: n }, (_, k) => k / n)
      .filter((t) => Math.abs(t - 0.5) > 0.05)
      .map((t) => ({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, r: 1.7 + rand() * 0.4 }));
  });
}

/** Rasterise ways, water and the fortress ground. */
export function makeGround(plan: Plan): Ground {
  const cells = new Uint8Array(NX * NY);
  // Scanline fill: for each row of cell centres, colour between pairs of edge crossings.
  const fill = (poly: XY[], value: Cell) => {
    for (let j = 0; j < NY; j++) {
      const y = BOUNDS.south + (j + 0.5) * CELL;
      const xs: number[] = [];
      for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
        const [xi, yi] = poly[i];
        const [xk, yk] = poly[k];
        if (yi > y !== yk > y) xs.push(((xk - xi) * (y - yi)) / (yk - yi) + xi);
      }
      xs.sort((a, b) => a - b);
      for (let n = 0; n + 1 < xs.length; n += 2) {
        const i0 = Math.max(0, Math.ceil((xs[n] - BOUNDS.west) / CELL - 0.5));
        const i1 = Math.min(NX - 1, Math.floor((xs[n + 1] - BOUNDS.west) / CELL - 0.5));
        for (let i = i0; i <= i1; i++) cells[j * NX + i] = value;
      }
    }
  };
  fill(plan.water, Cell.Water);
  fill(plan.ditch, Cell.Water);
  fill(plan.island, Cell.Way);
  fill(SQUARE, Cell.Way);
  for (const street of plan.streets) {
    const hw = HALF_WIDTH[street.kind];
    for (let s = 1; s < street.pts.length; s++) {
      const a = street.pts[s - 1];
      const b = street.pts[s];
      // Snap to cell centres, or the way would sit up to a cell to one side and block that row of houses.
      const snap = (v: number, base: number) => base + (Math.floor((v - base) / CELL) + 0.5) * CELL;
      const x0 = snap(Math.min(a[0], b[0]) - hw, BOUNDS.west);
      const x1 = Math.max(a[0], b[0]) + hw;
      const y0 = snap(Math.min(a[1], b[1]) - hw, BOUNDS.south);
      const y1 = Math.max(a[1], b[1]) + hw;
      for (let y = y0; y <= y1; y += CELL) {
        for (let x = x0; x <= x1; x += CELL) {
          const k = index(x, y);
          if (k >= 0 && cells[k] === Cell.Free && distToSegment([x, y], a, b) < hw) cells[k] = Cell.Way;
        }
      }
    }
  }
  const r = 130;
  for (let y = FORTRESS.at[1] - r; y <= FORTRESS.at[1] + r; y += CELL) {
    for (let x = FORTRESS.at[0] - r; x <= FORTRESS.at[0] + r; x += CELL) {
      const k = index(x, y);
      const p: XY = [x + CELL / 2, y + CELL / 2];
      if (k < 0) continue;
      if (inFortressGround(p, 1)) cells[k] = Cell.Fortress;
      else if (cells[k] === Cell.Free && inCourts(p)) cells[k] = Cell.Way;
    }
  }
  return {
    cells,
    at(p: XY) {
      const k = index(p[0], p[1]);
      return k < 0 ? Cell.Water : (cells[k] as Cell);
    },
  };
}

/** How built-up a spot is: the old city and the start of the faubourg are packed, the outskirts are gardens. */
export function density([x, y]: XY): number {
  const insideCity = x < -20 && y > -700;
  if (insideCity) return 0.97;
  const r = Math.hypot(x, y + 150);
  return Math.max(0.28, Math.min(0.95, 1.05 - r / 1900));
}

function floorsFor(p: XY, kind: StreetKind, rand: () => number): number {
  const city = p[0] < -20 && p[1] > -700;
  const base = city ? 4 : kind === "main" ? 3 : 2;
  const spread = city ? 3 : 2;
  const fade = city ? 0 : Math.min(1, Math.hypot(p[0], p[1]) / 1600);
  return Math.max(1, Math.round(base + rand() * spread - fade * 1.5));
}

export const FLOOR = 3.1;

/** Houses along every street, both sides, front to the street. */
export function makeHouses(plan: Plan, ground: Ground, seed = 1789): House[] {
  const rand = rng(seed);
  const houses: House[] = [];
  const order = [...plan.streets].sort((a, b) => rankOf(a) - rankOf(b));
  for (const street of order) {
    if (street.kind === "quay" || street.kind === "bridge" || street.kind === "gate") continue;
    const hw = HALF_WIDTH[street.kind];
    for (let s = 1; s < street.pts.length; s++) {
      const a = street.pts[s - 1];
      const b = street.pts[s];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 5) continue;
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      for (const side of [1, -1]) {
        const nx = uy * side;
        const ny = -ux * side;
        let t = 0.4 + rand();
        while (t < len - 3) {
          // Lots run 6 to 10 m wide; the last one takes what is left so the row closes at the corner.
          const left = len - t;
          const w = left < 14 && left > 5 ? Math.min(left - 0.2, 10) : 6 + rand() * 4;
          const d = 9 + rand() * 5;
          const mid = t + w / 2;
          if (t + w > len + 0.5) break;
          const off = hw + 0.6 + d / 2;
          const c: XY = [a[0] + ux * mid + nx * off, a[1] + uy * mid + ny * off];
          const want = density(c) + (street.kind === "main" || street.kind === "square" ? 0.2 : 0);
          if (rand() < want && fits(ground, c, ux, uy, nx, ny, w, d)) {
            claim(ground, c, ux, uy, nx, ny, w, d);
            const brick = street.name.startsWith("Place Royale");
            const front: House = {
              x: c[0],
              y: c[1],
              w,
              d,
              // The Place Royale was built to one design: arcade, two storeys, steep slate roof.
              h: 1 + (brick ? 3 : floorsFor(c, street.kind, rand)) * FLOOR,
              angle: Math.atan2(-ny, -nx),
              wall: brick ? BRICK : Math.floor(rand() * (WALLS.length - 1)),
              roof: brick || c[0] < -20 ? 0 : rand() < 0.55 ? 1 : 0,
            };
            houses.push(front);
            // A back building across a small courtyard: lodgings, or a workshop in the faubourg.
            if (!brick && rand() < want * 0.75) {
              const d2 = 6 + rand() * 5;
              const w2 = w * (0.65 + rand() * 0.35);
              const back = off + d / 2 + 4 + rand() * 5 + d2 / 2;
              const c2: XY = [a[0] + ux * mid + nx * back, a[1] + uy * mid + ny * back];
              if (fits(ground, c2, ux, uy, nx, ny, w2, d2)) {
                claim(ground, c2, ux, uy, nx, ny, w2, d2);
                houses.push({ ...front, x: c2[0], y: c2[1], w: w2, d: d2, h: Math.max(4.1, front.h - FLOOR * (1 + Math.floor(rand() * 2))), wall: Math.floor(rand() * (WALLS.length - 1)) });
              }
            }
          }
          t += w + (rand() < (density(c) > 0.9 ? 0.02 : 0.1) ? 3 + rand() * 6 : 0);
        }
      }
    }
  }
  infill(plan, ground, houses, rand);
  return houses;
}

/**
 * The hearts of the blocks. Inside the old city they were built over round small courts, so lots are dropped in
 * at random until few fit, squared to the nearest street; outside, a barn or workshop stands here and there.
 */
function infill(plan: Plan, ground: Ground, houses: House[], rand: () => number) {
  const lines = plan.streets.filter((s) => s.kind !== "quay" && s.kind !== "bridge").flatMap((s) => s.pts.slice(1).map((b, i) => ({ a: s.pts[i], b })));
  const spots: XY[] = [];
  for (let k = 0; k < ground.cells.length; k++) {
    if (ground.cells[k] !== Cell.Free) continue;
    const p: XY = [BOUNDS.west + ((k % NX) + 0.5) * CELL, BOUNDS.south + (Math.floor(k / NX) + 0.5) * CELL];
    const city = p[0] < 30 && p[1] > -330 && p[0] > -560;
    if (rand() < (city ? 0.34 : 0.006)) spots.push(p);
  }
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  for (const c of spots) {
    const k = index(c[0], c[1]);
    if (ground.cells[k] !== Cell.Free || inCourts(c, 14)) continue;
    let near = Infinity;
    let dir: XY = [1, 0];
    for (const { a, b } of lines) {
      if (Math.min(Math.abs(a[0] - c[0]), Math.abs(b[0] - c[0])) > 160) continue;
      const d = distToSegment(c, a, b);
      if (d < near) {
        near = d;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      }
    }
    const city = c[0] < 30 && c[1] > -330;
    if (near > (city ? 95 : 60)) continue;
    // A quarter turn for some, so courts open different ways.
    if (rand() < 0.35) dir = [-dir[1], dir[0]];
    const [ux, uy] = dir;
    const k2 = rand() < 0.5 ? 1 : -1;
    const [nx, ny] = [uy * k2, -ux * k2];
    const w = 6.5 + rand() * 6;
    const d = 7 + rand() * 4;
    if (!fits(ground, c, ux, uy, nx, ny, w + 2.4, d + 3)) continue;
    claim(ground, c, ux, uy, nx, ny, w, d);
    const floors = city ? 2 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 1.6);
    houses.push({ x: c[0], y: c[1], w, d, h: 1 + floors * FLOOR, angle: Math.atan2(-ny, -nx), wall: Math.floor(rand() * (WALLS.length - 1)), roof: city ? (rand() < 0.75 ? 0 : 1) : rand() < 0.8 ? 1 : 0 });
  }
}

function rankOf(street: Street): number {
  return { square: 0, main: 1, boulevard: 2, street: 3, alley: 4, quay: 5, bridge: 6, gate: 7 }[street.kind];
}

function footprint(c: XY, ux: number, uy: number, nx: number, ny: number, w: number, d: number, inset = 0.5, front = 0.5): XY[] {
  const pts: XY[] = [];
  for (let i = -w / 2 + inset; i <= w / 2 - inset; i += CELL * 0.75) {
    for (let j = -d / 2 + front; j <= d / 2 - 0.5; j += CELL * 0.75) {
      pts.push([c[0] + ux * i + nx * j, c[1] + uy * i + ny * j]);
    }
  }
  return pts;
}

function fits(ground: Ground, c: XY, ux: number, uy: number, nx: number, ny: number, w: number, d: number): boolean {
  // Neighbours may share a party wall and fronts stand on the street line, so the check stays a little inside.
  return footprint(c, ux, uy, nx, ny, w, d, 1.6, 1.5).every((p) => {
    const k = index(p[0], p[1]);
    return k >= 0 && ground.cells[k] === Cell.Free;
  });
}

function claim(ground: Ground, c: XY, ux: number, uy: number, nx: number, ny: number, w: number, d: number) {
  for (const p of footprint(c, ux, uy, nx, ny, w, d)) {
    const k = index(p[0], p[1]);
    if (k >= 0) ground.cells[k] = Cell.Built;
  }
}

/** A stretch of garden or yard wall closing the street front between houses. */
export interface GardenWall {
  x: number;
  y: number;
  len: number;
  /** Radians, along the street. */
  angle: number;
  h: number;
}

/** Walls along the street wherever no house stands and the ground behind is open. */
export function makeWalls(plan: Plan, ground: Ground, seed = 77): GardenWall[] {
  const rand = rng(seed);
  const walls: GardenWall[] = [];
  const step = 1;
  for (const street of plan.streets) {
    if (street.kind === "quay" || street.kind === "bridge" || street.kind === "gate" || street.kind === "boulevard") continue;
    const off = HALF_WIDTH[street.kind] + 1;
    for (let s = 1; s < street.pts.length; s++) {
      const a = street.pts[s - 1];
      const b = street.pts[s];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 3) continue;
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      for (const side of [1, -1]) {
        const nx = uy * side;
        const ny = -ux * side;
        let from = -1;
        const close = (to: number) => {
          if (from >= 0 && to - from >= 2) {
            const mid = (from + to) / 2;
            walls.push({ x: a[0] + ux * mid + nx * off, y: a[1] + uy * mid + ny * off, len: to - from + 0.6, angle: Math.atan2(uy, ux), h: 2.1 + rand() * 0.8 });
          }
          from = -1;
        };
        for (let t = 0; t <= len; t += step) {
          const at = (d: number) => ground.at([a[0] + ux * t + nx * d, a[1] + uy * t + ny * d]);
          const open = at(off) === Cell.Free && at(off + 1.5) === Cell.Free && at(off + 4) !== Cell.Way && at(off + 4) !== Cell.Fortress;
          if (open && from < 0) from = t;
          if (!open) close(t - step);
          else if (from >= 0 && t - from >= 24) {
            close(t);
            // Now and then a gateway is left open.
            t += rand() < 0.3 ? 3 : 0;
            from = t;
          }
        }
        close(len);
      }
    }
  }
  return walls;
}

/** Enter walls (or long buildings, with half their depth) on the cell grid. */
export function markWalls(ground: Ground, walls: GardenWall[], half: number, value: Cell): void {
  for (const w of walls) {
    const [ux, uy] = [Math.cos(w.angle), Math.sin(w.angle)];
    for (let t = -w.len / 2; t <= w.len / 2; t += 1)
      for (let o = -half; o <= half; o += Math.max(0.2, Math.min(1, half))) {
        const k = index(w.x + ux * t - uy * o, w.y + uy * t + ux * o);
        if (k >= 0 && ground.cells[k] === Cell.Free) ground.cells[k] = value;
      }
  }
}

/** Rows of elms along the boulevard, set back from the carriageway. */
export function makeAvenue(plan: Plan, ground: Ground, seed = 5): Tree[] {
  const rand = rng(seed);
  const trees: Tree[] = [];
  for (const street of plan.streets) {
    if (street.kind !== "boulevard") continue;
    const total = lengthOf(street.pts);
    for (let s = 4; s < total; s += 8) {
      const { p, dir } = along(street.pts, s);
      for (const off of [-12, -7.5, 7.5, 12]) {
        const q: XY = [p[0] + dir[1] * off, p[1] - dir[0] * off];
        if (ground.at(q) === Cell.Way) trees.push({ x: q[0], y: q[1], r: 3 + rand() * 0.8 });
      }
    }
  }
  return trees;
}

/** Metres (up to `max`) from each cell to the nearest built cell, for yards and contact shade. */
export function builtDistance(ground: Ground, max = 24): Float32Array {
  const d = new Float32Array(NX * NY);
  for (let k = 0; k < d.length; k++) d[k] = ground.cells[k] === Cell.Built ? 0 : max;
  const relax = (k: number, n: number, cost: number) => {
    const v = d[n] + cost;
    if (v < d[k]) d[k] = v;
  };
  const diag = CELL * Math.SQRT2;
  for (let j = 1; j < NY - 1; j++)
    for (let i = 1; i < NX - 1; i++) {
      const k = j * NX + i;
      relax(k, k - 1, CELL);
      relax(k, k - NX, CELL);
      relax(k, k - NX - 1, diag);
      relax(k, k - NX + 1, diag);
    }
  for (let j = NY - 2; j > 0; j--)
    for (let i = NX - 2; i > 0; i--) {
      const k = j * NX + i;
      relax(k, k + 1, CELL);
      relax(k, k + NX, CELL);
      relax(k, k + NX + 1, diag);
      relax(k, k + NX - 1, diag);
    }
  return d;
}

export const GRID = { nx: NX, ny: NY } as const;

/** Garden and orchard trees in the open middles of blocks. */
export function makeTrees(ground: Ground, seed = 14, max = 2600): Tree[] {
  const rand = rng(seed);
  const trees: Tree[] = [];
  const span = waySpan(ground);
  for (let tries = 0; tries < max * 12 && trees.length < max; tries++) {
    const p: XY = [BOUNDS.west + rand() * (BOUNDS.east - BOUNDS.west), BOUNDS.south + rand() * (BOUNDS.north - BOUNDS.south)];
    const k = index(p[0], p[1]);
    if (k < 0 || ground.cells[k] !== Cell.Free) continue;
    const row = Math.floor(k / NX);
    const col = k % NX;
    if (col < span[row * 2] || col > span[row * 2 + 1]) continue;
    if (rand() > 1.15 - density(p)) continue;
    if (!clearAround(ground, p, 6)) continue;
    trees.push({ x: p[0], y: p[1], r: 2.2 + rand() * 2.6 });
    ground.cells[k] = Cell.Tree;
  }
  return trees;
}

/** Per row, the first and last way cell (with a margin): the surveyed part of the plan. */
export function waySpan(ground: Ground, margin = 20): Int32Array {
  const span = new Int32Array(NY * 2);
  for (let j = 0; j < NY; j++) {
    let lo = NX;
    let hi = -1;
    for (let i = 0; i < NX; i++) {
      if (ground.cells[j * NX + i] === Cell.Way) {
        if (i < lo) lo = i;
        hi = i;
      }
    }
    span[j * 2] = hi < 0 ? NX : lo - margin;
    span[j * 2 + 1] = hi < 0 ? -1 : hi + margin;
  }
  return span;
}

function clearAround(ground: Ground, [x, y]: XY, r: number): boolean {
  for (let dy = -r; dy <= r; dy += CELL) {
    for (let dx = -r; dx <= r; dx += CELL) {
      const k = index(x + dx, y + dy);
      if (k < 0) return false;
      const c = ground.cells[k];
      if (c === Cell.Way || c === Cell.Built || c === Cell.Water || c === Cell.Fortress) return false;
    }
  }
  return true;
}

/** Street level: can a walker stand here? Ways, gardens and squares yes; houses, water and the fortress no. */
export function walkable(ground: Ground, p: XY): boolean {
  const c = ground.at(p);
  return c === Cell.Way || c === Cell.Free || c === Cell.Tree;
}

/** Point at distance `s` along a polyline, with its heading. */
export function along(pts: XY[], s: number): { p: XY; dir: XY } {
  let left = s;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= len || i === pts.length - 1) {
      const t = len ? Math.min(1, left / len) : 0;
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: len ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0] };
    }
    left -= len;
  }
  return { p: pts[0], dir: [1, 0] };
}

export function lengthOf(pts: XY[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return total;
}

/** Local metres to [lat, lon] (equirectangular around the origin; good to a metre over 3 km). */
export function toLatLon(plan: Plan, [x, y]: XY): [number, number] {
  const [lat0, lon0] = plan.origin;
  const lat = lat0 + y / 111_132;
  const lon = lon0 + x / (111_320 * Math.cos((lat0 * Math.PI) / 180));
  return [lat, lon];
}

export function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Shortest turn from a to b in degrees. */
export function turnDelta(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

export function blendCamera(a: Camera, b: Camera, t: number): Camera {
  const e = ease(t);
  const mix = (x: number, y: number) => x + (y - x) * e;
  // Rise a little mid-flight so long moves read as a flight over the roofs.
  const lift = Math.sin(Math.PI * e) * Math.min(600, Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) * 0.5);
  return {
    at: [mix(a.at[0], b.at[0]), mix(a.at[1], b.at[1])],
    dist: mix(a.dist, b.dist) + lift,
    tilt: mix(a.tilt, b.tilt),
    turn: a.turn + turnDelta(a.turn, b.turn) * e,
  };
}

/** Sun direction for an hour of a July day in Paris: [east, north, up], unit length. */
export function sunAt(hour: number): [number, number, number] {
  // Day from about 5:50 to 21:50 local solar-ish time; peak elevation about 64 degrees at 13:50.
  const day = (hour - 5.85) / 16;
  const elev = Math.max(-0.1, Math.sin(Math.PI * day)) * ((64 * Math.PI) / 180);
  const az = Math.PI * (0.32 + 1.36 * day); // from north-east in the morning to north-west at night, via south
  const c = Math.cos(elev);
  return [Math.sin(az) * c, Math.cos(az) * c, Math.sin(elev)];
}
