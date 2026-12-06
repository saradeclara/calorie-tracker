import { PLAN_PANTRY_KEY, db, deductPantry, getGoals, getSetting, logEntries, setSetting } from "./db";
import { fromKey, todayKey, addDays } from "./dates";
import type { PlanResponse } from "./api";
import { mealRecipe, pantryUses, type MealPlan, type PlanKit, type PlanPantryItem, type PlanTargets } from "./plan";
import type { Profile } from "./deficit";

export interface PlanTurn {
  role: "user" | "assistant";
  content: string;
  at: number;
}

/** The one active plan, kept on the device. */
export interface StoredPlan {
  date: string;
  plan: MealPlan;
  check: PlanResponse["check"];
  chat: PlanTurn[];
  loggedAt?: number;
}

export const PLAN_KEY = "mealPlan";

export const planTurn = (role: PlanTurn["role"], content: string): PlanTurn => ({ role, content, at: Date.now() });

/** Your calorie goal (from Goals & settings) + macro targets + safe floor. */
export async function planTargets(): Promise<PlanTargets> {
  const [g, profile] = await Promise.all([getGoals(), getSetting<Partial<Profile> | null>("deficitProfile", null)]);
  return {
    kcal: g.kcal,
    protein: g.protein,
    carbs: g.carbs,
    fat: g.fat,
    fibre: g.fibre,
    floor: profile?.sex === "male" ? 1500 : 1200,
  };
}

/** Trigger names for the AI, only if the user opted in to sharing. */
export async function sharedTriggers(): Promise<string[]> {
  if (!(await getSetting<boolean>("coachShareReflux", false))) return [];
  return (await db.foods.toArray()).filter((f) => f.trigger).map((f) => f.name);
}

export function dayLabel(date: string): string {
  const base = fromKey(date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const t = todayKey();
  return date === t ? `${base} (today)` : date === addDays(t, 1) ? `${base} (tomorrow)` : base;
}

export function savePlan(p: StoredPlan | null) {
  return setSetting(PLAN_KEY, p);
}

/**
 * Add every planned item to that day's log. The first time a plan is logged, what it used is
 * taken out of the pantry. Returns the names of pantry items that ran out.
 */
export async function logPlan(p: StoredPlan): Promise<string[]> {
  await logEntries(
    p.plan.meals.flatMap((m) => {
      const recipe = mealRecipe(m);
      return m.items.map((i) => ({
        name: i.name,
        brand: i.brand, // kit items link back to the saved recipe
        portion: i.portion,
        kcal: i.kcal,
        protein: i.protein,
        carbs: i.carbs,
        fat: i.fat,
        fibre: i.fibre,
        source: "ai" as const,
        date: p.date,
        meal: m.meal,
        recipe,
      }));
    }),
  );
  // Logging the same plan again doesn't use the food twice.
  const usedUp = p.loggedAt ? [] : await deductPantry(pantryUses(p.plan));
  await savePlan({ ...p, loggedAt: Date.now() });
  return usedUp;
}

/* ---------- Meal kits for the planner ---------- */

export const PLAN_KITS_KEY = "planKits";

/** The saved kit recipes currently ticked for planning. */
export async function tickedKits(): Promise<PlanKit[]> {
  const ids = await getSetting<number[]>(PLAN_KITS_KEY, []);
  if (!ids.length) return [];
  const foods = await db.foods.bulkGet(ids);
  return foods
    .filter((f): f is NonNullable<typeof f> => !!f && f.kind === "recipe")
    .map((f) => ({ id: f.id!, name: f.name, brand: f.brand, portion: f.portion, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, fibre: f.fibre }));
}

/** Tick a saved meal for planning (no-op if already ticked). */
export async function tickKit(id: number) {
  const ids = await getSetting<number[]>(PLAN_KITS_KEY, []);
  if (!ids.includes(id)) await setTickedKits([...ids, id]);
}

export function setTickedKits(ids: number[]) {
  return setSetting(PLAN_KITS_KEY, ids);
}

/* ---------- Pantry for the planner ---------- */

export { PLAN_PANTRY_KEY };

/** The pantry items currently ticked for the next plan (deleted ones drop out). */
export async function tickedPantry(): Promise<PlanPantryItem[]> {
  const ids = await getSetting<number[]>(PLAN_PANTRY_KEY, []);
  if (!ids.length) return [];
  const items = await db.pantry.bulkGet(ids);
  return items
    .filter((p): p is NonNullable<typeof p> => !!p && p.quantity > 0)
    .map((p) => ({ id: p.id!, name: p.name, brand: p.brand, location: p.location, unit: p.unit, available: p.quantity, per: p.per ?? null }));
}

export function setTickedPantry(ids: number[]) {
  return setSetting(PLAN_PANTRY_KEY, ids);
}
