/**
 * Pure helpers for the Rome timelapse (no DOM). Years are historical years:
 * negative = BC, positive = AD, and there is no year 0.
 */

/** Map window. Must match scripts/rome-timelapse/bake.py. */
export const MAP = { south: 41.862, north: 41.928, west: 12.432, east: 12.536 } as const;

/** Metres per map-width, used to turn radii in metres into map units. */
export const MAP_WIDTH_M = 8610;

const mercY = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return Math.log((1 + s) / (1 - s)) / 2;
};

/** Web-Mercator projection into 0..1 map units (x right, y down). */
export function project(lat: number, lon: number): [number, number] {
  const x = (lon - MAP.west) / (MAP.east - MAP.west);
  const top = mercY(MAP.north);
  const y = (top - mercY(lat)) / (top - mercY(MAP.south));
  return [x, y];
}

export const FIRST_YEAR = -753;

/** Slider steps are consecutive integers; this hides the missing year 0. */
export function yearToStep(year: number): number {
  return year < 0 ? year + 1 : year;
}

export function stepToYear(step: number): number {
  return step <= 0 ? step - 1 : step;
}

export function formatYear(year: number): string {
  return year < 0 ? `기원전 ${-year}년` : `${year}년`;
}

export interface PopulationPoint {
  year: number;
  people: number;
}

/** Log-linear interpolation between estimates; clamps outside the series. */
export function populationAt(series: readonly PopulationPoint[], year: number): number {
  const s = yearToStep(year);
  if (s <= yearToStep(series[0].year)) return series[0].people;
  for (let i = 1; i < series.length; i++) {
    const b = yearToStep(series[i].year);
    if (s <= b) {
      const a = yearToStep(series[i - 1].year);
      const t = b === a ? 1 : (s - a) / (b - a);
      return Math.exp(Math.log(series[i - 1].people) * (1 - t) + Math.log(series[i].people) * t);
    }
  }
  return series[series.length - 1].people;
}

/** "약 3천 명", "약 45만 명", "약 275만 명" — two significant figures. */
export function formatPeople(people: number): string {
  if (people < 10000) return `약 ${Math.max(1, Math.round(people / 1000))}천 명`;
  const man = people / 10000;
  const rounded = man >= 100 ? Math.round(man / 5) * 5 : man >= 10 ? Math.round(man) : Math.round(man * 2) / 2;
  return `약 ${rounded}만 명`;
}

/**
 * Index and blend factor of the keyframe pair around a year:
 * frame `index` at weight 1 - t, frame `index + 1` at weight t.
 */
export function keyframeBlend(years: readonly number[], year: number): { index: number; t: number } {
  const s = yearToStep(year);
  if (s <= yearToStep(years[0])) return { index: 0, t: 0 };
  for (let i = 1; i < years.length; i++) {
    const b = yearToStep(years[i]);
    if (s <= b) {
      const a = yearToStep(years[i - 1]);
      return { index: i - 1, t: (s - a) / (b - a) };
    }
  }
  return { index: years.length - 2, t: 1 };
}

export type LandmarkState = "hidden" | "standing" | "ruin";

export function landmarkState(
  mark: { from: number; ruin?: number; gone?: number },
  year: number,
): LandmarkState {
  const s = yearToStep(year);
  if (s < yearToStep(mark.from)) return "hidden";
  if (mark.gone !== undefined && s >= yearToStep(mark.gone)) return "hidden";
  if (mark.ruin !== undefined && s >= yearToStep(mark.ruin)) return "ruin";
  return "standing";
}

/** Last item whose year is at or before `year` (items sorted by year). */
export function latestAt<T extends { year: number }>(items: readonly T[], year: number): T | undefined {
  const s = yearToStep(year);
  let found: T | undefined;
  for (const item of items) {
    if (yearToStep(item.year) <= s) found = item;
    else break;
  }
  return found;
}
