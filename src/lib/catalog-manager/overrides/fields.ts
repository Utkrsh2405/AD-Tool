import { z } from "zod";

/** Fields a store owner may override at push time. Never written back to Shopify. */
export const OVERRIDE_FIELDS = [
  "TITLE", "DESCRIPTION", "PRICE_OVERRIDE", "IMAGE_URL", "GENDER", "AGE_GROUP", "CONDITION", "BRAND", "GOOGLE_CATEGORY",
  "CUSTOM_LABEL_0", "CUSTOM_LABEL_1", "CUSTOM_LABEL_2", "CUSTOM_LABEL_3", "CUSTOM_LABEL_4", "AVAILABILITY", "EXCLUDE",
] as const;
export type OverrideField = (typeof OVERRIDE_FIELDS)[number];

export const FIELD_LABEL: Record<OverrideField, string> = {
  TITLE: "Title", DESCRIPTION: "Description", PRICE_OVERRIDE: "Price (INR)", IMAGE_URL: "Image link", GENDER: "Gender",
  AGE_GROUP: "Age group", CONDITION: "Condition", BRAND: "Brand", GOOGLE_CATEGORY: "Google category",
  CUSTOM_LABEL_0: "Custom label 0", CUSTOM_LABEL_1: "Custom label 1", CUSTOM_LABEL_2: "Custom label 2",
  CUSTOM_LABEL_3: "Custom label 3", CUSTOM_LABEL_4: "Custom label 4", AVAILABILITY: "Availability", EXCLUDE: "Exclude from ads",
};

export const ENUM_OPTIONS: Partial<Record<OverrideField, { value: string; label: string }[]>> = {
  GENDER: [{ value: "female", label: "Female" }, { value: "male", label: "Male" }, { value: "unisex", label: "Unisex" }],
  AGE_GROUP: [{ value: "adult", label: "Adult" }, { value: "kids", label: "Kids" }, { value: "toddler", label: "Toddler" }, { value: "infant", label: "Infant" }, { value: "newborn", label: "Newborn" }],
  CONDITION: [{ value: "new", label: "New" }, { value: "refurbished", label: "Refurbished" }, { value: "used", label: "Used" }],
  AVAILABILITY: [{ value: "in stock", label: "In stock" }, { value: "out of stock", label: "Out of stock" }, { value: "preorder", label: "Pre-order" }],
};

const text = (max: number) => z.string().trim().min(1, "Enter a value").max(max, `Keep it under ${max} characters`);

export const OVERRIDE_VALUE: Record<OverrideField, z.ZodType<unknown>> = {
  TITLE: text(150),
  DESCRIPTION: text(5000),
  PRICE_OVERRIDE: z.number({ message: "Enter a price in rupees" }).positive("Price must be above zero").max(10_000_000).transform((n) => Math.round(n * 100) / 100),
  IMAGE_URL: z.string().trim().max(2000, "Link is too long").url("Enter a full image link").refine((u) => /^https:\/\//i.test(u), "Image links must start with https://"),
  GENDER: z.enum(["female", "male", "unisex"]),
  AGE_GROUP: z.enum(["adult", "kids", "toddler", "infant", "newborn"]),
  CONDITION: z.enum(["new", "refurbished", "used"]),
  BRAND: text(70),
  GOOGLE_CATEGORY: text(250),
  CUSTOM_LABEL_0: text(100), CUSTOM_LABEL_1: text(100), CUSTOM_LABEL_2: text(100), CUSTOM_LABEL_3: text(100), CUSTOM_LABEL_4: text(100),
  AVAILABILITY: z.enum(["in stock", "out of stock", "preorder"]),
  EXCLUDE: z.object({ platforms: z.array(z.enum(["META", "GOOGLE"])).max(2) }),
};

export function isOverrideField(f: string): f is OverrideField { return (OVERRIDE_FIELDS as readonly string[]).includes(f); }

export function parseOverrideValue(field: OverrideField, value: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  const r = OVERRIDE_VALUE[field].safeParse(value);
  return r.success ? { ok: true, value: r.data } : { ok: false, error: r.error.issues[0]?.message ?? "That value is not valid" };
}
