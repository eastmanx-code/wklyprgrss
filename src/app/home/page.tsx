import Link from "@/components/Link";
import { redirect } from "next/navigation";

import { T } from "@/components/Lang";
import { closeVenueId } from "@/lib/close-venue";
import { nightCompliance } from "@/lib/compliance";
import {
  currentNight,
  formatNight,
  formatNightEs,
  isNightOver,
} from "@/lib/night";
import { boardNight } from "@/lib/active-night";
import { closeStatus, previousNight } from "@/lib/close-status";
import { OpenTasksPanel } from "@/components/tasks/OpenTasksPanel";
import { openFollowupCounts, openFollowupsForVenue } from "@/lib/followups";
import { handymanCounts } from "@/lib/handyman";
import { getSession, mayManage, mayReachVenue } from "@/lib/session";
import { WEEKLY_ITEM_TARGET, getLeaderBoard, getVenue } from "@/lib/status";
import { db } from "@/lib/supabase";
import {
  loadPortfolio,
  portfolioTotals,
  todayPacific,
} from "@/lib/walkthroughs";
import { formatDeadline } from "@/lib/week";

export const dynamic = "force-dynamic";

/**
 * The two things a venue is asked for, on one screen.
 *
 * There are two products behind one login now — the week's ten photographs and
 * the nightly lists — and the second was only reachable from a corner menu,
 * which is to say it was reachable by whoever had been told it existed. A
 * leader signing in at four in the afternoon is going to one of these two
 * places and the app should ask which rather than assume.
 *
 * Each card carries the one number that decides whether you need to open it,
 * so the choice can be made without opening either.
 */
export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.role === "admin") return <AdminHome />;

  const venue = await getVenue(session.venueId);
  if (!venue) redirect("/");

  const board = await getLeaderBoard(venue.id, venue.houses);

  // What the week still wants: the halves owe ten each, and anything sent
  // back is owed on top of whatever has not been filed yet.
  const owed = venue.houses.length * WEEKLY_ITEM_TARGET;
  const filed = venue.houses.reduce(
    (n, house) =>
      n + (board.houses.find((h) => h.house === house)?.doneItemIds.size ?? 0),
    0,
  );
  const sentBack = venue.houses.reduce(
    (n, house) =>
      n +
      (board.houses.find((h) => h.house === house)?.sentBackItemIds.size ?? 0),
    0,
  );

  // Tonight's lists, and how many are already signed.
  const closeVenue = await closeVenueId(session);
  const { data: listRows } = closeVenue
    ? await db()
        .from("close_checklists")
        .select("id")
        .eq("venue_id", closeVenue)
        .eq("active", true)
    : { data: [] };
  const lists = (listRows ?? []) as { id: string }[];

  // Counted on the same ruler as the board, the night page and the morning
  // email: only the lists tonight actually asks for. This used to count every
  // list the venue has, so at Born & Raised the card read "of 43" on a Tuesday
  // that owed 40, with the bathroom attendant off until Thursday and the
  // weekly manager list already done, and "all signed" could not be reached.
  let signed = 0;
  let owedTonight = lists.length;
  if (lists.length > 0 && closeVenue) {
    try {
      const night = await boardNight(lists.map((l) => l.id));
      const onBill = (await closeStatus(night, closeVenue)).filter(
        (row) => !row.empty,
      );
      owedTonight = onBill.length;
      signed = onBill.filter((row) => row.certified).length;
    } catch {
      // The door still opens if the count cannot be read. An unknown count
      // shows as nothing signed yet, which is the safe way to be wrong.
    }
  }

  const weekOpen = filed < owed || sentBack > 0;
  const nightOpen = lists.length > 0 && signed < owedTonight;

  // The whole point of the walkthroughs is the crew seeing their building's
  // follow-ups and signing progress off, so the door shows for anyone on the
  // venue, leader or manager, scoped to their own property. The sign-off action
  // enforces the same venue scope, so this only decides what gets offered, and
  // it stays hidden at a venue with no walkthrough on record.
  let walk: ReturnType<typeof portfolioTotals> | null = null;
  {
    const { properties } = await loadPortfolio();
    const mine = properties.filter(
      (p) => p.venueId != null && mayReachVenue(session, p.venueId),
    );
    walk = mine.length > 0 ? portfolioTotals(mine) : null;
  }

  // CH Tasks, a manager's: what the CH leaders assigned this venue. Shown on
  // every visit so an open task is seen each shift, lit when anything is open.
  const tasks = mayManage(session)
    ? await openFollowupsForVenue(session.venueId, todayPacific())
    : null;

  // HANDYMAN: what this venue has waiting on Ruben. Every role can add to it.
  const fix = await handymanCounts(venue.id, todayPacific());

  return (
    <main className="rise mx-auto flex min-h-[calc(100dvh-9rem)] max-w-md flex-col justify-center">
      {/* Centred, the way the sign-in page is. This is the same kind of
          screen: one question, two answers, nothing to scroll. Left-aligned
          at the top of a tall page it read as the start of a list that never
          came. */}
      <header className="mb-8">
        <p className="label text-center">
          {venue.name && venue.name !== venue.code ? venue.name : venue.code}
        </p>
        <h1 className="text-metric mt-2 text-center font-medium">
          <T en="Where to?" es="¿A dónde?" />
        </h1>
      </header>

      <ul className="space-y-3">
        {/* Ordered by the clock, not by importance: the nightly list is the
            thing in front of somebody opening this during a shift, and the
            week is the thing they come back to. */}
        <Card
          href="/checklists"
          title={<T en="Checklists" es="Listas" />}
          lit={nightOpen}
          note={
            lists.length === 0 ? (
              <T
                en="Nothing set up yet · start your first list"
                es="Todavía no hay nada · empieza tu primera lista"
              />
            ) : owedTonight === 0 ? (
              <T en="Nothing due tonight" es="Nada para hoy" />
            ) : signed === owedTonight ? (
              <T
                en={`All ${owedTonight} signed for tonight`}
                es={`Las ${owedTonight} firmadas para hoy`}
              />
            ) : (
              /* Signed so far, not "not done": at five in the afternoon
                 nothing is done yet and that is not a failing. */
              <T
                en={`${signed} of ${owedTonight} signed tonight`}
                es={`${signed} de ${owedTonight} firmadas hoy`}
              />
            )
          }
        />

        <Card
          href="/venue"
          title={<T en="Weekly progress" es="Progreso semanal" />}
          lit={weekOpen}
          note={
            sentBack > 0 ? (
              <T
                en={`${filed} of ${owed} filed · ${sentBack} sent back`}
                es={`${filed} de ${owed} entregados · ${sentBack} devueltos`}
              />
            ) : filed >= owed ? (
              <T
                en={`All ${owed} filed · due ${formatDeadline(board.weekStart)}`}
                es={`Los ${owed} entregados · para ${formatDeadline(board.weekStart)}`}
              />
            ) : (
              <T
                en={`${filed} of ${owed} filed · due ${formatDeadline(board.weekStart)}`}
                es={`${filed} de ${owed} entregados · para ${formatDeadline(board.weekStart)}`}
              />
            )
          }
        />

        {/* The walkthroughs door, for a manager with a property. */}
        {walk ? (
          <Card
            href="/walkthroughs"
            title={<T en="Walkthroughs" es="Recorridos" />}
            lit={walk.overdue > 0}
            note={
              walk.actionable === 0 ? (
                <T en="Nothing open" es="Nada pendiente" />
              ) : walk.overdue > 0 ? (
                <T
                  en={`${walk.overdue} overdue to sign off`}
                  es={`${walk.overdue} vencidas por firmar`}
                />
              ) : (
                <T
                  en={`${walk.signed} of ${walk.actionable} signed off`}
                  es={`${walk.signed} de ${walk.actionable} firmadas`}
                />
              )
            }
          />
        ) : null}

        {/* Open tasks listed, not counted, so the assignee reads what is
            owed every time this screen opens. Clear board: the plain door. */}
        {tasks ? (
          tasks.length > 0 ? (
            <li>
              <OpenTasksPanel tasks={tasks} />
            </li>
          ) : (
            <Card
              href="/tasks"
              title={<T en="CH Tasks" es="Tareas CH" />}
              lit={false}
              note={<T en="Nothing open" es="Nada pendiente" />}
            />
          )
        ) : null}

        <Card
          href="/handyman"
          title={<T en="Handyman" es="Mantenimiento" />}
          lit={fix.overdue > 0}
          note={
            fix.open === 0 ? (
              <T
                en="Nothing waiting · add something to fix"
                es="Nada pendiente · agrega algo para arreglar"
              />
            ) : fix.overdue > 0 ? (
              <T
                en={`${fix.open} waiting · ${fix.overdue} overdue`}
                es={`${fix.open} pendientes · ${fix.overdue} vencidas`}
              />
            ) : (
              <T en={`${fix.open} waiting`} es={`${fix.open} pendientes`} />
            )
          }
        />
      </ul>

      <p className="label mt-6 text-center">
        <T
          en="Yellow means something is not done."
          es="Amarillo quiere decir que algo falta."
        />
      </p>
    </main>
  );
}

/**
 * The same question asked of an admin, in their order.
 *
 * Compliance leads. A leader opens this during a shift and is going to walk a
 * list or file a photograph; an admin opens it in the morning and the first
 * thing they want is what went wrong last night, which is a report and not a
 * task. Putting the week first would put the thing they check on Thursday
 * above the thing they check every day.
 *
 * Last night rather than tonight, for the same reason. At nine in the morning
 * the night in progress is empty and the night that finished is the one with
 * the answer in it.
 */
async function AdminHome() {
  // The night with a verdict on it. Before the roll at 4am that is still last
  // night; after it, the one that just ended.
  const tonight = currentNight();
  const night = isNightOver(tonight) ? tonight : previousNight(tonight);

  // Venues that recorded anything. A venue dark on the night is not on
  // the report, the same as a night the rollup does not count.
  const venues = (await nightCompliance(night)).filter((v) => v.ran);
  // Venues with any fail on them. Counted by tier, a venue at eight in ten
  // with three fails read as "3 fails at 0 venues".
  const failingVenues = venues.filter(
    (v) => v.notSigned + v.notDone > 0,
  ).length;
  // Not signed and not done, which are the two ways a list is short of done
  // and signed. The same ruler as every report page.
  const failedLists = venues.reduce((n, v) => n + v.notSigned + v.notDone, 0);

  // The walkthroughs, summed across every property.
  const { properties } = await loadPortfolio();
  const walk = portfolioTotals(properties);
  const tasks = await openFollowupCounts(null, todayPacific());
  const fix = await handymanCounts(null, todayPacific());

  return (
    <main className="rise mx-auto flex min-h-[calc(100dvh-9rem)] max-w-md flex-col justify-center">
      <header className="mb-8">
        <p className="label text-center">Admin</p>
        <h1 className="text-metric mt-2 text-center font-medium">
          <T en="Where to?" es="¿A dónde?" />
        </h1>
      </header>

      {/* Two doors, not three. Compliance is not a third product, it is the
          report on the checklists, and it lives inside them the way the
          rollup always has. What it earns out here is the card's second line:
          last night's verdict, which is the reason to open the thing. */}
      <ul className="space-y-3">
        <Card
          href="/checklists/locations"
          title={<T en="Checklists" es="Listas" />}
          lit={failedLists > 0}
          note={
            venues.length === 0 ? (
              <T
                en={`${formatNight(night)} · no venue was running a list`}
                es={`${formatNightEs(night)} · ningún lugar tenía una lista corriendo`}
              />
            ) : failedLists > 0 ? (
              <T
                en={`${formatNight(night)} · ${failedLists} ${
                  failedLists === 1 ? "fail" : "fails"
                } at ${failingVenues} ${
                  failingVenues === 1 ? "venue" : "venues"
                }`}
                es={`${formatNightEs(night)} · ${failedLists} ${
                  failedLists === 1 ? "falla" : "fallas"
                } en ${failingVenues} ${
                  failingVenues === 1 ? "lugar" : "lugares"
                }`}
              />
            ) : (
              <T
                en={`${formatNight(night)} · no fails`}
                es={`${formatNightEs(night)} · sin fallas`}
              />
            )
          }
        />

        <Card
          href="/admin"
          title={<T en="Weekly progress" es="Progreso semanal" />}
          lit={false}
          note={
            <T
              en="Every venue's board, and the grading queue"
              es="El tablero de cada lugar, y la fila de calificación"
            />
          }
        />

        {/* The third door. Lit when a commitment is past its date. */}
        <Card
          href="/walkthroughs"
          title={<T en="Walkthroughs" es="Recorridos" />}
          lit={walk.overdue > 0}
          note={
            walk.actionable === 0 ? (
              <T en="No walkthroughs yet" es="Todavía sin recorridos" />
            ) : walk.overdue > 0 ? (
              <T
                en={`${walk.overdue} overdue · ${walk.properties} properties`}
                es={`${walk.overdue} vencidas · ${walk.properties} propiedades`}
              />
            ) : (
              <T
                en={`${walk.signed} of ${walk.actionable} signed off`}
                es={`${walk.signed} de ${walk.actionable} firmadas`}
              />
            )
          }
        />

        {/* Follow-ups the CH leaders assign. Lit when anything is overdue. */}
        <Card
          href="/tasks"
          title={<T en="CH Tasks" es="Tareas CH" />}
          lit={tasks.overdue > 0}
          note={
            tasks.open === 0 ? (
              <T
                en="Nothing open · add a task"
                es="Nada pendiente · agrega una"
              />
            ) : tasks.overdue > 0 ? (
              <T
                en={`${tasks.open} open · ${tasks.overdue} overdue`}
                es={`${tasks.open} abiertas · ${tasks.overdue} vencidas`}
              />
            ) : (
              <T en={`${tasks.open} open`} es={`${tasks.open} abiertas`} />
            )
          }
        />

        {/* Ruben's list across every venue. Lit when anything is overdue. */}
        <Card
          href="/handyman"
          title={<T en="Handyman" es="Mantenimiento" />}
          lit={fix.overdue > 0}
          note={
            fix.open === 0 ? (
              <T en="Nothing open" es="Nada pendiente" />
            ) : fix.overdue > 0 ? (
              <T
                en={`${fix.open} open · ${fix.overdue} overdue`}
                es={`${fix.open} abiertas · ${fix.overdue} vencidas`}
              />
            ) : (
              <T en={`${fix.open} open`} es={`${fix.open} abiertas`} />
            )
          }
        />
      </ul>

      <p className="label mt-6 text-center">
        <T
          en="Lit means something wants looking at."
          es="Lo iluminado quiere decir que algo necesita atención."
        />
      </p>
    </main>
  );
}

/**
 * One of the two doors.
 *
 * The second line does not take `.label` on a lit card. That class carries its
 * own colour — half-strength white — which is legible on the dark page it was
 * written for and close to invisible laid over the olive: white at fifty
 * percent on #bcbc1e is under two to one. On a lit card the ink is named
 * outright and dropped to three quarters, which keeps it secondary to the
 * heading without asking anybody to squint at the only number on the card.
 */
function Card({
  href,
  title,
  note,
  lit,
}: {
  href: string;
  /** Words, or a <T> that picks which words. */
  title: React.ReactNode;
  note: React.ReactNode;
  lit: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className={`flex min-h-32 flex-col justify-between gap-3 rounded-[6px] p-5 ${
          lit
            ? "bg-warn text-on-warn hover:bg-warn/90"
            : "bg-inset ring-divider hover:ring-muted/40 ring-1 ring-inset"
        }`}
      >
        <span className="text-metric leading-tight">{title}</span>
        <span
          className={
            lit ? "text-on-warn text-label tracking-[0.08em]" : "label"
          }
        >
          {note}
        </span>
      </Link>
    </li>
  );
}
