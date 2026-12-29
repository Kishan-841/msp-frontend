"use client";

import { CalendarClock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatDateIN } from "@/lib/utils";
import type { InvoiceLine, MonthlyStatus } from "@/types";

/**
 * Monthly lines (Software quoted per month) are billed in whole months: the "Bill now" cell asks
 * for months, and qty = months × units per month. One-time lines keep the plain quantity input.
 */

/** "Monthly · 2 of 12 months billed · month 3 due 5 Feb" */
export function MonthlyNote({ status, dueNow }: { status: MonthlyStatus | null | undefined; dueNow: boolean }) {
  if (!status) return null;
  const { billedMonths, months, nextMonth, nextDueOn } = status;
  return (
    <span className="mt-0.5 flex items-center gap-1 text-xs text-[#2563EB] dark:text-[#60A5FA]">
      <CalendarClock className="size-3.5 shrink-0" />
      Monthly: {billedMonths} of {months} months billed
      {!nextMonth ? "" : dueNow || !nextDueOn ? `, month ${nextMonth} due now` : `, month ${nextMonth} due ${formatDateIN(nextDueOn)}`}
    </span>
  );
}

/** What's left on a line, in months for monthly lines */
export function leftText(line: InvoiceLine, remaining: number) {
  if (line.monthly) {
    const m = Math.round(remaining / line.monthly.perMonth);
    return `${m} month${m === 1 ? "" : "s"}`;
  }
  return `${remaining} ${line.unit}`;
}

/** The "bill now" input: months for monthly lines, quantity otherwise */
export function BillNowInput({
  line,
  remaining,
  value,
  onChange,
}: {
  line: InvoiceLine;
  remaining: number;
  value: number;
  onChange: (quantity: number) => void;
}) {
  if (line.monthly) {
    const { perMonth } = line.monthly;
    const maxMonths = Math.round(remaining / perMonth);
    return (
      <div className="flex items-center gap-1.5">
        <Input
          type="number"
          min={0}
          max={maxMonths}
          step={1}
          disabled={remaining <= 0}
          aria-label={`Months of ${line.description} to bill`}
          className="text-right tabular-nums"
          value={Math.round((value || 0) / perMonth)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(Math.max(0, Math.round(Number(e.target.value) || 0)) * perMonth)}
        />
        <span className="text-xs text-muted-foreground">mo</span>
      </div>
    );
  }
  return (
    <Input
      type="number"
      min={0}
      max={remaining}
      step="any"
      disabled={remaining <= 0}
      className="text-right tabular-nums"
      value={value ?? 0}
      onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

/** Row tag in the To invoice / To bill lists: "Monthly · month 3 of 12 due" */
export function MonthlyDueTag({ monthly }: { monthly?: (MonthlyStatus | null)[] }) {
  const m = monthly?.find((s) => s && s.nextMonth);
  if (!m) return null;
  return (
    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#3B82F6]/10 px-2 py-0.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA]">
      <CalendarClock className="size-3" /> Monthly: month {m.nextMonth} of {m.months} due
    </span>
  );
}
