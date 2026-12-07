import "server-only";

import { createHash } from "node:crypto";

import { activeNight } from "./active-night";
import type { Reference, Shot } from "./close-checklist";
import { db } from "./supabase";

/**
 * One list and the night it is on, read once, for the two things that need it:
 * the list page, and the small "has anything changed" check the open list
 * makes instead of asking for the whole page again.
 *
 * Both go through here so they cannot disagree. The check answers with a
 * stamp, the page is rendered carrying the stamp of the very rows it was built
 * from, and the screen asks for a fresh page only when the two differ.
 */

export type ItemRow = {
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

export type NightRow = {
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
};

export type TickRow = { item_id: string; initials: string };

export type ProofRow = {
  item_id: string;
  shot_index: number;
  kind: string;
  storage_path: string | null;
  body: string | null;
};

export type ListNight = {
  rows: ItemRow[];
  /** The night this list is on, which after 4am is not always the calendar's. */
  night: string;
  tonight: NightRow | null;
  ticks: TickRow[];
  proof: ProofRow[];
};

/**
 * The items and the night's record, side by side rather than one after the
 * other. They do not depend on each other, and every wait here is time on a
 * server the host bills by the second.
 */
export async function readListNight(listId: string): Promise<ListNight> {
  const [rows, record] = await Promise.all([
    db()
      .from("close_items")
      .select(
        "id, position, title, title_es, detail, proof, reference, section, days",
      )
      .eq("checklist_id", listId)
      .eq("active", true)
      .order("position")
      .then(({ data }) => (data ?? []) as ItemRow[]),
    readRecord(listId),
  ]);
  return { rows, ...record };
}

async function readRecord(
  listId: string,
): Promise<Omit<ListNight, "rows">> {
  // Read-only here. The actions create the row.
  const night = await activeNight(listId);
  const { data: nightRow } = await db()
    .from("close_nights")
    .select(
      "id, certified_at, certified_by, open_reason, history, verified_at, verified_by, closed_alone_at",
    )
    .eq("checklist_id", listId)
    .eq("night", night)
    .maybeSingle();
  const tonight = nightRow as NightRow | null;
  if (!tonight) return { night, tonight: null, ticks: [], proof: [] };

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
  return {
    night,
    tonight,
    ticks: (t.data ?? []) as TickRow[],
    proof: (p.data ?? []) as ProofRow[],
  };
}

/**
 * A short fingerprint of everything on the list a second device could change:
 * the items as written, how the list is set up, and tonight's ticks, proof,
 * signatures and reopen history.
 *
 * Ticks and proof are sorted first. The database hands them back in whatever
 * order it likes, and the same night read twice has to stamp the same.
 *
 * Signed photo links are left out on purpose: they are minted fresh on every
 * render and would make every stamp differ from the last.
 */
export function stampOf(
  setup: { phase: string; carry_initials: boolean; solo_signoff: boolean },
  read: ListNight,
): string {
  const ticks = [...read.ticks]
    .sort((a, b) => a.item_id.localeCompare(b.item_id))
    .map((t) => [t.item_id, t.initials]);
  const proof = [...read.proof]
    .sort(
      (a, b) =>
        a.item_id.localeCompare(b.item_id) || a.shot_index - b.shot_index,
    )
    .map((p) => [p.item_id, p.shot_index, p.kind, p.storage_path, p.body]);
  const items = read.rows.map((r) => [
    r.id,
    r.position,
    r.title,
    r.title_es,
    r.detail,
    r.proof,
    r.reference,
    r.section,
    r.days,
  ]);
  const n = read.tonight;
  const tonight = n
    ? [
        n.id,
        n.certified_at,
        n.certified_by,
        n.open_reason,
        n.verified_at,
        n.verified_by,
        n.closed_alone_at,
        n.history,
      ]
    : null;
  return createHash("sha1")
    .update(
      JSON.stringify([
        setup.phase,
        setup.carry_initials,
        setup.solo_signoff,
        read.night,
        items,
        tonight,
        ticks,
        proof,
      ]),
    )
    .digest("base64url")
    .slice(0, 16);
}
