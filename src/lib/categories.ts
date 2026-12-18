import type { LeadCategory } from "@/types";

// Category labels. The product types under each category live in the database now — managed on
// the Products page (Admin / MSP TL) and read with useProductTypes() from stores/catalog-store.
export const CATEGORY_LABEL: Record<LeadCategory, string> = {
  HARDWARE: "Hardware",
  SOFTWARE: "Software",
};

export const CATEGORIES: LeadCategory[] = ["HARDWARE", "SOFTWARE"];
