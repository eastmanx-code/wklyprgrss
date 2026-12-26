/**
 * CH Tasks tracking: what is done, what is behind, and who is behind.
 *
 * Import-free on purpose, like the role rules and the night maths, so
 * scripts/check-followups.mjs can prove it with no database and no bundler.
 * The page hands in rows and today's Pacific date; everything the dials and
 * bars show comes out of here.
 */

export type FollowupRow = {
  id: string;
  venueId: string;
  assignee: string;
  /** YYYY-MM-DD */
  due: string;
  /** ISO timestamp, or null while open. */
  doneAt: string | null;
};

export type Tally = {
  /** Venue id or assignee key. */
  key: string;
  /** What to print: the venue code, or the assignee as first typed. */
  label: string;
  total: number;
  done: number;
  open: number;
  overdue: number;
  /** The oldest open item's lateness, 0 when nothing is late. */
  worstDaysLate: number;
  percent: number;
};

export type Summary = {
  total: number;
  done: number;
  open: number;
  overdue: number;
  dueToday: number;
  percent: number;
  /** Done items with a due date, and how many beat it. */
  doneOnTime: number;
  doneTimed: number;
  byVenue: Tally[];
  byAssignee: Tally[];
};

/** Whole days from one YYYY-MM-DD to another; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/** How late an open item is today. 0 when it is not due yet or is done. */
export function daysLate(row: FollowupRow, today: string): number {
  if (row.doneAt) return 0;
  return Math.max(0, daysBetween(row.due, today));
}

/**
 * Names typed by hand drift: "miguel", "Miguel ", "MIGUEL". One person, one
 * bar. The key folds case and spacing; the label keeps the first spelling seen.
 */
export function assigneeKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The Pacific date an ISO timestamp falls on, as YYYY-MM-DD. */
export function pacificDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function percentOf(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}

function tally(
  rows: FollowupRow[],
  today: string,
  keyOf: (r: FollowupRow) => string,
  labelOf: (r: FollowupRow) => string,
): Tally[] {
  const map = new Map<string, Tally>();
  for (const r of rows) {
    const key = keyOf(r);
    let t = map.get(key);
    if (!t) {
      t = {
        key,
        label: labelOf(r),
        total: 0,
        done: 0,
        open: 0,
        overdue: 0,
        worstDaysLate: 0,
        percent: 0,
      };
      map.set(key, t);
    }
    t.total += 1;
    if (r.doneAt) t.done += 1;
    else {
      t.open += 1;
      const late = daysLate(r, today);
      if (late > 0) {
        t.overdue += 1;
        t.worstDaysLate = Math.max(t.worstDaysLate, late);
      }
    }
  }
  const list = [...map.values()];
  for (const t of list) t.percent = percentOf(t.done, t.total);
  // Worst first: most overdue, then the longest wait, then most still open,
  // then the lowest share done. The one to call is at the top.
  return list.sort(
    (a, b) =>
      b.overdue - a.overdue ||
      b.worstDaysLate - a.worstDaysLate ||
      b.open - a.open ||
      a.percent - b.percent ||
      a.label.localeCompare(b.label),
  );
}

export function summarize(
  rows: FollowupRow[],
  today: string,
  venueLabel: (venueId: string) => string,
): Summary {
  let done = 0;
  let overdue = 0;
  let dueToday = 0;
  let doneOnTime = 0;
  let doneTimed = 0;
  for (const r of rows) {
    if (r.doneAt) {
      done += 1;
      doneTimed += 1;
      if (pacificDate(r.doneAt) <= r.due) doneOnTime += 1;
    } else if (daysLate(r, today) > 0) overdue += 1;
    else if (r.due === today) dueToday += 1;
  }
  return {
    total: rows.length,
    done,
    open: rows.length - done,
    overdue,
    dueToday,
    percent: percentOf(done, rows.length),
    doneOnTime,
    doneTimed,
    byVenue: tally(
      rows,
      today,
      (r) => r.venueId,
      (r) => venueLabel(r.venueId),
    ),
    byAssignee: tally(
      rows,
      today,
      (r) => assigneeKey(r.assignee),
      (r) => r.assignee.trim().replace(/\s+/g, " "),
    ),
  };
}

/** Open items in the order they should be worked: latest first, then soonest due. */
export function workOrder<T extends FollowupRow>(rows: T[], today: string): T[] {
  return rows
    .filter((r) => !r.doneAt)
    .sort(
      (a, b) =>
        daysLate(b, today) - daysLate(a, today) ||
        a.due.localeCompare(b.due) ||
        a.id.localeCompare(b.id),
    );
}

/** Today plus n days, as YYYY-MM-DD. */
export function addDays(date: string, n: number): string {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}
