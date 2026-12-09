import type { Rng } from "./generators-core";
import { int, weighted } from "./generators-core";

export interface GeoCity {
  city: string;
  state: string;
  /** First three digits of the pincode; state mapping agrees with src/lib/india/pincode.ts. */
  prefix: string;
  w: number;
}

export const CITIES: readonly GeoCity[] = [
  { city: "Mumbai", state: "Maharashtra", prefix: "400", w: 9 },
  { city: "Delhi", state: "Delhi", prefix: "110", w: 9 },
  { city: "Bengaluru", state: "Karnataka", prefix: "560", w: 8 },
  { city: "Hyderabad", state: "Telangana", prefix: "500", w: 5 },
  { city: "Chennai", state: "Tamil Nadu", prefix: "600", w: 4 },
  { city: "Kolkata", state: "West Bengal", prefix: "700", w: 3 },
  { city: "Pune", state: "Maharashtra", prefix: "411", w: 4 },
  { city: "Ahmedabad", state: "Gujarat", prefix: "380", w: 3 },
  { city: "Gurugram", state: "Haryana", prefix: "122", w: 3 },
  { city: "Noida", state: "Uttar Pradesh", prefix: "201", w: 3 },
  { city: "Jaipur", state: "Rajasthan", prefix: "302", w: 4 },
  { city: "Lucknow", state: "Uttar Pradesh", prefix: "226", w: 4 },
  { city: "Indore", state: "Madhya Pradesh", prefix: "452", w: 3 },
  { city: "Bhopal", state: "Madhya Pradesh", prefix: "462", w: 2 },
  { city: "Surat", state: "Gujarat", prefix: "395", w: 3 },
  { city: "Nagpur", state: "Maharashtra", prefix: "440", w: 2 },
  { city: "Patna", state: "Bihar", prefix: "800", w: 3 },
  { city: "Coimbatore", state: "Tamil Nadu", prefix: "641", w: 2 },
  { city: "Thiruvananthapuram", state: "Kerala", prefix: "695", w: 2 },
  { city: "Ludhiana", state: "Punjab", prefix: "141", w: 2 },
  { city: "Visakhapatnam", state: "Andhra Pradesh", prefix: "530", w: 2 },
  { city: "Bhubaneswar", state: "Odisha", prefix: "751", w: 2 },
  { city: "Guwahati", state: "Assam", prefix: "781", w: 2 },
  { city: "Ranchi", state: "Jharkhand", prefix: "834", w: 2 },
  { city: "Dehradun", state: "Uttarakhand", prefix: "248", w: 1 },
  { city: "Nashik", state: "Maharashtra", prefix: "422", w: 2 },
  { city: "Gorakhpur", state: "Uttar Pradesh", prefix: "273", w: 3 },
  { city: "Rohtak", state: "Haryana", prefix: "124", w: 2 },
  { city: "Belagavi", state: "Karnataka", prefix: "590", w: 2 },
  { city: "Muzaffarpur", state: "Bihar", prefix: "842", w: 3 },
  { city: "Raipur", state: "Chhattisgarh", prefix: "492", w: 2 },
  { city: "Bareilly", state: "Uttar Pradesh", prefix: "243", w: 3 },
  { city: "Jodhpur", state: "Rajasthan", prefix: "342", w: 2 },
  { city: "Salem", state: "Tamil Nadu", prefix: "636", w: 2 },
];

export function randomPlace(r: Rng): { city: string; state: string; pincode: string } {
  const c = weighted(r, CITIES.map((x) => ({ v: x, w: x.w })));
  return { city: c.city, state: c.state, pincode: `${c.prefix}${String(int(r, 0, 999)).padStart(3, "0")}` };
}
