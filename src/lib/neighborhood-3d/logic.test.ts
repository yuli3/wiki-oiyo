import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { NEIGHBORHOODS } from './index.ts';
import { blendCamera, blendLight, ease, eyeOf, ringArea, sunVector, toLocal, turnDelta } from './logic.ts';

test('local metres put the origin at zero and north up', () => {
  assert.deepEqual(toLocal([37.5, 127], [37.5, 127]), [0, 0]);
  const [x, y] = toLocal([37.5, 127], [37.51, 127.01]);
  assert.ok(x > 870 && x < 890, `x ${x}`);
  assert.ok(y > 1100 && y < 1110, `y ${y}`);
});

test('flights ease, turn the short way and land on the step', () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.equal(turnDelta(350, 10), 20);
  const a = { at: [0, 0] as [number, number], dist: 2000, tilt: 30, turn: 350 };
  const b = { at: [500, 0] as [number, number], dist: 200, tilt: 20, turn: 20 };
  const end = blendCamera(a, b, 1);
  assert.deepEqual({ ...end, dist: Math.round(end.dist) }, { ...b, turn: 380 });
  assert.ok(blendCamera(a, b, 0.5).dist > Math.sqrt(2000 * 200), 'rises mid-flight');
  const l = blendLight({ sunTurn: 200, sunHeight: 30, night: 0 }, { sunTurn: 270, sunHeight: -10, night: 1 }, 1);
  assert.deepEqual(l, { sunTurn: 270, sunHeight: -10, night: 1 });
});

test('the eye sits behind and above the target', () => {
  const [x, y, z] = eyeOf({ at: [0, 0], dist: 100, tilt: 90, turn: 0 });
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(y) < 1e-6 && Math.abs(z - 100) < 1e-9);
  const [, y2] = eyeOf({ at: [0, 0], dist: 100, tilt: 0, turn: 0 });
  assert.ok(y2 < -99, 'looking north means standing south');
  const [sx, sy, sz] = sunVector({ sunTurn: 180, sunHeight: 90, night: 0 });
  assert.ok(Math.abs(sz - 1) < 1e-9 && Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9);
});

for (const hood of Object.values(NEIGHBORHOODS)) {
  test(`${hood.id}: baked file, steps and labels line up`, () => {
    const file = new URL(`../../../public${hood.data}`, import.meta.url);
    assert.ok(existsSync(file), `missing ${hood.data}; run scripts/neighborhood-3d/bake.py ${hood.id}`);
    const baked = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual([baked.origin[1], baked.origin[0]], hood.origin, 'origin matches the bake');
    const [x0, y0, x1, y1] = baked.extent;
    const inBox = ([x, y]: [number, number]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    for (const place of hood.places) assert.ok(inBox(toLocal(hood.origin, place.at)), `${place.id} outside the box`);
    const ids = new Set(hood.places.map((p) => p.id));
    for (const step of hood.steps) {
      assert.ok(inBox(step.camera.at), `${step.title}: camera target outside`);
      assert.ok(step.places.every((id) => ids.has(id)), `${step.title}: unknown place`);
      assert.ok(step.sources.length > 0, `${step.title}: needs a source`);
      assert.ok(step.light.night >= 0 && step.light.night <= 1);
    }
    // Rings are counter-clockwise so walls face out.
    for (const [ring] of baked.buildings.slice(0, 500)) assert.ok(ringArea(ring) > 0);
    assert.ok(baked.buildings.length > 1000 && baked.roads.length > 500);
  });
}
