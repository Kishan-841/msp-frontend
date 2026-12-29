"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Loader2,
  Building2,
  Send,
  Plus,
  Trash2,
  Package,
  Wrench,
  Save,
  ClipboardList,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEFAULT_UNIT, UNITS } from "@/lib/units";
import { useDiscardGuard } from "@/hooks/useDiscardGuard";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useRouter } from "next/navigation";
import api from "@/lib/axios";
import { cn, formatINR } from "@/lib/utils";
import { notify } from "@/lib/notify";
import type { Billing, Quote, Lead } from "@/types";
import { useProductTypes } from "@/stores/catalog-store";
import { PaymentTerms } from "@/components/quotes/PaymentTerms";

// Draft shapes — prices are excl. GST; amounts are computed (backend recomputes on save)
type DraftItem = {
  make: string;
  description: string;
  hsnCode: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  gstPercent: number;
  buyingPrice: number; // our cost per unit, excl. GST (internal — never on the customer's quote)
  materialId?: string; // the catalogue model it came from (brand reports)
};
type DraftService = { description: string; price: number; gstPercent: number; buyingPrice: number };
type DraftRequirement = {
  name: string;
  items: DraftItem[];
  services: DraftService[];
  // payment terms (Software only): MONTHLY → prices are per month, amount × months
  billing?: Billing;
  months?: number;
};

/** How many months the requirement's prices are multiplied by (1 for one-time) */
const monthsOf = (r: DraftRequirement) => (r.billing === "MONTHLY" ? Math.max(1, Math.round(Number(r.months) || 1)) : 1);
/** Cloud is almost always paid monthly — new Cloud requirements start that way */
const DEFAULT_MONTHS = 12;
const startsMonthly = (name: string) => /cloud/i.test(name);

const DEFAULT_GST = 18;
// make · model · HSN · qty · unit · buying · selling · GST · amount · remove
const ITEM_GRID = "grid grid-cols-[1.3fr_1.5fr_0.8fr_0.6fr_0.9fr_1fr_1fr_0.7fr_1fr_auto]";
// description · buying · selling · GST · amount · remove
const SERVICE_GRID = "grid grid-cols-[3.4fr_1.1fr_1.1fr_0.7fr_1.1fr_auto]";
const emptyItem = (): DraftItem => ({
  make: "",
  description: "",
  hsnCode: "",
  quantity: 1,
  unit: DEFAULT_UNIT,
  unitPrice: 0,
  gstPercent: DEFAULT_GST,
  buyingPrice: 0,
});
const emptyService = (): DraftService => ({
  description: "",
  price: 0,
  gstPercent: DEFAULT_GST,
  buyingPrice: 0,
});
const emptyRequirement = (): DraftRequirement => ({
  name: "",
  items: [emptyItem()],
  services: [],
});

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
// Same per-line rounding as backend utils/quoteCalc.ts
const line = (taxable: number, gstPercent: number) => {
  const t = round2(taxable);
  const g = round2((t * (Number(gstPercent) || 0)) / 100);
  return { taxable: t, gst: g, total: round2(t + g) };
};
const itemLine = (it: DraftItem, months = 1) =>
  line((Number(it.quantity) || 0) * (Number(it.unitPrice) || 0) * months, it.gstPercent);
const serviceLine = (sv: DraftService, months = 1) => line((Number(sv.price) || 0) * months, sv.gstPercent);

function totalsFor(reqs: DraftRequirement[]) {
  const lines = reqs.flatMap((r) => [
    ...r.items.map((it) => itemLine(it, monthsOf(r))),
    ...r.services.map((sv) => serviceLine(sv, monthsOf(r))),
  ]);
  const subtotal = round2(lines.reduce((a, l) => a + l.taxable, 0));
  const gst = round2(lines.reduce((a, l) => a + l.gst, 0));
  return { subtotal, gst, total: round2(subtotal + gst), ...costOf(reqs) };
}

/** Buying total and margin, excl. GST — only lines with a buying price count */
function costOf(reqs: DraftRequirement[]) {
  let buying = 0;
  let sellingCosted = 0; // selling value of the lines that have a buying price
  let missing = 0;
  for (const r of reqs) {
    const m = monthsOf(r);
    for (const it of r.items) {
      const b = Number(it.buyingPrice) || 0;
      if (b > 0) {
        buying += (Number(it.quantity) || 0) * b * m;
        sellingCosted += itemLine(it, m).taxable;
      } else missing++;
    }
    for (const sv of r.services) {
      const b = Number(sv.buyingPrice) || 0;
      if (b > 0) {
        buying += b * m;
        sellingCosted += serviceLine(sv, m).taxable;
      } else missing++;
    }
  }
  buying = round2(buying);
  const margin = round2(sellingCosted - buying);
  return { buying, margin, marginPct: sellingCosted > 0 ? (margin / sellingCosted) * 100 : null, missingCost: missing };
}

/** A comparable form of the quote's content (what gets saved), to tell whether anything changed */
function fingerprint(reqs: DraftRequirement[], notes: string) {
  const n = (v: unknown) => Number(v) || 0;
  return JSON.stringify({
    notes: notes.trim(),
    reqs: reqs.map((r) => ({
      name: r.name.trim(),
      terms: r.billing === "MONTHLY" ? n(r.months) : 0,
      items: r.items.map((it) => [
        it.make.trim(),
        it.description.trim(),
        it.hsnCode.trim(),
        n(it.quantity),
        it.unit.trim(),
        n(it.unitPrice),
        n(it.gstPercent),
        n(it.buyingPrice),
      ]),
      services: r.services.map((sv) => [sv.description.trim(), n(sv.price), n(sv.gstPercent), n(sv.buyingPrice)]),
    })),
  });
}

/** Selling below cost — highlight the rate */
const belowCost = (sell: number, buy: number) => (Number(buy) || 0) > 0 && (Number(sell) || 0) < (Number(buy) || 0);

function validate(reqs: DraftRequirement[]): string | null {
  if (reqs.length === 0) return "Add at least one requirement.";
  for (const [i, r] of reqs.entries()) {
    const label = r.name.trim() || `Requirement ${i + 1}`;
    if (!r.name.trim()) return `${label}: enter a requirement name (e.g. Firewall).`;
    if (r.items.length + r.services.length === 0)
      return `${label}: add at least one item or service.`;
    if (r.billing === "MONTHLY" && !(Number.isInteger(Number(r.months)) && Number(r.months) >= 1 && Number(r.months) <= 120))
      return `${label}: enter how many months it runs for (1–120).`;
    for (const it of r.items) {
      if (!it.make.trim()) return `${label}: every item needs a make (e.g. Fortinet).`;
      if (!it.hsnCode.trim()) return `${label}: every item needs an HSN code.`;
      if (!(Number(it.quantity) > 0)) return `${label}: item quantity must be more than 0.`;
    }
    for (const sv of r.services) {
      if (!sv.description.trim()) return `${label}: every service needs a description.`;
    }
  }
  return null;
}

interface QuoteDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  quote?: Quote | null;
  preselectedLeadId?: string;
}

function formatCategory(lead: Lead | null) {
  if (!lead?.category) return null;
  const main = lead.category === "HARDWARE" ? "Hardware" : "Software";
  return lead.subcategory && lead.subcategory.length > 0
    ? `${main} → ${lead.subcategory.join(", ")}`
    : main;
}


export function QuoteDialog({
  open,
  onClose,
  onSuccess,
  quote,
  preselectedLeadId,
}: QuoteDialogProps) {
  const isEdit = !!quote;
  // revising a quote that already left draft makes the next version and needs approval again
  const revising = !!quote && quote.status !== "DRAFT";
  const nextVersion = (quote?.version ?? 1) + (revising ? 1 : 0);
  // what the quote looked like when opened — a revision only exists once something differs
  const [baseline, setBaseline] = useState<string | null>(null);
  const WAS: Record<string, string> = {
    SUBMITTED: "waiting for approval",
    APPROVED: "approved",
    REJECTED: "rejected",
    SENT: "already sent to the customer",
  };
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [lead, setLead] = useState<Lead | null>(null);
  const [leadLoading, setLeadLoading] = useState(false);
  const [submitting, setSubmitting] = useState<"draft" | "submit" | null>(null);

  const [requirements, setRequirements] = useState<DraftRequirement[]>([
    emptyRequirement(),
  ]);
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);

  const leadId = preselectedLeadId ?? quote?.leadId;
  // monthly / one-time payment terms are offered only on Software requirements (Cloud, Licence …)
  const softwareTypes = useProductTypes().SOFTWARE;
  const isSoftware = (name: string) =>
    softwareTypes.some((t) => t.toLowerCase() === name.trim().toLowerCase());

  const fetchLead = useCallback(async (id: string, prefill: boolean) => {
    setLeadLoading(true);
    try {
      const { data } = await api.get(`/leads/${id}`);
      const loaded = data.data as Lead;
      setLead(loaded);
      // New quote: one requirement per product Sales picked — hardware starts with an
      // item row, software (e.g. Cloud) with a service row
      if (prefill && loaded.requirementItems?.length) {
        setRequirements(
          loaded.requirementItems.map((r) => {
            // Catalogue items Sales picked → pre-filled rows (MSP TL adds HSN + price)
            const picked = (r.materials ?? []).map((m) => ({
              ...emptyItem(),
              make: m.brand || m.name,
              description: m.brand ? m.name : "",
              quantity: m.quantity,
              materialId: m.materialId,
            }));
            return {
              name: r.name,
              ...(r.category === "SOFTWARE" && startsMonthly(r.name)
                ? { billing: "MONTHLY" as const, months: DEFAULT_MONTHS }
                : {}),
              items: r.category === "HARDWARE" ? (picked.length ? picked : [emptyItem()]) : [],
              services:
                r.category === "SOFTWARE"
                  ? picked.length
                    ? (r.materials ?? []).map((m) => ({ ...emptyService(), description: `${m.name} × ${m.quantity}` }))
                    : [emptyService()]
                  : [],
            };
          })
        );
      }
    } catch (err) {
      setLead(null);
      notify.apiError(err, "Couldn't load the lead's requirement");
    } finally {
      setLeadLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTouched(false);
    if (leadId) fetchLead(leadId, !quote);
    else setLead(null);

    if (quote) {
      const loaded: DraftRequirement[] =
        (quote.items ?? []).map((r) => ({
          name: r.name,
          ...(r.billing === "MONTHLY" ? { billing: "MONTHLY" as const, months: r.months ?? 1 } : {}),
          items: r.items.map((it) => ({
            make: it.make,
            description: it.description ?? "",
            hsnCode: it.hsnCode,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            gstPercent: it.gstPercent,
            buyingPrice: it.buyingPrice ?? 0,
            materialId: it.materialId,
          })),
          services: r.services.map((sv) => ({
            description: sv.description,
            price: sv.price,
            gstPercent: sv.gstPercent,
            buyingPrice: sv.buyingPrice ?? 0,
          })),
        }));
      setRequirements(loaded);
      setNotes(quote.notes ?? "");
      setBaseline(fingerprint(loaded, quote.notes ?? ""));
    } else {
      setRequirements([emptyRequirement()]);
      setNotes("");
      setBaseline(null);
    }
  }, [open, leadId, quote, fetchLead]);

  // ---- state helpers
  // edits by the user mark the form dirty (closing then asks before discarding)
  const setReqs: typeof setRequirements = (v) => {
    setTouched(true);
    setRequirements(v);
  };

  const updateReq = (ri: number, patch: Partial<DraftRequirement>) =>
    setReqs((prev) =>
      prev.map((r, i) => (i === ri ? { ...r, ...patch } : r))
    );
  const updateItem = (ri: number, ii: number, patch: Partial<DraftItem>) =>
    setReqs((prev) =>
      prev.map((r, i) =>
        i === ri
          ? { ...r, items: r.items.map((it, j) => (j === ii ? { ...it, ...patch } : it)) }
          : r
      )
    );
  const updateService = (ri: number, si: number, patch: Partial<DraftService>) =>
    setReqs((prev) =>
      prev.map((r, i) =>
        i === ri
          ? {
              ...r,
              services: r.services.map((sv, j) => (j === si ? { ...sv, ...patch } : sv)),
            }
          : r
      )
    );

  const totals = totalsFor(requirements);
  const changed = baseline === null || fingerprint(requirements, notes) !== baseline;

  const save = async (mode: "draft" | "submit") => {
    if (!leadId) {
      setError("No lead selected.");
      return;
    }
    const problem = validate(requirements);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSubmitting(mode);
    try {
      const payload = {
        notes: notes.trim() || undefined,
        requirements: requirements.map((r) => ({
          name: r.name.trim(),
          ...(r.billing === "MONTHLY" && isSoftware(r.name)
            ? { billing: "MONTHLY", months: Math.round(Number(r.months)) }
            : {}),
          items: r.items.map((it) => ({
            make: it.make.trim(),
            description: it.description.trim() || undefined,
            hsnCode: it.hsnCode.trim(),
            quantity: Number(it.quantity),
            unit: it.unit.trim() || DEFAULT_UNIT,
            unitPrice: Number(it.unitPrice),
            gstPercent: Number(it.gstPercent),
            buyingPrice: Number(it.buyingPrice) > 0 ? Number(it.buyingPrice) : undefined,
            materialId: it.materialId || undefined,
          })),
          services: r.services.map((sv) => ({
            description: sv.description.trim(),
            price: Number(sv.price),
            gstPercent: Number(sv.gstPercent),
            buyingPrice: Number(sv.buyingPrice) > 0 ? Number(sv.buyingPrice) : undefined,
          })),
        })),
      };

      let quoteId: string;
      let quoteNumber: string;
      if (isEdit && quote) {
        await api.put(`/quotes/${quote.id}`, payload);
        quoteId = quote.id;
        quoteNumber = quote.quoteNumber;
      } else {
        const { data } = await api.post("/quotes", { leadId, ...payload });
        quoteId = data.data.id;
        quoteNumber = data.data.quoteNumber;
      }

      if (mode === "submit") {
        try {
          await api.patch(`/quotes/${quoteId}/submit`);
        } catch (err) {
          // saved, but not submitted — say so instead of a generic failure
          onSuccess();
          onClose();
          notify.warning("Quote saved, but not submitted", `${quoteNumber} is still a draft — ${(err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? "submit it again from the quote."}`);
          return;
        }
      }

      onSuccess();
      onClose();
      const total = formatINR(totals.total);
      if (mode === "submit") {
        notify.success(
          revising ? `Quote v${nextVersion} sent for approval` : "Quote sent for approval",
          `${quoteNumber} (${total}) — Admin will approve or reject it.`
        );
      } else if (revising) {
        notify.success(`Saved as v${nextVersion}`, `${quoteNumber} is a draft again — submit it for approval when it's ready.`);
      } else if (isEdit) {
        notify.success("Quote updated", `${quoteNumber} — still a draft. Submit it for approval when it's ready.`);
      } else {
        notify.action("Quote saved as draft", `${quoteNumber} (${total}) — submit it for Admin approval when it's ready.`, {
          label: "Open quote",
          onClick: () => router.push(`/quotes/${quoteId}`),
        });
      }
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || "Something went wrong";
      setError(message);
    } finally {
      setSubmitting(null);
    }
  };

  const categoryLabel = formatCategory(lead);
  const busy = submitting !== null;
  const guard = useDiscardGuard(touched, onClose);

  return (
    <>
    <Dialog open={open} onOpenChange={(val) => !val && !busy && guard.requestClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-border px-6 pt-5 pb-4">
          <DialogTitle>
            {revising
              ? changed
                ? `Revise ${quote?.quoteNumber} → v${nextVersion}`
                : `Revise ${quote?.quoteNumber} · v${quote?.version ?? 1}`
              : isEdit
                ? `Edit Quote · v${quote?.version ?? 1}`
                : "Build Quote"}
          </DialogTitle>
          <DialogDescription>
            Add each requirement with its items and services. Prices are without
            GST — GST is added per line.
          </DialogDescription>
          {revising && quote && (
            <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              {changed ? (
                <>
                  This quote is {WAS[quote.status] ?? quote.status.toLowerCase()}. Saving creates <b>v{nextVersion}</b>{" "}
                  (v{quote.version ?? 1} stays in the history) and the quote goes back to draft — it needs Admin approval again
                  {quote.status === "SENT" || quote.status === "APPROVED" ? ", then Sales sends the new version to the customer" : ""}.
                </>
              ) : (
                <>
                  This quote is {WAS[quote.status] ?? quote.status.toLowerCase()}. Change any line, price or note and it
                  will be saved as <b>v{nextVersion}</b> — v{quote.version ?? 1} stays in the history.
                </>
              )}
            </p>
          )}
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Lead summary + Sales' final requirement */}
          {leadLoading ? (
            <div className="flex items-center justify-center rounded-lg border border-border bg-muted/30 py-4 text-sm text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" />
              Loading lead...
            </div>
          ) : lead ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#3B82F6] to-[#6366F1] text-white">
                  <Building2 className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{lead.companyName}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {lead.contactPerson}
                    {categoryLabel && (
                      <>
                        {" · "}
                        <span className="font-medium text-foreground">{categoryLabel}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              {lead.finalRequirement && (
                <div className="flex gap-2 rounded-md bg-background px-3 py-2 text-sm ring-1 ring-inset ring-border">
                  <ClipboardList className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Customer requirement (from Sales)
                    </p>
                    <p className="whitespace-pre-wrap">{lead.finalRequirement}</p>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {/* Requirements */}
          {requirements.map((req, ri) => {
            const reqTotals = totalsFor([req]);
            const m = monthsOf(req);
            const canMonthly = isSoftware(req.name);
            return (
              <div key={ri} className="space-y-4 rounded-xl border border-border p-4">
                <div className="flex items-end gap-3">
                  <div className="flex-1 space-y-1.5">
                    <Label htmlFor={`req-${ri}`}>Requirement {ri + 1}</Label>
                    <Input
                      id={`req-${ri}`}
                      placeholder="e.g. Firewall"
                      value={req.name}
                      onChange={(e) =>
                        updateReq(ri, {
                          name: e.target.value,
                          // not a Software type any more → back to one-time
                          ...(isSoftware(e.target.value) ? {} : { billing: undefined, months: undefined }),
                        })
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={requirements.length === 1}
                    onClick={() =>
                      setReqs((prev) => prev.filter((_, i) => i !== ri))
                    }
                    aria-label={`Remove requirement ${ri + 1}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>

                {canMonthly && (
                  <PaymentTerms
                    id={`terms-${ri}`}
                    billing={req.billing ?? "ONE_TIME"}
                    months={req.months}
                    onChange={(billing, months) =>
                      updateReq(ri, billing === "MONTHLY" ? { billing, months } : { billing: undefined, months: undefined })
                    }
                  />
                )}

                {/* Items */}
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <Package className="size-3.5" /> Items
                  </p>
                  {req.items.length > 0 && (
                    <div className="-mx-1 overflow-x-auto px-1 py-1">
                      {/* padding gives focus rings room (a scroll container clips anything outside it);
                          negative margin only on the sides so the vertical spacing stays intact */}
                      <div className="min-w-[920px] space-y-1.5">
                        <div className={cn(ITEM_GRID, "gap-2 px-1 text-[11px] font-medium text-muted-foreground")}>
                          <span>Make</span>
                          <span>Model / description</span>
                          <span>HSN</span>
                          <span>Qty</span>
                          <span>Unit</span>
                          <span title="What we expect to pay per unit, excl. GST — internal, never shown to the customer">
                            Buying rate (excl. GST)
                          </span>
                          <span>{req.billing === "MONTHLY" ? "Selling rate / month (excl. GST)" : "Selling rate (excl. GST)"}</span>
                          <span>GST %</span>
                          <span className="text-right">Amount</span>
                          <span className="w-8" />
                        </div>
                        {req.items.map((it, ii) => (
                          <div
                            key={ii}
                            className={cn(ITEM_GRID, "items-center gap-2")}
                          >
                            <Input
                              aria-label={`Item ${ii + 1} make`}
                              placeholder="Fortinet"
                              value={it.make}
                              onChange={(e) => updateItem(ri, ii, { make: e.target.value })}
                            />
                            <Input
                              aria-label={`Item ${ii + 1} model / description`}
                              placeholder="FortiGate 60F"
                              value={it.description}
                              onChange={(e) =>
                                updateItem(ri, ii, { description: e.target.value })
                              }
                            />
                            <Input
                              aria-label={`Item ${ii + 1} HSN code`}
                              placeholder="8517"
                              value={it.hsnCode}
                              onChange={(e) => updateItem(ri, ii, { hsnCode: e.target.value })}
                            />
                            <Input
                              type="number"
                              onFocus={(e) => e.target.select()}
                              min={0}
                              className="tabular-nums"
                              aria-label={`Item ${ii + 1} quantity`}
                              value={it.quantity}
                              onChange={(e) =>
                                updateItem(ri, ii, { quantity: Number(e.target.value) })
                              }
                            />
                            <UnitSelect
                              value={it.unit}
                              onChange={(unit) => updateItem(ri, ii, { unit })}
                            />
                            <Input
                              type="number"
                              onFocus={(e) => e.target.select()}
                              min={0}
                              className="border-dashed bg-amber-500/[0.04] tabular-nums"
                              aria-label={`Item ${ii + 1} buying rate excluding GST`}
                              value={it.buyingPrice}
                              onChange={(e) =>
                                updateItem(ri, ii, { buyingPrice: Number(e.target.value) })
                              }
                            />
                            <Input
                              type="number"
                              onFocus={(e) => e.target.select()}
                              min={0}
                              className={cn(
                                "tabular-nums",
                                belowCost(it.unitPrice, it.buyingPrice) && "border-destructive text-destructive"
                              )}
                              title={belowCost(it.unitPrice, it.buyingPrice) ? "Selling below the buying rate" : undefined}
                              aria-label={`Item ${ii + 1} selling rate excluding GST`}
                              aria-invalid={belowCost(it.unitPrice, it.buyingPrice) || undefined}
                              value={it.unitPrice}
                              onChange={(e) =>
                                updateItem(ri, ii, { unitPrice: Number(e.target.value) })
                              }
                            />
                            <GstSelect
                              label={`Item ${ii + 1} GST %`}
                              value={it.gstPercent}
                              onChange={(gstPercent) => updateItem(ri, ii, { gstPercent })}
                            />
                            <span
                              className="truncate text-right text-sm font-medium tabular-nums"
                              title="Amount incl. GST"
                            >
                              {formatINR(itemLine(it, m).total)}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() =>
                                updateReq(ri, { items: req.items.filter((_, j) => j !== ii) })
                              }
                              aria-label={`Remove item ${ii + 1}`}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => updateReq(ri, { items: [...req.items, emptyItem()] })}
                  >
                    <Plus className="size-4" />
                    Add item
                  </Button>
                </div>

                {/* Services */}
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <Wrench className="size-3.5" /> Services
                  </p>
                  {req.services.length > 0 && (
                    <div className="space-y-1.5">
                      <div className={cn(SERVICE_GRID, "gap-2 px-1 text-[11px] font-medium text-muted-foreground")}>
                        <span>Description (incl. provider)</span>
                        <span title="What we expect to pay, excl. GST — internal, never shown to the customer">Buying price (excl. GST)</span>
                        <span>{req.billing === "MONTHLY" ? "Selling price / month (excl. GST)" : "Selling price (excl. GST)"}</span>
                        <span>GST %</span>
                        <span className="text-right">Amount</span>
                        <span className="w-8" />
                      </div>
                      {req.services.map((sv, si) => (
                        <div
                          key={si}
                          className={cn(SERVICE_GRID, "items-center gap-2")}
                        >
                          <Input
                            aria-label={`Service ${si + 1} description`}
                            placeholder="Firewall installation by ABC Networks"
                            value={sv.description}
                            onChange={(e) =>
                              updateService(ri, si, { description: e.target.value })
                            }
                          />
                          <Input
                            type="number"
                            onFocus={(e) => e.target.select()}
                            min={0}
                            className="border-dashed bg-amber-500/[0.04] tabular-nums"
                            aria-label={`Service ${si + 1} buying price excluding GST`}
                            value={sv.buyingPrice}
                            onChange={(e) =>
                              updateService(ri, si, { buyingPrice: Number(e.target.value) })
                            }
                          />
                          <Input
                            type="number"
                            onFocus={(e) => e.target.select()}
                            min={0}
                            className={cn(
                              "tabular-nums",
                              belowCost(sv.price, sv.buyingPrice) && "border-destructive text-destructive"
                            )}
                            title={belowCost(sv.price, sv.buyingPrice) ? "Selling below the buying price" : undefined}
                            aria-label={`Service ${si + 1} selling price excluding GST`}
                            aria-invalid={belowCost(sv.price, sv.buyingPrice) || undefined}
                            value={sv.price}
                            onChange={(e) =>
                              updateService(ri, si, { price: Number(e.target.value) })
                            }
                          />
                          <GstSelect
                            label={`Service ${si + 1} GST %`}
                            value={sv.gstPercent}
                            onChange={(gstPercent) => updateService(ri, si, { gstPercent })}
                          />
                          <span className="truncate text-right text-sm font-medium tabular-nums">
                            {formatINR(serviceLine(sv, m).total)}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() =>
                              updateReq(ri, {
                                services: req.services.filter((_, j) => j !== si),
                              })
                            }
                            aria-label={`Remove service ${si + 1}`}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updateReq(ri, { services: [...req.services, emptyService()] })
                    }
                  >
                    <Plus className="size-4" />
                    Add service
                  </Button>
                </div>

                <div className="flex justify-end text-xs text-muted-foreground">
                  {req.name.trim() || `Requirement ${ri + 1}`}{" "}total:&nbsp;
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatINR(reqTotals.total)}
                  </span>
                </div>
              </div>
            );
          })}

          <Button
            type="button"
            variant="outline"
            onClick={() => setReqs((prev) => [...prev, emptyRequirement()])}
          >
            <Plus className="size-4" />
            Add requirement
          </Button>

          {/* Totals + meta */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="notes" className="text-muted-foreground">
                  Notes <span className="text-xs">(optional)</span>
                </Label>
                <Textarea
                  id="notes"
                  rows={2}
                  placeholder="Terms, delivery, anything for the approver..."
                  value={notes}
                  onChange={(e) => {
                setTouched(true);
                setNotes(e.target.value);
              }}
                />
              </div>
            </div>
            <div className="space-y-1.5 self-end rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal (excl. GST)</span>
                <span className="tabular-nums">{formatINR(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">GST</span>
                <span className="tabular-nums">{formatINR(totals.gst)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1.5">
                <span className="font-medium">Grand total</span>
                <span className="text-lg font-semibold tabular-nums">
                  {formatINR(totals.total)}
                </span>
              </div>
              {/* internal: what it costs us and what we make — not on the customer's quote */}
              <div className="mt-2 space-y-1 border-t border-dashed border-border pt-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Buying total (excl. GST)</span>
                  <span className="tabular-nums">{totals.buying > 0 ? formatINR(totals.buying) : "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Margin</span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      totals.buying === 0
                        ? "text-muted-foreground"
                        : totals.margin < 0
                          ? "text-destructive"
                          : "text-emerald-600 dark:text-emerald-400"
                    )}
                  >
                    {totals.buying > 0
                      ? `${formatINR(totals.margin)}${totals.marginPct !== null ? ` (${totals.marginPct.toFixed(1)}%)` : ""}`
                      : "Add buying rates"}
                  </span>
                </div>
                {totals.buying > 0 && totals.missingCost > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    {totals.missingCost} line{totals.missingCost === 1 ? "" : "s"} without a buying rate {totals.missingCost === 1 ? "is" : "are"} left out of the margin.
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">Internal only — the customer never sees buying rates.</p>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="m-0 flex items-center gap-3 border-t border-border bg-muted/30 px-6 py-3 sm:justify-between">
          <span className="text-xs text-destructive">{error}</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={guard.requestClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => save("draft")}
              disabled={busy || !leadId || (revising && !changed)}
            >
              {submitting === "draft" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              {revising ? (changed ? `Save as v${nextVersion}` : "No changes yet") : "Save Draft"}
            </Button>
            <Button type="button" onClick={() => save("submit")} disabled={busy || !leadId || (revising && !changed)}>
              {submitting === "submit" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              {revising ? (changed ? `Save v${nextVersion} & submit` : "Submit for Approval") : "Submit for Approval"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {guard.dialog}
    </>
  );
}

/** Unit dropdown for item rows. A unit saved on an older quote that isn't in the list stays selectable. */
function UnitSelect({ value, onChange }: { value: string; onChange: (unit: string) => void }) {
  const current = value?.trim() || DEFAULT_UNIT;
  const options = (UNITS as readonly string[]).includes(current) ? UNITS : [current, ...UNITS];
  return (
    <Select value={current} onValueChange={(v) => v && onChange(v as string)}>
      <SelectTrigger className="w-full" aria-label="Unit">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="min-w-32">
        {options.map((u) => (
          <SelectItem key={u} value={u}>
            {u}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** GST slabs; a rate saved on an older quote that isn't a standard slab stays selectable */
const GST_SLABS = [0, 5, 12, 18, 28];
function GstSelect({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const current = Number(value) || 0;
  const options = GST_SLABS.includes(current) ? GST_SLABS : [...GST_SLABS, current].sort((a, b) => a - b);
  return (
    <Select value={String(current)} onValueChange={(v) => v != null && onChange(Number(v))}>
      <SelectTrigger className="w-full tabular-nums" aria-label={label}>
        <SelectValue>{(v: string) => `${v}%`}</SelectValue>
      </SelectTrigger>
      <SelectContent className="min-w-24">
        {options.map((g) => (
          <SelectItem key={g} value={String(g)}>
            {g}%
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
