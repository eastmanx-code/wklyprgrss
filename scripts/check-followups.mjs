/**
 * Fixture checks for CH Tasks tracking.
 *
 *   npm run check-followups
 */
import {
  summarize,
  workOrder,
  daysLate,
  assigneeKey,
  addDays,
} from "../.followups-check/followups-math.js";

let pass = 0,
  fail = 0;
const eq = (label, got, want) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) pass++;
  else {
    fail++;
    console.log(`  FAIL ${label}: got ${g}, want ${w}`);
  }
};

const today = "2026-12-26";
const rows = [
  // Done before its due date (Pacific day of 12/20 evening is still 12/20).
  { id: "a", venueId: "V1", assignee: "Miguel", due: "2026-12-21", doneAt: "2026-12-21T03:00:00Z" },
  // Done late.
  { id: "b", venueId: "V1", assignee: "miguel ", due: "2026-12-18", doneAt: "2026-12-22T20:00:00Z" },
  // Open, 5 days late.
  { id: "c", venueId: "V2", assignee: "Alicia", due: "2026-12-21", doneAt: null },
  // Open, due today: not late.
  { id: "d", venueId: "V2", assignee: "ALICIA", due: "2026-12-26", doneAt: null },
  // Open, not due yet.
  { id: "e", venueId: "V1", assignee: "Miguel", due: "2027-01-02", doneAt: null },
  // Open, 1 day late.
  { id: "f", venueId: "V3", assignee: "Anthony", due: "2026-12-25", doneAt: null },
];

const s = summarize(rows, today, (id) => ({ V1: "LEIL", V2: "STOC", V3: "WLVS" })[id]);
eq("total", s.total, 6);
eq("done", s.done, 2);
eq("open", s.open, 4);
eq("overdue", s.overdue, 2);
eq("dueToday", s.dueToday, 1);
eq("percent", s.percent, 33);
eq("doneOnTime", [s.doneOnTime, s.doneTimed], [1, 2]);

// Worst venue first: STOC has the 5-day-late item.
eq("venue order", s.byVenue.map((t) => t.label), ["STOC", "WLVS", "LEIL"]);
eq("STOC worst", s.byVenue[0].worstDaysLate, 5);
eq("LEIL percent", s.byVenue.find((t) => t.label === "LEIL").percent, 67);

// One person, one bar, whatever the case or spacing.
eq("assignees", s.byAssignee.map((t) => t.label), ["Alicia", "Anthony", "Miguel"]);
eq("miguel folded", s.byAssignee.find((t) => t.label === "Miguel").total, 3);
eq("alicia folded", s.byAssignee.find((t) => t.label === "Alicia").total, 2);
eq("key", assigneeKey("  Miguel   Higuera "), "miguel higuera");

eq("daysLate open", daysLate(rows[2], today), 5);
eq("daysLate done", daysLate(rows[1], today), 0);
eq("daysLate future", daysLate(rows[4], today), 0);

eq("work order", workOrder(rows, today).map((r) => r.id), ["c", "f", "d", "e"]);

eq("addDays", addDays("2026-12-26", 7), "2027-01-02");
eq("addDays month", addDays("2027-02-27", 2), "2027-03-01");

const empty = summarize([], today, () => "");
eq("empty", [empty.total, empty.percent, empty.byVenue.length], [0, 0, 0]);

console.log(`check-followups: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
