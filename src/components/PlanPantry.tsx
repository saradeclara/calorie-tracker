"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { PLAN_PANTRY_KEY, setTickedPantry } from "@/lib/planner";
import { formatQty } from "@/lib/pantry";
import { Icon } from "./ui";

/** "From your pantry": the ticked items the plan has to use. Pick them on the Pantry tab. */
export function PlanPantry({ onOpenPantry }: { onOpenPantry: () => void }) {
  const items = useLiveQuery(
    async () => {
      const ids = ((await db.settings.get(PLAN_PANTRY_KEY))?.value as number[]) ?? [];
      return (await db.pantry.bulkGet(ids)).filter((p): p is NonNullable<typeof p> => !!p);
    },
    [],
  );
  if (!items) return null;

  return (
    <section className="space-y-2 rounded-[1.375rem] bg-card p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">From your pantry</h2>
        {items.length > 0 && <span className="tabular text-xs text-muted">{items.length} to use</span>}
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted">
          Tick what&apos;s in your fridge, freezer or cupboards and the plan will use it, then take it out of stock when you log the day.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-soft px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{p.name}</span>
                <span className="tabular block truncate text-xs text-muted">
                  {formatQty(p.quantity, p.unit)} in {p.location}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setTickedPantry(items.map((x) => x.id!).filter((id) => id !== p.id))}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted active:bg-card"
                aria-label={`Don't use ${p.name}`}
              >
                <Icon name="close" className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onOpenPantry} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-soft text-sm font-semibold">
        <Icon name="pantry" className="h-4 w-4" /> {items.length > 0 ? "Change selection" : "Choose from pantry"}
      </button>
    </section>
  );
}
