import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { CITIES } from './index.ts';
import {
  formatPeople,
  formatYear,
  keyframeBlend,
  landmarkState,
  latestAt,
  mapWidthM,
  playbackRate,
  populationAt,
  project,
  stepToYear,
  yearToStep,
} from './logic.ts';

const ROME = CITIES.rome;

test('slider steps skip the missing year 0', () => {
  assert.equal(yearToStep(-1) + 1, yearToStep(1));
  for (const year of [-753, -1, 1, 476, 2026]) assert.equal(stepToYear(yearToStep(year)), year);
  assert.equal(formatYear(-753), '기원전 753년');
  assert.equal(formatYear(1870), '1870년');
});

test('people are written in Korean units', () => {
  assert.equal(formatPeople(3000), '약 3천 명');
  assert.equal(formatPeople(212432), '약 21만 명');
  assert.equal(formatPeople(2749031), '약 275만 명');
  assert.equal(formatPeople(10612577), '약 1060만 명');
});

for (const city of Object.values(CITIES)) {
  test(`${city.id}: every feature sits inside the map window`, () => {
    const inside = ([lat, lon]: [number, number], what: string) => {
      const [x, y] = project(city.map, lat, lon);
      assert.ok(x > 0 && x < 1 && y > 0 && y < 1, `${what} ${lat},${lon} -> ${x},${y}`);
    };
    for (const mark of city.landmarks) inside(mark.at, mark.id);
    for (const wall of city.walls) wall.line.forEach((point) => inside(point, wall.id));
    for (const place of city.places) inside(place.at, place.name);
    for (const extent of city.extents) {
      for (const circle of extent.circles) {
        const [x, y] = project(city.map, circle.at[0], circle.at[1]);
        assert.ok(x > -0.2 && x < 1.2 && y > -0.2 && y < 1.2, `extent ${extent.year}`);
      }
    }
    assert.ok(mapWidthM(city.map) > 5000 && mapWidthM(city.map) < 40000);
  });

  test(`${city.id}: data is in time order and lines up`, () => {
    const ascending = (years: number[]) => years.every((y, i) => i === 0 || years[i - 1] < y);
    assert.ok(ascending(city.population.map((p) => p.year)), 'population');
    assert.ok(ascending(city.extents.map((e) => e.year)), 'extents');
    assert.ok(ascending(city.eras.map((e) => e.from)), 'eras');
    assert.ok(city.events.every((e, i) => i === 0 || city.events[i - 1].year <= e.year), 'events');
    const first = city.eras[0].from;
    const last = city.population[city.population.length - 1].year;
    assert.equal(city.events[0].year, first);
    assert.equal(city.population[0].year, first);
    assert.equal(city.extents[0].year, first);
    assert.ok(city.extents[city.extents.length - 1].year <= last);
    assert.ok(city.events.every((e) => e.year <= last));
    assert.equal(new Set(city.landmarks.map((m) => m.id)).size, city.landmarks.length);
    for (const mark of city.landmarks) {
      assert.ok(mark.from >= first && mark.from <= last, mark.id);
      if (mark.ruin !== undefined) assert.ok(mark.ruin > mark.from, mark.id);
      if (mark.back !== undefined) assert.ok(mark.ruin !== undefined && mark.back > mark.ruin, mark.id);
      if (mark.gone !== undefined) assert.ok(mark.gone > (mark.back ?? mark.ruin ?? mark.from), mark.id);
    }
    assert.ok(city.population.every((p) => p.people >= 1000));
  });
}

test('rome: population follows the known shape: peak, collapse, modern boom', () => {
  assert.ok(populationAt(ROME.population, 150) >= 900000);
  assert.ok(populationAt(ROME.population, 1377) <= 25000);
  assert.ok(populationAt(ROME.population, 2021) > 2700000);
  assert.equal(populationAt(ROME.population, -2000), ROME.population[0].people);
});

test('keyframe blend and landmark states', () => {
  const years = ROME.extents.map((e) => e.year);
  assert.deepEqual(keyframeBlend(years, -753), { index: 0, t: 0 });
  const mid = keyframeBlend(years, 500);
  assert.equal(years[mid.index], 400);
  assert.ok(mid.t > 0.4 && mid.t < 0.6);
  assert.equal(keyframeBlend(years, 3000).t, 1);

  const colosseum = ROME.landmarks.find((m) => m.id === 'colosseum')!;
  assert.equal(landmarkState(colosseum, 79), 'hidden');
  assert.equal(landmarkState(colosseum, 80), 'standing');
  assert.equal(landmarkState(colosseum, 1500), 'ruin');
  const oldPeter = ROME.landmarks.find((m) => m.id === 'oldpeter')!;
  assert.equal(landmarkState(oldPeter, 1505), 'standing');
  assert.equal(landmarkState(oldPeter, 1506), 'hidden');
  const rebuilt = { from: 1395, ruin: 1592, back: 1867 };
  assert.equal(landmarkState(rebuilt, 1700), 'ruin');
  assert.equal(landmarkState(rebuilt, 1900), 'standing');

  assert.equal(latestAt(ROME.events, 100)?.year, 80);
  assert.equal(latestAt(ROME.events, -800), undefined);
});

test('playback slows down in short eras and never exceeds the base rate', () => {
  const eras = [{ from: -100 }, { from: 900 }, { from: 1950 }, { from: 1990 }];
  assert.equal(playbackRate(eras, 2026, 100, 50), 50);
  assert.equal(playbackRate(eras, 2026, 1960, 50), 10);
  assert.equal(playbackRate(eras, 2026, 2026, 50), 9);
  for (const city of Object.values(CITIES)) {
    const last = city.population[city.population.length - 1].year;
    for (const era of city.eras) assert.ok(playbackRate(city.eras, last, era.from, 60) >= 1, `${city.id} ${era.name}`);
  }
});

for (const city of Object.values(CITIES)) {
  test(`${city.id}: the 3D view has its baked files and a model for every landmark`, () => {
    const file = (suffix: string) => new URL(`../../../public/images/city-timelapse/${city.id}${suffix}`, import.meta.url);
    assert.ok(city.terrainMaxM && city.terrainMaxM > 0, 'terrainMaxM');
    assert.ok(existsSync(file('-height.png')), 'height map');
    if (city.buildingGrid) assert.ok(existsSync(file('-buildings.png')), 'building grid');
    if (city.buildingYears) assert.ok(city.buildingGrid && existsSync(file('-years.png')), 'building years');
    if (city.waterOverlay) assert.ok(existsSync(file('-water.webp')), 'water overlay');
    for (const mark of city.landmarks) assert.ok(mark.model, `${mark.id} has no model`);
  });
}
