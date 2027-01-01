import { notFound } from "next/navigation";

import type { TaskCardData } from "@/components/tasks/TaskCard";
import { TasksView, type CardWithNames } from "@/components/tasks/TasksView";
import type { Summary } from "@/lib/followups-math";

/*
 * CH TASKS with made-up tasks, to preview what a venue manager sees.
 * ?as=ch shows the CH leader view instead.
 * Local dev only: on the live site this page is a 404, and it touches no data.
 */
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

const TODAY = "2027-01-01";
const BBGR = { id: "v-bbgr", code: "BBGR", name: "Baby Grand" };
const STOC = { id: "v-stoc", code: "STOC", name: "Stoic" };
const NAMES = ["Jonas Brewis", "Cole Stine", "Nick Brown"];

let n = 0;
function task(
  title: string,
  assignee: string,
  due: string,
  dueLabel: string,
  extra: Partial<TaskCardData> = {},
): TaskCardData {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    venueId: BBGR.id,
    venueCode: BBGR.code,
    title,
    detail: null,
    assignee,
    due,
    dueLabel,
    daysLate: 0,
    dueToday: false,
    needsPhoto: true,
    photoUrl: null,
    createdBy: "Brian Eastman",
    createdLabel: "Dec 28",
    doneAt: null,
    doneLabel: null,
    doneBy: null,
    doneNote: null,
    donePhotoUrl: null,
    ackBy: null,
    ackLabel: null,
    comments: [],
    ...extra,
  };
}

const open: TaskCardData[] = [
  task("Deep clean the sticky spots under all three bars and at prep", "Cole Stine", "2026-12-22", "Tue Dec 22", {
    daysLate: 10,
    detail: "Use the walkthrough album to find the spots.",
    comments: [
      { id: "c1", body: "Bar one and prep done, two and three tonight.", author: "Cole Stine", when: "Dec 30, 11:40 PM" },
    ],
  }),
  task("Chef coats cleaned per the soft goods agreement", "Jonas Brewis", "2026-12-29", "Tue Dec 29", {
    daysLate: 3,
    ackBy: "Jonas Brewis",
    ackLabel: "Dec 29",
  }),
  task("Second person on MOD FOH close, every night", "Nick Brown", TODAY, "Today", {
    dueToday: true,
    needsPhoto: false,
  }),
  task("Walk-in racks: one plastic shelf through the dish machine a day", "Cole Stine", "2027-01-05", "Tue Jan 5"),
];

const done: TaskCardData[] = [
  task("Railing overlooking the office secured", "Jonas Brewis", "2026-12-16", "Wed Dec 16", {
    doneAt: "2026-12-18T20:00:00Z",
    doneLabel: "Dec 18",
    doneBy: "Jonas Brewis",
    doneNote: "Secured.",
  }),
  task("Stanchion ropes replaced", "Nick Brown", "2026-12-22", "Tue Dec 22", {
    doneAt: "2026-12-26T20:00:00Z",
    doneLabel: "Dec 26",
    doneBy: "Nick Brown",
    doneNote: "Fresh ropes.",
  }),
];

const summary: Summary = {
  total: 6,
  done: 2,
  open: 4,
  overdue: 2,
  dueToday: 1,
  percent: 33,
  doneOnTime: 1,
  doneTimed: 2,
  byVenue: [
    { key: BBGR.id, label: BBGR.code, total: 6, done: 2, open: 4, overdue: 2, worstDaysLate: 10, percent: 33 },
  ],
  byAssignee: [
    { key: "cole stine", label: "Cole Stine", total: 2, done: 0, open: 2, overdue: 1, worstDaysLate: 10, percent: 0 },
    { key: "jonas brewis", label: "Jonas Brewis", total: 2, done: 1, open: 1, overdue: 1, worstDaysLate: 3, percent: 50 },
    { key: "nick brown", label: "Nick Brown", total: 2, done: 1, open: 1, overdue: 0, worstDaysLate: 0, percent: 50 },
  ],
};

export default async function TasksPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ as?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const { as } = await searchParams;
  const isLeader = as === "ch";
  const names: Record<string, string[]> = { [BBGR.id]: NAMES, [STOC.id]: [] };
  const cards = (list: TaskCardData[]): CardWithNames[] =>
    list.map((t) => ({ task: t, assignees: NAMES }));

  return (
    <TasksView
      isLeader={isLeader}
      scopeLabel={isLeader ? "every location" : BBGR.code}
      summary={summary}
      onTime="50%"
      venues={isLeader ? [BBGR, STOC] : [BBGR]}
      assigneesByVenue={names}
      today={TODAY}
      defaultVenueId={BBGR.id}
      openCards={cards(open)}
      doneCards={cards(done)}
      filterLabel=""
    />
  );
}
