import assert from 'node:assert/strict';
import test from 'node:test';
import { ERAS, EVENTS, EXTENTS, LANDMARKS, POPULATION, WALLS } from './data.ts';
import {
  FIRST_YEAR,
  formatPeople,
  formatYear,
  keyframeBlend,
  landmarkState,
  latestAt,
  populationAt,
  project,
  stepToYear,
  yearToStep,
} from './logic.ts';

test('slider steps skip the missing year 0', () => {
  assert.equal(yearToStep(-1) + 1, yearToStep(1));
  for (const year of [-753, -1, 1, 476, 2026]) assert.equal(stepToYear(yearToStep(year)), year);
  assert.equal(formatYear(-753), '기원전 753년');
  assert.equal(formatYear(1870), '1870년');
});

test('projection keeps every feature inside the map window', () => {
  const inside = ([lat, lon]: [number, number]) => {
    const [x, y] = project(lat, lon);
    assert.ok(x > 0 && x < 1 && y > 0 && y < 1, `${lat},${lon} -> ${x},${y}`);
  };
  for (const mark of LANDMARKS) inside(mark.at);
  for (const wall of WALLS) wall.line.forEach(inside);
  // north is up, east is right
  assert.ok(project(41.92, 12.48)[1] < project(41.87, 12.48)[1]);
  assert.ok(project(41.9, 12.45)[0] < project(41.9, 12.52)[0]);
});

test('population follows the known shape: peak, collapse, modern boom', () => {
  assert.ok(populationAt(POPULATION, 150) >= 900000);
  assert.ok(populationAt(POPULATION, 1377) <= 25000);
  assert.ok(populationAt(POPULATION, 2021) > 2700000);
  assert.equal(populationAt(POPULATION, -2000), POPULATION[0].people);
  assert.equal(formatPeople(3000), '약 3천 명');
  assert.equal(formatPeople(212432), '약 21만 명');
  assert.equal(formatPeople(2749031), '약 275만 명');
});

test('data is in time order and starts at the founding', () => {
  const ascending = (years: number[]) => years.every((y, i) => i === 0 || years[i - 1] < y);
  assert.ok(ascending(POPULATION.map((p) => p.year)));
  assert.ok(ascending(EXTENTS.map((e) => e.year)));
  assert.ok(ascending(ERAS.map((e) => e.from)));
  assert.ok(EVENTS.every((e, i) => i === 0 || EVENTS[i - 1].year <= e.year));
  assert.equal(ERAS[0].from, FIRST_YEAR);
  assert.equal(EVENTS[0].year, FIRST_YEAR);
  assert.equal(new Set(LANDMARKS.map((m) => m.id)).size, LANDMARKS.length);
});

test('keyframe blend and landmark states', () => {
  const years = EXTENTS.map((e) => e.year);
  assert.deepEqual(keyframeBlend(years, FIRST_YEAR), { index: 0, t: 0 });
  const mid = keyframeBlend(years, 500);
  assert.equal(years[mid.index], 400);
  assert.ok(mid.t > 0.4 && mid.t < 0.6);
  assert.equal(keyframeBlend(years, 3000).t, 1);

  const colosseum = LANDMARKS.find((m) => m.id === 'colosseum')!;
  assert.equal(landmarkState(colosseum, 79), 'hidden');
  assert.equal(landmarkState(colosseum, 80), 'standing');
  assert.equal(landmarkState(colosseum, 1500), 'ruin');
  const oldPeter = LANDMARKS.find((m) => m.id === 'oldpeter')!;
  assert.equal(landmarkState(oldPeter, 1505), 'standing');
  assert.equal(landmarkState(oldPeter, 1506), 'hidden');

  assert.equal(latestAt(EVENTS, 100)?.year, 80);
  assert.equal(latestAt(EVENTS, -800), undefined);
});
