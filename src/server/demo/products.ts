import type { Rng } from "./generators-core";
import { between, chance, int, pick, round2, weighted } from "./generators-core";

export interface GenVariant {
  shopifyId: string;
  sku: string;
  title: string;
  price: number;
  compareAt: number | null;
  cost: number;
  qty: number;
  inventoryItemId: string;
  barcode: string;
}

export interface GenProduct {
  idx: number;
  shopifyId: string;
  title: string;
  handle: string;
  productType: string;
  vendor: string;
  tags: string[];
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
  imageUrl: string;
  variants: GenVariant[];
  collections: string[]; // collection handles
  minPrice: number;
  maxPrice: number;
  compareAtMax: number | null;
  totalInventory: number;
  inStockVariantPct: number;
  /** Relative chance of being bought; 0 for drafts/archived. */
  weight: number;
}

interface TypeDef {
  type: string;
  count: number;
  names: string[];
  opts: string[];
  price: [number, number];
  cost: [number, number];
  colls: string[];
  vendor: string;
}

const SIZES = ["S", "M", "L", "XL", "XXL"];
const COLOURS = ["Indigo", "Mustard", "Maroon", "Teal", "Olive", "Blush Pink", "Charcoal", "Ivory", "Emerald", "Rust", "Navy", "Sage"];
const PRINTS = ["Block Print", "Embroidered", "Floral", "Solid", "Striped", "Bandhani", "Ikat", "Checked", "Printed", "Textured"];

const TYPES: TypeDef[] = [
  { type: "Kurta Sets", count: 18, names: ["Cotton Kurta Set", "Anarkali Kurta Set", "Straight Kurta with Palazzo", "Chanderi Kurta Set"], opts: SIZES, price: [899, 2999], cost: [0.3, 0.42], colls: ["ethnic-wear"], vendor: "Demo Ethnic Co" },
  { type: "Sarees", count: 14, names: ["Banarasi Silk Saree", "Cotton Handloom Saree", "Chiffon Party Saree", "Kanjivaram Style Saree"], opts: ["Red", "Green", "Blue", "Pink", "Gold"], price: [1499, 6999], cost: [0.35, 0.5], colls: ["ethnic-wear"], vendor: "Demo Weaves" },
  { type: "Mens Kurtas", count: 12, names: ["Linen Kurta", "Nehru Jacket Kurta Set", "Short Kurta", "Festive Silk Kurta"], opts: SIZES, price: [799, 2799], cost: [0.3, 0.42], colls: ["ethnic-wear"], vendor: "Demo Ethnic Co" },
  { type: "T-Shirts", count: 16, names: ["Oversized Tee", "Graphic Tee", "Polo T-Shirt", "Henley Tee"], opts: SIZES, price: [499, 999], cost: [0.25, 0.38], colls: ["western-wear"], vendor: "Demo Basics" },
  { type: "Sneakers", count: 12, names: ["Everyday Sneakers", "Chunky Sneakers", "Canvas Low-Tops", "Running Sneakers"], opts: ["6", "7", "8", "9", "10", "11"], price: [1999, 4999], cost: [0.35, 0.48], colls: ["footwear"], vendor: "Demo Footwear" },
  { type: "Hoodies", count: 8, names: ["Fleece Hoodie", "Zip Hoodie", "Oversized Hoodie"], opts: SIZES, price: [1299, 2499], cost: [0.3, 0.42], colls: ["western-wear"], vendor: "Demo Basics" },
  { type: "Jeans", count: 8, names: ["Straight Fit Jeans", "Mom Fit Jeans", "Slim Fit Jeans"], opts: ["28", "30", "32", "34", "36"], price: [1299, 2499], cost: [0.32, 0.44], colls: ["western-wear"], vendor: "Demo Denim" },
  { type: "Dresses", count: 10, names: ["Wrap Midi Dress", "Tiered Maxi Dress", "A-Line Dress", "Co-ord Set"], opts: SIZES, price: [999, 2999], cost: [0.28, 0.4], colls: ["western-wear"], vendor: "Demo Label" },
  { type: "Jewellery", count: 10, names: ["Jhumka Earrings", "Kundan Necklace Set", "Oxidised Silver Studs", "Temple Jewellery Set"], opts: ["Gold", "Silver", "Rose Gold"], price: [499, 1999], cost: [0.22, 0.35], colls: ["accessories"], vendor: "Demo Jewels" },
  { type: "Bags", count: 6, names: ["Canvas Tote Bag", "Jute Sling Bag", "Faux Leather Crossbody"], opts: ["Black", "Tan", "Olive", "Wine"], price: [799, 2499], cost: [0.28, 0.4], colls: ["accessories"], vendor: "Demo Carry" },
  { type: "Dupattas", count: 6, names: ["Phulkari Dupatta", "Silk Dupatta", "Chiffon Dupatta"], opts: ["Red", "Yellow", "Green", "Blue"], price: [599, 1499], cost: [0.25, 0.38], colls: ["ethnic-wear", "accessories"], vendor: "Demo Weaves" },
];

export const COLLECTIONS = [
  { handle: "new-arrivals", title: "New Arrivals" },
  { handle: "bestsellers", title: "Bestsellers" },
  { handle: "ethnic-wear", title: "Ethnic Wear" },
  { handle: "western-wear", title: "Western Wear" },
  { handle: "footwear", title: "Footwear" },
  { handle: "accessories", title: "Accessories" },
  { handle: "sale", title: "Sale" },
] as const;

/** Prices end in 99 (49 for the odd one), like a real Indian storefront. */
const snap = (r: Rng, v: number): number => (chance(r, 0.12) ? Math.floor(v / 100) * 100 + 49 : Math.floor(v / 100) * 100 + 99);

export function generateProducts(r: Rng): GenProduct[] {
  const out: GenProduct[] = [];
  const seen = new Set<string>();
  let idx = 0;
  for (const t of TYPES) {
    for (let k = 0; k < t.count; k++, idx++) {
      let title = `${pick(r, COLOURS)} ${pick(r, PRINTS)} ${pick(r, t.names)}`;
      if (seen.has(title)) title += ` - Style ${idx + 1}`;
      seen.add(title);
      const handle = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const base = snap(r, between(r, t.price[0], t.price[1]));
      const nVar = Math.min(t.opts.length, int(r, 3, 6));
      const opts = t.opts.slice(0, nVar);
      const profile = weighted(r, [{ v: "oos", w: 0.08 }, { v: "low", w: 0.2 }, { v: "ok", w: 0.72 }]);
      const costPct = between(r, t.cost[0], t.cost[1]);
      const onSale = chance(r, 0.35);
      const variants: GenVariant[] = opts.map((o, j) => {
        const price = base + (t.type !== "Sneakers" && j === opts.length - 1 && opts.length > 4 ? 100 : 0);
        const qty = profile === "oos" ? 0 : profile === "low" ? (chance(r, 0.4) ? 0 : int(r, 1, 6)) : chance(r, 0.1) ? 0 : int(r, 8, 80);
        return {
          shopifyId: `demo-v-${idx}-${j}`,
          sku: `DS-${String(idx + 1).padStart(3, "0")}-${o.replace(/\W/g, "").toUpperCase().slice(0, 3)}`,
          title: o,
          price,
          compareAt: onSale ? snap(r, price * between(r, 1.2, 1.6)) : null,
          cost: round2(price * costPct),
          qty,
          inventoryItemId: `demo-i-${idx}-${j}`,
          barcode: `890${String(idx * 10 + j).padStart(9, "0")}`,
        };
      });
      const status: GenProduct["status"] = idx % 29 === 7 ? "ARCHIVED" : idx % 23 === 5 ? "DRAFT" : "ACTIVE";
      const tags = [t.type.toLowerCase().replace(/[^a-z]+/g, "-")];
      const best = chance(r, 0.16);
      if (best) tags.push("Bestseller");
      if (chance(r, 0.2)) tags.push("New");
      if (onSale && chance(r, 0.4)) tags.push("Clearance");
      const colls = [...t.colls];
      if (tags.includes("New")) colls.push("new-arrivals");
      if (best) colls.push("bestsellers");
      if (tags.includes("Clearance")) colls.push("sale");
      const prices = variants.map((v) => v.price);
      const compares = variants.map((v) => v.compareAt ?? 0);
      const inStock = variants.filter((v) => v.qty > 0).length;
      const pop = best ? 6 : tags.includes("New") ? 2.2 : 1.4;
      const cheapBoost = t.price[1] < 1600 ? 1.8 : t.price[1] >= 4000 ? 0.45 : 1;
      out.push({
        idx, shopifyId: `demo-p-${idx}`, title, handle, productType: t.type, vendor: t.vendor, tags, status,
        imageUrl: `https://picsum.photos/seed/demo-p-${idx}/400/500`,
        variants, collections: colls,
        minPrice: Math.min(...prices), maxPrice: Math.max(...prices),
        compareAtMax: Math.max(...compares) || null,
        totalInventory: variants.reduce((s, v) => s + v.qty, 0),
        inStockVariantPct: round2((inStock / variants.length) * 100),
        weight: status === "ACTIVE" ? pop * cheapBoost * (profile === "oos" ? 0.3 : 1) * between(r, 0.6, 1.4) : 0,
      });
    }
  }
  return out;
}
