/** IST calendar date (yyyy-mm-dd) */
export const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Whole days from today (IST) to a due date: 0 = today, negative = overdue */
export function daysUntil(dueDate: string, today = todayIST()): number {
  const d = dueDate.slice(0, 10);
  return Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export type DueTone = "overdue" | "urgent" | "soon" | "later";

/** "Due in 4 days", "Due today", "3 days overdue" — and how worried to look */
export function dueLabel(daysLeft: number): { text: string; tone: DueTone } {
  if (daysLeft < 0) {
    const n = -daysLeft;
    return { text: `${n} day${n === 1 ? "" : "s"} overdue`, tone: "overdue" };
  }
  if (daysLeft === 0) return { text: "Due today", tone: "urgent" };
  if (daysLeft === 1) return { text: "Due tomorrow", tone: "urgent" };
  if (daysLeft <= 3) return { text: `Due in ${daysLeft} days`, tone: "urgent" };
  if (daysLeft <= 10) return { text: `Due in ${daysLeft} days`, tone: "soon" };
  return { text: `Due in ${daysLeft} days`, tone: "later" };
}

export const DUE_TONE_CLASS: Record<DueTone, string> = {
  overdue: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  urgent: "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  soon: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  later: "bg-muted text-muted-foreground",
};

/** yyyy-mm-dd + n days */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
