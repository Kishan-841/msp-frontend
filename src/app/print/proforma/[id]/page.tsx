"use client";

import { useParams } from "next/navigation";
import { QuoteDocument } from "@/components/print/QuoteDocument";

/** Proforma invoice: the accepted quote (latest version) titled PROFORMA INVOICE — nothing is booked */
export default function PrintProformaPage() {
  const { id } = useParams<{ id: string }>();
  return <QuoteDocument id={id} mode="proforma" />;
}
