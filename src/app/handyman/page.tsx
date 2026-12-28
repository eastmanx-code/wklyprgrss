import { redirect } from "next/navigation";

import type { HandymanItem, TaskItem } from "@/components/handyman/types";
import { HandymanView, type Filters } from "@/components/handyman/HandymanView";
import type { Filter } from "@/components/handyman/HandymanTop";
import { handymanSignOut } from "@/app/handyman/actions";
import {
  handymanVenues,
  loadHandyman,
  rubenTasks,
  type HandymanRow,
} from "@/lib/handyman";
import { byVenueOrder, daysLate, workOrder } from "@/lib/handyman-math";
import { handymanViewer, mayBeast } from "@/lib/handyman-session";
import { dueLabel, todayPacific } from "@/lib/walkthroughs";

export const dynamic = "force-dynamic";

export const metadata = { title: "HANDYMAN" };

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Dec 28, 3:12 PM", for the history. */
function stamp(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** The Pacific calendar day of a timestamp. */
function todayOf(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

/** "Oct 2", or "Apr 2, 2021" when it is not this year. */
function shortDate(iso: string, thisYear: string): string {
  const at = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
  }).format(at);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    ...(year === thisYear ? {} : { year: "numeric" }),
  }).format(at);
}

/**
 * HANDYMAN: Ruben's to-do list. Handyman work only, every venue, the same for
 * everyone signed in. BEAST PRIORITY and urgent pinned on top, then each
 * location A to Z. B's PIN alone sets BEAST PRIORITY, and a CH
 * leader also sees the jobs that are not handyman work.
 */
export default async function HandymanPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string; f?: string; u?: string }>;
}) {
  const who = await handymanViewer();
  if (!who) redirect("/handyman/login");

  const raw = await searchParams;
  const f = raw.f ?? (raw.u === "1" ? "urgent" : undefined);
  const filters: Filters = {
    v: raw.v && UUID.test(raw.v) ? raw.v : undefined,
    f: f === "urgent" || f === "beast" || f === "answer" ? (f as Filter) : undefined,
  };

  const today = todayPacific();
  const thisYear = today.slice(0, 4);
  const canBeast = who.viewer === "admin" && (await mayBeast());
  const [venues, { open, done, photoUrl }, tasks] = await Promise.all([
    handymanVenues(),
    loadHandyman(null),
    rubenTasks(),
  ]);
  const venueById = new Map(venues.map((v) => [v.id, v]));
  const codeOf = (id: string) => venueById.get(id)?.code ?? "?";

  const toItem = (r: HandymanRow): HandymanItem => ({
    id: r.id,
    venueId: r.venueId,
    venueCode: codeOf(r.venueId),
    title: r.title,
    detail: r.detail,
    priority: r.priority,
    due: r.due,
    dueLabel: dueLabel(r.due),
    daysLate: daysLate(r.due, today, Boolean(r.doneAt)),
    dueSoon:
      !r.doneAt &&
      daysLate(r.due, today, false) === 0 &&
      Date.parse(`${r.due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`) <=
        3 * 86_400_000,
    photoUrls: r.photoPaths
      .map((p) => photoUrl.get(p))
      .filter((u): u is string => Boolean(u)),
    requestedBy: r.requestedBy,
    createdLabel: shortDate(r.createdAt, thisYear),
    firstFlaggedLabel: r.firstFlagged ? shortDate(r.firstFlagged, thisYear) : null,
    source: r.source,
    walkLinked: r.source === "walk" && Boolean(r.sourceRef),
    trade: r.trade,
    question: r.question,
    answer: r.answer,
    answeredBy: r.answeredBy,
    locationDetail: r.locationDetail,
    assignee: r.assignee,
    escalated: Boolean(r.escalatedAt),
    escalationNote: r.escalationNote,
    escalatedBy: r.escalatedBy,
    bumpCount: r.bumpCount,
    doneAt: r.doneAt,
    doneLabel: r.doneAt ? shortDate(r.doneAt, thisYear) : null,
    doneBy: r.doneBy,
    doneNote: r.doneNote,
    donePhotoUrl: r.donePhotoPath ? (photoUrl.get(r.donePhotoPath) ?? null) : null,
    history: r.events.map((e) => ({
      kind: e.kind,
      actor: e.actor,
      when: stamp(e.at),
      note: e.note,
      photoUrl: e.photoPath ? (photoUrl.get(e.photoPath) ?? null) : null,
    })),
  });

  const all = workOrder(
    open.map((r) => ({ ...toItem(r), createdAt: r.createdAt })),
    today,
  );
  // Handyman work is Ruben's list. The rest stays on record, for B.
  const handy = all.filter((i) => i.trade === "handyman");
  const notHandy = all.filter((i) => i.trade !== "handyman");
  const isPinned = (i: HandymanItem) => i.escalated || i.priority === "urgent";

  const inVenue = (i: { venueId: string }) => !filters.v || i.venueId === filters.v;
  const needsAnswer = (i: HandymanItem) => Boolean(i.question && !i.answer);
  const matches = (i: HandymanItem) =>
    !filters.f ||
    (filters.f === "urgent" && isPinned(i)) ||
    (filters.f === "beast" && i.escalated) ||
    (filters.f === "answer" && needsAnswer(i));
  const scoped = handy.filter(inVenue).filter(matches);
  const pinned = scoped.filter(isPinned);
  const rest = scoped.filter((i) => !isPinned(i));

  const byCode = new Map<string, HandymanItem[]>();
  for (const i of rest) {
    const list = byCode.get(i.venueCode) ?? [];
    list.push(i);
    byCode.set(i.venueCode, list);
  }
  const groups = [...byCode.entries()]
    .sort(([a], [b]) => byVenueOrder(a, b))
    .map(([code, items]) => ({
      code,
      name: venues.find((v) => v.code === code)?.name ?? null,
      items,
    }));

  // The location select counts handyman jobs, A to Z.
  const counts = new Map<string, number>();
  for (const i of handy) counts.set(i.venueId, (counts.get(i.venueId) ?? 0) + 1);
  const locationOptions = [...counts.entries()]
    .map(([id, count]) => ({ id, code: codeOf(id), count }))
    .sort((a, b) => byVenueOrder(a.code, b.code));
  const inScope = handy.filter(inVenue);
  const filterCounts: Record<Filter, number> = {
    urgent: inScope.filter(isPinned).length,
    beast: inScope.filter((i) => i.escalated).length,
    answer: inScope.filter(needsAnswer).length,
  };

  const taskItems: TaskItem[] = filters.f
    ? []
    : tasks
        .filter(inVenue)
        .map((t) => ({
          id: t.id,
          venueCode: codeOf(t.venueId),
          title: t.title,
          detail: t.detail,
          dueLabel: dueLabel(t.due),
          daysLate: daysLate(t.due, today, false),
          needsPhoto: t.needsPhoto,
        }));

  const doneItems = done.filter(inVenue).map(toItem);
  const doneToday = doneItems.filter(
    (i) => i.doneAt && todayOf(i.doneAt) === today,
  );
  const isAdmin = who.viewer === "admin";
  const notHandyScoped = notHandy.filter(inVenue).filter(matches);

  return (
    <HandymanView
      viewer={who.viewer}
      openCount={handy.length}
      urgentCount={handy.filter(isPinned).length}
      pinned={pinned}
      doneToday={doneToday}
      tasks={taskItems}
      groups={groups}
      notHandyman={isAdmin ? notHandyScoped : []}
      notHandymanUrgent={isAdmin ? notHandy.filter(isPinned).length : 0}
      done={doneItems.filter((i) => !doneToday.includes(i))}
      locationOptions={locationOptions}
      filterCounts={filterCounts}
      venues={venues}
      filters={filters}
      canBeast={canBeast}
      signOut={
        who.viewer === "handyman" ? (
          <form action={handymanSignOut}>
            <button type="submit" className="label hover:text-ink min-h-11">
              Sign out
            </button>
          </form>
        ) : undefined
      }
    />
  );
}
