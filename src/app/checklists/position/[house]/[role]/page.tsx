import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";

import { T } from "@/components/Lang";
import {
  HOUSE_ES,
  PHASE_ES,
  houseName,
  phaseName,
  PHASE_ORDER,
  roleSlug,
  slugFor,
  type House,
  type Phase,
} from "@/lib/checklists";
import { closeVenueId } from "@/lib/close-venue";
import { boardNight } from "@/lib/active-night";
import { closeStatus } from "@/lib/close-status";
import { getSession } from "@/lib/session";
import { db } from "@/lib/supabase";
import { BackLink } from "@/components/ui";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  house: House;
  role: string;
  role_es: string | null;
  phase: Phase;
  /** A venue's own word for this list in place of the phase, e.g. PRE CLOSE. */
  phase_label: string | null;
  /** Set where this position runs one list per room rather than per phase. */
  room: string | null;
  menu_group: string | null;
};

/**
 * One position, and the lists it owns.
 *
 * The middle step of three. Everything used to sit on one screen — both
 * houses, every role, and every phase under each of them — so a bartender
 * looking for their close list read past the whole building to find it. You
 * pick the position you are working, then the list.
 */
export default async function PositionPage({
  params,
  searchParams,
}: {
  params: Promise<{ house: string; role: string }>;
  /** `in`: the menu group the chip was tapped in, "_" for the ungrouped one. */
  searchParams: Promise<{ in?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/");

  const { house: houseParam, role: roleParam } = await params;
  const { in: groupParam } = await searchParams;
  const house = houseParam.toUpperCase() === "HOH" ? "HOH" : "FOH";

  const venue = await closeVenueId(session);
  if (!venue) notFound();

  const { data } = await db()
    .from("close_checklists")
    .select("id, house, role, role_es, phase, phase_label, room, menu_group")
    .eq("venue_id", venue)
    .eq("house", house)
    .eq("active", true);

  // Matched on the slug rather than the raw text, so a role written two ways
  // reaches one page instead of splitting into two half-empty ones.
  // And, when the chip came from one room's block on the screen before, only
  // that room's lists. A position that runs in two rooms (a bartender at the
  // main bar and the mezzanine) is two chips there, and both used to open
  // this page with every room on it, so the two buttons looked like one.
  const groupOf = (row: Row) =>
    row.menu_group?.trim() || row.room?.trim() || null;
  const wantGroup =
    groupParam === undefined ? undefined : groupParam === "_" ? null : groupParam;
  const lists = ((data ?? []) as Row[]).filter(
    (row) =>
      roleSlug(row.role) === roleParam.toLowerCase() &&
      (wantGroup === undefined || groupOf(row) === wantGroup),
  );
  if (lists.length === 0) notFound();

  // One list is not a choice. Anyone who lands here anyway, from an old link
  // or a bookmark, goes on to the list instead of a screen with one row on it.
  if (lists.length === 1) {
    const only = lists[0];
    redirect(
      `/checklists/${slugFor(only.house, only.role, only.phase, only.room)}`,
    );
  }

  const role = lists[0].role;

  // Which of these has anything in it. Not shown as a number — the count is
  // not how anybody picks a list — but a named list with nothing behind it
  // reads as covered, which is the one thing worse than no list at all.
  const { data: itemRows } = await db()
    .from("close_items")
    .select("checklist_id")
    .in(
      "checklist_id",
      lists.map((l) => l.id),
    )
    .eq("active", true);

  const built = new Set(
    ((itemRows ?? []) as { checklist_id: string }[]).map(
      (row) => row.checklist_id,
    ),
  );

  // Signed for tonight. Same rule as the screen before this one: the accent
  // is work still open, and it drains as the night gets closed out.
  // The night the building's board is on: after the 4am roll, while any
  // list in the building is still being walked, this night is the one it
  // started on. Decided over the whole building, not this position, so this
  // screen and the one before it never disagree about the date.
  const { data: venueLists } = await db()
    .from("close_checklists")
    .select("id")
    .eq("venue_id", venue)
    .eq("active", true);
  const night = await boardNight(
    ((venueLists ?? []) as { id: string }[]).map((l) => l.id),
  );
  const { data: nightRows } = await db()
    .from("close_nights")
    .select("checklist_id, certified_at, certified_by")
    .eq("night", night)
    .in(
      "checklist_id",
      lists.map((l) => l.id),
    );

  const signedBy = new Map(
    (
      (nightRows ?? []) as {
        checklist_id: string;
        certified_at: string | null;
        certified_by: string | null;
      }[]
    )
      .filter((row) => row.certified_at)
      .map((row) => [row.checklist_id, row.certified_by]),
  );

  // Where each list is tonight. Lit alone said "not signed", which is the
  // same colour for untouched and for every item ticked with no signature,
  // and the second is the one that needs a name on it before 4am.
  const progress = new Map(
    (await closeStatus(night, venue))
      .filter((row) => lists.some((l) => l.id === row.checklist_id))
      .map((row) => [row.checklist_id, row]),
  );
  const listNote = (id: string): { en: string; es: string } | null => {
    const row = progress.get(id);
    if (!row || row.items_on_list === 0 || row.ticked === 0) return null;
    if (row.open === 0)
      return { en: "Done · sign it", es: "Hecho · fírmala" };
    return {
      en: `${row.ticked}/${row.items_on_list} done`,
      es: `${row.ticked}/${row.items_on_list} hechos`,
    };
  };

  // Several lists share one position; the first that carries a translation
  // names it, so a position reads the same whichever list was edited.
  const roleEs =
    lists.map((l) => l.role_es?.trim()).find((said) => Boolean(said)) ?? null;

  /**
   * Rooms where the phases usually are.
   *
   * A bartender's position holds open, mid and close. A deep clean holds one
   * job a night in three rooms, all of them mid, so listing them by phase
   * would print "Mid shift" three times. Where a position carries rooms, the
   * rooms are what somebody is choosing between and the phase is noise.
   *
   * Alphabetical for rooms, because there is no running order between them
   * the way there is between open and close.
   */
  const byRoom = lists.some((row) => row.room?.trim());
  // When a roomed position also runs more than one phase — a bartender with an
  // open and a close in each room — the room alone is not the choice. Two
  // "Downstairs" rows with nothing to tell open from close is no label at all,
  // so the phase rides alongside the room. A deep clean, every room the same
  // phase, keeps the room on its own.
  const multiPhase = new Set(lists.map((l) => l.phase)).size > 1;
  const ordered = [...lists].sort((a, b) =>
    byRoom
      ? (a.room ?? "").localeCompare(b.room ?? "") ||
        PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase)
      : PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase),
  );

  return (
    <main className="close-flow mx-auto max-w-2xl pb-4">
      <BackLink href="/checklists/do">
        <T en="All positions" es="Todos los puestos" />
      </BackLink>

      <header className="mt-4 mb-5">
        <p className="label">
          <T en={houseName(house)} es={HOUSE_ES[house]} />
        </p>
        <h1 className="mt-2 text-metric font-medium">
          <T en={role} es={roleEs ?? role} />
        </h1>
        {wantGroup ? <p className="label mt-2">{wantGroup}</p> : null}
      </header>

      <ul className="mb-5 space-y-2">
        {ordered.map((list) => (
          <li key={list.id}>
            <Link
              href={`/checklists/${slugFor(list.house, list.role, list.phase, list.room)}`}
              className={`flex min-h-14 items-center justify-between gap-3 rounded px-4 py-3 ${
                !built.has(list.id) ||
                signedBy.has(list.id) ||
                progress.get(list.id)?.empty
                  ? "bg-inset text-muted ring-divider ring-1 ring-inset"
                  : "bg-warn text-on-warn hover:bg-warn/90"
              }`}
            >
              <span className="text-body tracking-[0.08em]">
                {/* A room, or a venue's own label, reads the same in both
                    languages; the phase name is the one that translates. */}
                {list.room?.trim() ? (
                  <>
                    {list.room}
                    {multiPhase ? (
                      <>
                        {" · "}
                        <T
                          en={phaseName(list.phase)}
                          es={PHASE_ES[list.phase]}
                        />
                      </>
                    ) : null}
                  </>
                ) : list.phase_label?.trim() ? (
                  list.phase_label
                ) : (
                  <T en={phaseName(list.phase)} es={PHASE_ES[list.phase]} />
                )}
              </span>
              {/* One state per row, and only when it is not the obvious one.
                  An unlit row is either finished or never written, which are
                  not the same thing and cannot be told apart by the grey. */}
              {!built.has(list.id) ? (
                <span className="label">
                  <T en="Nothing on it yet" es="Todavía no tiene nada" />
                </span>
              ) : signedBy.has(list.id) ? (
                <span className="label">
                  <T en="Signed" es="Firmada" />
                  {signedBy.get(list.id) ? ` · ${signedBy.get(list.id)}` : ""}
                </span>
              ) : progress.get(list.id)?.standby === "done" ? (
                // A weekly or monthly list already finished. Unlit, and named,
                // so nobody opens it to do a finished week over again.
                <span className="label">
                  <T en="Done · not due again yet" es="Hecha · aún no toca" />
                </span>
              ) : progress.get(list.id)?.standby === "later" ? (
                // Not done yet, and not late. Still a way in, any night.
                <span className="label">
                  <T en="Any night · not due tonight" es="Cualquier noche · hoy no toca" />
                  <span aria-hidden> →</span>
                </span>
              ) : progress.get(list.id)?.empty ? (
                // Its rows all belong to other nights. Still a way in, to see
                // what is on it, and unlit because tonight owes it nothing.
                <span className="label">
                  <T en="Not due tonight" es="Hoy no toca" />
                </span>
              ) : listNote(list.id) ? (
                <span className="label">
                  <T en={listNote(list.id)!.en} es={listNote(list.id)!.es} />
                  <span aria-hidden> →</span>
                </span>
              ) : (
                <span aria-hidden>→</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
