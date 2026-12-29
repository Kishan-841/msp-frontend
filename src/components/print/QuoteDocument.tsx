"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import api from "@/lib/axios";
import { formatDateIN } from "@/lib/utils";
import { PrintDocument, type PrintLine } from "@/components/print/PrintDocument";
import { PrintLoadError, loadErrorKind, type LoadError } from "@/components/print/PrintLoadError";
import type { CompanySettings, Quote } from "@/types";

// GET /quotes/:id returns the whole lead; these are the customer fields the document needs
type QuoteLead = {
  companyName: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  customerGstin?: string | null;
  customerState?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * The quote as a customer document (print / Save as PDF).
 *  quote     — the QUOTATION Sales shares
 *  proforma  — the same content titled PROFORMA INVOICE, for a customer who wants to see an
 *              invoice before the tax invoice: no number from the invoice series, nothing booked
 *              in the accounts. A quote always shows its latest version.
 */
export function QuoteDocument({ id, mode }: { id: string; mode: "quote" | "proforma" }) {
  const proforma = mode === "proforma";
  const [quote, setQuote] = useState<Quote | null>(null);
  const [company, setCompany] = useState<CompanySettings | null>(null);
  const [error, setError] = useState<LoadError | null>(null);

  const load = useCallback(() => {
    Promise.all([api.get(`/quotes/${id}`), api.get("/settings/company")])
      .then(([q, c]) => {
        setQuote(q.data.data);
        setCompany(c.data.data ?? null);
      })
      .catch((err) => setError(loadErrorKind(err)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error)
    return (
      <PrintLoadError
        kind={error}
        what={proforma ? "proforma invoice" : "quote"}
        onRetry={() => {
          setError(null);
          load();
        }}
      />
    );
  if (!quote) return <Loader2 className="m-8 size-6 animate-spin" />;

  const lead = (quote.lead ?? { companyName: "" }) as QuoteLead;

  // One line per item / service, labelled with its requirement (e.g. "Firewall — Fortinet FortiGate 60F")
  // Monthly requirements: the rate is per month and the amount covers the whole term
  const termsOf = (req: (typeof quote.items)[number]) =>
    req.billing === "MONTHLY" ? ` (rate per month × ${req.months} months)` : "";
  const lines: PrintLine[] = quote.items.flatMap((req) => [
    ...req.items.map((it) => ({
      description: `${req.name} — ${it.make}${it.description ? ` ${it.description}` : ""}${termsOf(req)}`,
      hsnCode: it.hsnCode,
      quantity: it.quantity,
      unit: it.unit,
      rate: it.unitPrice,
      gstPercent: it.gstPercent,
      taxableAmount: it.taxableAmount,
      gstAmount: it.gstAmount,
      total: it.total,
    })),
    ...req.services.map((sv) => ({
      description: `${req.name} — ${sv.description}${termsOf(req)}`,
      quantity: req.billing === "MONTHLY" ? req.months ?? 1 : 1,
      unit: req.billing === "MONTHLY" ? "Month" : "Service",
      rate: sv.price,
      gstPercent: sv.gstPercent,
      taxableAmount: sv.taxableAmount,
      gstAmount: sv.gstAmount,
      total: sv.total,
    })),
  ]);

  // CGST+SGST vs IGST once both states are known; otherwise one combined GST column
  const known = !!(company?.state && lead.customerState);
  const gstType = !known ? "GST" : company!.state === lead.customerState ? "INTRA" : "INTER";
  const gst = round2(quote.gstAmount);
  const cgst = round2(lines.reduce((a, l) => a + round2(l.gstAmount / 2), 0));
  const totals = {
    subtotal: quote.subtotal,
    totalAmount: quote.totalAmount,
    ...(gstType === "INTRA"
      ? { cgstAmount: cgst, sgstAmount: round2(gst - cgst), igstAmount: 0 }
      : { cgstAmount: 0, sgstAmount: 0, igstAmount: gst }),
  };

  const rev = (quote.version ?? 1) > 1 ? ` v${quote.version}` : "";
  const contact = [lead.contactPerson && `Attn: ${lead.contactPerson}`, lead.email, lead.phone].filter(Boolean) as string[];
  const shipElsewhere = !!lead.shippingAddress && lead.shippingAddress.trim() !== (lead.billingAddress ?? "").trim();

  if (proforma) {
    return (
      <PrintDocument
        docTitle="PROFORMA INVOICE"
        docName={`Proforma ${quote.quoteNumber}${rev} – ${lead.companyName}`}
        company={company}
        meta={[
          { label: "Proforma No", value: `PI-${quote.quoteNumber.replace(/^QT-/, "")}${rev ? `-${rev.trim()}` : ""}` },
          { label: "Date", value: formatDateIN(new Date().toISOString()) },
          { label: "Against quote", value: `${quote.quoteNumber}${rev}` },
          {
            label: "Customer PO",
            value: quote.customerPoNumber
              ? `${quote.customerPoNumber}${quote.customerPoDate ? ` dt ${formatDateIN(quote.customerPoDate)}` : ""}`
              : null,
          },
        ]}
        parties={[
          {
            title: "Bill to",
            name: lead.companyName,
            gstin: lead.customerGstin,
            state: lead.customerState,
            address: lead.billingAddress,
            extra: contact,
          },
          ...(shipElsewhere ? [{ title: "Ship to", name: lead.companyName, address: lead.shippingAddress }] : []),
        ]}
        lines={lines}
        gstType={gstType}
        totals={totals}
        notes={quote.notes}
        showBank
        hsnSummary
        footerNote="This is a proforma invoice, not a tax invoice — GST input credit can't be claimed on it. The tax invoice is issued on supply."
      />
    );
  }

  return (
    <PrintDocument
      docTitle="QUOTATION"
      docName={`${quote.quoteNumber}${rev} – ${lead.companyName}`}
      company={company}
      meta={[
        { label: "Quote No", value: quote.quoteNumber },
        { label: "Revision", value: (quote.version ?? 1) > 1 ? `v${quote.version}` : null },
        { label: "Date", value: formatDateIN(quote.createdAt) },
        { label: "Prepared by", value: quote.createdBy?.name },
      ]}
      parties={[
        {
          title: "Quotation for",
          name: lead.companyName,
          gstin: lead.customerGstin,
          state: lead.customerState,
          address: lead.billingAddress,
          extra: contact,
        },
      ]}
      lines={lines}
      gstType={gstType}
      totals={totals}
      notes={quote.notes}
      footerNote="Prices exclude GST unless stated; GST as shown. This is a computer-generated quotation."
    />
  );
}
