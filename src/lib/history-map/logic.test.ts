import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { HISTORY_MAPS } from './index.ts';
import { blendCamera, ease, inside, toMap, turnDelta, widthKm } from './logic.ts';

test('map units run from the north-west corner', () => {
  const map = { south: 35, north: 39, west: 125, east: 129 };
  assert.deepEqual(toMap(map, [39, 125]), [0, 0]);
  assert.deepEqual(toMap(map, [35, 129]), [1, 1]);
  assert.ok(Math.abs(widthKm(map) - 4 * 111.32 * Math.cos((37 * Math.PI) / 180)) < 1e-9);
});

test('camera flights ease, take the short way round and end where the step says', () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.equal(turnDelta(350, 10), 20);
  assert.equal(turnDelta(10, 350), -20);
  const a = { at: [37, 127] as [number, number], dist: 1, tilt: 50, turn: -10 };
  const b = { at: [38, 126] as [number, number], dist: 0.6, tilt: 40, turn: 20 };
  assert.deepEqual(blendCamera(a, b, 0), a);
  const end = blendCamera(a, b, 1);
  assert.deepEqual(end.at, b.at);
  assert.ok(Math.abs(end.dist - b.dist) < 1e-9 && end.tilt === b.tilt && end.turn === b.turn);
});

for (const data of Object.values(HISTORY_MAPS)) {
  test(`${data.id}: every place and label sits on the map, every step is consistent`, () => {
    const powers = new Set(data.powers.map((p) => p.id));
    const places = new Set(data.places.map((p) => p.id));
    for (const place of data.places) assert.ok(inside(data.map, place.at), `${place.id} outside the map`);
    let lastYear = -Infinity;
    data.steps.forEach((step, i) => {
      if (step.year !== undefined) {
        assert.ok(step.year > lastYear, `step ${i} year out of order`);
        lastYear = step.year;
      } else assert.equal(i, 0, 'only the opening step may have no year');
      assert.ok(inside(data.map, step.camera.at), `step ${i} camera outside the map`);
      assert.ok(step.sources.length > 0, `step ${i} has no source`);
      for (const id of step.places) assert.ok(places.has(id), `step ${i} names unknown place ${id}`);
      const seen = new Set<string>();
      for (const territory of step.territories) {
        assert.ok(powers.has(territory.power), `step ${i} unknown power ${territory.power}`);
        assert.ok(!seen.has(territory.power), `step ${i} lists ${territory.power} twice`);
        seen.add(territory.power);
        assert.ok(inside(data.map, territory.label), `step ${i} ${territory.power} label outside the map`);
        for (const shape of territory.shapes) assert.ok(shape.length >= 3, 'an outline needs three points');
      }
    });
    assert.ok(data.credits.length > 0, 'data credits are required');
  });

  test(`${data.id}: baked images are published`, () => {
    for (const suffix of ['.webp', '-height.png', '-land.png'])
      assert.ok(existsSync(new URL(`../../../public/images/history-map/${data.id}${suffix}`, import.meta.url)), `${data.id}${suffix} missing`);
  });
}
