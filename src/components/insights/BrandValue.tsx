"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { Loader2, Tag } from "lucide-react";
import api from "@/lib/axios";
import { notify } from "@/lib/notify";
import { formatINR } from "@/lib/utils";
import { useDataChanged } from "@/hooks/useDataChanged";

interface BrandRow {
  brandId: string | null;
  brand: string;
  openValue: number;
  wonValue: number;
  totalValue: number;
  leads: number;
  openLeads: number;
  wonLeads: number;
}

// same slots as Profit & insights: won = selling blue, open = a lighter tint of it
const COLORS = {
  light: { won: "#2a78d6", open: "#9cc2ef", track: "#f0efed" },
  dark: { won: "#3987e5", open: "#24527f", track: "#262523" },
};

/**
 * Brand-wise value (Admin / MSP TL): for each brand, the value excl. GST of its lines in each
 * deal's latest quote — won (customer accepted) and open (quote in progress) — and how many
 * leads that is. Brands come from the Products page; a line's brand = the catalogue model it
 * came from, else its "Make".
 */
export function BrandValue() {
  const { resolvedTheme } = useTheme();
  const c = COLORS[resolvedTheme === "dark" ? "dark" : "light"];
  const [data, setData] = useState<{ brands: BrandRow[]; totals: { openValue: number; wonValue: number } } | null>(null);

  // bumped on data:changed → the effect refetches (no setState inside the effect body itself)
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useDataChanged(refresh);
  useEffect(() => {
    let alive = true;
    api
      .get("/dashboard/brands")
      .then(({ data }) => {
        if (alive) setData(data.data);
      })
      .catch((err) => {
        if (alive) notify.apiError(err, "Couldn't load brand-wise value");
      });
    return () => {
      alive = false;
    };
  }, [version]);

  if (!data) {
    return (
      <div className="flex h-48 items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const max = Math.max(1, ...data.brands.map((b) => b.totalValue));
  const branded = data.brands.filter((b) => b.brandId);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Won (customer accepted)" value={formatINR(data.totals.wonValue)} swatch={c.won} />
        <Stat label="Open (quote in progress)" value={formatINR(data.totals.openValue)} swatch={c.open} />
        <Stat label="Brands with deals" value={String(branded.length)} />
      </div>

      <section className="rounded-2xl border border-border bg-card">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
          <div>
            <h2 className="text-sm font-semibold">Brand-wise value</h2>
            <p className="text-xs text-muted-foreground">
              Each deal&apos;s latest quote, excl. GST · dropped leads and rejected quotes left out
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <Legend color={c.won} label="Won" />
            <Legend color={c.open} label="Open" />
          </div>
        </header>

        {data.brands.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-muted-foreground">
            No quotes yet. Add brands and models on the{" "}
            <Link href="/products" className="font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]">
              Products page
            </Link>{" "}
            — values appear once quotes are built from them.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-5 py-2 font-medium">Brand</th>
                  <th className="w-[40%] px-3 py-2 font-medium">Value</th>
                  <th className="px-3 py-2 text-right font-medium">Won</th>
                  <th className="px-3 py-2 text-right font-medium">Open</th>
                  <th className="px-5 py-2 text-right font-medium">Leads</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.brands.map((b) => (
                  <tr key={b.brandId ?? "none"} className={b.brandId ? "" : "text-muted-foreground"}>
                    <td className="px-5 py-2.5 font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <Tag className="size-3.5 text-muted-foreground" />
                        {b.brand}
                      </span>
                      {!b.brandId && (
                        <p className="text-[11px] font-normal">services and lines without a catalogue brand</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div
                        className="flex h-2.5 overflow-hidden rounded-full"
                        style={{ background: c.track }}
                        role="img"
                        aria-label={`${b.brand}: won ${formatINR(b.wonValue)}, open ${formatINR(b.openValue)}`}
                      >
                        <div style={{ width: `${(b.wonValue / max) * 100}%`, background: c.won }} />
                        <div style={{ width: `${(b.openValue / max) * 100}%`, background: c.open, marginLeft: b.wonValue && b.openValue ? 2 : 0 }} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(b.wonValue)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(b.openValue)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">
                      {b.leads}
                      <span className="ml-1 text-xs text-muted-foreground">
                        ({b.wonLeads} won · {b.openLeads} open)
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, swatch }: { label: string; value: string; swatch?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {swatch && <span className="size-2.5 rounded-sm" style={{ background: swatch }} />}
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}
