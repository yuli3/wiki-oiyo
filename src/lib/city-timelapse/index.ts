import type { CityData } from "./types";
import { BEIJING } from "./cities/beijing.ts";
import { BUSAN } from "./cities/busan.ts";
import { ROME } from "./cities/rome.ts";
import { SEOUL } from "./cities/seoul.ts";
import { TOKYO } from "./cities/tokyo.ts";

/** Every city the `CityTimelapse` MDX component can show, keyed by its `city` prop. */
export const CITIES: Record<string, CityData> = {
  rome: ROME,
  seoul: SEOUL,
  busan: BUSAN,
  tokyo: TOKYO,
  beijing: BEIJING,
};
