"use client";

import { TermsBadge } from "@/components/quotes/PaymentTerms";
import { useState } from "react";
import { format } from "date-fns";
import { ChevronDown, History, Minus, Pencil, Plus } from "lucide-react";
import { cn, formatINR } from "@/lib/utils";
import type { QuoteChange, QuoteStatus, QuoteVersion } from "@/types";

const WAS: Partial<Record<QuoteStatus, string>> = {
  SUBMITTED: "waiting for approval",
  APPROVED: "approved",
  REJECTED: "rejected",
  SENT: "sent to the customer",
};

const FIELD: Record<string, string> = {
  quantity: "Qty",
  unit: "Unit",
  rate: "Rate",
  gstPercent: "GST",
  hsnCode: "HSN",
  buyingPrice: "Buying rate",
};

const MONEY = new Set(["rate", "buyingPrice"]);

// highlight colours — the same three everywhere: new, removed, changed
const ADDED = "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200";
const REMOVED = "bg-rose-500/10 text-rose-800 dark:text-rose-200";
const CHANGED = "bg-amber-500/15 text-amber-900 dark:text-amber-200";

function show(field: string, v: string | number | null) {
  if (v === null || v === "") return "—";
  if (MONEY.has(field) && typeof v === "number") return formatINR(v);
  if (field === "gstPercent") return `${v}%`;
  return String(v);
}

const lineKey = (requirement: string, line: string) => `${requirement.trim().toLowerCase()}::${line.trim().toLowerCase()}`;

/** One change as a short highlighted line */
function ChangeLine({ c }: { c: QuoteChange }) {
  if (c.type === "added" || c.type === "removed") {
    const added = c.type === "added";
    return (
      <li className={cn("flex items-start gap-2 rounded-md px-2 py-1", added ? ADDED : REMOVED)}>
        {added ? <Plus className="mt-0.5 size-3.5 shrink-0" /> : <Minus className="mt-0.5 size-3.5 shrink-0" />}
        <span>
          {added ? "Added" : "Removed"} {c.kind === "SERVICE" ? "service" : "item"}{" "}
          <b className={cn("font-medium", !added && "line-through")}>{c.line}</b>
          <span className="opacity-70"> · {c.requirement}</span>
        </span>
      </li>
    );
  }
  if (c.type === "changed") {
    return (
      <li className={cn("flex items-start gap-2 rounded-md px-2 py-1", CHANGED)}>
        <Pencil className="mt-0.5 size-3.5 shrink-0" />
        <span>
          <b className="font-medium">{c.line}</b>
          <span className="opacity-70"> · </span>
          {FIELD[c.field] ?? c.field}{" "}
          <span className="line-through opacity-60">{show(c.field, c.from)}</span> →{" "}
          <b className="font-semibold">{show(c.field, c.to)}</b>
          {c.internal && <span className="ml-1 text-xs opacity-70">(internal)</span>}
        </span>
      </li>
    );
  }
  if (c.type === "terms") {
    return (
      <li className={cn("flex items-start gap-2 rounded-md px-2 py-1", CHANGED)}>
        <Pencil className="mt-0.5 size-3.5 shrink-0" />
        <span>
          <b className="font-medium">{c.requirement}</b>
          <span className="opacity-70"> · </span>Payment terms{" "}
          <span className="line-through opacity-60">{c.from}</span> → <b className="font-semibold">{c.to}</b>
        </span>
      </li>
    );
  }
  if (c.type === "notes") {
    return (
      <li className={cn("flex items-start gap-2 rounded-md px-2 py-1", CHANGED)}>
        <Pencil className="mt-0.5 size-3.5 shrink-0" />
        <span>Notes {c.to ? (c.from ? "changed" : "added") : "removed"}</span>
      </li>
    );
  }
  return null;
}

/** A cell value; when it changed in this version, highlighted with the old value crossed out */
function Cell({
  value,
  change,
  field,
}: {
  value: React.ReactNode;
  change?: Extract<QuoteChange, { type: "changed" }>;
  field: string;
}) {
  if (!change) return <>{value}</>;
  return (
    <span className={cn("inline-flex flex-col items-end rounded px-1.5 py-0.5", CHANGED)}>
      <b className="font-semibold">{value}</b>
      <span className="text-[11px] line-through opacity-60">{show(field, change.from)}</span>
    </span>
  );
}

/** A version's lines, with what changed against the version before it highlighted */
function VersionLines({ v }: { v: QuoteVersion }) {
  const added = new Set(
    v.changes.filter((c) => c.type === "added").map((c) => lineKey((c as { requirement: string }).requirement, (c as { line: string }).line))
  );
  const changed = new Map<string, Extract<QuoteChange, { type: "changed" }>>();
  for (const c of v.changes) if (c.type === "changed") changed.set(`${lineKey(c.requirement, c.line)}::${c.field}`, c);
  const removed = v.changes.filter((c) => c.type === "removed") as Extract<QuoteChange, { type: "added" | "removed" }>[];
  const ch = (req: string, line: string, field: string) => changed.get(`${lineKey(req, line)}::${field}`);

  return (
    <div className="mt-2 overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Line</th>
            <th className="px-3 py-2 text-right font-medium">Qty</th>
            <th className="px-3 py-2 text-right font-medium">Rate</th>
            <th className="px-3 py-2 text-right font-medium">GST</th>
            <th className="px-3 py-2 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {v.items.map((r, ri) => {
            const gone = removed.filter((x) => x.requirement.trim().toLowerCase() === r.name.trim().toLowerCase());
            return [
              <tr key={`r${ri}`} className="bg-muted/30">
                <td colSpan={5} className="px-3 py-1.5 text-xs font-semibold">
                  {r.name}
                  <TermsBadge billing={r.billing} months={r.months} />
                </td>
              </tr>,
              ...r.items.map((it, ii) => {
                const line = it.description ? `${it.make} — ${it.description}` : it.make;
                const isNew = added.has(lineKey(r.name, line));
                return (
                  <tr key={`i${ri}-${ii}`} className={cn(isNew && ADDED)}>
                    <td className="px-3 py-1.5">
                      {line}
                      {isNew && <NewTag />}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Cell field="quantity" change={ch(r.name, line, "quantity")} value={`${it.quantity} ${it.unit}`} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Cell field="rate" change={ch(r.name, line, "rate")} value={formatINR(it.unitPrice)} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Cell field="gstPercent" change={ch(r.name, line, "gstPercent")} value={`${it.gstPercent}%`} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(it.total)}</td>
                  </tr>
                );
              }),
              ...r.services.map((sv, si) => {
                const isNew = added.has(lineKey(r.name, sv.description));
                return (
                  <tr key={`s${ri}-${si}`} className={cn(isNew && ADDED)}>
                    <td className="px-3 py-1.5">
                      {sv.description}
                      {isNew && <NewTag />}
                    </td>
                    <td className="px-3 py-1.5 text-right text-muted-foreground">—</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Cell field="rate" change={ch(r.name, sv.description, "rate")} value={formatINR(sv.price)} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Cell field="gstPercent" change={ch(r.name, sv.description, "gstPercent")} value={`${sv.gstPercent}%`} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(sv.total)}</td>
                  </tr>
                );
              }),
              ...gone.map((x, gi) => (
                <tr key={`g${ri}-${gi}`} className={REMOVED}>
                  <td colSpan={5} className="px-3 py-1.5">
                    <span className="line-through">{x.line}</span>
                    <span className="ml-2 rounded bg-rose-500/15 px-1.5 py-px text-[10px] font-semibold uppercase">removed</span>
                  </td>
                </tr>
              )),
            ];
          })}
          {/* a whole requirement removed */}
          {removed
            .filter((x) => !v.items.some((r) => r.name.trim().toLowerCase() === x.requirement.trim().toLowerCase()))
            .map((x, i) => (
              <tr key={`gr${i}`} className={REMOVED}>
                <td colSpan={5} className="px-3 py-1.5">
                  <span className="line-through">
                    {x.requirement} · {x.line}
                  </span>
                  <span className="ml-2 rounded bg-rose-500/15 px-1.5 py-px text-[10px] font-semibold uppercase">removed</span>
                </td>
              </tr>
            ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-border font-medium">
            <td colSpan={4} className="px-3 py-2 text-right">
              Total (incl. GST)
            </td>
            <td className="px-3 py-2 text-right tabular-nums">{formatINR(v.totalAmount)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

const NewTag = () => (
  <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-px text-[10px] font-semibold uppercase text-emerald-800 dark:text-emerald-200">
    new
  </span>
);

/**
 * Quote revisions, newest first: who saved each version, when, what status it had, what changed
 * (highlighted: green new, red removed, amber changed) and the total before → after. Each
 * version's lines open with the same highlights. The latest revision starts open.
 */
export function QuoteHistory({
  versions,
  current,
  heading,
  bare,
}: {
  versions: QuoteVersion[];
  current: number;
  /** replaces the default "Version history" title (e.g. the quote number on the lead page) */
  heading?: React.ReactNode;
  /** no card around it — when it sits inside another section */
  bare?: boolean;
}) {
  const latestRevised = versions.find((v) => v.changes.length > 0)?.version ?? null;
  const [open, setOpen] = useState<number | null>(latestRevised);
  if (!versions.length) return null;

  const body = (
    <ol className="divide-y divide-border">
      {versions.map((v, i) => {
        const prev = versions[i + 1];
        const total = v.changes.find((c) => c.type === "total" && c.field === "totalAmount") as
          | Extract<QuoteChange, { type: "total" }>
          | undefined;
        const lines = v.changes.filter((c) => c.type !== "total");
        const isOpen = open === v.version;
        return (
          <li key={v.id} className="px-6 py-4">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
              <span
                className={cn(
                  "rounded-md px-2 py-0.5 font-mono text-sm font-semibold",
                  v.version === current ? "bg-[#3B82F6] text-white" : "bg-muted text-foreground"
                )}
              >
                v{v.version}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <span className="font-medium">{v.changedByName}</span>{" "}
                  <span className="text-muted-foreground">
                    {!prev ? "created the quote" : "revised it"} · {format(new Date(v.createdAt), "d MMM yyyy, h:mm a")}
                  </span>
                  {v.version === current && (
                    <span className="ml-2 rounded-full bg-[#3B82F6]/10 px-2 py-px text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                      current
                    </span>
                  )}
                </p>
                {v.statusBefore && WAS[v.statusBefore] && (
                  <p className="text-xs text-muted-foreground">
                    The quote was {WAS[v.statusBefore]} — this version went through approval again.
                  </p>
                )}
              </div>
              <div className="text-right">
                <div className="font-mono font-semibold tabular-nums">{formatINR(v.totalAmount)}</div>
                {total && (
                  <div
                    className={cn(
                      "mt-0.5 inline-block rounded px-1.5 text-xs font-medium tabular-nums",
                      total.to > total.from ? REMOVED : ADDED
                    )}
                  >
                    {total.to > total.from ? "+" : "−"}
                    {formatINR(Math.abs(total.to - total.from))} vs v{prev?.version ?? v.version - 1}
                  </div>
                )}
              </div>
            </div>

            {lines.length > 0 && (
              <ul className="mt-3 space-y-1 pl-1 text-sm sm:pl-14">
                {lines.map((c, j) => (
                  <ChangeLine key={j} c={c} />
                ))}
              </ul>
            )}

            <div className="mt-2 sm:pl-14">
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                onClick={() => setOpen(isOpen ? null : v.version)}
                aria-expanded={isOpen}
              >
                {isOpen ? "Hide" : "View"} v{v.version} lines
                <ChevronDown className={cn("size-3.5 transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && <VersionLines v={v} />}
            </div>
          </li>
        );
      })}
    </ol>
  );

  if (bare) return body;
  return (
    <section className="rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-6 py-4">
        <History className="size-4 text-muted-foreground" />
        {heading ?? <h2 className="text-base font-semibold">Version history</h2>}
        <span className="text-sm text-muted-foreground">
          · {versions.length} version{versions.length === 1 ? "" : "s"}
        </span>
        <span className="ml-auto flex items-center gap-2 text-[11px]">
          <span className={cn("rounded px-1.5 py-px", ADDED)}>new</span>
          <span className={cn("rounded px-1.5 py-px", CHANGED)}>changed</span>
          <span className={cn("rounded px-1.5 py-px line-through", REMOVED)}>removed</span>
        </span>
      </header>
      {body}
    </section>
  );
}
