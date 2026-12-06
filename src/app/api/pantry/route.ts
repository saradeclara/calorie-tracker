import Anthropic from "@anthropic-ai/sdk";
import { MODEL, TruncatedReplyError, anthropic, describeError, guard, parseDataUrl, quickThinking } from "@/lib/server/ai";
import type { Nutrients, PantryLocation, PantryUnit } from "@/lib/types";

export const maxDuration = 60;

/** An item the AI found, before the user confirms it. */
export interface PantryGuess {
  name: string;
  brand: string;
  unit: PantryUnit;
  quantity: number;
  per: Nutrients | null;
  location: PantryLocation | null;
  confidence: "low" | "medium" | "high";
}

const SYSTEM = `You help stock the food inventory (fridge, freezer, cupboards) of a personal calorie tracking app used in the UK.
The user either describes food they have, or sends a photo of a shelf/fridge/cupboard. List each distinct food or drink as one item.

For each item give:
- name: what it is, short and specific (e.g. "Chopped tomatoes", "Mature cheddar", "Basa fillets"). brand only if clearly stated or legible, else "".
- unit and quantity: the TOTAL amount in stock. Use "g" or "ml" when a weight/volume is stated or printed on the pack (2 tins of 400 g = 800 g; a 1 L carton = 1000 ml). Use "each" for countable things (6 eggs, 3 apples, 1 ready meal). If the amount isn't stated or visible, make a typical-pack guess and set confidence "low".
- per: typical nutrition for that product: per 100 g (or per 100 ml) when unit is g/ml, or per single item when unit is "each". kcal, protein, carbs, fat, fibre in grams (UK/AOAC fibre). Use standard values; be realistic.
- location: "fridge", "freezer" or "pantry" (cupboard/dry/ambient) if you can tell from the food or photo, else null.
- confidence: "high" when stated or clearly legible, "medium" when identified but amount/brand assumed, "low" when guessing what it is or how much.

Rules: only food and drink. Skip empty packaging, cleaning products and anything you can't identify. For photos, count what you can actually see; don't invent items hidden behind others. Keep to the 30 most useful items.

Reply with ONLY a JSON object:
{"items":[{"name":"","brand":"","unit":"g","quantity":0,"per":{"kcal":0,"protein":0,"carbs":0,"fat":0,"fibre":0},"location":"pantry","confidence":"medium"}],"notes":"one short sentence on anything uncertain, or empty"}`;

const n = (v: unknown, dp = 1) => {
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 ? Math.round(x * 10 ** dp) / 10 ** dp : 0;
};

/* eslint-disable @typescript-eslint/no-explicit-any -- untrusted JSON from the model */
function clean(raw: any): { items: PantryGuess[]; notes: string } {
  const items: PantryGuess[] = (Array.isArray(raw?.items) ? raw.items : [])
    .map((i: any): PantryGuess | null => {
      const name = String(i?.name ?? "").trim().slice(0, 100);
      const unit: PantryUnit = i?.unit === "ml" ? "ml" : i?.unit === "each" ? "each" : "g";
      const quantity = n(i?.quantity, 1);
      if (!name || quantity <= 0) return null;
      const kcal = n(i?.per?.kcal, 0);
      return {
        name,
        brand: String(i?.brand ?? "").trim().slice(0, 60),
        unit,
        quantity,
        per: kcal > 0 ? { kcal, protein: n(i.per.protein), carbs: n(i.per.carbs), fat: n(i.per.fat), fibre: n(i.per.fibre) } : null,
        location: i?.location === "fridge" || i?.location === "freezer" || i?.location === "pantry" ? i.location : null,
        confidence: i?.confidence === "high" || i?.confidence === "low" ? i.confidence : "medium",
      };
    })
    .filter(Boolean)
    .slice(0, 30);
  return { items, notes: String(raw?.notes ?? "").slice(0, 300) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function POST(request: Request) {
  const denied = guard(request);
  if (denied) return denied;
  let body: { description?: string; image?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const description = (body.description ?? "").trim().slice(0, 3000);
  const image = body.image ? parseDataUrl(body.image) : null;
  if (!description && !image) return Response.json({ error: "Describe what you have or take a photo." }, { status: 400 });

  const content: Anthropic.ContentBlockParam[] = [];
  if (image) content.push({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } });
  content.push({
    type: "text",
    text: description
      ? `${image ? "Photo attached. " : ""}What I have: ${description}`
      : "List the food and drink you can see in this photo.",
  });

  try {
    const res = await anthropic().messages.create({
      model: MODEL,
      max_tokens: 6000,
      ...quickThinking(),
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "max_tokens") throw new TruncatedReplyError();
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    const parsed = clean(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
    if (!parsed.items.length) {
      return Response.json(
        { error: `Couldn't find any food${parsed.notes ? `: ${parsed.notes}` : ""}. Try a clearer photo, or describe it instead.` },
        { status: 422 },
      );
    }
    return Response.json(parsed);
  } catch (err) {
    console.error("pantry failed", err);
    return Response.json({ error: describeError(err, MODEL) }, { status: 502 });
  }
}
