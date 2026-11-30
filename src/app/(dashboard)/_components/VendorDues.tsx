"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarClock, CheckCircle2 } from "lucide-react";
import api from "@/lib/axios";
import { cn, formatDateIN, formatINR } from "@/lib/utils";
import { DUE_TONE_CLASS, dueLabel } from "@/lib/dueIn";
import { useDataChanged } from "@/hooks/useDataChanged";

interface DueBill {
  id: string;
  billNumber: string;
  vendorInvoiceNumber: string | null;
  dueDate: string;
  outstanding: number;
  daysLeft: number;
  vendor: { id: string; name: string; creditDays: number | null };
  purchaseOrder: { id: string; poNumber: string } | null;
}

const SHOW = 6;

/**
 * "Vendor payments coming due" — unpaid vendor invoices whose credit period ends within the
 * next 10 days (and any already past it), soonest first. Admin / Accounts dashboard.
 */
export function VendorDues() {
  const [bills, setBills] = useState<DueBill[] | null>(null);
  const [windowDays, setWindowDays] = useState(10);

  // bumped on every live data change → refetch
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useDataChanged(refresh);

  useEffect(() => {
    let alive = true;
    api
      .get("/dashboard/vendor-dues")
      .then(({ data }) => {
        if (!alive) return;
        setBills(data.data.bills);
        setWindowDays(data.data.windowDays);
      })
      .catch(() => alive && setBills((b) => b ?? []));
    return () => {
      alive = false;
    };
  }, [version]);

  if (bills === null) {
    return <section className="h-40 animate-pulse rounded-2xl border border-border bg-card" aria-busy="true" />;
  }

  const overdue = bills.filter((b) => b.daysLeft < 0);
  const soon = bills.filter((b) => b.daysLeft >= 0);
  const total = bills.reduce((a, b) => a + b.outstanding, 0);

  return (
    <section className="rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
            <CalendarClock className="size-4.5" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Vendor payments coming due</h2>
            <p className="text-xs text-muted-foreground">
              Unpaid vendor invoices whose credit period ends in the next {windowDays} days
            </p>
          </div>
        </div>
        {bills.length > 0 && (
          <div className="flex items-center gap-4 text-right">
            <div>
              <div className="text-lg font-semibold tabular-nums">{formatINR(total)}</div>
              <div className="text-xs text-muted-foreground">
                {soon.length > 0 && `${soon.length} due soon`}
                {soon.length > 0 && overdue.length > 0 && " · "}
                {overdue.length > 0 && <span className="text-rose-600 dark:text-rose-400">{overdue.length} overdue</span>}
              </div>
            </div>
          </div>
        )}
      </header>

      {bills.length === 0 ? (
        <div className="flex items-center gap-3 px-6 py-5 text-sm text-muted-foreground">
          <CheckCircle2 className="size-5 text-emerald-500" />
          No vendor payments due in the next {windowDays} days.
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {bills.slice(0, SHOW).map((b) => {
              const due = dueLabel(b.daysLeft);
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3">
                  <span
                    className={cn(
                      "w-[118px] shrink-0 rounded-full px-2.5 py-1 text-center text-xs font-semibold",
                      DUE_TONE_CLASS[due.tone]
                    )}
                  >
                    {due.text}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{b.vendor.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{b.billNumber}</span>
                      {b.vendorInvoiceNumber && <> · their no. {b.vendorInvoiceNumber}</>}
                      {" · "}due {formatDateIN(b.dueDate)}
                      {b.vendor.creditDays != null && b.vendor.creditDays > 0 && <> · {b.vendor.creditDays}-day credit</>}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold tabular-nums">{formatINR(b.outstanding)}</div>
                    <div className="text-xs text-muted-foreground">to pay</div>
                  </div>
                </li>
              );
            })}
          </ul>
          <footer className="flex items-center justify-between border-t border-border px-6 py-3 text-sm">
            <span className="text-muted-foreground">
              {bills.length > SHOW ? `Showing ${SHOW} of ${bills.length}` : "Soonest first"}
            </span>
            <Link
              href={`/accounts?side=vendors&view=bills&status=${soon.length ? "DUE_SOON" : "OVERDUE"}`}
              className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]"
            >
              Pay vendor invoices <ArrowRight className="size-3.5" />
            </Link>
          </footer>
        </>
      )}
    </section>
  );
}
