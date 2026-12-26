import { redirect } from "next/navigation";

import type { TaskCardData } from "@/components/tasks/TaskCard";
import { TasksView, type CardWithNames } from "@/components/tasks/TasksView";
import {
  assigneeBank,
  followupVenues,
  loadFollowups,
  namesFor,
  type Followup,
} from "@/lib/followups";
import {
  assigneeKey,
  daysLate,
  summarize,
  workOrder,
} from "@/lib/followups-math";
import { getSession, mayManage, venueOfSession } from "@/lib/session";
import { dueLabel, todayPacific } from "@/lib/walkthroughs";

export const dynamic = "force-dynamic";

const DONE_SHOWN = 25;

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

function stamp(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/**
 * CH Tasks: follow-ups a CH leader assigns to a venue and a person, with a due
 * date, and the tracking that says what is behind and who is behind.
 *
 * A CH leader sees every venue, adds tasks at the top, and reads the dial and
 * the worst-first bars by location and by assignee. A venue's manager sees
 * their own venue's tasks and marks them done. The crew code does not reach it.
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string; a?: string; next?: string }>;
}) {
  const session = await getSession();
  // Signed out: the manager door, which takes both a CH leader's and a venue
  // manager's PIN, and comes straight back here after.
  if (!session) redirect("/admin/login?next=/tasks");
  if (!mayManage(session)) redirect("/home");

  const isLeader = session.role === "admin";
  const ownVenue = venueOfSession(session);
  const { v: venueFilter, a: assigneeFilter, next } = await searchParams;
  // Coming back from the sign-in door can carry its ?next= along. Drop it so
  // the address is just CH Tasks.
  if (next !== undefined) {
    const keep = new URLSearchParams();
    if (venueFilter) keep.set("v", venueFilter);
    if (assigneeFilter) keep.set("a", assigneeFilter);
    const qs = keep.toString();
    redirect(qs ? `/tasks?${qs}` : "/tasks");
  }

  const [venues, tasks, bank] = await Promise.all([
    followupVenues(),
    loadFollowups(ownVenue),
    isLeader ? assigneeBank() : Promise.resolve({ byVenue: {} }),
  ]);
  const codeOf = new Map(venues.map((v) => [v.id, v.code]));
  const today = todayPacific();

  const summary = summarize(tasks, today, (id) => codeOf.get(id) ?? "?");

  const matches = (t: Followup) =>
    (!venueFilter || t.venueId === venueFilter) &&
    (!assigneeFilter || assigneeKey(t.assignee) === assigneeFilter);
  const filtered = tasks.filter(matches);
  const openList = workOrder(filtered, today);
  const doneList = filtered
    .filter((t) => t.doneAt)
    .sort((a, b) => (b.doneAt as string).localeCompare(a.doneAt as string))
    .slice(0, DONE_SHOWN);

  const filterLabel = [
    venueFilter ? codeOf.get(venueFilter) : null,
    assigneeFilter
      ? summary.byAssignee.find((t) => t.key === assigneeFilter)?.label
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const card = (t: Followup): TaskCardData => ({
    id: t.id,
    venueCode: codeOf.get(t.venueId) ?? "?",
    title: t.title,
    detail: t.detail,
    assignee: t.assignee,
    due: t.due,
    dueLabel: dueLabel(t.due),
    daysLate: daysLate(t, today),
    dueToday: !t.doneAt && t.due === today,
    needsPhoto: t.needsPhoto,
    photoUrl: t.photoUrl,
    createdBy: t.createdBy,
    createdLabel: shortDate(t.createdAt),
    doneAt: t.doneAt,
    doneLabel: t.doneAt ? shortDate(t.doneAt) : null,
    doneBy: t.doneBy,
    doneNote: t.doneNote,
    donePhotoUrl: t.donePhotoUrl,
    ackBy: t.ackBy,
    ackLabel: t.ackAt ? shortDate(t.ackAt) : null,
    comments: t.comments.map((c) => ({
      id: c.id,
      body: c.body,
      author: c.author,
      when: stamp(c.createdAt),
    })),
  });

  const stoc = venues.find((v) => v.code === "STOC");
  const onTime =
    summary.doneTimed > 0
      ? `${Math.round((summary.doneOnTime / summary.doneTimed) * 100)}%`
      : "—";

  const toCards = (list: Followup[]): CardWithNames[] =>
    list.map((t) => ({ task: card(t), assignees: namesFor(bank, t.venueId) }));

  return (
    <TasksView
      isLeader={isLeader}
      scopeLabel={ownVenue ? (codeOf.get(ownVenue) ?? "") : "every location"}
      summary={summary}
      onTime={onTime}
      venues={venues}
      assigneesByVenue={bank.byVenue}
      today={today}
      defaultVenueId={stoc?.id ?? venues[0]?.id ?? ""}
      openCards={toCards(openList)}
      doneCards={toCards(doneList)}
      filterLabel={filterLabel}
      venueFilter={venueFilter}
      assigneeFilter={assigneeFilter}
    />
  );
}
