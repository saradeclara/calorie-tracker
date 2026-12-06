import type { NewPantryItem } from "./db";
import type { Nutrients, PantryItem, PantryLocation, PantrySource, PantryUnit } from "./types";
import { scale } from "./nutrition";

/** Nutrition for `qty` of an item (per 100 g/ml, or per single item for "each"). null if unknown. */
export function nutrientsFor(item: { per?: Nutrients | null; unit: PantryUnit }, qty: number): Nutrients | null {
  if (!item.per) return null;
  return scale(item.per, item.unit === "each" ? qty : qty / 100);
}

/** What the nutrition basis is, for labels: "per 100 g", "per item". */
export const basisLabel = (unit: PantryUnit) => (unit === "each" ? "per item" : `per 100 ${unit}`);

const trim = (n: number) => String(Math.round(n * 100) / 100);

export function formatQty(quantity: number, unit: PantryUnit): string {
  if (unit === "each") return `${trim(quantity)} ${quantity === 1 ? "item" : "items"}`;
  if (unit === "g" && quantity >= 1000) return `${trim(quantity / 1000)} kg`;
  if (unit === "ml" && quantity >= 1000) return `${trim(quantity / 1000)} L`;
  return `${trim(quantity)} ${unit}`;
}

/** Sensible amount to cook with: whole g/ml, halves for items. */
export function roundQty(qty: number, unit: PantryUnit): number {
  const n = Number(qty);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return unit === "each" ? Math.round(n * 2) / 2 : Math.round(n);
}

/* ---------- Form drafts ---------- */

type Per = Record<keyof Nutrients, number | "">;
export const NO_PER: Per = { kcal: "", protein: "", carbs: "", fat: "", fibre: "" };

/** An item being added or edited: numbers can be blank while typing. */
export interface PantryDraft {
  name: string;
  brand: string;
  barcode?: string;
  location: PantryLocation;
  unit: PantryUnit;
  quantity: number | "";
  per: Per;
  estimated?: boolean;
  source: PantrySource;
}

export const perToDraft = (n: Nutrients | null | undefined): Per => (n ? { ...n } : { ...NO_PER });

export function draftFromItem(p: PantryItem): PantryDraft {
  return {
    name: p.name,
    brand: p.brand ?? "",
    barcode: p.barcode,
    location: p.location,
    unit: p.unit,
    quantity: p.quantity,
    per: perToDraft(p.per),
    estimated: p.estimated,
    source: p.source,
  };
}

/** null when the draft isn't usable yet (no name or amount). Nutrition is kept only if calories are filled in. */
export function toNewItem(d: PantryDraft): NewPantryItem | null {
  const quantity = Number(d.quantity);
  if (!d.name.trim() || !(quantity > 0)) return null;
  const per = d.per.kcal === "" ? undefined : { kcal: Number(d.per.kcal) || 0, protein: Number(d.per.protein) || 0, carbs: Number(d.per.carbs) || 0, fat: Number(d.per.fat) || 0, fibre: Number(d.per.fibre) || 0 };
  return {
    name: d.name.trim(),
    brand: d.brand.trim() || undefined,
    barcode: d.barcode,
    location: d.location,
    unit: d.unit,
    quantity,
    per,
    // The form clears this flag when someone edits the numbers themselves.
    estimated: per && d.estimated ? true : undefined,
    source: d.source,
  };
}
