"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, Pencil, Receipt, Wallet, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { PillTabs, type PillTab } from "@/components/ui/tabs-pill";
import { useTaskStore } from "@/stores/task-store";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn, formatDateIN, formatINR, formatPaymentStatus, getPaymentStatusColor } from "@/lib/utils";
import { DUE_TONE_CLASS, daysUntil, dueLabel } from "@/lib/dueIn";
import { BillDialog } from "@/components/accounts/BillDialog";
import { RecordBillDialog } from "@/components/accounts/RecordBillDialog";
import { PaymentDialog } from "@/components/accounts/PaymentDialog";
import type { PaymentStatus, PurchaseInvoice, ReadyToBill } from "@/types";
import { BalancesTable, PaymentsTable } from "./shared";
import { useAuthStore } from "@/stores/auth-store";
import { MonthlyDueTag } from "@/components/accounts/MonthlyBilling";
import api from "@/lib/axios";
import { notify } from "@/lib/notify";
import { apiErrorMessage } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { usePagedCount, usePagedList } from "./usePagedList";

const VIEWS = ["ready", "bills", "payments", "balances"] as const;
type View = (typeof VIEWS)[number];
type StatusFilter = PaymentStatus | "OVERDUE" | "DUE_SOON" | "AWAITING_APPROVAL" | "ALL";
const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "ALL", label: "All statuses" },
  { value: "UNPAID", label: "Unpaid" },
  { value: "PARTIALLY_PAID", label: "Partly paid" },
  { value: "PAID", label: "Paid" },
  { value: "DUE_SOON", label: "Due in 10 days or overdue" },
  { value: "AWAITING_APPROVAL", label: "Awaiting approval" },
  { value: "OVERDUE", label: "Overdue" },
];

/**
 * Vendor side: POs sent → record the vendor's invoice (our PINV no.) → payments → balances / ledgers.
 * The sub-tab lives in the URL (?view=).
 */
export function VendorTab({
  canWrite,
  view: viewParam,
  onViewChange,
  refreshKey,
}: {
  canWrite: boolean;
  view: string | null;
  onViewChange: (v: View) => void;
  refreshKey: number;
}) {
  const router = useRouter();
  const tabAlerts = useTaskStore((st) => st.tabBadges);
  const view: View = VIEWS.includes(viewParam as View) ? (viewParam as View) : "ready";
  // ?status=DUE_SOON / OVERDUE opens the list already filtered (links from the dashboard and to-dos)
  const searchParams = useSearchParams();
  const [status, setStatus] = useState<StatusFilter>(() => {
    const s = searchParams.get("status") as StatusFilter | null;
    return s && STATUS_FILTERS.some((f) => f.value === s) ? s : "ALL";
  });
  const [recording, setRecording] = useState<ReadyToBill | null>(null);
  const [editing, setEditing] = useState<PurchaseInvoice | null>(null);
  const [paying, setPaying] = useState<PurchaseInvoice | null>(null);
  // Admin: vendor invoices billed above the PO rate
  const isAdmin = useAuthStore((st) => st.user?.role === "ADMIN");
  const [deciding, setDeciding] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PurchaseInvoice | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const decide = async (b: PurchaseInvoice, approve: boolean, reason?: string) => {
    setDeciding(b.id);
    try {
      await api.patch(`/purchase-invoices/${b.id}/${approve ? "approve" : "reject"}`, approve ? {} : { reason });
      if (approve) notify.success(`${b.billNumber} approved`, "Accounts can pay it now.");
      else notify.warning(`${b.billNumber} rejected`, "Accounts will ask the vendor for a corrected invoice.");
      setRejecting(null);
      setLocalKey((k) => k + 1);
    } catch (err) {
      if (approve) notify.apiError(err, "Couldn't approve the vendor invoice");
      else setRejectError(apiErrorMessage(err, "Couldn't reject the vendor invoice"));
    } finally {
      setDeciding(null);
    }
  };
  const [localKey, setLocalKey] = useState(0);
  const rk = refreshKey + localKey;

  // Only the open view's page is fetched (server-side paging, search and status)
  const ready = usePagedList<ReadyToBill>("/purchase-invoices/ready", {}, {
    enabled: view === "ready",
    refreshKey: rk,
    errorTitle: "Couldn't load POs awaiting a vendor invoice",
  });
  const bills = usePagedList<PurchaseInvoice>("/purchase-invoices", { status: status === "ALL" ? undefined : status }, {
    enabled: view === "bills",
    refreshKey: rk,
    errorTitle: "Couldn't load vendor invoices",
  });
  const readyCount = usePagedCount("/purchase-invoices/ready", {}, rk);
  const unpaidCount = usePagedCount("/purchase-invoices", {}, rk, "unpaid");

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // IST

  const columns: DataTableColumn<PurchaseInvoice>[] = useMemo(
    () => [
      {
        key: "vendor",
        header: "Vendor",
        cell: (b) => (
          <div>
            <p className="text-sm font-medium">{b.vendor?.name}</p>
            <p className="font-mono text-xs text-muted-foreground">{b.purchaseOrder?.poNumber}</p>
          </div>
        ),
      },
      {
        key: "billNo",
        header: "Vendor invoice",
        cell: (b) => (
          <div>
            <p className="font-mono text-sm">{b.billNumber}</p>
            <p className="text-xs text-muted-foreground">
              {formatDateIN(b.invoiceDate)}
              {b.vendorInvoiceNumber ? ` · vendor no. ${b.vendorInvoiceNumber}` : ""}
            </p>
          </div>
        ),
      },
      {
        key: "due",
        header: "Due",
        cell: (b) => {
          if (!b.dueDate) return <span className="text-sm text-muted-foreground">—</span>;
          if (b.paymentStatus === "PAID") return <span className="text-sm text-muted-foreground">{formatDateIN(b.dueDate)}</span>;
          const due = dueLabel(daysUntil(b.dueDate, today));
          return (
            <div className="space-y-0.5">
              <div className="text-sm text-muted-foreground">{formatDateIN(b.dueDate)}</div>
              {due.tone !== "later" && (
                <span className={cn("inline-block rounded-full px-2 py-px text-[11px] font-medium", DUE_TONE_CLASS[due.tone])}>
                  {due.text}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: "status",
        header: "Status",
        cell: (b) =>
          b.approvalStatus === "PENDING" ? (
            <Badge
              variant="secondary"
              className="bg-amber-500/15 text-amber-800 dark:text-amber-300"
              title="Billed above the PO rate — Admin approves before it can be paid"
            >
              Awaiting approval
            </Badge>
          ) : b.approvalStatus === "REJECTED" ? (
            <Badge
              variant="secondary"
              className="bg-rose-500/15 text-rose-700 dark:text-rose-300"
              title={b.approvalNote ?? "Rejected by Admin"}
            >
              Rejected
            </Badge>
          ) : (
            <div className="space-y-0.5">
              <Badge variant="secondary" className={getPaymentStatusColor(b.paymentStatus)}>
                {formatPaymentStatus(b.paymentStatus)}
              </Badge>
              {b.approvalStatus === "APPROVED" && (
                <span className="block text-[11px] text-muted-foreground">above PO rate · approved</span>
              )}
            </div>
          ),
      },
      {
        key: "total",
        header: "Total",
        className: "text-right",
        headClassName: "text-right",
        cell: (b) => <span className="tabular-nums">{formatINR(b.totalAmount)}</span>,
      },
      {
        key: "outstanding",
        header: "Payable",
        className: "text-right",
        headClassName: "text-right",
        cell: (b) => <span className="font-medium tabular-nums">{formatINR(b.outstanding ?? 0)}</span>,
      },
      {
        key: "actions",
        header: "",
        headClassName: "w-40 text-right",
        className: "text-right",
        cell: (b) => (
          <div className="inline-flex gap-1.5" onClick={(e) => e.stopPropagation()}>
            {/* above the PO rate: Admin decides here */}
            {isAdmin && b.approvalStatus === "PENDING" && (
              <>
                <Button size="sm" disabled={deciding === b.id} onClick={() => decide(b, true)}>
                  {deciding === b.id ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/10"
                  disabled={deciding === b.id}
                  onClick={() => {
                    setRejectReason("");
                    setRejectError(null);
                    setRejecting(b);
                  }}
                >
                  <XCircle className="size-3.5" />
                  Reject
                </Button>
              </>
            )}
            {canWrite && (
              <Button size="icon-sm" variant="outline" aria-label="Vendor invoice details" title="Vendor invoice details" onClick={() => setEditing(b)}>
                <Pencil className="size-4" />
              </Button>
            )}
            {canWrite &&
              (b.outstanding ?? 0) > 0 &&
              (b.approvalStatus === "PENDING" ? (
                <span className="self-center text-xs text-muted-foreground">Pay after approval</span>
              ) : b.approvalStatus === "REJECTED" ? null : (
                <Button size="sm" onClick={() => setPaying(b)}>
                  <Wallet className="size-3.5" />
                  Pay
                </Button>
              ))}
          </div>
        ),
      },
    ],
    [canWrite, today, isAdmin, deciding]
  );

  const refresh = () => setLocalKey((k) => k + 1);

  const readyColumns: DataTableColumn<ReadyToBill>[] = [
    {
      key: "vendor",
      header: "Vendor",
      cell: (p) => (
        <div>
          <p className="text-sm font-medium">{p.vendor.name}</p>
          <p className="font-mono text-xs text-muted-foreground">{p.vendor.gstNumber ?? "No GSTIN"}</p>
        </div>
      ),
    },
    {
      key: "po",
      header: "PO",
      cell: (p) => (
        <div className="text-sm">
          <p className="font-mono">{p.poNumber}</p>
          <p className="text-xs text-muted-foreground">
            Sent {formatDateIN(p.sentAt)} · for {p.lead.companyName}
          </p>
        </div>
      ),
    },
    {
      key: "billed",
      header: "Recorded so far",
      cell: (p) => (
        <div className="flex flex-col items-start">
          <span className="text-sm text-muted-foreground">
            {p.billCount ? `${p.billCount} vendor invoice${p.billCount === 1 ? "" : "s"}` : "None"}
          </span>
          <MonthlyDueTag monthly={p.monthly} />
        </div>
      ),
    },
    {
      key: "left",
      header: "Due from vendor now (incl. GST)",
      className: "text-right",
      headClassName: "text-right",
      cell: (p) => <span className="font-medium tabular-nums">{formatINR(p.remainingValue)}</span>,
    },
    {
      key: "actions",
      header: "",
      headClassName: "w-56 text-right",
      className: "text-right",
      cell: (p) =>
        canWrite ? (
          <Button size="sm" onClick={(e) => { e.stopPropagation(); setRecording(p); }}>
            <Receipt className="size-3.5" />
            Record Vendor Invoice
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <PillTabs
        tabs={[
          { value: "ready", label: "Awaiting vendor invoice", count: readyCount, alert: tabAlerts["accounts:vendors:ready"] },
          { value: "bills", label: "Vendor invoices to pay", count: unpaidCount, alert: tabAlerts["accounts:vendors:bills"] },
          { value: "payments", label: "Payments" },
          { value: "balances", label: "Balances" },
        ] as PillTab<View>[]}
        value={view}
        onChange={onViewChange}
      />

      {view === "ready" && (
        <DataTable
          title="POs sent to vendors, waiting for their invoice"
          count={ready.total}
          columns={readyColumns}
          data={ready.items}
          getRowKey={(p) => p.id}
          loading={ready.loading}
          searchValue={ready.search}
          onSearchChange={ready.setSearch}
          searchPlaceholder="Search PO, vendor or customer"
          {...ready.pagination}
          emptyMessage="Nothing waiting — POs appear here once they're sent to the vendor."
          onRowClick={(p) => router.push(`/purchase-orders/${p.id}`)}
        />
      )}
      {view === "bills" && (
        <DataTable
          title={
            <span>
              Vendor invoices
              {!!unpaidCount && (
                <span className="ml-2 text-sm font-normal text-muted-foreground">{unpaidCount} to pay</span>
              )}
            </span>
          }
          count={bills.total}
          columns={columns}
          data={bills.items}
          getRowKey={(b) => b.id}
          loading={bills.loading}
          searchValue={bills.search}
          onSearchChange={bills.setSearch}
          {...bills.pagination}
          searchPlaceholder="Search PINV, vendor no., vendor or PO"
          toolbar={
            <Select value={status} onValueChange={(v) => setStatus((v as StatusFilter) ?? "ALL")}>
              <SelectTrigger className="h-9 w-36" aria-label="Payment status">
                <SelectValue>{(v: string) => STATUS_FILTERS.find((f) => f.value === v)?.label ?? "All statuses"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTERS.map((f) => (
                  <SelectItem key={f.value} value={f.value}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
          emptyMessage={
            bills.search || status !== "ALL"
              ? "No vendor invoices match."
              : "No vendor invoices recorded yet — record them from Awaiting vendor invoice."
          }
          onRowClick={(b) => b.purchaseOrder && router.push(`/purchase-orders/${b.purchaseOrder.id}`)}
        />
      )}
      {view === "payments" && <PaymentsTable direction="OUT" canWrite={canWrite} refreshKey={rk} />}
      {view === "balances" && <BalancesTable side="vendors" refreshKey={rk} />}

      <BillDialog
        bill={editing}
        title={`${editing?.vendor?.name ?? ""} · ${editing?.purchaseOrder?.poNumber ?? ""}`}
        onClose={() => setEditing(null)}
        onSuccess={refresh}
      />
      <RecordBillDialog
        po={recording}
        onClose={() => setRecording(null)}
        onSuccess={() => {
          setRecording(null);
          refresh();
          onViewChange("bills"); // straight to the new vendor invoice, where Pay is
        }}
      />
      <Dialog
        open={!!rejecting}
        onOpenChange={(v) => {
          if (!v && !deciding) setRejecting(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject {rejecting?.billNumber}?</DialogTitle>
            <DialogDescription>
              The vendor billed above the PO rate. Accounts is told why and asks the vendor for a corrected invoice; this
              one can&apos;t be paid.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="bill-reject">Reason</Label>
            <Textarea
              id="bill-reject"
              rows={3}
              placeholder="e.g. Rate agreed on the PO was ₹4,000 — ask for a revised invoice"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
            {rejectError && <p className="text-sm text-destructive">{rejectError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={!!deciding}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!!deciding || !rejectReason.trim()}
              onClick={() => rejecting && decide(rejecting, false, rejectReason.trim())}
            >
              {deciding ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
              Reject invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {paying && (
        <PaymentDialog
          open
          onClose={() => setPaying(null)}
          onSuccess={refresh}
          direction="OUT"
          party={{ id: paying.vendorId, name: paying.vendor?.name ?? "Vendor" }}
          invoice={{
            id: paying.id,
            number: paying.billNumber,
            outstanding: paying.outstanding ?? paying.totalAmount,
            taxable: paying.taxableAmount,
            total: paying.totalAmount,
          }}
        />
      )}
    </div>
  );
}
