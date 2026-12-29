"use client";

import { useState } from "react";
import { CalendarClock, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import api from "@/lib/axios";
import { notify } from "@/lib/notify";
import { apiErrorMessage } from "@/lib/utils";
import { PaymentTerms } from "@/components/quotes/PaymentTerms";
import type { Billing, QuoteRequirement } from "@/types";

/**
 * Admin: change a Software requirement's payment terms after the customer accepted
 * (monthly ↔ one-time, or the number of months). The quote total and the vendor POs follow;
 * the API refuses changes that clash with what's already invoiced or billed.
 */
export function ChangeTermsDialog({
  quoteId,
  requirement,
  requirementIndex,
  onClose,
  onSuccess,
}: {
  quoteId: string;
  requirement: QuoteRequirement;
  requirementIndex: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [billing, setBilling] = useState<Billing>(requirement.billing ?? "ONE_TIME");
  const [months, setMonths] = useState<number | undefined>(requirement.months);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const same =
    billing === (requirement.billing ?? "ONE_TIME") && (billing !== "MONTHLY" || months === requirement.months);
  const valid = billing === "ONE_TIME" || (!!months && months >= 1 && months <= 120);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.patch(`/quotes/${quoteId}/payment-terms`, {
        requirementIndex,
        billing,
        months: billing === "MONTHLY" ? months : undefined,
      });
      notify.success(
        "Payment terms updated",
        `${requirement.name} is now ${billing === "MONTHLY" ? `monthly for ${months} months` : "one-time"}. Vendor POs were updated to match.`
      );
      onSuccess();
    } catch (err) {
      setError(apiErrorMessage(err, "Couldn't change the payment terms"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="size-4" /> Payment terms: {requirement.name}
          </DialogTitle>
          <DialogDescription>
            The customer has accepted this quote. Changing the terms recalculates the quote total and the vendor POs
            for this requirement. Months already invoiced or billed can&apos;t be removed.
          </DialogDescription>
        </DialogHeader>
        <PaymentTerms
          id="change-terms"
          billing={billing}
          months={months}
          disabled={saving}
          onChange={(b, m) => {
            setBilling(b);
            setMonths(m);
          }}
        />
        {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-center text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving || same || !valid}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Save payment terms
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
