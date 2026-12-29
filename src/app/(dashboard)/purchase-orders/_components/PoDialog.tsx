"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Save, Send, AlertTriangle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import api from "@/lib/axios";
import { useDiscardGuard } from "@/hooks/useDiscardGuard";
import { notify } from "@/lib/notify";
import { cn, formatINR } from "@/lib/utils";
import { stateName } from "@/lib/gst";
import { VendorDialog } from "@/app/(dashboard)/vendors/_components/VendorDialog";
import type { CompanySettings, PurchaseOrder, Quote, Vendor, MonthlyTerms } from "@/types";

// One row per quote line, in the same order the backend uses (utils/poCalc.ts quoteLines).
// A quote can be bought from several vendors: tick the lines (and quantity) THIS vendor
// supplies; the rest stays open for another vendor's PO. The customer's rate is shown for
// reference only and never goes on the vendor's PO.
type Row = {
  lineIndex: number;
  requirement: string;
  description: string;
  hsnCode?: string;
  quoteQty: number; // on the quote
  open: number; // not yet on another PO (what this PO can take)
  included: boolean; // on a PO now (create: a vendor is picked for it)
  vendorId: string; // create mode: who supplies this line ("" = not now)
  quantity: number; // how much of it this vendor supplies
  unit: string;
  customerRate: number;
  buyingRate: number;
  gstPercent: number;
  monthly?: MonthlyTerms;
};

type OpenLine = {
  lineIndex: number;
  requirement: string;
  description: string;
  hsnCode?: string;
  quantity: number;
  unit: string;
  rate: number; // customer rate
  gstPercent: number;
  remaining: number;
  monthly?: MonthlyTerms; // billed monthly: quantity is in month-units (qty × months)
};

/** Quote's buying-price estimates, in quote-line order */
function estimatesFromQuote(quote: Quote): number[] {
  return quote.items.flatMap((req) => [
    ...req.items.map((it) => it.buyingPrice ?? 0),
    ...req.services.map((sv) => sv.buyingPrice ?? 0),
  ]);
}

function rowsFor(lines: OpenLine[], estimates: number[], current?: PurchaseOrder["items"]): Row[] {
  const mine = new Map<number, { quantity: number; rate: number }>();
  (current ?? []).forEach((l, i) => mine.set(l.quoteLineIndex ?? i, { quantity: l.quantity, rate: l.rate }));
  return lines.map((l) => {
    const own = mine.get(l.lineIndex);
    return {
      lineIndex: l.lineIndex,
      requirement: l.requirement,
      description: l.description,
      hsnCode: l.hsnCode,
      quoteQty: l.quantity,
      open: l.remaining,
      // a new PO: nothing picked until a vendor is chosen per line; editing shows what this PO has
      included: current ? !!own : false,
      vendorId: "",
      quantity: own?.quantity ?? l.remaining,
      unit: l.unit,
      customerRate: l.rate,
      buyingRate: own?.rate ?? estimates[l.lineIndex] ?? 0, // the quote's estimate until the vendor's price is in
      gstPercent: l.gstPercent,
      monthly: l.monthly,
    };
  });
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

interface PoDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (po: PurchaseOrder) => void;
  quoteId?: string; // create
  po?: PurchaseOrder | null; // edit (draft / rejected)
}

export function PoDialog({ open, onClose, onSuccess, quoteId, po }: PoDialogProps) {
  const isEdit = !!po;
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [company, setCompany] = useState<CompanySettings | null>(null);
  const [vendorDialogOpen, setVendorDialogOpen] = useState(false);
  const [title, setTitle] = useState("");

  const [vendorId, setVendorId] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  // POs already raised on this quote (other vendors)
  const [otherPos, setOtherPos] = useState<{ id: string; poNumber: string; status: string; vendor: string }[]>([]);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  // quick picks for "Deliver to": the lead's shipping address, or our own office
  const [addressChoices, setAddressChoices] = useState<{ customer: string; ours: string }>({ customer: "", ours: "" });
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  // any edit by the user — closing then asks before throwing it away
  const [touched, setTouched] = useState(false);

  const fetchVendors = useCallback(async () => {
    const { data } = await api.get("/vendors");
    setVendors(data.data ?? []);
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTouched(false);
    setLoading(true);
    (async () => {
      try {
        const [, settings] = await Promise.all([fetchVendors(), api.get("/settings/company")]);
        setCompany(settings.data.data ?? null);
        if (po) {
          setTitle(`${po.poNumber} · ${po.lead?.companyName ?? ""}`);
          setVendorId(po.vendorId);
          const [lines, q] = await Promise.all([
            api.get(`/purchase-orders/quote/${po.quoteId}/lines`, { params: { excludePo: po.id } }),
            api.get(`/quotes/${po.quoteId}`),
          ]);
          setRows(rowsFor(lines.data.data.lines, estimatesFromQuote(q.data.data as Quote), po.items));
          setOtherPos(lines.data.data.purchaseOrders);
          setDeliveryAddress(po.deliveryAddress ?? "");
          setExpectedDate(po.expectedDeliveryDate?.slice(0, 10) ?? "");
          setNotes(po.notes ?? "");
        } else if (quoteId) {
          const [{ data }, lines] = await Promise.all([
            api.get(`/quotes/${quoteId}`),
            api.get(`/purchase-orders/quote/${quoteId}/lines`),
          ]);
          const quote = data.data as Quote & {
            lead?: { billingAddress?: string | null; shippingAddress?: string | null };
          };
          setTitle(`${quote.quoteNumber} · ${quote.lead?.companyName ?? ""}`);
          setVendorId("");
          setRows(rowsFor(lines.data.data.lines, estimatesFromQuote(quote)));
          setOtherPos(lines.data.data.purchaseOrders);
          // Deliver straight to the customer's shipping address (from the lead); our own address
          // when the lead has none
          const ours = (settings.data.data as CompanySettings | null)?.address ?? "";
          const customerShip = quote.lead?.shippingAddress || quote.lead?.billingAddress || "";
          setAddressChoices({ customer: customerShip, ours });
          setDeliveryAddress(customerShip || ours);
          setExpectedDate("");
          setNotes("");
        }
      } catch {
        setError("Could not load the quote or vendors.");
      } finally {
        setLoading(false);
      }
    })();
  }, [open, po, quoteId, fetchVendors]);

  const vendor = vendors.find((v) => v.id === vendorId) ?? po?.vendor;
  // Same rule as the backend: our state vs vendor state
  const gstType =
    company?.state && vendor?.state ? (company.state === vendor.state ? "INTRA" : "INTER") : null;

  const picked = rows.filter((r) => r.included && r.quantity > 0);
  // create mode: one PO per vendor — the picked lines grouped by the vendor chosen for each
  const groups = useMemo(() => {
    if (isEdit) return [];
    const by = new Map<string, Row[]>();
    for (const r of rows) {
      if (!r.vendorId || !(r.quantity > 0) || r.open <= 0) continue;
      by.set(r.vendorId, [...(by.get(r.vendorId) ?? []), r]);
    }
    return [...by.entries()].map(([vid, lines]) => {
      const v = vendors.find((x) => x.id === vid);
      const subtotal = round2(lines.reduce((a, r) => a + round2(r.quantity * (Number(r.buyingRate) || 0)), 0));
      const gst = round2(lines.reduce((a, r) => a + round2((round2(r.quantity * (Number(r.buyingRate) || 0)) * r.gstPercent) / 100), 0));
      const type = company?.state && v?.state ? (company.state === v.state ? "INTRA" : "INTER") : null;
      return { vendorId: vid, vendor: v, lines, subtotal, gst, total: round2(subtotal + gst), gstType: type };
    });
  }, [isEdit, rows, vendors, company?.state]);
  const leftOver = rows.filter((r) => r.open - (r.included ? r.quantity : 0) > 0).length;
  // create mode: lines (or part of them) with no vendor picked
  const leftOverAfter = rows.filter((r) => r.open - (r.vendorId ? r.quantity : 0) > 0).length;
  const totals = useMemo(() => {
    const lines = rows.map((r) => {
      const taxable = r.included ? round2(r.quantity * (Number(r.buyingRate) || 0)) : 0;
      return { taxable, gst: round2((taxable * r.gstPercent) / 100) };
    });
    const subtotal = round2(lines.reduce((a, l) => a + l.taxable, 0));
    const gst = round2(lines.reduce((a, l) => a + l.gst, 0));
    return { lines, subtotal, gst, total: round2(subtotal + gst) };
  }, [rows]);

  /** Create mode: one PO per vendor picked on the lines */
  const saveMany = async (mode: "draft" | "submit") => {
    if (!groups.length) {
      notify.warning("Pick a vendor for the lines", "Choose who supplies each line — one PO is made per vendor.");
      return;
    }
    const noState = groups.find((g) => !g.vendor?.state);
    if (noState) {
      notify.warning("Vendor GST state missing", `Add a GSTIN or state for ${noState.vendor?.name ?? "the vendor"} first.`);
      return;
    }
    const over = groups.flatMap((g) => g.lines).find((r) => r.quantity > r.open);
    if (over) {
      notify.warning("Too much ordered", `"${over.description}": only ${over.open} ${over.unit} left to order.`);
      return;
    }
    const missing = groups.flatMap((g) => g.lines).filter((r) => !(Number(r.buyingRate) > 0)).length;
    if (mode === "submit" && missing > 0) {
      notify.warning(
        "Buying price missing",
        `Enter the vendor's price for ${missing} more line${missing === 1 ? "" : "s"} before sending to Accounts — or save as drafts.`
      );
      return;
    }
    setError(null);
    setSaving(mode);
    const made: PurchaseOrder[] = [];
    try {
      for (const g of groups) {
        const { data } = await api.post("/purchase-orders", {
          quoteId,
          vendorId: g.vendorId,
          lines: g.lines.map((r) => ({ lineIndex: r.lineIndex, quantity: r.quantity, rate: Number(r.buyingRate) || 0 })),
          deliveryAddress: deliveryAddress.trim(),
          expectedDeliveryDate: expectedDate,
          notes: notes.trim(),
        });
        let created = data.data as PurchaseOrder;
        if (mode === "submit") {
          try {
            created = (await api.patch(`/purchase-orders/${created.id}/submit`)).data.data;
          } catch (err) {
            notify.warning(
              `${created.poNumber} saved, but not sent to Accounts`,
              (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? "Send it again from the PO."
            );
          }
        }
        made.push(created);
      }
    } catch (err) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          "Something went wrong"
      );
      if (!made.length) {
        setSaving(null);
        return;
      }
    }
    setSaving(null);
    onSuccess(made[0]);
    onClose();
    const list = made.map((p) => `${p.poNumber} (${p.vendor?.name ?? "vendor"})`).join(", ");
    notify.success(
      made.length === 1
        ? mode === "submit" ? "PO sent to Accounts" : "PO created"
        : mode === "submit" ? `${made.length} POs sent to Accounts` : `${made.length} POs created`,
      `${list} — one per vendor; each gets its own vendor invoice.`
    );
    if (leftOverAfter > 0) {
      notify.info(
        `${leftOverAfter} line${leftOverAfter === 1 ? "" : "s"} still to order`,
        "Pick a vendor for them later from Purchase Orders → Ready for PO."
      );
    }
  };

  const save = async (mode: "draft" | "submit") => {
    if (!isEdit) return saveMany(mode);
    // checks before sending: a toast (the form is long — an inline note could be scrolled away)
    if (!vendorId) {
      notify.warning("Pick a vendor", "Choose who this PO goes to (or add a new vendor).");
      return;
    }
    if (!picked.length) {
      notify.warning("Pick the lines", "Tick the lines this vendor supplies.");
      return;
    }
    const over = picked.find((r) => r.quantity > r.open);
    if (over) {
      notify.warning("Too much on this PO", `"${over.description}": only ${over.open} ${over.unit} left to order.`);
      return;
    }
    const missing = picked.filter((r) => !(Number(r.buyingRate) > 0)).length;
    if (mode === "submit" && missing > 0) {
      notify.warning(
        "Buying price missing",
        `Enter the vendor's price for ${missing} more line${missing === 1 ? "" : "s"} before sending to Accounts — or save as draft.`
      );
      return;
    }
    setError(null);
    setSaving(mode);
    try {
      const payload = {
        vendorId,
        lines: picked.map((r) => ({ lineIndex: r.lineIndex, quantity: r.quantity, rate: Number(r.buyingRate) || 0 })),
        deliveryAddress: deliveryAddress.trim(),
        expectedDeliveryDate: expectedDate,
        notes: notes.trim(),
      };
      const { data } = isEdit
        ? await api.put(`/purchase-orders/${po.id}`, payload)
        : await api.post("/purchase-orders", { quoteId, ...payload });
      let saved = data.data as PurchaseOrder;
      const vendorName = vendors.find((v) => v.id === vendorId)?.name ?? "the vendor";
      if (mode === "submit") {
        try {
          const res = await api.patch(`/purchase-orders/${saved.id}/submit`);
          saved = res.data.data;
        } catch (err) {
          // saved, but not sent — say so instead of a generic failure
          onSuccess(saved);
          onClose();
          notify.warning(
            "PO saved, but not sent to Accounts",
            `${saved.poNumber} is still a draft — ${(err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? "send it again from the PO."}`
          );
          return;
        }
      }
      onSuccess(saved);
      onClose();
      // lines still open → another vendor's PO is due
      if (!isEdit && leftOver > 0) {
        notify.info(
          `${leftOver} line${leftOver === 1 ? "" : "s"} still to order`,
          "Create the next vendor PO from Purchase Orders → Ready for PO."
        );
      }
      if (mode === "submit") {
        notify.success("PO sent to Accounts", `${saved.poNumber} for ${vendorName} (${formatINR(saved.totalAmount)}) — Accounts will confirm or send it back.`);
      } else if (isEdit) {
        notify.success("PO updated", `${saved.poNumber} — still a draft. Send it to Accounts when the buying prices are final.`);
      } else {
        // callers open the new PO right away, so no "Open PO" button is needed here
        notify.success("PO created", `${saved.poNumber} for ${vendorName} saved as a draft — send it to Accounts when the buying prices are final.`);
      }
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          "Something went wrong"
      );
    } finally {
      setSaving(null);
    }
  };

  const busy = saving !== null;

  const guard = useDiscardGuard(touched, onClose);
  // user edits mark the form dirty
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    setTouched(true);
    set(v);
  };

  return (
    <>
    <Dialog open={open} onOpenChange={(v) => !v && !busy && guard.requestClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-border px-6 pt-5 pb-4">
          <DialogTitle>
            {isEdit ? "Edit Vendor PO" : groups.length > 1 ? `Create ${groups.length} Vendor POs` : "Create Vendor PO"}
          </DialogTitle>
          <DialogDescription>
            {title} — lines come from the quote.{" "}
            {isEdit
              ? "Enter what the vendor charges us."
              : "Pick who supplies each line and what they charge us — buying from two vendors makes two POs."}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {/* Vendor */}
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label>
                  {isEdit ? "Vendor" : "Same vendor for every line"}
                  {!isEdit && (
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      — or pick a vendor per line below (one PO is made per vendor)
                    </span>
                  )}
                </Label>
                <Select
                  value={vendorId || null}
                  onValueChange={(v) => {
                    edit(setVendorId)(v ?? "");
                    // create: every open line goes to this vendor (change single lines below)
                    if (!isEdit && v)
                      setRows((prev) => prev.map((r) => (r.open > 0 ? { ...r, vendorId: v, included: true, quantity: r.quantity || r.open } : r)));
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Pick a vendor">
                      {vendor ? `${vendor.name}${vendor.state ? ` · ${stateName(vendor.state)}` : ""}` : "Pick a vendor"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {vendors.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.name}
                        {v.state ? ` · ${stateName(v.state)}` : " · no state"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" variant="outline" onClick={() => setVendorDialogOpen(true)}>
                <Plus className="size-4" />
                New vendor
              </Button>
            </div>
            {!company?.state && (
              <p className="flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                <AlertTriangle className="size-4" /> Company state isn&apos;t set — an Admin must fill it in Settings
                before a PO can be saved.
              </p>
            )}
            {vendor && !vendor.state && (
              <p className="flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                <AlertTriangle className="size-4" /> {vendor.name} has no GSTIN/state — edit the vendor first.
              </p>
            )}

            {/* Lines (from the quote): tick what this vendor supplies */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">
                  {isEdit ? "Lines from this vendor" : "Lines — who supplies each"}{" "}
                  <span className="font-normal text-muted-foreground">
                    · {picked.length} of {rows.filter((r) => r.open > 0).length} open line
                    {rows.filter((r) => r.open > 0).length === 1 ? "" : "s"}
                  </span>
                </p>
                {isEdit && (
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => edit(setRows)(rows.map((r) => (r.open > 0 ? { ...r, included: true, quantity: r.quantity || r.open } : r)))}
                  >
                    Select all open
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => edit(setRows)(rows.map((r) => ({ ...r, included: false })))}
                  >
                    Clear
                  </Button>
                </div>
                )}
              </div>
              {otherPos.length > 0 && (
                <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  Already ordered on{" "}
                  {otherPos.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ", "}
                      <b className="font-medium text-foreground">{p.poNumber}</b> ({p.vendor})
                    </span>
                  ))}{" "}
                  — those quantities can&apos;t be picked again.
                </p>
              )}
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                    {isEdit ? (
                      <th className="w-10 px-3 py-2" aria-label="Include" />
                    ) : (
                      <th className="w-48 px-3 py-2 text-left font-medium">Vendor</th>
                    )}
                    <th className="px-3 py-2 text-left font-medium">Line</th>
                    <th className="w-36 px-3 py-2 text-right font-medium">{isEdit ? "Qty from this vendor" : "Qty"}</th>
                    <th className="px-3 py-2 text-right font-medium">Customer rate</th>
                    <th className="w-36 px-3 py-2 text-right font-medium">Buying rate (excl. GST)</th>
                    <th className="px-3 py-2 text-right font-medium">GST</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r, i) => {
                    const done = r.open <= 0; // fully on other POs
                    const set = (patch: Partial<Row>) => edit(setRows)(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                    return (
                      <tr key={r.lineIndex} className={cn(done && "bg-muted/30 text-muted-foreground", !done && !r.included && "opacity-60")}>
                        {isEdit ? (
                          <td className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              className="size-4 accent-[#3B82F6]"
                              aria-label={`This vendor supplies ${r.description}`}
                              checked={r.included && !done}
                              disabled={done}
                              onChange={(e) => set({ included: e.target.checked, quantity: r.quantity || r.open })}
                            />
                          </td>
                        ) : (
                          <td className="px-3 py-2">
                            {done ? (
                              <span className="text-xs text-muted-foreground">On another PO</span>
                            ) : (
                              <Select
                                value={r.vendorId || "NONE"}
                                onValueChange={(v) => {
                                  const vid = !v || v === "NONE" ? "" : String(v);
                                  set({ vendorId: vid, included: !!vid, quantity: r.quantity || r.open });
                                }}
                              >
                                <SelectTrigger className={cn("h-8 w-full text-xs", !r.vendorId && "text-muted-foreground")} aria-label={`Vendor for ${r.description}`}>
                                  <SelectValue>
                                    {r.vendorId ? (vendors.find((v) => v.id === r.vendorId)?.name ?? "Vendor") : "Pick vendor…"}
                                  </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="NONE">Not now (order later)</SelectItem>
                                  {vendors.map((v) => (
                                    <SelectItem key={v.id} value={v.id}>
                                      {v.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </td>
                        )}
                        <td className="px-3 py-2">
                          <p className="font-medium">{r.description}</p>
                          <p className="text-xs text-muted-foreground">
                            {r.requirement}
                            {r.hsnCode ? ` · HSN ${r.hsnCode}` : ""}
                            {r.monthly
                              ? ` · monthly: ${r.monthly.perMonth} × ${r.monthly.months} months, rate per month (order whole multiples of ${r.monthly.months})`
                              : ""}
                            {done
                              ? " · already on another PO"
                              : r.open < r.quoteQty
                                ? ` · ${r.open} of ${r.quoteQty} ${r.unit} still to order`
                                : ""}
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          {done ? (
                            <span className="block text-right tabular-nums">—</span>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              <Input
                                type="number"
                                min={0}
                                max={r.open}
                                step="any"
                                disabled={!r.included}
                                aria-label={`Quantity of ${r.description} from this vendor`}
                                className={cn("w-20 text-right tabular-nums", r.quantity > r.open && "border-destructive text-destructive")}
                                value={r.quantity}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => set({ quantity: Number(e.target.value) })}
                              />
                              <span className="text-xs text-muted-foreground">/ {r.open}</span>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{formatINR(r.customerRate)}</td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            min={0}
                            disabled={done || !r.included}
                            aria-label={`Buying rate for ${r.description}`}
                            className="text-right tabular-nums"
                            value={r.buyingRate}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => set({ buyingRate: Number(e.target.value) })}
                          />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{r.gstPercent}%</td>
                        <td className="px-3 py-2 text-right font-medium tabular-nums">
                          {r.included && !done ? formatINR(totals.lines[i].taxable) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
              {leftOver > 0 && picked.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {leftOver} line{leftOver === 1 ? "" : "s"} (or part of {leftOver === 1 ? "it" : "them"}) will stay open for
                  another vendor&apos;s PO.
                </p>
              )}
            </div>

            {/* Totals + meta */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="po-delivery">Deliver to</Label>
                    {(addressChoices.customer || addressChoices.ours) && (
                      <div className="flex gap-1 text-xs">
                        {addressChoices.customer && (
                          <Button
                            type="button"
                            size="sm"
                            variant={deliveryAddress === addressChoices.customer ? "secondary" : "ghost"}
                            className="h-7 px-2 text-xs"
                            onClick={() => edit(setDeliveryAddress)(addressChoices.customer)}
                          >
                            Customer&apos;s shipping address
                          </Button>
                        )}
                        {addressChoices.ours && (
                          <Button
                            type="button"
                            size="sm"
                            variant={deliveryAddress === addressChoices.ours ? "secondary" : "ghost"}
                            className="h-7 px-2 text-xs"
                            onClick={() => edit(setDeliveryAddress)(addressChoices.ours)}
                          >
                            Our office
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  <Textarea
                    id="po-delivery"
                    rows={2}
                    value={deliveryAddress}
                    onChange={(e) => edit(setDeliveryAddress)(e.target.value)}
                  />
                  {addressChoices.customer && deliveryAddress === addressChoices.customer && (
                    <p className="text-[11px] text-muted-foreground">
                      Filled from the lead&apos;s shipping address — the vendor delivers straight to the customer.
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="po-date">Expected delivery</Label>
                    <Input
                      id="po-date"
                      type="date"
                      value={expectedDate}
                      onChange={(e) => edit(setExpectedDate)(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="po-notes">Terms / notes for the vendor</Label>
                  <Textarea id="po-notes" rows={2} value={notes} onChange={(e) => edit(setNotes)(e.target.value)} />
                </div>
              </div>
              {!isEdit ? (
                <div className="space-y-2 self-end">
                  {groups.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
                      Pick a vendor for the lines above — each vendor gets its own PO.
                    </p>
                  ) : (
                    groups.map((g) => (
                      <div key={g.vendorId} className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="font-semibold">{g.vendor?.name ?? "Vendor"}</span>
                          <span className="text-xs text-muted-foreground">
                            {g.lines.length} line{g.lines.length === 1 ? "" : "s"} · new PO
                          </span>
                        </div>
                        <div className="flex justify-between text-muted-foreground">
                          <span>Buying (excl. GST)</span>
                          <span className="tabular-nums">{formatINR(g.subtotal)}</span>
                        </div>
                        <div className="flex justify-between text-muted-foreground">
                          <span>{g.gstType === "INTRA" ? "CGST + SGST" : g.gstType === "INTER" ? "IGST" : "GST"}</span>
                          <span className="tabular-nums">{formatINR(g.gst)}</span>
                        </div>
                        <div className="flex justify-between border-t border-border pt-1">
                          <span className="font-medium">PO total</span>
                          <span className="font-semibold tabular-nums">{formatINR(g.total)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
              <div className="space-y-1.5 self-end rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal at buying rates (excl. GST)</span>
                  <span className="tabular-nums">{formatINR(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {gstType === "INTRA" ? "CGST + SGST" : gstType === "INTER" ? "IGST" : "GST"}
                  </span>
                  <span className="tabular-nums">{formatINR(totals.gst)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5">
                  <span className="font-medium">PO total</span>
                  <span className="text-lg font-semibold tabular-nums">{formatINR(totals.total)}</span>
                </div>
              </div>
              )}
            </div>
          </div>
        )}

        <DialogFooter className="m-0 flex items-center gap-3 border-t border-border bg-muted/30 px-6 py-3 sm:justify-between">
          <span className="text-xs text-destructive">{error}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={guard.requestClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => save("draft")} disabled={busy || loading}>
              {saving === "draft" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {!isEdit && groups.length > 1 ? `Save ${groups.length} drafts` : "Save Draft"}
            </Button>
            <Button onClick={() => save("submit")} disabled={busy || loading}>
              {saving === "submit" ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              {!isEdit && groups.length > 1 ? `Create ${groups.length} vendor POs & send to Accounts` : "Send to Accounts"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>

      <VendorDialog
        open={vendorDialogOpen}
        onClose={() => setVendorDialogOpen(false)}
        onSuccess={async (v) => {
          await fetchVendors();
          setVendorId(v.id);
          setTouched(true);
        }}
      />
    </Dialog>
    {guard.dialog}
    </>
  );
}
