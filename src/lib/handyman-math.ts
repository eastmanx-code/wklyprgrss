/**
 * HANDYMAN maths, import-free so it can be checked without a database.
 *
 * An item is one thing to fix at one venue. Its priority sets its due date
 * when it is added; overdue is days past that date while it is still open.
 */

export type Priority = "urgent" | "high" | "normal" | "low";

export const PRIORITIES: Priority[] = ["urgent", "high", "normal", "low"];

export const PRIORITY_LABEL: Record<Priority, { en: string; es: string }> = {
  urgent: { en: "Urgent", es: "Urgente" },
  high: { en: "High", es: "Alta" },
  normal: { en: "Normal", es: "Normal" },
  low: { en: "Low", es: "Baja" },
};

/** Days from the day it was added to the day it is due. */
export const PRIORITY_DAYS: Record<Priority, number> = {
  urgent: 1,
  high: 3,
  normal: 7,
  low: 14,
};

export function isPriority(value: unknown): value is Priority {
  return (
    value === "urgent" ||
    value === "high" ||
    value === "normal" ||
    value === "low"
  );
}

function addDays(day: string, n: number): string {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/** The due date an item of this priority gets when it is added today. */
export function dueFor(priority: Priority, today: string): string {
  return addDays(today, PRIORITY_DAYS[priority]);
}

/** Whole days past due, 0 when not late or already done. */
export function daysLate(due: string, today: string, done: boolean): number {
  if (done) return 0;
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

/** Lateness in words a person reads at a glance: days, then weeks, months, years. */
export function lateLabel(days: number): string {
  if (days <= 0) return "";
  const unit = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"} late`;
  if (days < 14) return unit(days, "day");
  if (days < 60) return unit(Math.floor(days / 7), "week");
  if (days < 365) return unit(Math.floor(days / 30), "month");
  return unit(Math.round(days / 365), "year");
}

/**
 * The fixed location order, the same order as the weekly walkthrough report,
 * then anything else alphabetically. Fixed so Ruben learns where to look.
 */
export const VENUE_ORDER = [
  "QUIX", "UBLI", "BDPB", "POLT", "GUTT", "LOUS", "BORN", "CRFT", "FLSE",
  "MORN", "HOOD", "LAFA", "STOC", "UBNP", "STAR", "LEIL", "WLVS", "PTLV",
  "FSON", "ISFO", "BABY",
];

export function venueRank(code: string): number {
  const i = VENUE_ORDER.indexOf(code);
  return i === -1 ? VENUE_ORDER.length : i;
}

export function byVenueOrder(a: string, b: string): number {
  return venueRank(a) - venueRank(b) || a.localeCompare(b);
}

/** No commas in a title, ever. A comma becomes a space. */
export function cleanTitle(raw: string): string {
  return raw.replace(/\s*,\s*/g, " ").replace(/\s+/g, " ").trim();
}

export type WorkRow = {
  id: string;
  priority: Priority;
  due: string;
  escalated: boolean;
  createdAt: string;
};

/**
 * Ruben's order: escalated first, then most days late, then priority, then
 * soonest due, then oldest. One list he can work from the top.
 */
export function workOrder<T extends WorkRow>(rows: T[], today: string): T[] {
  const rank = (p: Priority) => PRIORITIES.indexOf(p);
  return [...rows].sort(
    (a, b) =>
      Number(b.escalated) - Number(a.escalated) ||
      daysLate(b.due, today, false) - daysLate(a.due, today, false) ||
      rank(a.priority) - rank(b.priority) ||
      a.due.localeCompare(b.due) ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

export type VenueTally = {
  venueId: string;
  code: string;
  open: number;
  overdue: number;
  urgent: number;
};

/** One row per venue with anything open, worst first. */
export function tallyByVenue(
  rows: { venueId: string; code: string; priority: Priority; due: string }[],
  today: string,
): VenueTally[] {
  const byVenue = new Map<string, VenueTally>();
  for (const r of rows) {
    const t = byVenue.get(r.venueId) ?? {
      venueId: r.venueId,
      code: r.code,
      open: 0,
      overdue: 0,
      urgent: 0,
    };
    t.open += 1;
    if (daysLate(r.due, today, false) > 0) t.overdue += 1;
    if (r.priority === "urgent") t.urgent += 1;
    byVenue.set(r.venueId, t);
  }
  return [...byVenue.values()].sort(
    (a, b) =>
      b.overdue - a.overdue ||
      b.urgent - a.urgent ||
      b.open - a.open ||
      a.code.localeCompare(b.code),
  );
}
