import "server-only";

import { daysLate, isPriority, type Priority } from "./handyman-math";
import { signedUrls } from "./photos";
import { db } from "./supabase";

export type HandymanRow = {
  id: string;
  venueId: string;
  title: string;
  detail: string | null;
  priority: Priority;
  due: string;
  photoPaths: string[];
  requestedBy: string | null;
  createdAt: string;
  source: "app" | "whatsapp" | "email" | "walk";
  escalatedAt: string | null;
  escalatedBy: string | null;
  escalationNote: string | null;
  bumpCount: number;
  doneAt: string | null;
  doneBy: string | null;
  doneNote: string | null;
  donePhotoPath: string | null;
};

type DbRow = {
  id: string;
  venue_id: string;
  title: string;
  detail: string | null;
  priority: string;
  due: string;
  photo_paths: string[] | null;
  requested_by: string | null;
  created_at: string;
  source: HandymanRow["source"];
  escalated_at: string | null;
  escalated_by: string | null;
  escalation_note: string | null;
  bump_count: number | null;
  done_at: string | null;
  done_by: string | null;
  done_note: string | null;
  done_photo_path: string | null;
};

const COLUMNS =
  "id, venue_id, title, detail, priority, due, photo_paths, requested_by, created_at, source, escalated_at, escalated_by, escalation_note, bump_count, done_at, done_by, done_note, done_photo_path";

function toRow(r: DbRow): HandymanRow {
  return {
    id: r.id,
    venueId: r.venue_id,
    title: r.title,
    detail: r.detail,
    priority: isPriority(r.priority) ? r.priority : "normal",
    due: r.due,
    photoPaths: r.photo_paths ?? [],
    requestedBy: r.requested_by,
    createdAt: r.created_at,
    source: r.source,
    escalatedAt: r.escalated_at,
    escalatedBy: r.escalated_by,
    escalationNote: r.escalation_note,
    bumpCount: r.bump_count ?? 0,
    doneAt: r.done_at,
    doneBy: r.done_by,
    doneNote: r.done_note,
    donePhotoPath: r.done_photo_path,
  };
}

/**
 * Every open item, plus what was done in the last 30 days, for one venue or
 * (venueId null) every venue. Photos come back as short-lived links.
 */
export async function loadHandyman(venueId: string | null): Promise<{
  open: HandymanRow[];
  done: HandymanRow[];
  photoUrl: Map<string, string>;
}> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  let openQ = db()
    .from("handyman_items")
    .select(COLUMNS)
    .eq("active", true)
    .is("done_at", null)
    .limit(1000);
  let doneQ = db()
    .from("handyman_items")
    .select(COLUMNS)
    .eq("active", true)
    .gte("done_at", since)
    .order("done_at", { ascending: false })
    .limit(100);
  if (venueId) {
    openQ = openQ.eq("venue_id", venueId);
    doneQ = doneQ.eq("venue_id", venueId);
  }
  const [{ data: openData }, { data: doneData }] = await Promise.all([openQ, doneQ]);
  const open = ((openData ?? []) as DbRow[]).map(toRow);
  const done = ((doneData ?? []) as DbRow[]).map(toRow);
  const paths = [...open, ...done].flatMap((r) => [
    ...r.photoPaths,
    ...(r.donePhotoPath ? [r.donePhotoPath] : []),
  ]);
  return { open, done, photoUrl: await signedUrls(paths) };
}

/** Open and overdue counts, for a home screen card. */
export async function handymanCounts(
  venueId: string | null,
  today: string,
): Promise<{ open: number; overdue: number }> {
  let q = db()
    .from("handyman_items")
    .select("due")
    .eq("active", true)
    .is("done_at", null);
  if (venueId) q = q.eq("venue_id", venueId);
  const { data } = await q;
  const rows = (data ?? []) as { due: string }[];
  return {
    open: rows.length,
    overdue: rows.filter((r) => daysLate(r.due, today, false) > 0).length,
  };
}

/** Venues an item can be for: every venue on the board or on checklists. */
export async function handymanVenues(): Promise<
  { id: string; code: string; name: string | null }[]
> {
  const { data } = await db()
    .from("venues")
    .select("id, code, name")
    .or("active.eq.true,close_active.eq.true")
    .order("code");
  return (data ?? []) as { id: string; code: string; name: string | null }[];
}
