import assert from "node:assert/strict";
import { test } from "node:test";
import { PLACES, PLAN, STEPS } from "./index.ts";
import {
  BOUNDS,
  Cell,
  HALF_WIDTH,
  blendCamera,
  distToSegment,
  inFortressGround,
  SQUARE_MID,
  inSquare,
  insidePolygon,
  makeGround,
  makeHouses,
  makeTrees,
  squareRailings,
  squareTrees,
  sunAt,
  walkable,
} from "./logic.ts";

const ground = makeGround(PLAN);
const houses = makeHouses(PLAN, makeGround(PLAN));

test("the plan is Verniquet's streets around the Bastille, inside the bounds", () => {
  assert.ok(PLAN.streets.length > 250);
  for (const street of PLAN.streets) {
    for (const [x, y] of street.pts) {
      assert.ok(x > BOUNDS.west && x < BOUNDS.east && y > BOUNDS.south && y < BOUNDS.north, `${street.name} out of bounds`);
    }
  }
  assert.ok(PLAN.streets.some((s) => s.name.startsWith("Rue de Charenton")));
  assert.ok(PLAN.streets.some((s) => s.name.startsWith("Place Royale")));
});

test("houses stand off the streets, out of the river and clear of the fortress", () => {
  assert.ok(houses.length > 2000, `only ${houses.length} houses`);
  for (const h of houses) {
    assert.ok(!inFortressGround([h.x, h.y]), "house in the fortress ditch");
    assert.ok(!insidePolygon([h.x, h.y], PLAN.water), "house in the Seine");
    for (const street of PLAN.streets) {
      if (street.kind === "gate" || street.kind === "bridge") continue;
      for (let i = 1; i < street.pts.length; i++) {
        const d = distToSegment([h.x, h.y], street.pts[i - 1], street.pts[i]);
        assert.ok(d >= HALF_WIDTH[street.kind], `house centre ${d.toFixed(1)} m from ${street.name}`);
      }
    }
    assert.ok(h.h >= 4 && h.h < 26, `odd height ${h.h}`);
  }
});

test("the old city is taller than the outer faubourg", () => {
  const mean = (list: typeof houses) => list.reduce((s, h) => s + h.h, 0) / list.length;
  const city = houses.filter((h) => h.x < -100 && h.y > -600);
  const outer = houses.filter((h) => h.x > 900);
  assert.ok(mean(city) > mean(outer) + 2);
});

test("trees grow on open ground and generation is repeatable", () => {
  const g = makeGround(PLAN);
  makeHouses(PLAN, g);
  const trees = makeTrees(g);
  assert.ok(trees.length > 500);
  for (const t of trees) assert.equal(g.at([t.x, t.y]), Cell.Tree);
  const again = makeHouses(PLAN, makeGround(PLAN));
  assert.deepEqual(again.slice(0, 50), houses.slice(0, 50));
});

test("walkers can stand on streets but not in the Seine", () => {
  const street = PLAN.streets.find((s) => s.name.startsWith("Rue de Charenton"))!;
  assert.ok(walkable(ground, street.pts[1]));
  const inRiver = PLAN.water.reduce(([x, y], p) => [x + p[0] / PLAN.water.length, y + p[1] / PLAN.water.length], [0, 0]);
  if (insidePolygon(inRiver as [number, number], PLAN.water)) assert.ok(!walkable(ground, inRiver as [number, number]));
});

test("steps point at known places and keep the order of 14 July", () => {
  const ids = new Set(PLACES.map((p) => p.id));
  for (const step of STEPS) {
    for (const id of step.places) assert.ok(ids.has(id), `unknown place ${id}`);
    assert.ok(step.sources.length > 0, `${step.title} has no source`);
    assert.ok(step.hour >= 5 && step.hour <= 21);
  }
  const july14 = STEPS.filter((s) => s.when.startsWith("7월 14일")).map((s) => s.hour);
  assert.deepEqual(july14, [...july14].sort((a, b) => a - b));
  assert.equal(STEPS.at(-1)!.fortress < 1, true);
});

test("camera blend ends where it should, and the July sun is up by day and down at night", () => {
  const a = STEPS[0].camera;
  const b = STEPS[3].camera;
  assert.deepEqual(blendCamera(a, b, 1).at, b.at);
  assert.ok(sunAt(13.5)[2] > 0.8);
  assert.ok(sunAt(23)[2] <= 0);
  assert.ok(sunAt(8)[0] > 0, "morning sun in the east");
  assert.ok(sunAt(19)[0] < 0, "evening sun in the west");
});

test("the Place Royale stays an open garden, railed in, with a way through", () => {
  assert.ok(!houses.some((h) => insidePolygon([h.x, h.y], inSquare(1))), "house on the lawns");
  assert.ok(walkable(ground, SQUARE_MID));
  assert.equal(squareRailings().length, 8);
  for (const t of squareTrees()) assert.ok(insidePolygon([t.x, t.y], inSquare(0.86)), "tree outside the railing");
});
