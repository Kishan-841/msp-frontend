"use client";

import { CalendarClock, CircleDollarSign } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { Billing } from "@/types";

/**
 * Payment terms of a Software requirement: paid once, or monthly for N months.
 * Monthly → the rates below are per month; amounts = rate × qty × months, and Accounts
 * invoices (and the vendor bills) it month by month.
 */
export function PaymentTerms({
  id,
  billing,
  months,
  onChange,
  disabled,
}: {
  id: string;
  billing: Billing;
  months?: number;
  onChange: (billing: Billing, months?: number) => void;
  disabled?: boolean;
}) {
  const options: { value: Billing; label: string; icon: typeof CalendarClock }[] = [
    { value: "ONE_TIME", label: "One-time", icon: CircleDollarSign },
    { value: "MONTHLY", label: "Monthly", icon: CalendarClock },
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-muted/40 px-3 py-2.5">
      <span id={`${id}-label`} className="text-sm font-medium">
        Payment terms
      </span>
      <div role="radiogroup" aria-labelledby={`${id}-label`} className="inline-flex rounded-md border border-border bg-background p-0.5">
        {options.map((o) => {
          const active = billing === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(o.value, o.value === "MONTHLY" ? months || 12 : undefined)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <o.icon className="size-3.5" />
              {o.label}
            </button>
          );
        })}
      </div>
      {billing === "MONTHLY" && (
        <>
          <label className="flex items-center gap-2 text-sm" htmlFor={`${id}-months`}>
            for
            <Input
              id={`${id}-months`}
              type="number"
              min={1}
              max={120}
              step={1}
              disabled={disabled}
              className="h-8 w-20 text-right tabular-nums"
              value={months ?? ""}
              onFocus={(e) => e.target.select()}
              onChange={(e) => onChange("MONTHLY", e.target.value === "" ? undefined : Math.round(Number(e.target.value)))}
            />
            months
          </label>
          <span className="text-xs text-muted-foreground">
            Enter rates per month. Amount = monthly rate × qty × {months || "N"} months; invoiced monthly.
          </span>
        </>
      )}
    </div>
  );
}

/** Small tag beside a requirement's name: "Monthly · 12 months" */
export function TermsBadge({ billing, months }: { billing?: Billing; months?: number }) {
  if (billing !== "MONTHLY") return null;
  return (
    <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-[#3B82F6]/10 px-2 py-0.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA]">
      <CalendarClock className="size-3" />
      Monthly, {months} month{months === 1 ? "" : "s"}
    </span>
  );
}
