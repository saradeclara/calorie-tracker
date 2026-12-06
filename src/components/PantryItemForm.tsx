"use client";

import { useState } from "react";
import { basisLabel, toNewItem, type PantryDraft } from "@/lib/pantry";
import type { NewPantryItem } from "@/lib/db";
import { PANTRY_LOCATIONS, type Nutrients, type PantryUnit } from "@/lib/types";
import { Button, Field, Icon, NumberInput, Segmented, StickyActions, inputClass } from "./ui";

const NUTRIENT_FIELDS: { key: keyof Nutrients; label: string; suffix: string; step?: string }[] = [
  { key: "kcal", label: "Calories", suffix: "kcal" },
  { key: "protein", label: "Protein", suffix: "g", step: "0.1" },
  { key: "carbs", label: "Carbs", suffix: "g", step: "0.1" },
  { key: "fat", label: "Fat", suffix: "g", step: "0.1" },
  { key: "fibre", label: "Fibre", suffix: "g", step: "0.1" },
];

export const qtySuffix = (unit: PantryUnit) => (unit === "each" ? "items" : unit);

/** Add or edit one pantry item: name, how much, where it lives, and its nutrition basis. */
export function PantryItemForm({
  initial,
  submitLabel,
  onSubmit,
  onDelete,
  allowUnit = false,
  extra,
}: {
  initial: PantryDraft;
  submitLabel: string;
  onSubmit: (item: NewPantryItem) => Promise<void>;
  onDelete?: () => Promise<void>;
  /** Let the unit be changed (editing); scans fix it to what the product is measured in */
  allowUnit?: boolean;
  extra?: React.ReactNode;
}) {
  const [d, setD] = useState<PantryDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof PantryDraft>(k: K, v: PantryDraft[K]) => setD((s) => ({ ...s, [k]: v }));
  const item = toNewItem(d);

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!item) return;
        setSaving(true);
        setError("");
        try {
          await onSubmit(item);
        } catch (err) {
          console.error(err);
          setError(`Couldn't save: ${(err as Error)?.message ?? err}`);
          setSaving(false);
        }
      }}
    >
      <Field label="Name">
        <input className={inputClass} value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Chopped tomatoes" />
      </Field>
      <Field label="Brand (optional)">
        <input className={inputClass} value={d.brand} onChange={(e) => set("brand", e.target.value)} placeholder="e.g. Napolina" />
      </Field>

      {allowUnit && (
        <Segmented
          size="sm"
          value={d.unit}
          onChange={(u) => set("unit", u)}
          options={[
            { id: "g", label: "Grams" },
            { id: "ml", label: "Millilitres" },
            { id: "each", label: "Items" },
          ]}
        />
      )}
      <Field label="How much do you have?">
        <NumberInput value={d.quantity} onChange={(v) => set("quantity", v)} suffix={qtySuffix(d.unit)} min={0} step={d.unit === "each" ? 0.5 : 1} />
      </Field>

      <div>
        <span className="mb-1 block text-sm font-medium text-muted">Where is it?</span>
        <Segmented
          size="sm"
          value={d.location}
          onChange={(l) => set("location", l)}
          options={PANTRY_LOCATIONS.map((l) => ({ id: l.id, label: l.label }))}
        />
      </div>

      <details className="rounded-2xl bg-card p-4" open={!d.per.kcal && d.per.kcal !== 0}>
        <summary className="cursor-pointer text-sm font-medium">
          Nutrition {basisLabel(d.unit)}
          {d.estimated && <span className="ml-2 rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent">AI estimate</span>}
        </summary>
        <p className="mt-2 text-xs text-muted">
          Used to count this food in your meal plans. Leave blank if you don&apos;t know and the planner will estimate.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {NUTRIENT_FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <NumberInput
                value={d.per[f.key]}
                onChange={(v) => setD((s) => ({ ...s, estimated: undefined, per: { ...s.per, [f.key]: v } }))}
                suffix={f.suffix}
                min={0}
                step={f.step}
              />
            </Field>
          ))}
        </div>
      </details>

      <StickyActions error={error}>
        <div className={onDelete ? "grid grid-cols-[auto_1fr] gap-2" : ""}>
          {onDelete && (
            <Button
              type="button"
              variant="danger"
              aria-label="Delete"
              disabled={saving}
              onClick={async () => {
                if (!window.confirm(`Remove ${d.name || "this item"} from your pantry?`)) return;
                setSaving(true);
                try {
                  await onDelete();
                } catch (err) {
                  setError(`Couldn't delete: ${(err as Error)?.message ?? err}`);
                  setSaving(false);
                }
              }}
            >
              <Icon name="trash" className="h-5 w-5" />
            </Button>
          )}
          <Button type="submit" className="w-full" disabled={!item || saving}>
            {submitLabel}
          </Button>
        </div>
        {extra && <div className="mt-2">{extra}</div>}
      </StickyActions>
    </form>
  );
}
