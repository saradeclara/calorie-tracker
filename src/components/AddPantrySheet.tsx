"use client";

import { useState } from "react";
import { identifyPantry, readLabel, type PantryGuessResult } from "@/lib/api";
import { addPantryItems, type NewPantryItem } from "@/lib/db";
import { perToDraft, type PantryDraft } from "@/lib/pantry";
import { PANTRY_LOCATIONS, type LabelRead, type PantryLocation, type Product } from "@/lib/types";
import { Button, Icon, NumberInput, Segmented, Sheet, Spinner, StickyActions, cx, inputClass } from "./ui";
import { BarcodeFlow } from "./ScanTab";
import { CameraCapture } from "./CameraCapture";
import { PantryItemForm, qtySuffix } from "./PantryItemForm";

type Tab = "shelf" | "barcode" | "label" | "describe";

const EXAMPLES = [
  "6 eggs, a block of mature cheddar (about 300 g) and a 1 L carton of oat milk",
  "2 tins of chopped tomatoes, 500 g spaghetti, a jar of pesto",
  "Bag of frozen peas (800 g), 4 fish fingers, half a tub of ice cream",
];

/** Add stock to the pantry: photo of a shelf, barcode, nutrition label, or a description. */
export function AddPantrySheet({
  defaultLocation,
  onClose,
  notify,
}: {
  defaultLocation: PantryLocation;
  onClose: () => void;
  notify: (m: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("shelf");
  const [location, setLocation] = useState<PantryLocation>(defaultLocation);

  const save = async (items: NewPantryItem[]) => {
    await addPantryItems(items);
    notify(items.length === 1 ? `Added ${items[0].name}` : `Added ${items.length} items`);
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title="Add to pantry">
      <div className="space-y-3">
        <div>
          <span className="mb-1 block text-sm font-medium text-muted">Putting it in the…</span>
          <Segmented size="sm" value={location} onChange={setLocation} options={PANTRY_LOCATIONS.map((l) => ({ id: l.id, label: l.label }))} />
        </div>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { id: "shelf", label: <><Icon name="camera" className="h-4 w-4" />Shelf</> },
            { id: "barcode", label: <><Icon name="barcode" className="h-4 w-4" />Barcode</> },
            { id: "label", label: <><Icon name="label" className="h-4 w-4" />Label</> },
            { id: "describe", label: <><Icon name="pencil" className="h-4 w-4" />Type</> },
          ]}
        />
        <div className="pt-2">
          {tab === "shelf" && <AiFlow key="shelf" mode="shelf" location={location} onSave={save} />}
          {tab === "describe" && <AiFlow key="describe" mode="describe" location={location} onSave={save} />}
          {tab === "barcode" && <BarcodePantry location={location} onSave={save} onLabel={() => setTab("label")} />}
          {tab === "label" && <LabelPantry location={location} onSave={save} />}
        </div>
      </div>
    </Sheet>
  );
}

/* ---------- Barcode ---------- */

function BarcodePantry({ location, onSave, onLabel }: { location: PantryLocation; onSave: (i: NewPantryItem[]) => Promise<void>; onLabel: () => void }) {
  return (
    <BarcodeFlow
      actionLabel={() => "Add to pantry"}
      onPicked={async () => {}}
      onMissing={() => (
        <Button variant="secondary" className="w-full" onClick={onLabel}>
          Scan its nutrition label instead
        </Button>
      )}
      renderFound={(product, rescan) => (
        <PantryItemForm
          initial={productDraft(product, location)}
          submitLabel="Add to pantry"
          onSubmit={(item) => onSave([item])}
          extra={
            <Button type="button" variant="ghost" className="w-full" onClick={rescan}>
              Rescan
            </Button>
          }
        />
      )}
    />
  );
}

function productDraft(product: Product, location: PantryLocation): PantryDraft {
  return {
    name: product.name,
    brand: product.brand ?? "",
    barcode: product.barcode || undefined,
    location,
    unit: product.unit,
    quantity: product.packSize ?? product.servingQuantity ?? 100,
    per: perToDraft(product.per100),
    source: "barcode",
  };
}

/* ---------- Nutrition label ---------- */

function LabelPantry({ location, onSave }: { location: PantryLocation; onSave: (i: NewPantryItem[]) => Promise<void> }) {
  const [shot, setShot] = useState<string | null>(null);
  const [read, setRead] = useState<LabelRead | null>(null);
  const [error, setError] = useState("");

  const retake = () => {
    setShot(null);
    setRead(null);
    setError("");
  };

  if (!shot) {
    return (
      <CameraCapture
        frame
        hint="Fill the frame with the nutrition table"
        onCapture={async (img) => {
          setShot(img);
          try {
            setRead(await readLabel(img));
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      />
    );
  }
  if (!read) {
    return (
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot} alt="Captured label" className="max-h-72 w-full object-contain opacity-80" />
          {!error && (
            <div className="absolute inset-0 grid place-items-center">
              <span className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm text-white">
                <Spinner className="h-4 w-4" /> Reading the label…
              </span>
            </div>
          )}
        </div>
        {error && (
          <>
            <p className="rounded-xl bg-accent/10 p-3 text-sm text-accent">{error}</p>
            <Button className="w-full" onClick={retake}>
              <Icon name="camera" /> Try again
            </Button>
          </>
        )}
      </div>
    );
  }

  // Per 100 g/ml printed: stock is in g/ml. Per-serving only (meal kits, ready meals): count items.
  const p100 = read.per100;
  const draft: PantryDraft = p100
    ? {
        name: read.name,
        brand: read.brand,
        location,
        unit: read.unit,
        quantity: 100,
        per: { kcal: p100.kcal ?? "", protein: p100.protein ?? 0, carbs: p100.carbs ?? 0, fat: p100.fat ?? 0, fibre: p100.fibre ?? 0 },
        source: "label",
      }
    : {
        name: read.name || (read.brand ? `${read.brand} meal` : ""),
        brand: read.brand,
        location,
        unit: "each",
        quantity: 1,
        per: { kcal: read.perServing?.kcal ?? "", protein: read.perServing?.protein ?? 0, carbs: read.perServing?.carbs ?? 0, fat: read.perServing?.fat ?? 0, fibre: read.perServing?.fibre ?? 0 },
        source: "label",
      };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">
        Read from the label{read.notes ? `: ${read.notes}` : ""}. Check the numbers, then say how much you have
        {p100 ? "" : " (the numbers are per serving, so one serving counts as one item)"}.
      </p>
      <PantryItemForm
        initial={draft}
        submitLabel="Add to pantry"
        onSubmit={(item) => onSave([item])}
        extra={
          <Button type="button" variant="ghost" className="w-full" onClick={retake}>
            Retake
          </Button>
        }
      />
    </div>
  );
}

/* ---------- AI: shelf photo or description ---------- */

interface Row {
  on: boolean;
  name: string;
  brand: string;
  unit: PantryGuessResult["items"][number]["unit"];
  quantity: number | "";
  location: PantryLocation;
  per: PantryGuessResult["items"][number]["per"];
  confidence: "low" | "medium" | "high";
}

function AiFlow({ mode, location, onSave }: { mode: "shelf" | "describe"; location: PantryLocation; onSave: (i: NewPantryItem[]) => Promise<void> }) {
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(mode === "shelf");
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const run = async (input: { description?: string; image?: string }) => {
    setBusy(true);
    setSlow(false);
    setError("");
    const timer = window.setTimeout(() => setSlow(true), 12_000);
    try {
      const res = await identifyPantry(input);
      setNotes(res.notes);
      setRows(res.items.map((i) => ({ on: true, name: i.name, brand: i.brand, unit: i.unit, quantity: i.quantity, location: i.location ?? location, per: i.per, confidence: i.confidence })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  };

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs && rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  /* Review what the AI found */
  if (rows) {
    const chosen = rows.filter((r) => r.on && r.name.trim() && Number(r.quantity) > 0);
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted">Check what it found. Fix names and amounts, untick anything wrong.</p>
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className={cx("space-y-2 rounded-2xl bg-card p-4 transition", !r.on && "opacity-45")}>
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => update(i, { on: !r.on })}
                  className={cx("mt-2 grid h-6 w-6 shrink-0 place-items-center rounded-md border-2", r.on ? "border-ink bg-brand text-on-brand" : "border-line")}
                  aria-label={r.on ? `Exclude ${r.name}` : `Include ${r.name}`}
                >
                  {r.on && <Icon name="check" className="h-4 w-4" />}
                </button>
                <div className="min-w-0 flex-1 space-y-2">
                  <input className={inputClass} value={r.name} onChange={(e) => update(i, { name: e.target.value })} aria-label="Name" />
                  <NumberInput value={r.quantity} onChange={(v) => update(i, { quantity: v })} suffix={qtySuffix(r.unit)} min={0} step={r.unit === "each" ? 0.5 : 1} aria-label={`Amount of ${r.name}`} />
                  <div className="flex gap-1">
                    {PANTRY_LOCATIONS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => update(i, { location: l.id })}
                        className={cx("h-7 flex-1 rounded-lg text-xs font-medium", r.location === l.id ? "bg-brand text-on-brand" : "bg-soft text-muted")}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted">
                    {r.per ? `Estimated ${Math.round(r.per.kcal)} kcal ${r.unit === "each" ? "per item" : `per 100 ${r.unit}`}` : "No nutrition estimate"}
                    {r.confidence === "low" && <span className="text-accent"> · rough guess</span>}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {notes && <p className="px-1 text-xs leading-relaxed text-muted">{notes}</p>}
        <StickyActions error={saveError}>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button variant="secondary" onClick={() => setRows(null)}>
              Back
            </Button>
            <Button
              disabled={chosen.length === 0 || saving}
              onClick={async () => {
                setSaving(true);
                setSaveError("");
                try {
                  await onSave(
                    chosen.map((r) => ({
                      name: r.name.trim(),
                      brand: r.brand.trim() || undefined,
                      location: r.location,
                      unit: r.unit,
                      quantity: Number(r.quantity),
                      per: r.per ?? undefined,
                      estimated: r.per ? true : undefined,
                      source: mode === "shelf" ? "photo" : "text",
                    })),
                  );
                } catch (e) {
                  setSaveError(`Couldn't save: ${(e as Error)?.message ?? e}`);
                  setSaving(false);
                }
              }}
            >
              Add {chosen.length} {chosen.length === 1 ? "item" : "items"}
            </Button>
          </div>
        </StickyActions>
      </div>
    );
  }

  if (busy) {
    return (
      <div className="space-y-3">
        {image && (
          <div className="overflow-hidden rounded-2xl bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt="Your shelf" className="max-h-64 w-full object-contain opacity-80" />
          </div>
        )}
        <div className="flex items-center justify-center gap-2 py-3 text-sm text-muted">
          <Spinner className="h-4 w-4" /> {mode === "shelf" ? "Looking at your shelf…" : "Working out what you have…"}
          {slow && " Taking a little longer."}
        </div>
      </div>
    );
  }

  /* Shelf: camera, then straight to the AI */
  if (mode === "shelf") {
    if (cameraOpen && !image) {
      return (
        <CameraCapture
          max={1280}
          hint="One shelf at a time, labels facing out"
          onCapture={(shot) => {
            setImage(shot);
            setCameraOpen(false);
            run({ image: shot });
          }}
        />
      );
    }
    return (
      <div className="space-y-3">
        {image && (
          <div className="overflow-hidden rounded-2xl bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt="Your shelf" className="max-h-64 w-full object-contain" />
          </div>
        )}
        {error && <p className="rounded-xl bg-accent/10 p-3 text-sm text-accent">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setImage(null);
              setError("");
              setCameraOpen(true);
            }}
          >
            <Icon name="camera" /> Retake
          </Button>
          {image && (
            <Button onClick={() => run({ image })}>
              <Icon name="sparkle" /> Try again
            </Button>
          )}
        </div>
      </div>
    );
  }

  /* Describe */
  return (
    <div className="space-y-3">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        placeholder="What have you got? Amounts and pack sizes help, e.g. 6 eggs, 400 g chicken thighs, a 1 L carton of milk."
        aria-label="What do you have?"
        className="w-full resize-none rounded-2xl border border-line bg-card p-4 text-ink outline-none placeholder:text-muted/70 focus:border-ink/40"
      />
      {!text && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => setText(ex)} className="rounded-full bg-soft px-3 py-1.5 text-left text-xs text-muted">
              {ex}
            </button>
          ))}
        </div>
      )}
      {error && <p className="rounded-xl bg-accent/10 p-3 text-sm text-accent">{error}</p>}
      <Button className="w-full" disabled={!text.trim()} onClick={() => run({ description: text })}>
        <Icon name="sparkle" /> Add to pantry
      </Button>
    </div>
  );
}
