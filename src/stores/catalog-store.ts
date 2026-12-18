import { create } from 'zustand';
import api from '@/lib/axios';
import type { Catalog, LeadCategory } from '@/types';

// The product catalogue (types → brands → models), loaded once per session and shared by the
// lead form, categorise, requirement picker and quote builder. The Products page reloads it
// after every change.
interface CatalogState {
  catalog: Catalog | null;
  loading: boolean;
  load: (force?: boolean) => Promise<void>;
}

let inflight: Promise<void> | null = null;

export const useCatalogStore = create<CatalogState>((set, get) => ({
  catalog: null,
  loading: false,
  load: (force = false) => {
    if (!force && get().catalog) return Promise.resolve();
    if (inflight) return inflight;
    set({ loading: true });
    inflight = api
      .get('/catalog')
      .then(({ data }) => set({ catalog: data.data }))
      .catch(() => undefined)
      .finally(() => {
        inflight = null;
        set({ loading: false });
      });
    return inflight;
  },
}));

/** Active product-type names per category (loads the catalogue the first time) */
export function useProductTypes(): Record<LeadCategory, string[]> {
  const catalog = useCatalogStore((s) => s.catalog);
  const load = useCatalogStore((s) => s.load);
  if (!catalog) void load();
  const types = catalog?.types.filter((t) => t.isActive) ?? [];
  return {
    HARDWARE: types.filter((t) => t.category === 'HARDWARE').map((t) => t.name),
    SOFTWARE: types.filter((t) => t.category === 'SOFTWARE').map((t) => t.name),
  };
}
