import { redirect } from "next/navigation";

import type { HandymanItem } from "@/components/handyman/types";
import { HandymanView, type Filters } from "@/components/handyman/HandymanView";
import { handymanSignOut } from "@/app/handyman/actions";
import { loadHandyman, handymanVenues, type HandymanRow } from "@/lib/handyman";
import {
  PRIORITIES,
  daysLate,
  isPriority,
  tallyByVenue,
  workOrder,
  type Priority,
} from "@/lib/handyman-math";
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

/** "Oct 2", or "Apr 2, 2021" when it is not this year. */
function shortDate(iso: string, thisYear: string): string {
  const at = new Date(iso);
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
 * HANDYMAN: what needs fixing at each venue, and Ruben's list to fix it from.
 * Everyone signed in sees every venue and can add and mark done, the same as
 * Ruben on his own PIN. A CH leader also escalates and removes.
 */
export default async function HandymanPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string; p?: string; late?: string }>;
}) {
  const who = await handymanViewer();
  if (!who) redirect("/handyman/login");

  const raw = await searchParams;
  const filters: Filters = {
    v: raw.v && UUID.test(raw.v) ? raw.v : undefined,
    p: isPriority(raw.p) ? raw.p : undefined,
    late: raw.late === "1",
  };

  const today = todayPacific();
  const canBeast = who.viewer === "admin" && (await mayBeast());
  const [venues, { open, done, photoUrl }] = await Promise.all([
    handymanVenues(),
    loadHandyman(null),
  ]);
  const codeOf = new Map(venues.map((v) => [v.id, v.code]));
  const thisYear = today.slice(0, 4);

  const toItem = (r: HandymanRow): HandymanItem => ({
    id: r.id,
    venueId: r.venueId,
    venueCode: codeOf.get(r.venueId) ?? "?",
    title: r.title,
    detail: r.detail,
    priority: r.priority,
    due: r.due,
    dueLabel: dueLabel(r.due),
    daysLate: daysLate(r.due, today, Boolean(r.doneAt)),
    photoUrls: r.photoPaths
      .map((p) => photoUrl.get(p))
      .filter((u): u is string => Boolean(u)),
    requestedBy: r.requestedBy,
    createdLabel: shortDate(r.createdAt, thisYear),
    source: r.source,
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

  const items = workOrder(
    open.map((r) => ({ ...toItem(r), createdAt: r.createdAt })),
    today,
  );

  // The location tiles count everything open. The chips count what is left
  // after the location filter, so a chip's number is what tapping it shows.
  const tallies = tallyByVenue(
    items.map((i) => ({ ...i, code: i.venueCode })),
    today,
  );
  const inVenue = items.filter((i) => !filters.v || i.venueId === filters.v);
  const priorityCounts = Object.fromEntries(
    PRIORITIES.map((p) => [
      p,
      inVenue.filter((i) => i.priority === p && (!filters.late || i.daysLate > 0)).length,
    ]),
  ) as Record<Priority, number>;
  const overdueInScope = inVenue.filter(
    (i) => i.daysLate > 0 && (!filters.p || i.priority === filters.p),
  ).length;

  const shown = inVenue.filter(
    (i) =>
      (!filters.p || i.priority === filters.p) &&
      (!filters.late || i.daysLate > 0),
  );

  const scopeLabel = filters.v
    ? (codeOf.get(filters.v) ?? "every location")
    : "every location";

  return (
    <HandymanView
      viewer={who.viewer}
      scopeLabel={scopeLabel}
      openCount={items.length}
      overdueCount={items.filter((i) => i.daysLate > 0).length}
      escalated={shown.filter((i) => i.escalated)}
      list={shown.filter((i) => !i.escalated)}
      done={done
        .filter((r) => !filters.v || r.venueId === filters.v)
        .map(toItem)}
      tallies={tallies}
      priorityCounts={priorityCounts}
      overdueInScope={overdueInScope}
      venues={venues}
      defaultVenueId={filters.v ?? who.venueId ?? venues[0]?.id ?? ""}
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
