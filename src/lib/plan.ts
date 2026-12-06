import type { Meal, Nutrients, PantryLocation, PantryUnit, Recipe } from "./types";
import { formatQty, nutrientsFor, roundQty } from "./pantry";

export interface PlanItem extends Nutrients {
  name: string;
  portion?: string;
  /** Set when this item is one of the user's saved meal-kit recipes */
  kitId?: number;
  brand?: string;
  /** Set when this item uses something from the pantry; `pantryQty` is the amount used, in that item's unit */
  pantryId?: number;
  pantryQty?: number;
}

/** A pantry item the user ticked for this plan (what the planner is given). */
export interface PlanPantryItem {
  id: number;
  name: string;
  brand?: string;
  location: PantryLocation;
  unit: PantryUnit;
  /** How much is in stock */
  available: number;
  /** Per 100 g/ml (or per item for "each"); null = unknown, the AI estimates */
  per: Nutrients | null;
}

/** A saved meal-kit recipe offered to the planner (per serving, from the card). */
export interface PlanKit extends Nutrients {
  id: number;
  name: string;
  brand?: string;
  /** The saved portion the numbers are for, e.g. "1 serving" or "1 × pack (400 g)" */
  portion?: string;
}

export interface PlanMeal {
  meal: Meal;
  title: string;
  method?: string;
  items: PlanItem[];
}

export interface MealPlan {
  meals: PlanMeal[];
  notes?: string;
}

/** Split a method paragraph into steps (one per sentence). */
export function methodSteps(method?: string): string[] {
  return (method ?? "")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The recipe a planned meal's logged entries carry: its components + method. */
export function mealRecipe(m: PlanMeal): Recipe | undefined {
  const steps = methodSteps(m.method);
  if (m.items.length < 2 && !steps.length) return undefined;
  return {
    partOf: m.title || undefined,
    ingredients: m.items.map((i) => (i.portion ? `${i.name} (${i.portion})` : i.name)),
    steps,
  };
}

export interface PlanTargets extends Nutrients {
  /** Never plan below this (1200 women / 1500 men) */
  floor: number;
}

/** How far under the calorie goal a plan may land. Over the goal is never allowed. */
export const UNDER_TOLERANCE = 150;

export function calorieWindow(t: PlanTargets) {
  const max = Math.round(t.kcal);
  const min = Math.min(max, Math.max(t.floor, max - UNDER_TOLERANCE));
  return { min, max };
}

const KEYS: (keyof Nutrients)[] = ["kcal", "protein", "carbs", "fat", "fibre"];

export function planTotals(plan: MealPlan): Nutrients {
  const t: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
  for (const m of plan.meals) for (const i of m.items) for (const k of KEYS) t[k] += Number(i[k]) || 0;
  for (const k of KEYS) t[k] = Math.round(t[k]);
  return t;
}

export function checkPlan(plan: MealPlan, targets: PlanTargets) {
  const totals = planTotals(plan);
  const { min, max } = calorieWindow(targets);
  const within = totals.kcal >= min && totals.kcal <= max;
  const problem = within
    ? null
    : totals.kcal > max
      ? `The plan totals ${totals.kcal} kcal, which is ${totals.kcal - max} kcal OVER the ${max} kcal limit.`
      : `The plan totals ${totals.kcal} kcal, which is ${min - totals.kcal} kcal UNDER the ${min} kcal minimum.`;
  return { totals, min, max, within, problem };
}

const MEAL_ORDER: Meal[] = ["breakfast", "lunch", "dinner", "snack"];
const num = (v: unknown, dp = 1) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10 ** dp) / 10 ** dp : 0;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/* eslint-disable @typescript-eslint/no-explicit-any -- untrusted JSON from the model */
/** Validate + normalise a plan from the model (or from storage). Throws if unusable. */
export function normalisePlan(raw: any): MealPlan {
  const meals: PlanMeal[] = (Array.isArray(raw?.meals) ? raw.meals : [])
    .map((m: any) => ({
      meal: (MEAL_ORDER.includes(m?.meal) ? m.meal : "snack") as Meal,
      title: str(m?.title, 100) || "Meal",
      method: str(m?.method, 800) || undefined,
      items: (Array.isArray(m?.items) ? m.items : [])
        .filter((i: any) => str(i?.name, 100))
        .slice(0, 12)
        .map((i: any) => ({
          name: str(i.name, 100),
          portion: str(i.portion, 100) || undefined,
          kitId: Number.isInteger(i.kitId) ? i.kitId : undefined,
          pantryId: Number.isInteger(i.pantryId) ? i.pantryId : undefined,
          pantryQty: Number.isFinite(Number(i.qty ?? i.pantryQty)) && Number(i.qty ?? i.pantryQty) > 0 ? Number(i.qty ?? i.pantryQty) : undefined,
          kcal: num(i.kcal, 0),
          protein: num(i.protein),
          carbs: num(i.carbs),
          fat: num(i.fat),
          fibre: num(i.fibre),
        })),
    }))
    .filter((m: PlanMeal) => m.items.length > 0)
    .slice(0, 8)
    .sort((a: PlanMeal, b: PlanMeal) => MEAL_ORDER.indexOf(a.meal) - MEAL_ORDER.indexOf(b.meal));
  if (!meals.length) throw new SyntaxError("Plan had no meals");
  return { meals, notes: str(raw?.notes, 400) || undefined };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Kit items always carry the card's numbers, whatever the model wrote. Unknown kitIds are
 * dropped (treated as normal food). Returns the names of ticked kits missing from the plan.
 */
export function applyKits(plan: MealPlan, kits: PlanKit[]): { plan: MealPlan; missing: string[] } {
  const byId = new Map(kits.map((k) => [k.id, k]));
  const used = new Set<number>();
  const meals = plan.meals.map((m) => ({
    ...m,
    items: m.items.map((i) => {
      const k = i.kitId !== undefined ? byId.get(i.kitId) : undefined;
      if (!k) return { ...i, kitId: undefined };
      used.add(k.id);
      return { ...i, kitId: k.id, name: k.name, brand: k.brand, portion: k.portion || "1 serving", kcal: k.kcal, protein: k.protein, carbs: k.carbs, fat: k.fat, fibre: k.fibre };
    }),
  }));
  return { plan: { ...plan, meals }, missing: kits.filter((k) => !used.has(k.id)).map((k) => k.name) };
}

/**
 * Pantry items get their numbers from what's on the shelf, not from the model: quantity is
 * clamped to what's in stock (across the whole plan), and nutrition is the stored per-unit
 * value × quantity. Items with no stored nutrition keep the model's estimate. Unknown ids are
 * treated as normal food. Returns the names of ticked items that are missing from the plan.
 */
export function applyPantry(plan: MealPlan, pantry: PlanPantryItem[]): { plan: MealPlan; missing: string[]; trimmed: string[] } {
  const byId = new Map(pantry.map((p) => [p.id, p]));
  const left = new Map(pantry.map((p) => [p.id, p.available]));
  const used = new Set<number>();
  const trimmed: string[] = [];
  const meals = plan.meals
    .map((m) => ({
      ...m,
      items: m.items.flatMap((i): PlanItem[] => {
        const p = i.pantryId !== undefined ? byId.get(i.pantryId) : undefined;
        if (!p) return [{ ...i, pantryId: undefined, pantryQty: undefined }];
        const asked = roundQty(i.pantryQty ?? 0, p.unit) || roundQty(p.available, p.unit);
        const qty = Math.min(asked, left.get(p.id) ?? 0);
        if (qty <= 0) {
          trimmed.push(p.name);
          return [];
        }
        if (qty < asked) trimmed.push(p.name);
        left.set(p.id, (left.get(p.id) ?? 0) - qty);
        used.add(p.id);
        const n = nutrientsFor(p, qty);
        return [
          {
            ...i,
            name: p.name,
            brand: p.brand,
            pantryId: p.id,
            pantryQty: qty,
            portion: formatQty(qty, p.unit),
            ...(n ?? {}),
          },
        ];
      }),
    }))
    .filter((m) => m.items.length > 0);
  return { plan: { ...plan, meals }, missing: pantry.filter((p) => !used.has(p.id)).map((p) => p.name), trimmed };
}

/** What a plan takes out of the pantry, per item. */
export function pantryUses(plan: MealPlan): { id: number; qty: number }[] {
  const total = new Map<number, number>();
  for (const m of plan.meals) for (const i of m.items) if (i.pantryId !== undefined && i.pantryQty) total.set(i.pantryId, (total.get(i.pantryId) ?? 0) + i.pantryQty);
  return [...total].map(([id, qty]) => ({ id, qty }));
}
