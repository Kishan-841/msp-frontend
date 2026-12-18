"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CATEGORY_LABEL } from "@/lib/categories";
import { useAuthStore } from "@/stores/auth-store";
import type { Material, RequirementItem, RequirementMaterial } from "@/types";

/**
 * One picked product type (e.g. Access Point): pick models from the catalogue — shown with
 * their brand, grouped by brand — each with a quantity. The catalogue is managed on the
 * Products page (Admin / MSP TL); anything else goes in the request's notes.
 */
export function ProductItems({
  product,
  catalogue,
  onMaterialsChange,
}: {
  product: RequirementItem;
  catalogue: Material[]; // models under this product type
  onMaterialsChange: (materials: RequirementMaterial[]) => void;
}) {
  const role = useAuthStore((st) => st.user?.role);
  const canManage = role === "ADMIN" || role === "MSP_TL";
  const picked = product.materials ?? [];
  const available = catalogue.filter((m) => !picked.some((p) => p.materialId === m.id));
  // grouped by brand for the dropdown: TP-Link → EAP225, EAP245 …
  const byBrand = new Map<string, Material[]>();
  for (const m of available) {
    const b = m.brand || "No brand";
    byBrand.set(b, [...(byBrand.get(b) ?? []), m]);
  }

  const add = (m: Material) =>
    onMaterialsChange([...picked, { materialId: m.id, name: m.name, brand: m.brand, quantity: 1 }]);

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm font-medium">
          {product.name}
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">{CATEGORY_LABEL[product.category]}</span>
        </p>
        <Select
          value={null}
          disabled={available.length === 0}
          onValueChange={(v) => {
            const m = catalogue.find((x) => x.id === v);
            if (m) add(m);
          }}
        >
          <SelectTrigger className="h-8 w-64">
            <SelectValue placeholder="Select model">
              {available.length
                ? `Select ${product.name} model (${available.length})`
                : catalogue.length
                  ? "All models added"
                  : "No models yet"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {[...byBrand.entries()].map(([brand, models]) => (
              <SelectGroup key={brand}>
                <SelectLabel>{brand}</SelectLabel>
                {models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                    <span className="ml-1.5 text-xs text-muted-foreground">· {brand}</span>
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>

      {catalogue.length === 0 && (
        <p className="rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          No {product.name} models in the catalogue yet.{" "}
          {canManage ? (
            <Link href="/products" className="font-medium text-[#2563EB] hover:underline dark:text-[#60A5FA]">
              Add them on the Products page
            </Link>
          ) : (
            "Ask MSP TL to add them on the Products page — or describe it in the notes below."
          )}
        </p>
      )}

      {/* Picked items */}
      {picked.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {picked.map((m) => (
            <li key={m.materialId} className="flex items-center gap-2 px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-sm">
                {m.name}
                {m.brand && <span className="ml-1.5 text-xs text-muted-foreground">{m.brand}</span>}
              </span>
              <span className="text-xs text-muted-foreground">Qty</span>
              <Input
                type="number"
                min={1}
                aria-label={`Quantity of ${m.name}`}
                className="h-7 w-16 tabular-nums"
                value={m.quantity}
                onChange={(e) =>
                  onMaterialsChange(
                    picked.map((p) => (p.materialId === m.materialId ? { ...p, quantity: Number(e.target.value) } : p))
                  )
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${m.name}`}
                onClick={() => onMaterialsChange(picked.filter((p) => p.materialId !== m.materialId))}
              >
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
