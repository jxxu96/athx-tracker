"use client";

import { memo, useMemo, useState } from "react";
import { Plus, Search, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/form-controls";
import { athleteOutline, type AthleteOutline } from "@/lib/athlete-outline";
import { ATHLETES, MEAL_TEMPLATE_GRAMS_LIMIT, MEAL_TEMPLATE_ITEMS } from "@/lib/domain";
import type { Meal, MealTemplateItem } from "@/lib/domain";
import { api, message, newId } from "@/lib/client";
import { mealKey } from "@/lib/common-meals";
import {
  captureIngredientNutrition,
  countOf,
  countSliderMax,
  ingredientSliderMax,
  ingredientTotals,
  itemWithEstimate,
  leftOut,
  withCount,
} from "@/lib/meal-ingredients";
import type { MealEstimate } from "@/lib/estimate-conversation";
import { holdIntake, joinHeld, scaledIntake, type IntakeHeld } from "@/lib/intake";
import {
  buildTemplate,
  formatGrams,
  mealOffers,
  removeTemplate,
  searchOffers,
  templateDescription,
  upsertTemplate,
  type MealOffer,
  type MealTemplates,
} from "@/lib/meal-templates";

const SITTINGS = ["Breakfast", "Lunch", "Dinner", "Snack", "Alcohol"] as const;

type ItemDraft = Omit<MealTemplateItem, "grams"> & { grams: string };

type Draft = {
  id: string;
  name: string;
  meal: Meal["meal"];
  items: ItemDraft[];
  macros: Meal["macros"];
  assumptions: string;
  sourceKey: string;
  saved: boolean;
  hadNutrition: boolean;
  /**
   * Not shown or edited: held with the calories it is for, and saved in step
   * with the template's (`lib/intake.ts`).
   */
  intake: IntakeHeld | null;
};

function storedTemplates(templates: MealTemplates | undefined): MealTemplates {
  return {
    hippos: templates?.hippos ?? [],
    gators: templates?.gators ?? [],
  };
}

function readItems(rows: ItemDraft[]): { items: MealTemplateItem[] } | { error: string } {
  const items: MealTemplateItem[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    const raw = row.grams.trim();
    if (!name && raw === "") continue;
    if (!name) return { error: "Name each item." };
    const grams = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(grams) || grams < 0 || grams > MEAL_TEMPLATE_GRAMS_LIMIT)
      return { error: "Grams need a number from 0 up to 5000." };
    items.push({ ...row, name, grams: Math.round(grams * 10) / 10 });
  }
  if (!items.length) return { error: "Add at least one item." };
  if (items.length > MEAL_TEMPLATE_ITEMS) return { error: "That meal has too many items." };
  return { items };
}

function macroLine(macros: Meal["macros"]) {
  return [
    `${Math.round(macros.calories)} kcal`,
    `${Math.round(macros.protein)} g protein`,
    `${Math.round(macros.carbs)} g carbs`,
    `${Math.round(macros.fat)} g fat`,
    ...(macros.fiber ? [`${Math.round(macros.fiber)} g fiber`] : []),
    ...(macros.alcohol ? [`${Math.round(macros.alcohol)} g ethanol`] : []),
  ].join(" · ");
}

/** "Options: 0% milk, decaf coffee": the items kept at zero, for the list under Manage. */
function optionLine(items: MealTemplateItem[]) {
  const options = items.filter(leftOut).map((item) => countOf(item.name).base);
  return options.length ? `Options: ${options.join(", ")}` : "";
}

/**
 * Memoised: the meal form draws itself again on every key typed into it, and
 * this list, a chip for every template and usual meal, has nothing to show
 * for it. The form hands it callbacks that keep one identity.
 */
export const MealTemplateList = memo(function MealTemplateList({
  loggingFor,
  templates,
  meals,
  today,
  grokReady,
  disabled,
  showOffers,
  formLabel,
  onApply,
  onSaveForm,
  onSaveTemplates,
}: {
  loggingFor: AthleteOutline;
  templates: MealTemplates | undefined;
  meals: Meal[];
  today: string;
  grokReady: boolean;
  disabled: boolean;
  showOffers: boolean;
  formLabel: string;
  onApply: (athlete: "hippos" | "gators", offer: MealOffer) => void;
  /** Absent while the form has no meal of its own to keep, as before a shared meal is split. */
  onSaveForm?: () => void;
  onSaveTemplates: (next: MealTemplates, notice: string) => Promise<void>;
}) {
  const stored = storedTemplates(templates);
  const [editor, setEditor] = useState<{ athlete: "hippos" | "gators"; draft: Draft } | null>(null);
  const [editorError, setEditorError] = useState("");
  const [listError, setListError] = useState("");
  const [saving, setSaving] = useState(false);
  const [estimating, setEstimating] = useState(false);
  // The compact row is for logging; managing the templates opens the full list.
  const [managing, setManaging] = useState(false);
  // Narrows the row and the Manage list alike; the save button stays.
  const [query, setQuery] = useState("");
  // Worked out from every meal loaded, so only when those or the templates
  // change, not when the list draws again for being disabled or relabelled.
  const groups = useMemo(() => {
    if (!showOffers) return [];
    const kept = storedTemplates(templates);
    const sides = loggingFor === "both" ? (["hippos", "gators"] as const) : ([loggingFor] as const);
    return sides
      .map((athlete) => ({
        athlete,
        offers: mealOffers(kept[athlete], meals.filter((meal) => meal.athlete === athlete), today),
      }))
      .filter((group) => group.offers.length > 0);
  }, [showOffers, templates, loggingFor, meals, today]);
  const found = useMemo(
    () => groups
      .map((group) => ({ ...group, offers: searchOffers(group.offers, query) }))
      .filter((group) => group.offers.length > 0),
    [groups, query],
  );

  function openEditor(athlete: "hippos" | "gators", offer: MealOffer) {
    setListError("");
    setEditorError("");
    setEditor({
      athlete,
      draft: {
        id: offer.saved ? offer.id : newId(),
        name: offer.name,
        meal: offer.meal,
        items: (offer.items.length ? offer.items : [{ name: offer.name, grams: 0 }]).map((item) => ({
          ...item,
          grams: item.nutrition?.grams ? String(item.grams) : formatGrams(item.grams),
        })),
        macros: offer.macros,
        assumptions: offer.assumptions,
        sourceKey: offer.sourceKey || mealKey(offer.name),
        saved: offer.saved,
        hadNutrition: !!ingredientTotals(offer.items),
        intake: offer.intake ? { intake: offer.intake, calories: offer.macros.calories } : null,
      },
    });
  }

  async function pin(athlete: "hippos" | "gators", offer: MealOffer) {
    const built = buildTemplate({
      id: newId(),
      name: offer.name,
      meal: offer.meal,
      items: offer.items,
      macros: offer.macros,
      assumptions: offer.assumptions,
      sourceKey: offer.sourceKey,
      intake: offer.intake,
    });
    if (!built.ok) {
      setListError(built.error);
      return;
    }
    const written = upsertTemplate(stored[athlete], built.template);
    if (!written.ok) {
      setListError(written.error);
      return;
    }
    setSaving(true);
    setListError("");
    try {
      await onSaveTemplates({ ...stored, [athlete]: written.templates }, "Template saved");
    } catch (problem) {
      setListError(message(problem));
    } finally {
      setSaving(false);
    }
  }

  async function saveEditor() {
    if (!editor || saving || estimating) return;
    const read = readItems(editor.draft.items);
    if ("error" in read) {
      setEditorError(read.error);
      return;
    }
    const totals = ingredientTotals(read.items);
    if (editor.draft.hadNutrition && !totals) {
      setEditorError("Estimate the changed ingredients before saving.");
      return;
    }
    // Some items priced and some not: the saved macros cannot follow the
    // items, so the rest are estimated first.
    if (!totals && read.items.some((item) => item.nutrition)) {
      setEditorError("Estimate the changed ingredients before saving.");
      return;
    }
    const macros = totals ?? editor.draft.macros;
    const built = buildTemplate({
      id: editor.draft.id,
      name: editor.draft.name,
      meal: editor.draft.meal,
      items: read.items,
      macros,
      assumptions: editor.draft.assumptions,
      sourceKey: editor.draft.sourceKey,
      intake: scaledIntake(editor.draft.intake, macros.calories),
    });
    if (!built.ok) {
      setEditorError(built.error);
      return;
    }
    const written = upsertTemplate(stored[editor.athlete], built.template);
    if (!written.ok) {
      setEditorError(written.error);
      return;
    }
    setSaving(true);
    setEditorError("");
    try {
      await onSaveTemplates(
        { ...stored, [editor.athlete]: written.templates },
        editor.draft.saved ? "Template updated" : "Template saved",
      );
      setEditor(null);
    } catch (problem) {
      setEditorError(message(problem));
    } finally {
      setSaving(false);
    }
  }

  async function removeEditor() {
    if (!editor?.draft.saved || saving) return;
    setSaving(true);
    setEditorError("");
    try {
      await onSaveTemplates(
        {
          ...stored,
          [editor.athlete]: removeTemplate(stored[editor.athlete], editor.draft.id),
        },
        "Template removed",
      );
      setEditor(null);
    } catch (problem) {
      setEditorError(message(problem));
    } finally {
      setSaving(false);
    }
  }

  async function estimateItems() {
    if (!editor || estimating || saving) return;
    const read = readItems(editor.draft.items);
    if ("error" in read) {
      setEditorError(read.error);
      return;
    }
    const description = templateDescription(read.items);
    if (description.trim().length < 3) {
      setEditorError("Add an item before estimating.");
      return;
    }
    setEstimating(true);
    setEditorError("");
    try {
      // With the rest already priced, only the new ones are asked about, one
      // at a time, so adding an option does not move the others' figures.
      if (read.items.some((item) => item.nutrition) && read.items.some((item) => !item.nutrition)) {
        const items: MealTemplateItem[] = [];
        // What was priced already, and each new one's own answer, so its
        // intake is added rather than the rest stretched to its calories.
        const parts = [{
          held: editor.draft.intake,
          calories: ingredientTotals(read.items.filter((item) => item.nutrition))?.calories ?? 0,
        }];
        // One that fails leaves the ones already priced priced.
        let failure = "";
        for (const item of read.items) {
          if (item.nutrition || failure) {
            items.push(item);
            continue;
          }
          try {
            const { estimate } = await api<{ estimate: MealEstimate }>("/api/estimate", {
              method: "POST",
              body: JSON.stringify({ description: templateDescription([item]) }),
            });
            items.push(itemWithEstimate(item, estimate));
            parts.push({ held: holdIntake(estimate), calories: estimate.calories });
          } catch (problem) {
            failure = message(problem);
            items.push(item);
          }
        }
        if (failure) setEditorError(failure);
        setEditor((current) => current && {
          ...current,
          draft: {
            ...current.draft,
            items: items.map((item) => ({
              ...item,
              grams: item.nutrition?.grams ? String(item.grams) : formatGrams(item.grams),
            })),
            // A failed one still has to be estimated before saving.
            hadNutrition: current.draft.hadNutrition || !!ingredientTotals(items),
            intake: joinHeld(parts),
          },
        });
        return;
      }
      const { estimate } = await api<{ estimate: MealEstimate }>("/api/estimate", {
        method: "POST",
        body: JSON.stringify({ description }),
      });
      // Items kept at zero were not described, so they keep their own figures.
      const served = read.items.filter((item) => !leftOut(item));
      const captured = captureIngredientNutrition(served.map(({ name, grams }) => ({ name, grams })), estimate, estimate.assumptions);
      let next = 0;
      const items = read.items.map((item) => (leftOut(item) ? item : captured[next++]));
      setEditor((current) => {
        if (!current) return current;
        return {
          ...current,
          draft: {
            ...current.draft,
            items: items.map((item) => ({
              ...item,
              grams: item.nutrition?.grams ? String(item.grams) : formatGrams(item.grams),
            })),
            hadNutrition: !!ingredientTotals(items),
            meal: (estimate.alcohol ?? 0) > 0 ? "Alcohol" : current.draft.meal,
            macros: {
              calories: estimate.calories,
              protein: estimate.protein,
              carbs: estimate.carbs,
              fat: estimate.fat,
              alcohol: estimate.alcohol ?? 0,
              fiber: estimate.fiber ?? 0,
            },
            assumptions: estimate.assumptions,
            // A new answer for the whole template: its intake, or none.
            intake: holdIntake(estimate),
          },
        };
      });
    } catch (problem) {
      setEditorError(message(problem));
    } finally {
      setEstimating(false);
    }
  }

  function updateDraft(patch: Partial<Draft>) {
    setEditor((current) => current && { ...current, draft: { ...current.draft, ...patch } });
    setEditorError("");
  }

  const read = editor ? readItems(editor.draft.items) : null;
  const preview = read && "items" in read ? templateDescription(read.items) : "";
  const unpriced = read && "items" in read && read.items.some((item) => item.nutrition)
    ? read.items.filter((item) => !item.nutrition).length
    : 0;
  const totals = read && "items" in read ? ingredientTotals(read.items) : undefined;

  const busy = disabled || saving || estimating;
  const offers = groups.flatMap((group) => group.offers.map((offer) => ({ athlete: group.athlete, offer })));
  const shown = found.flatMap((group) => group.offers.map((offer) => ({ athlete: group.athlete, offer })));

  return (
    <>
    {offers.length > 0 || onSaveForm ? (
    <section
      {...athleteOutline(loggingFor)}
      aria-label="Meal templates"
      className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5"
    >
      <div className="flex items-center gap-2">
        <h3 className="shrink-0 text-sm font-semibold">Templates</h3>
        {offers.length > 0 ? (
          <>
            <div className="relative min-w-0 flex-1 sm:max-w-56">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              {/* 16px on phones, so focusing it does not zoom the page. */}
              <Input
                type="search"
                value={query}
                placeholder="Search"
                aria-label="Search templates"
                className="h-7 rounded-full pl-7 md:text-xs"
                onChange={(event) => setQuery(event.target.value)}
                // The list sits inside the meal form: Enter here would save
                // the meal it holds rather than search.
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="ml-auto shrink-0"
              aria-expanded={managing}
              onClick={() => setManaging((current) => !current)}
            >
              {managing ? "Done" : "Manage templates"}
            </Button>
          </>
        ) : null}
      </div>
      {listError ? (
        <p role="alert" className="text-sm text-destructive">{listError}</p>
      ) : null}
      {query.trim() && shown.length === 0 ? (
        <p className="text-xs text-muted-foreground">No template matches &ldquo;{query.trim()}&rdquo;.</p>
      ) : null}
      {managing ? null : (
        // Wraps onto as many rows as it needs, up to three and a sliver of a
        // fourth (8rem less the padding, for 30px buttons and 6px gaps), then
        // scrolls down: tap a meal to fill the form. Saving, editing and
        // removing are under Manage, out of the way of logging.
        <div role="group" aria-label="Fill from a template" className="-m-1 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto p-1 scrollbar-thin">
          {shown.map(({ athlete, offer }) => {
            const summary = [templateDescription(offer.items), optionLine(offer.items)].filter(Boolean).join(" · ");
            return (
              <button
                key={`${athlete}-${offer.id}`}
                type="button"
                aria-label={`${ATHLETES[athlete].name}: ${offer.name}`}
                title={`${offer.meal}${summary ? ` · ${summary}` : ""}${offer.saved ? "" : " · from your log"}`}
                disabled={busy}
                onClick={() => onApply(athlete, offer)}
                // A meal offered from the log, not kept yet, has a dashed edge.
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent disabled:opacity-50 ${offer.saved ? "" : "border-dashed"}`}
              >
                {loggingFor === "both" ? (
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: ATHLETES[athlete].color }} />
                ) : null}
                <span className="max-w-44 truncate">{offer.name}</span>
              </button>
            );
          })}
          {onSaveForm ? (
            <button
              type="button"
              disabled={busy}
              onClick={onSaveForm}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              {formLabel}
            </button>
          ) : null}
        </div>
      )}
      {managing && onSaveForm ? (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={busy}
          onClick={onSaveForm}
        >
          {formLabel}
        </Button>
      ) : null}
      {managing ? found.map((group) => (
        <div key={group.athlete} className="space-y-1.5">
          {groups.length > 1 ? (
            <p className="text-xs font-medium" style={{ color: ATHLETES[group.athlete].ink }}>
              {ATHLETES[group.athlete].name}
            </p>
          ) : null}
          {group.offers.map((offer) => {
            const summary = [templateDescription(offer.items), optionLine(offer.items)].filter(Boolean).join(" · ");
            return (
              <div key={offer.id} className="flex items-stretch gap-1.5">
                <button
                  type="button"
                  aria-label={`${ATHLETES[group.athlete].name}: ${offer.name}`}
                  disabled={disabled || saving || estimating}
                  onClick={() => onApply(group.athlete, offer)}
                  className="min-w-0 flex-1 rounded-lg border px-2 py-2 text-left text-xs font-medium transition-colors hover:bg-accent disabled:opacity-50"
                >
                  <span className="block truncate">{offer.name}</span>
                  <span className="block truncate text-[10px] font-normal text-muted-foreground">
                    {offer.meal}
                    {summary ? ` · ${summary}` : ""}
                    {offer.saved ? "" : " · from your log"}
                  </span>
                </button>
                {offer.saved ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto shrink-0 px-3"
                    disabled={disabled || saving || estimating}
                    aria-label={`Edit ${offer.name}`}
                    onClick={() => openEditor(group.athlete, offer)}
                  >
                    Edit
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto shrink-0 px-3"
                    disabled={disabled || saving || estimating}
                    aria-label={`Save ${offer.name} as a template`}
                    onClick={() => void pin(group.athlete, offer)}
                  >
                    Save
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )) : null}
    </section>
    ) : null}

      <Dialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open && !saving && !estimating) setEditor(null);
        }}
      >
        <DialogContent className="flex max-h-[85dvh] flex-col gap-4 overflow-hidden p-4 sm:p-6">
          {editor ? (
            <>
              <DialogHeader className="shrink-0 pr-6 text-left">
                <DialogTitle>Edit {ATHLETES[editor.athlete].name} template</DialogTitle>
              </DialogHeader>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain">
                <Field label="Template name">
                  <Input
                    value={editor.draft.name}
                    maxLength={80}
                    disabled={saving || estimating}
                    onChange={(event) => updateDraft({ name: event.target.value })}
                  />
                </Field>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">Sitting</p>
                  <div role="group" aria-label="Template sitting" className="flex flex-wrap gap-1.5">
                    {SITTINGS.map((sitting) => (
                      <button
                        key={sitting}
                        type="button"
                        aria-pressed={editor.draft.meal === sitting}
                        disabled={saving || estimating}
                        onClick={() => updateDraft({ meal: sitting })}
                        className="rounded-lg border px-2 py-2 text-xs font-medium aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                      >
                        {sitting}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[5.5rem_1fr_auto] gap-1.5 text-[11px] text-muted-foreground">
                    <span>Grams</span>
                    <span>Item</span>
                    <span className="sr-only">Remove</span>
                  </div>
                  {editor.draft.items.map((item, index) => (
                    <div key={index} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-1.5">
                      <Input
                        aria-label={`Grams, item ${index + 1}`}
                        inputMode="decimal"
                        placeholder="grams"
                        value={item.grams}
                        disabled={saving || estimating}
                        onChange={(event) => {
                          const items = editor.draft.items.slice();
                          const grams = event.target.value;
                          const weighed = item.nutrition?.grams === 0 && Number(grams) > 0;
                          items[index] = weighed ? { name: item.name, grams } : { ...item, grams };
                          updateDraft({ items });
                        }}
                      />
                      <Input
                        aria-label={`Item ${index + 1}`}
                        value={item.name}
                        maxLength={80}
                        placeholder="oats"
                        disabled={saving || estimating}
                        onChange={(event) => {
                          const items = editor.draft.items.slice();
                          items[index] = { name: event.target.value, grams: item.grams };
                          updateDraft({ items });
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove item ${index + 1}`}
                        disabled={saving || estimating}
                        onClick={() => {
                          const items = editor.draft.items.filter((_, itemIndex) => itemIndex !== index);
                          updateDraft({ items: items.length ? items : [{ name: "", grams: "" }] });
                        }}
                      >
                        <X />
                      </Button>
                      {item.nutrition && item.nutrition.grams > 0 ? (
                        <input
                          type="range"
                          className="col-span-2 w-full accent-primary"
                          aria-label={`${item.name} weight`}
                          aria-valuetext={`${Number(item.grams)} g`}
                          min={0}
                          max={ingredientSliderMax(Number(item.grams) || 0, item.nutrition.grams)}
                          step={0.1}
                          value={Number(item.grams) || 0}
                          disabled={saving || estimating}
                          onChange={(event) => {
                            const items = editor.draft.items.slice();
                            items[index] = { ...item, grams: event.target.value };
                            updateDraft({ items });
                          }}
                        />
                      ) : item.nutrition ? (
                        // A counted item slides by how many: "2 eggs" to "3 eggs".
                        <input
                          type="range"
                          className="col-span-2 w-full accent-primary"
                          aria-label={`${countOf(item.name).base} count`}
                          aria-valuetext={`${countOf(item.name).count}`}
                          min={0}
                          max={countSliderMax(countOf(item.name).count, item.nutrition.count ?? countOf(item.name).count)}
                          step={0.25}
                          value={countOf(item.name).count}
                          disabled={saving || estimating}
                          onChange={(event) => {
                            const items = editor.draft.items.slice();
                            const nutrition = item.nutrition!;
                            items[index] = {
                              ...item,
                              name: withCount(item.name, event.target.valueAsNumber),
                              nutrition: { ...nutrition, count: nutrition.count ?? countOf(item.name).count },
                            };
                            updateDraft({ items });
                          }}
                        />
                      ) : null}
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving || estimating || editor.draft.items.length >= MEAL_TEMPLATE_ITEMS}
                    onClick={() => updateDraft({
                      items: [...editor.draft.items, { name: "", grams: "" }],
                    })}
                  >
                    Add item
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{macroLine(totals ?? editor.draft.macros)}</p>
                {!totals ? (
                  <p className="text-[11px] text-muted-foreground">
                    Estimate these items to save nutrition for each weighed ingredient.
                  </p>
                ) : null}
                {grokReady ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={estimating || saving || preview.trim().length < 3}
                    onClick={() => void estimateItems()}
                  >
                    <Sparkles />
                    {estimating
                      ? "Estimating…"
                      : unpriced === 1
                        ? "Estimate the new item"
                        : unpriced > 1
                          ? `Estimate ${unpriced} new items`
                          : "Estimate these items"}
                  </Button>
                ) : null}
                {editorError ? (
                  <p role="alert" className="text-sm text-destructive">{editorError}</p>
                ) : null}
                {editor.draft.saved ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full text-destructive"
                    disabled={saving || estimating}
                    onClick={() => void removeEditor()}
                  >
                    Delete template
                  </Button>
                ) : null}
              </div>
              <DialogFooter className="shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving || estimating}
                  onClick={() => setEditor(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={saving || estimating}
                  onClick={() => void saveEditor()}
                >
                  {saving ? "Saving…" : "Save template"}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
});
