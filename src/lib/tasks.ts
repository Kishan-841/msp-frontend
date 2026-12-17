import type { UserRole } from "@/types";

// What each to-do count means, where to go to act on it, and which sidebar item it badges.
// Counts come from GET /tasks/counts (backend services/tasks.service.ts).

export type TaskKey =
  | "toCategorize"
  | "toAssign"
  | "toCall"
  | "callbacksDue"
  | "momPending"
  | "finalRequirement"
  | "quoteRequests"
  | "quoteDrafts"
  | "quotesToApprove"
  | "quotesToSend"
  | "awaitingAcceptance"
  | "readyForPo"
  | "posToFix"
  | "posToConfirm"
  | "posToSend"
  | "posToBill"
  | "billsToPay"
  | "vendorPaymentsDue"
  | "billsToApprove"
  | "dealsToInvoice"
  | "invoicesUnpaid"
  | "followUpsDue";

export interface TaskInfo {
  title: (n: number) => string;
  hint: string; // what to do there
  href: string; // exact page + tab
  section: string; // sidebar item it counts towards
  waiting?: boolean; // ball is in someone else's court — shown, but not badged
  /** roles whose sidebar / tab badges count it (it's their job). Others with the count (Admin
   *  sees everything) get it on the dashboard as "waiting on others", without a badge. */
  badge?: UserRole[];
  /** page tabs it counts towards, e.g. "accounts:vendors" and "accounts:vendors:bills" */
  tabs?: string[];
}

/** Is this to-do the user's own job (badged), or someone else's they can see? */
export function isMine(key: TaskKey, role?: UserRole | null): boolean {
  const t = TASKS[key];
  if (!t || t.waiting) return false;
  return !t.badge || (!!role && t.badge.includes(role));
}

const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const TASKS: Record<TaskKey, TaskInfo> = {
  quotesToApprove: {
    title: (n) => `${s(n, "quote")} waiting for your approval`,
    hint: "Open the quote and Approve or Reject it.",
    href: "/quotes?tab=done&status=SUBMITTED",
    section: "/quotes",
    badge: ["ADMIN"],
    tabs: ["quotes:done"],
  },
  toCategorize: {
    title: (n) => `${s(n, "lead")} to categorize`,
    hint: "Pick Hardware / Software and the products.",
    href: "/leads?stage=categorize",
    section: "/leads",
    badge: ["MSP_TL"],
  },
  toAssign: {
    title: (n) => `${s(n, "lead")} to assign to Sales`,
    hint: "Choose the Sales person who will call them.",
    href: "/leads?stage=assign",
    section: "/leads",
    badge: ["MSP_TL"],
  },
  callbacksDue: {
    title: (n) => `${s(n, "callback")} due now`,
    hint: "Customers you promised to call back.",
    href: "/my-leads?tab=call_later",
    section: "/my-leads",
    badge: ["SALES", "MSP_TL"],
    tabs: ["my-leads:call_later"],
  },
  toCall: {
    title: (n) => `${s(n, "new lead")} to call`,
    hint: "Call, then log the outcome.",
    href: "/my-leads?tab=to_call",
    section: "/my-leads",
    badge: ["SALES", "MSP_TL"],
    tabs: ["my-leads:to_call"],
  },
  momPending: {
    title: (n) => `${s(n, "meeting")} without MOM`,
    hint: "Add the minutes of the meeting.",
    href: "/meetings?tab=overdue",
    section: "/meetings",
    badge: ["SALES", "MSP_TL"],
    tabs: ["meetings:overdue"],
  },
  finalRequirement: {
    title: (n) => `${s(n, "lead")} need the final requirement`,
    hint: "Pick the products and send the lead to MSP TL for a quote.",
    href: "/meetings?tab=requirement",
    section: "/meetings",
    badge: ["SALES", "MSP_TL"],
    tabs: ["meetings:requirement"],
  },
  quoteRequests: {
    title: (n) => `${s(n, "quote")} to build`,
    hint: "Sales sent these leads for a quote.",
    href: "/quotes?tab=pending",
    section: "/quotes",
    badge: ["MSP_TL"],
    tabs: ["quotes:pending"],
  },
  quoteDrafts: {
    title: (n) => `${s(n, "draft quote")} not submitted`,
    hint: "Finish and submit them for Admin approval.",
    href: "/quotes?tab=done&status=DRAFT",
    section: "/quotes",
    badge: ["MSP_TL"],
    tabs: ["quotes:done"],
  },
  quotesToSend: {
    title: (n) => `${s(n, "approved quote")} to send to the customer`,
    hint: "Email it or mark it as sent.",
    href: "/quotes?tab=done&status=APPROVED",
    section: "/quotes",
    badge: ["SALES", "MSP_TL"],
    tabs: ["quotes:done"],
  },
  awaitingAcceptance: {
    title: (n) => `${s(n, "quote")} waiting for the customer`,
    hint: "Mark Customer Accepted when they confirm.",
    href: "/quotes?tab=done&status=SENT",
    section: "/quotes",
    waiting: true,
  },
  readyForPo: {
    title: (n) => `${s(n, "accepted quote")} need a PO`,
    hint: "Create the vendor PO and enter the buying prices.",
    href: "/purchase-orders?tab=ready",
    section: "/purchase-orders",
    badge: ["MSP_TL"],
    tabs: ["po:ready"],
  },
  posToFix: {
    title: (n) => `${s(n, "PO")} in draft or rejected`,
    hint: "Fix and send to Accounts.",
    href: "/purchase-orders?tab=all",
    section: "/purchase-orders",
    badge: ["MSP_TL"],
    tabs: ["po:all"],
  },
  posToConfirm: {
    title: (n) => `${s(n, "PO")} waiting for your confirmation`,
    hint: "Check the PO and Confirm or Reject.",
    href: "/purchase-orders?tab=all&status=PENDING_ACCOUNTS",
    section: "/purchase-orders",
    badge: ["ACCOUNTS"],
    tabs: ["po:all"],
  },
  posToSend: {
    title: (n) => `${s(n, "confirmed PO")} to send to the vendor`,
    hint: "Email the PO or mark it as sent.",
    href: "/purchase-orders?tab=all&status=CONFIRMED",
    section: "/purchase-orders",
    badge: ["SALES", "MSP_TL"],
    tabs: ["po:all"],
  },
  posToBill: {
    title: (n) => `${s(n, "PO")} awaiting the vendor invoice`,
    hint: "When the vendor's invoice arrives, record it (we give it a PINV number).",
    href: "/accounts?side=vendors&view=ready",
    section: "/accounts",
    badge: ["ACCOUNTS"],
    tabs: ["accounts:vendors", "accounts:vendors:ready"],
  },
  billsToApprove: {
    title: (n) => `${s(n, "vendor invoice")} above the PO rate to approve`,
    hint: "The vendor billed more than the PO's buying rate — approve or reject it.",
    href: "/accounts?side=vendors&view=bills&status=AWAITING_APPROVAL",
    section: "/accounts",
    badge: ["ADMIN"],
    tabs: ["accounts:vendors", "accounts:vendors:bills"],
  },
  vendorPaymentsDue: {
    title: (n) => `${s(n, "vendor payment")} due within 10 days or overdue`,
    hint: "Credit period is ending — pay these vendor invoices before the due date.",
    href: "/accounts?side=vendors&view=bills&status=DUE_SOON",
    section: "/accounts",
    badge: ["ACCOUNTS"],
    tabs: ["accounts:vendors", "accounts:vendors:bills"],
  },
  billsToPay: {
    title: (n) => `${s(n, "vendor invoice")} to pay`,
    hint: "Pay it from Accounts → Vendors → Vendor invoices.",
    href: "/accounts?side=vendors&view=bills",
    section: "/accounts",
    waiting: true, // shown on the dashboard; the badge counts only what is due soon or overdue
  },
  dealsToInvoice: {
    title: (n) => `${s(n, "deal")} ready to invoice`,
    hint: "Raise the customer invoice.",
    href: "/accounts?side=customers&view=ready",
    section: "/accounts",
    badge: ["ACCOUNTS"],
    tabs: ["accounts:customers", "accounts:customers:ready"],
  },
  followUpsDue: {
    title: (n) => `${s(n, "customer follow-up")} due`,
    hint: "Quotes with no response for 3+ days, and overdue invoices.",
    href: "/follow-ups",
    section: "/follow-ups",
    badge: ["SALES", "MSP_TL", "ACCOUNTS"],
  },
  invoicesUnpaid: {
    title: (n) => `${s(n, "customer invoice")} unpaid`,
    hint: "Record receipts as customers pay.",
    href: "/accounts?side=customers&view=invoices",
    section: "/accounts",
    waiting: true,
  },
};
