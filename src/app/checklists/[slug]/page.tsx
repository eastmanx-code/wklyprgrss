import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";

import { CloseChecklist } from "@/components/checklists/CloseChecklist";
import { BackLink } from "@/components/ui";
import { T } from "@/components/Lang";
import {
  PHASE_ES,
  matchSlug,
  onlyListOf,
  type House,
  phaseName,
  roleSlug,
  type Phase,
} from "@/lib/checklists";
import type { CloseItem, Reference, Shot } from "@/lib/close-checklist";
import { activeNight } from "@/lib/active-night";
import { satisfiedEarlierThisPeriod } from "@/lib/close-cadence";
import { formatNight, formatNightEs } from "@/lib/night";
import { signedUrls } from "@/lib/photos";
import { closeVenueId } from "@/lib/close-venue";
import { getSession, mayManage } from "@/lib/session";
import { db } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  position: number;
  title: string;
  title_es: string | null;
  detail: string[];
  proof: Shot[] | null;
  reference: Reference[] | null;
  section: string | null;
  days: string[] | null;
};

/** One checklist, off the clipboard — read from the table, night and all. */
export default async function ChecklistPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const session = await getSession();
  if (!session) redirect("/");

  // A leader's venue comes from their session; an admin gets the one venue
  // with a list so far.
  const venue = await closeVenueId(session);
  if (!venue) notFound();

  // Matched in JS rather than with ilike: the slug is user input and ilike
  // treats % and _ as wildcards, so foh-%-close would match whatever role came
  // back first. A venue has a handful of lists.
  const { data: listRows } = await db()
    .from("close_checklists")
    .select(
      "id, house, role, role_es, phase, phase_label, room, carry_initials, solo_signoff",
    )
    .eq("venue_id", venue)
    .eq("active", true);

  // Compared against each list's own address rather than taken apart. A role
  // with a hyphen in it, or a room where the phase was expected, used to
  // resolve to nothing or to the wrong bar's list.
  const list = matchSlug(
    (listRows ?? []) as {
      id: string;
      house: House;
      role: string;
      role_es: string | null;
      phase: Phase;
      phase_label: string | null;
      room: string | null;
      carry_initials: boolean;
      solo_signoff: boolean;
    }[],
    slug,
  );
  if (!list) notFound();

  // Whether this is the only list its position owns. Decides where back goes.
  const aloneInPosition = Boolean(
    onlyListOf(
      (listRows ?? []) as { house: string; role: string; phase: string }[],
      list.house,
      list.role,
    ),
  );

  const { data: itemRows } = await db()
    .from("close_items")
    .select(
      "id, position, title, title_es, detail, proof, reference, section, days",
    )
    .eq("checklist_id", list.id)
    .eq("active", true)
    .order("position");

  const rows = (itemRows ?? []) as Row[];

  const items: CloseItem[] = rows.map((row) => ({
    id: row.id,
    number: row.position,
    section: row.section,
    days: row.days,
    title: row.title,
    titleEs: row.title_es,
    detail: row.detail ?? [],
    // An empty array is not "proof required of nothing", it is no proof — and
    // it used to arrive here as one, because an empty array is truthy. Every
    // tap on such an item reached for shot zero of nothing and threw, so the
    // card could never be ticked and said nothing about why. Normalised on the
    // way in so rows already saved that way come right without a migration.
    proof: row.proof && row.proof.length > 0 ? row.proof : undefined,
    // Placeholders included. A named standard with no picture yet still tells
    // somebody what they are aiming at, and dropping it here would hide the
    // one thing that gets a manager to go and take the photograph.
    reference:
      row.reference && row.reference.length > 0 ? row.reference : undefined,
  }));

  // The night this list is on, which between four and seven in the morning is
  // not the same as the night the calendar is on. Read-only here — the actions
  // create the row.
  const night = await activeNight(list.id);
  const { data: nightRow } = await db()
    .from("close_nights")
    .select(
      "id, certified_at, certified_by, open_reason, history, verified_at, verified_by, closed_alone_at",
    )
    .eq("checklist_id", list.id)
    .eq("night", night)
    .maybeSingle();
  const tonight = nightRow as {
    id: string;
    certified_at: string | null;
    certified_by: string | null;
    open_reason: string | null;
    verified_at: string | null;
    verified_by: string | null;
    closed_alone_at: string | null;
    history:
      | { certified_by?: string; certified_at?: string; reason?: string }[]
      | null;
  } | null;

  let ticks: { item_id: string; initials: string }[] = [];
  let proof: {
    item_id: string;
    shot_index: number;
    kind: string;
    storage_path: string | null;
    body: string | null;
  }[] = [];

  if (tonight) {
    const [t, p] = await Promise.all([
      db()
        .from("close_ticks")
        .select("item_id, initials")
        .eq("night_id", tonight.id),
      db()
        .from("close_proof")
        .select("item_id, shot_index, kind, storage_path, body")
        .eq("night_id", tonight.id),
    ]);
    ticks = (t.data ?? []) as typeof ticks;
    proof = (p.data ?? []) as typeof proof;
  }

  // Weekly and monthly items are owed every night until done once this period,
  // then they clear. Whether each was already done is worked out on the server,
  // where the earlier nights of the week live, and handed to the list so the
  // screen stops asking for it.
  const satisfiedEarlier = await satisfiedEarlierThisPeriod(
    list.id,
    night,
    items.map((it) => ({ id: it.id, section: it.section })),
  );

  const urls = await signedUrls([
    ...proof
      .map((row) => row.storage_path)
      .filter((path): path is string => Boolean(path)),
    // The reference shots go up in the same round trip as the night's proof.
    ...rows.flatMap((row) =>
      (row.reference ?? [])
        .map((ref) => ref.path)
        .filter((path): path is string => Boolean(path)),
    ),
  ]);

  return (
    <main className="close-flow mx-auto max-w-2xl pb-4">
      {/* Back to the position, not to the top. Three steps in, "all
          checklists" threw away both of them and made the way back to the
          sibling list a fresh trip down the tree.

          A position with this one list has no screen of its own, the chip
          opens the list directly, so back is the list of positions. */}
      {aloneInPosition ? (
        <BackLink href="/checklists/do">
          <T en="All positions" es="Todos los puestos" />
        </BackLink>
      ) : (
        <BackLink
          href={`/checklists/position/${list.house.toLowerCase()}/${roleSlug(list.role)}`}
        >
          <T en={list.role} es={list.role_es ?? list.role} />
        </BackLink>
      )}

      {/* The room is the headline where there is one.
          Three deep cleans share a role, a house and a phase, so this page
          said "Mid shift checklist" three times with nothing on it naming the
          bar you were standing in. The room is what somebody chose on the
          screen before this, so it is what this one has to confirm. */}
      <header className="mt-4 mb-5">
        <p className="label">
          {list.house} · <T en={list.role} es={list.role_es ?? list.role} /> ·{" "}
          <T en={formatNight(night)} es={formatNightEs(night)} />
        </p>
        <h1 className="text-metric mt-2 font-medium">
          {list.room?.trim() ? (
            list.room
          ) : list.phase_label?.trim() ? (
            // A venue's own word for this list in place of the phase, e.g. a
            // cafe mid list the crew knows as PRE CLOSE. Shown as written in
            // both languages, the same as a room.
            list.phase_label
          ) : (
            <T
              en={`${phaseName(list.phase)} checklist`}
              es={`Lista de ${PHASE_ES[list.phase].toLowerCase()}`}
            />
          )}
        </h1>
      </header>

      {rows.length === 0 ? (
        <section className="panel">
          <p className="note text-muted leading-relaxed">
            This list has no items yet. Nothing can be done or signed until it
            does — an empty list that could be certified would report a venue as
            covered for doing nothing.
          </p>
          {mayManage(session) ? (
            <Link
              href={`/checklists/${slug}/edit`}
              className="btn mt-4 inline-flex"
            >
              Write the list
            </Link>
          ) : null}
        </section>
      ) : (
        <CloseChecklist
          slug={slug}
          phase={list.phase}
          items={items}
          night={night}
          carry={list.carry_initials}
          soloSignoff={list.solo_signoff}
          satisfiedEarlier={satisfiedEarlier}
          referenceUrls={Object.fromEntries(
            rows.flatMap((row) =>
              (row.reference ?? []).flatMap((ref) => {
                const url = ref.path ? urls.get(ref.path) : undefined;
                return url ? [[ref.path as string, url] as const] : [];
              }),
            ),
          )}
          saved={{
            ticks: Object.fromEntries(
              ticks.map((t) => [t.item_id, t.initials]),
            ),
            proof: Object.fromEntries(
              proof.map((row) => [
                `${row.item_id}:${row.shot_index}`,
                {
                  kind: row.kind,
                  body: row.body,
                  url: row.storage_path
                    ? (urls.get(row.storage_path) ?? null)
                    : null,
                },
              ]),
            ),
            certifiedBy: tonight?.certified_by ?? null,
            certifiedAt: tonight?.certified_at ?? null,
            openReason: tonight?.open_reason ?? null,
            verifiedBy: tonight?.verified_by ?? null,
            verifiedAt: tonight?.verified_at ?? null,
            closedAloneAt: tonight?.closed_alone_at ?? null,
            // Every certification this night has already had. Usually empty; a
            // reopened night carries the signature it was reopened from, and
            // that is the whole reason reopening is an unlock and not a delete.
            history: (tonight?.history ?? []).map((entry) => ({
              certifiedBy: entry.certified_by ?? null,
              certifiedAt: entry.certified_at ?? null,
              reason: entry.reason ?? null,
            })),
          }}
        />
      )}

      {/* Under the work, not over it.

          It sat directly beneath the title, which on a phone put "edit the
          checklist" one tap away and above the first line of it. The person
          holding this at one in the morning is walking the list, not writing
          it; whoever is rewriting it will scroll.

          Managers only now. The venue code is on the QR by the rack, so this
          was offering the whole crew a door that refuses almost everything
          behind it — which is how a venue lead spent an afternoon finding out
          by text that a manager sign in exists. A door that is not for you
          should not be in front of you. */}
      {rows.length > 0 && mayManage(session) ? (
        <Link
          href={`/checklists/${slug}/edit`}
          className="btn-ghost mt-6 inline-flex min-h-11"
        >
          Edit the list
        </Link>
      ) : null}
    </main>
  );
}
