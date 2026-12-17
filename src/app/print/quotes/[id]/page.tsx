"use client";

import { useParams } from "next/navigation";
import { QuoteDocument } from "@/components/print/QuoteDocument";

/** The quote as a customer document — what Sales shares (print / Save as PDF) */
export default function PrintQuotePage() {
  const { id } = useParams<{ id: string }>();
  return <QuoteDocument id={id} mode="quote" />;
}
