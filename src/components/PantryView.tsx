"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, deletePantryItem, updatePantryItem } from "@/lib/db";
import { PLAN_PANTRY_KEY, setTickedPantry } from "@/lib/planner";
import { basisLabel, draftFromItem, formatQty } from "@/lib/pantry";
import { PANTRY_LOCATIONS, type PantryItem, type PantryLocation } from "@/lib/types";
import { Button, Icon, ScreenHeader, Segmented, Sheet, cx, headerActionClass } from "./ui";
import { AddPantrySheet } from "./AddPantrySheet";
import { PantryItemForm } from "./PantryItemForm";

type Filter = "all" | PantryLocation;

const LOCATION_ICON: Record<PantryLocation, string> = { fridge: "fridge", freezer: "freezer", pantry: "cupboard" };

/**
 * What's in the fridge, freezer and cupboards. Tick items to have the next meal plan use them
 * (the plan then takes them out of stock when you log it).
 */
export function PantryView({ notify, onPlan }: { notify: (m: string) => void; onPlan: () => void }) {
  const items = useLiveQuery(() => db.pantry.toArray(), []);
  const ticked = useLiveQuery(() => db.settings.get(PLAN_PANTRY_KEY).then((r) => (r?.value as number[]) ?? []), []);
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PantryItem | null>(null);

  if (!items || !ticked) return null;

  const on = new Set(ticked.filter((id) => items.some((p) => p.id === id)));
  const shown = items
    .filter((p) => filter === "all" || p.location === filter)
    .sort((a, b) => a.name.localeCompare(b.name));
  const count = (l: PantryLocation) => items.filter((p) => p.location === l).length;
  const toggle = (id: number) => setTickedPantry(on.has(id) ? [...on].filter((x) => x !== id) : [...on, id]);

  const groups = (filter === "all" ? PANTRY_LOCATIONS : PANTRY_LOCATIONS.filter((l) => l.id === filter))
    .map((l) => ({ ...l, items: shown.filter((p) => p.location === l.id) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="pb-28">
      <ScreenHeader
        title="Pantry"
        action={
          <button onClick={() => setAdding(true)} className={cx(headerActionClass, "flex items-center gap-1.5")}>
            <Icon name="plus" weight="bold" className="h-4 w-4" /> Add
          </button>
        }
      />

      <div className="space-y-3 px-4">
        <section className="space-y-3 rounded-[2rem] bg-hero p-5 text-on-hero" aria-label="Pantry summary">
          <div className="flex items-end justify-between gap-3">
            <span className="tabular whitespace-nowrap">
              <span className="font-display text-[2.4rem] leading-none font-bold">{items.length}</span>{" "}
              <span className="text-sm text-on-hero-muted">{items.length === 1 ? "item in stock" : "items in stock"}</span>
            </span>
            <span className="rounded-full bg-butter px-3 py-1 text-sm font-semibold text-[#3a2c05]">
              {on.size} for next plan
            </span>
          </div>
          <p className="text-sm text-on-hero-muted">
            {on.size > 0
              ? "The next meal plan will use each ticked item, then take it out of stock when you log it."
              : "Tick the items you want in your next meal plan."}
          </p>
          <button
            type="button"
            onClick={onPlan}
            disabled={on.size === 0}
            className="h-11 w-full rounded-full bg-butter font-semibold text-[#3a2c05] transition active:scale-[0.98] disabled:opacity-40"
          >
            Plan with these
          </button>
        </section>

        {items.length > 0 && (
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: `All ${items.length}` },
              ...PANTRY_LOCATIONS.map((l) => ({ id: l.id, label: `${l.label} ${count(l.id)}` })),
            ]}
          />
        )}

        {items.length === 0 ? (
          <div className="rounded-[1.375rem] bg-card p-6 text-center">
            <Icon name="pantry" className="mx-auto h-8 w-8 text-muted" />
            <p className="mt-3 font-semibold">Nothing in stock yet</p>
            <p className="mt-1 text-sm text-muted">
              Photograph a shelf, scan barcodes or nutrition labels, or just type what you have.
            </p>
            <Button className="mt-4" onClick={() => setAdding(true)}>
              <Icon name="plus" /> Add food
            </Button>
          </div>
        ) : shown.length === 0 ? (
          <p className="rounded-[1.375rem] bg-card p-5 text-center text-sm text-muted">Nothing in the {filter} yet.</p>
        ) : (
          groups.map((g) => (
            <section key={g.id} className="space-y-1.5">
              <h2 className="flex items-center gap-1.5 px-1 text-sm font-semibold text-muted">
                <Icon name={LOCATION_ICON[g.id]} className="h-4 w-4" /> {g.label}
              </h2>
              <ul className="divide-y divide-line overflow-hidden rounded-[1.375rem] bg-card">
                {g.items.map((p) => {
                  const checked = on.has(p.id!);
                  return (
                    <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={`Use ${p.name} in the next plan`}
                        onClick={() => toggle(p.id!)}
                        className={cx(
                          "grid h-6 w-6 shrink-0 place-items-center rounded-md border-2",
                          checked ? "border-ink bg-brand text-on-brand" : "border-line",
                        )}
                      >
                        {checked && <Icon name="check" className="h-4 w-4" />}
                      </button>
                      <button type="button" onClick={() => setEditing(p)} className="min-w-0 flex-1 text-left" aria-label={`Edit ${p.name}`}>
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="tabular block truncate text-xs text-muted">
                          {[
                            p.brand,
                            formatQty(p.quantity, p.unit),
                            p.per ? `${Math.round(p.per.kcal)} kcal ${basisLabel(p.unit)}${p.estimated ? " (est.)" : ""}` : "no nutrition",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </button>
                      <Icon name="pencil" className="h-4 w-4 text-muted" />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      {adding && <AddPantrySheet defaultLocation={filter === "all" ? "fridge" : filter} onClose={() => setAdding(false)} notify={notify} />}
      {editing && (
        <Sheet open onClose={() => setEditing(null)} title="Edit item">
          <PantryItemForm
            initial={draftFromItem(editing)}
            allowUnit
            submitLabel="Save"
            onSubmit={async (item) => {
              // Dexie removes keys set to undefined, so cleared brand/nutrition really go.
              await updatePantryItem(editing.id!, item);
              setEditing(null);
              notify(`Saved ${item.name}`);
            }}
            onDelete={async () => {
              await deletePantryItem(editing.id!);
              setEditing(null);
              notify(`Removed ${editing.name}`);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}
