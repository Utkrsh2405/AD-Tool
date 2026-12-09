import type { MetaTargetingSpec } from "@/lib/studio/meta-contract";
import type { SavedAudienceForm } from "./types";

/** Builds a Meta targeting JSON from the friendly form. Defaults to all of India. Pure. */
export function buildTargeting(f: SavedAudienceForm, extra?: { includeIds?: string[]; excludeIds?: string[] }): MetaTargetingSpec {
  const geo: Record<string, unknown> = f.regions.length || f.cities.length
    ? {
        ...(f.regions.length ? { regions: f.regions.map((r) => ({ key: r.key })) } : {}),
        ...(f.cities.length ? { cities: f.cities.map((c) => ({ key: c.key, radius: c.radiusKm ?? 17, distance_unit: "kilometer" })) } : {}),
      }
    : { countries: ["IN"] };
  const t: Record<string, unknown> = { geo_locations: geo, age_min: f.ageMin, age_max: f.ageMax };
  if (f.genders !== "all") t.genders = [f.genders === "male" ? 1 : 2];
  if (f.languages.length) t.locales = f.languages.map((l) => l.id);
  const flex: Record<string, unknown> = {};
  if (f.interests.length) flex.interests = f.interests.map((i) => ({ id: i.id, name: i.name }));
  if (f.behaviors.length) flex.behaviors = f.behaviors.map((i) => ({ id: i.id, name: i.name }));
  if (Object.keys(flex).length) t.flexible_spec = [flex];
  if (extra?.includeIds?.length) t.custom_audiences = extra.includeIds.map((id) => ({ id }));
  if (extra?.excludeIds?.length) t.excluded_custom_audiences = extra.excludeIds.map((id) => ({ id }));
  return t;
}

export const EMPTY_FORM: SavedAudienceForm = { ageMin: 18, ageMax: 45, genders: "all", regions: [], cities: [], interests: [], behaviors: [], languages: [] };
