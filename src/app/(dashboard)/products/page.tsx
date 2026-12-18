"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, Layers, Loader2, MoreHorizontal, Pencil, Plus, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import api from "@/lib/axios";
import { notify } from "@/lib/notify";
import { apiErrorMessage, cn } from "@/lib/utils";
import { CATEGORIES, CATEGORY_LABEL } from "@/lib/categories";
import { useCatalogStore } from "@/stores/catalog-store";
import { useDataChanged } from "@/hooks/useDataChanged";
import type { Catalog, CatalogModel, CatalogType, LeadCategory } from "@/types";

// On this page the words follow how the team talks:
//   Category = product type (Access Point, Firewall …, each Hardware or Software)
//   Brand    = TP-Link, Fortinet …
//   Item     = the actual product (EAP225) — what Sales picks in a requirement
type Kind = "types" | "brands" | "models";
type Row = { item: CatalogModel; category: CatalogType };
type Open =
  | { dialog: "category" }
  | { dialog: "brand" }
  | { dialog: "item"; categoryId?: string; brandId?: string }
  | { dialog: "editItem"; row: Row }
  | { dialog: "rename"; kind: "types" | "brands"; id: string; name: string };

const ALL = "all";

/** Products (Admin / MSP TL): the items Sales can pick in a customer's requirement. */
export default function ProductsPage() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL);
  const [brandFilter, setBrandFilter] = useState<string>(ALL);
  const [showHidden, setShowHidden] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const reloadShared = useCatalogStore((s) => s.load);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/catalog", { params: { includeInactive: true } });
      setCatalog(data.data);
    } catch (err) {
      notify.apiError(err, "Couldn't load the products");
    }
  }, []);
  // first load; afterwards changes and data:changed call load() directly
  useEffect(() => {
    let alive = true;
    api
      .get("/catalog", { params: { includeInactive: true } })
      .then(({ data }) => {
        if (alive) setCatalog(data.data);
      })
      .catch((err) => {
        if (alive) notify.apiError(err, "Couldn't load the products");
      });
    return () => {
      alive = false;
    };
  }, []);
  useDataChanged(load);

  const refresh = () => Promise.all([load(), reloadShared(true)]);

  /** Runs a change with a toast, then reloads this page and the shared catalogue */
  const save = async (fn: () => Promise<unknown>, done: string, fail: string) => {
    try {
      await fn();
      notify.success(done);
      await refresh();
      return true;
    } catch (err) {
      notify.apiError(err, fail);
      return false;
    }
  };

  const toggle = (kind: Kind, id: string, name: string, isActive: boolean) =>
    void save(
      () => api.put(`/catalog/${kind}/${id}`, { isActive: !isActive }),
      isActive ? `${name} hidden from Sales` : `${name} shown to Sales again`,
      "Couldn't update"
    );

  const rows: Row[] = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    return catalog.types
      .flatMap((category) => category.models.map((item) => ({ item, category })))
      .filter(({ item, category }) => showHidden || (item.isActive && category.isActive && (item.brand?.isActive ?? true)))
      .filter(({ category }) => categoryFilter === ALL || category.id === categoryFilter)
      .filter(({ item }) => brandFilter === ALL || item.brand?.id === brandFilter)
      .filter(
        ({ item, category }) =>
          !q ||
          item.name.toLowerCase().includes(q) ||
          (item.brand?.name ?? "").toLowerCase().includes(q) ||
          category.name.toLowerCase().includes(q)
      )
      .sort(
        (a, b) =>
          a.category.category.localeCompare(b.category.category) ||
          a.category.name.localeCompare(b.category.name) ||
          (a.item.brand?.name ?? "").localeCompare(b.item.brand?.name ?? "") ||
          a.item.name.localeCompare(b.item.name)
      );
  }, [catalog, search, categoryFilter, brandFilter, showHidden]);

  const columns: DataTableColumn<Row>[] = [
    {
      key: "category",
      header: "Category",
      cell: ({ category }) => (
        <span className="inline-flex items-center gap-2">
          <span className="font-medium">{category.name}</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{CATEGORY_LABEL[category.category]}</span>
        </span>
      ),
    },
    {
      key: "brand",
      header: "Brand",
      cell: ({ item }) => item.brand?.name ?? <span className="text-muted-foreground">No brand</span>,
    },
    {
      key: "item",
      header: "Item",
      cell: ({ item, category }) => {
        const hidden = !item.isActive || !category.isActive || item.brand?.isActive === false;
        return (
          <span className={cn("inline-flex items-center gap-1.5 font-medium", hidden && "text-muted-foreground")}>
            {item.name}
            {hidden && (
              <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-xs font-normal">
                <EyeOff className="size-3" /> Hidden
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "Actions",
      headClassName: "w-36 text-right",
      className: "text-right",
      cell: (row) => (
        <div className="inline-flex gap-1.5">
          <Button
            variant="outline"
            size="icon-sm"
            title="Edit item"
            aria-label={`Edit ${row.item.name}`}
            onClick={() => setOpen({ dialog: "editItem", row })}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            title={row.item.isActive ? "Hide from Sales" : "Show to Sales"}
            aria-label={row.item.isActive ? `Hide ${row.item.name} from Sales` : `Show ${row.item.name} to Sales`}
            onClick={() => toggle("models", row.item.id, row.item.name, row.item.isActive)}
          >
            {row.item.isActive ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </Button>
          <Menu>
            <MenuTrigger>
              <Button variant="outline" size="icon-sm" title="More" aria-label={`More for ${row.item.name}`}>
                <MoreHorizontal className="size-4" />
              </Button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem onClick={() => setOpen({ dialog: "rename", kind: "types", id: row.category.id, name: row.category.name })}>
                <Layers /> Rename category {row.category.name}
              </MenuItem>
              {row.item.brand && (
                <MenuItem
                  onClick={() => setOpen({ dialog: "rename", kind: "brands", id: row.item.brand!.id, name: row.item.brand!.name })}
                >
                  <Tag /> Rename brand {row.item.brand.name}
                </MenuItem>
              )}
            </MenuContent>
          </Menu>
        </div>
      ),
    },
  ];

  const categories = catalog?.types ?? [];
  const brands = catalog?.brands ?? [];
  const filtered = search.trim() || categoryFilter !== ALL || brandFilter !== ALL;
  const emptyCategories = categories.filter((c) => c.isActive && !c.models.some((m) => m.isActive));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            The items Sales can pick in a customer&apos;s requirement, e.g. Access Point, TP-Link, EAP225.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setOpen({ dialog: "category" })} disabled={!catalog}>
            <Layers className="size-4" /> Create category
          </Button>
          <Button variant="outline" onClick={() => setOpen({ dialog: "brand" })} disabled={!catalog}>
            <Tag className="size-4" /> Create brand
          </Button>
          <Button
            onClick={() => setOpen({ dialog: "item", categoryId: categoryFilter !== ALL ? categoryFilter : undefined, brandId: brandFilter !== ALL ? brandFilter : undefined })}
            disabled={!catalog}
          >
            <Plus className="size-4" /> Create item
          </Button>
        </div>
      </div>

      <DataTable
        title="Items"
        count={rows.length}
        columns={columns}
        data={rows.slice((page - 1) * pageSize, page * pageSize)}
        getRowKey={(r) => r.item.id}
        loading={!catalog}
        emptyMessage={
          filtered ? "No items match these filters." : "No items yet. Create a brand, then an item under a category."
        }
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search item, brand or category..."
        total={rows.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={categoryFilter}
              onValueChange={(v) => {
                setCategoryFilter(v ?? ALL);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-44" aria-label="Category">
                <SelectValue>
                  {categoryFilter === ALL ? "All categories" : categories.find((c) => c.id === categoryFilter)?.name}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All categories</SelectItem>
                {CATEGORIES.map((group) => (
                  <SelectGroup key={group}>
                    <SelectLabel>{CATEGORY_LABEL[group]}</SelectLabel>
                    {categories
                      .filter((c) => c.category === group && (showHidden || c.isActive))
                      .map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={brandFilter}
              onValueChange={(v) => {
                setBrandFilter(v ?? ALL);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-40" aria-label="Brand">
                <SelectValue>{brandFilter === ALL ? "All brands" : brands.find((b) => b.id === brandFilter)?.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All brands</SelectItem>
                {brands
                  .filter((b) => showHidden || b.isActive)
                  .map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Switch checked={showHidden} onCheckedChange={setShowHidden} />
              Show hidden
            </label>
          </div>
        }
      />

      {catalog && emptyCategories.length > 0 && !filtered && (
        <p className="text-sm text-muted-foreground">
          No items yet in:{" "}
          {emptyCategories.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ", "}
              <button
                type="button"
                className="text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                onClick={() => setOpen({ dialog: "item", categoryId: c.id })}
              >
                {c.name}
              </button>
            </span>
          ))}
          . Click one to add its first item.
        </p>
      )}

      {catalog && open?.dialog === "category" && (
        <CategoryDialog catalog={catalog} onClose={() => setOpen(null)} save={save} />
      )}
      {catalog && open?.dialog === "brand" && <BrandDialog catalog={catalog} onClose={() => setOpen(null)} save={save} />}
      {catalog && open?.dialog === "item" && (
        <ItemDialog
          catalog={catalog}
          categoryId={open.categoryId}
          brandId={open.brandId}
          onClose={() => setOpen(null)}
          refresh={refresh}
        />
      )}
      {catalog && open?.dialog === "editItem" && (
        <EditItemDialog catalog={catalog} row={open.row} onClose={() => setOpen(null)} save={save} />
      )}
      {open?.dialog === "rename" && (
        <RenameDialog kind={open.kind} id={open.id} name={open.name} onClose={() => setOpen(null)} save={save} />
      )}
    </div>
  );
}

type Save = (fn: () => Promise<unknown>, done: string, fail: string) => Promise<boolean>;

// ── Create category ───────────────────────────────────────────────────────────

function CategoryDialog({ catalog, onClose, save }: { catalog: Catalog; onClose: () => void; save: Save }) {
  const [group, setGroup] = useState<LeadCategory>("HARDWARE");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const exists = catalog.types.some((t) => t.name.toLowerCase() === name.trim().toLowerCase());

  const submit = async () => {
    if (!name.trim() || exists) return;
    setBusy(true);
    const ok = await save(
      () => api.post("/catalog/types", { category: group, name: name.trim() }),
      `Category ${name.trim()} created`,
      "Couldn't create the category"
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create category</DialogTitle>
          <DialogDescription>For example Access Point, Firewall or Cloud. Sales picks it first in a requirement.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Hardware or software?</Label>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {CATEGORIES.map((g) => (
                <button
                  key={g}
                  type="button"
                  role="radio"
                  aria-checked={group === g}
                  onClick={() => setGroup(g)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-sm transition-colors",
                    group === g ? "border-[#3B82F6] bg-[#3B82F6]/10 font-medium text-[#2563EB] dark:text-[#60A5FA]" : "border-border hover:bg-muted"
                  )}
                >
                  {CATEGORY_LABEL[g]}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cat-name">Category name</Label>
            <Input
              id="cat-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void submit())}
              placeholder={group === "HARDWARE" ? "e.g. Switches" : "e.g. Backup"}
            />
            {exists && <p className="text-xs text-destructive">That category already exists.</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !name.trim() || exists}>
            {busy && <Loader2 className="size-4 animate-spin" />} Create category
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Create brand ──────────────────────────────────────────────────────────────

function BrandDialog({ catalog, onClose, save }: { catalog: Catalog; onClose: () => void; save: Save }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const existing = catalog.brands.find((b) => b.name.toLowerCase() === name.trim().toLowerCase());

  const submit = async () => {
    if (!name.trim() || existing?.isActive) return;
    setBusy(true);
    const ok = await save(() => api.post("/catalog/brands", { name: name.trim() }), `Brand ${name.trim()} created`, "Couldn't create the brand");
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create brand</DialogTitle>
          <DialogDescription>For example TP-Link or Fortinet. One brand can have items in several categories.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="brand-name">Brand name</Label>
          <Input
            id="brand-name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void submit())}
            placeholder="e.g. TP-Link"
          />
          {existing?.isActive && <p className="text-xs text-destructive">{existing.name} already exists.</p>}
          {existing && !existing.isActive && <p className="text-xs text-muted-foreground">{existing.name} was hidden — creating it shows it again.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !name.trim() || !!existing?.isActive}>
            {busy && <Loader2 className="size-4 animate-spin" />} Create brand
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Create item ───────────────────────────────────────────────────────────────

function CategorySelect({ catalog, value, onChange }: { catalog: Catalog; value: string; onChange: (v: string) => void }) {
  const active = catalog.types.filter((t) => t.isActive);
  const current = catalog.types.find((t) => t.id === value);
  return (
    <Select value={value} onValueChange={(v) => onChange(v ?? "")}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder="Pick a category">{current ? `${current.name} (${CATEGORY_LABEL[current.category]})` : undefined}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {CATEGORIES.map((g) => (
          <SelectGroup key={g}>
            <SelectLabel>{CATEGORY_LABEL[g]}</SelectLabel>
            {active
              .filter((t) => t.category === g)
              .map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

function BrandSelect({ catalog, value, onChange }: { catalog: Catalog; value: string; onChange: (v: string) => void }) {
  const active = catalog.brands.filter((b) => b.isActive);
  return (
    <Select value={value} onValueChange={(v) => onChange(v ?? "")} disabled={active.length === 0}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder={active.length ? "Pick a brand" : "No brands yet"}>{active.find((b) => b.id === value)?.name}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {active.map((b) => (
          <SelectItem key={b.id} value={b.id}>
            {b.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ItemDialog({
  catalog,
  categoryId: presetCategory,
  brandId: presetBrand,
  onClose,
  refresh,
}: {
  catalog: Catalog;
  categoryId?: string;
  brandId?: string;
  onClose: () => void;
  refresh: () => Promise<unknown>;
}) {
  const [categoryId, setCategoryId] = useState(presetCategory ?? "");
  const [brandId, setBrandId] = useState(presetBrand ?? "");
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const category = catalog.types.find((t) => t.id === categoryId);
  const brand = catalog.brands.find((b) => b.id === brandId);
  const list = [...new Set(names.split("\n").map((n) => n.trim()).filter(Boolean))];
  const noBrands = !catalog.brands.some((b) => b.isActive);

  const submit = async () => {
    if (!category || !brand || list.length === 0) return;
    setBusy(true);
    setError(null);
    const added: string[] = [];
    const failed: string[] = [];
    for (const name of list) {
      try {
        await api.post("/catalog/models", { productTypeId: category.id, brandId: brand.id, name });
        added.push(name);
      } catch (err) {
        failed.push(`${name}: ${apiErrorMessage(err, "couldn't create it")}`);
      }
    }
    setBusy(false);
    if (added.length) {
      notify.success(added.length === 1 ? `Item ${added[0]} created` : `${added.length} items created`, `${category.name}, ${brand.name}`);
      await refresh();
    }
    if (failed.length) {
      setError(failed.join("\n"));
      setNames(list.filter((n) => !added.includes(n)).join("\n"));
      return;
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create item</DialogTitle>
          <DialogDescription>The actual product Sales picks, for example EAP225 under Access Point by TP-Link.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Category</Label>
            <CategorySelect catalog={catalog} value={categoryId} onChange={setCategoryId} />
          </div>
          <div className="space-y-1.5">
            <Label>Brand</Label>
            <BrandSelect catalog={catalog} value={brandId} onChange={setBrandId} />
            {noBrands && <p className="text-xs text-muted-foreground">Create a brand first with the Create brand button.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="item-names">Item name</Label>
            <Textarea
              id="item-names"
              rows={3}
              value={names}
              onChange={(e) => setNames(e.target.value)}
              placeholder={"e.g. EAP225\nEAP245"}
            />
            <p className="text-xs text-muted-foreground">Put one per line to create several at once.</p>
          </div>
          {error && <p className="whitespace-pre-line rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !category || !brand || list.length === 0}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {list.length > 1 ? `Create ${list.length} items` : "Create item"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Edit item (name + brand) ──────────────────────────────────────────────────

function EditItemDialog({ catalog, row, onClose, save }: { catalog: Catalog; row: Row; onClose: () => void; save: Save }) {
  const [name, setName] = useState(row.item.name);
  const [brandId, setBrandId] = useState(row.item.brand?.id ?? "");
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== row.item.name || brandId !== (row.item.brand?.id ?? "");

  const submit = async () => {
    if (!changed) return onClose();
    setBusy(true);
    const body: Record<string, string> = {};
    if (name.trim() !== row.item.name) body.name = name.trim();
    if (brandId && brandId !== row.item.brand?.id) body.brandId = brandId;
    const ok = await save(() => api.put(`/catalog/models/${row.item.id}`, body), `${name.trim()} saved`, "Couldn't save the item");
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit item</DialogTitle>
          <DialogDescription>
            In {row.category.name} ({CATEGORY_LABEL[row.category.category]}). Quotes already made keep the old name.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Brand</Label>
            <BrandSelect catalog={catalog} value={brandId} onChange={setBrandId} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-item-name">Item name</Label>
            <Input id="edit-item-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !name.trim() || !changed}>
            {busy && <Loader2 className="size-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Rename a category or brand ────────────────────────────────────────────────

function RenameDialog({
  kind,
  id,
  name: current,
  onClose,
  save,
}: {
  kind: "types" | "brands";
  id: string;
  name: string;
  onClose: () => void;
  save: Save;
}) {
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const what = kind === "types" ? "category" : "brand";
  const submit = async () => {
    const n = name.trim();
    if (!n || n === current) return onClose();
    setBusy(true);
    const ok = await save(() => api.put(`/catalog/${kind}/${id}`, { name: n }), `Renamed to ${n}`, "Couldn't rename");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Rename {what}</DialogTitle>
          <DialogDescription>
            {kind === "types" ? "Every item in it, and leads that picked it, show the new name." : "Every item of this brand shows the new name."}
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void submit())}
          aria-label={`New ${what} name`}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !name.trim()}>
            {busy && <Loader2 className="size-4 animate-spin" />} Rename
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
