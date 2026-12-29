import "server-only";

import { isPriority, type Priority } from "./handyman-math";
import { signedUrls } from "./photos";
import { db } from "./supabase";

export type Trade = "handyman" | "plumbing" | "electrical" | "refrigeration" | "cleaning";

export type HandymanEvent = {
  kind:
    | "added"
    | "done"
    | "reopened"
    | "escalated"
    | "bumped"
    | "removed"
    | "answered"
    | "retagged"
    | "edited"
    | "comment";
  actor: string;
  at: string;
  note: string | null;
  photoPath: string | null;
};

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
  sourceRef: string | null;
  firstFlagged: string | null;
  trade: Trade;
  question: string | null;
  answer: string | null;
  answeredBy: string | null;
  locationDetail: string | null;
  assignee: string | null;
  escalatedAt: string | null;
  escalatedBy: string | null;
  escalationNote: string | null;
  bumpCount: number;
  doneAt: string | null;
  doneBy: string | null;
  doneNote: string | null;
  donePhotoPath: string | null;
  events: HandymanEvent[];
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
  source_ref: string | null;
  first_flagged: string | null;
  trade: Trade;
  question: string | null;
  answer: string | null;
  answered_by: string | null;
  location_detail: string | null;
  assignee: string | null;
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
  "id, venue_id, title, detail, priority, due, photo_paths, requested_by, created_at, source, source_ref, first_flagged, trade, question, answer, answered_by, location_detail, assignee, escalated_at, escalated_by, escalation_note, bump_count, done_at, done_by, done_note, done_photo_path";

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
    sourceRef: r.source_ref,
    firstFlagged: r.first_flagged,
    trade: r.trade ?? "handyman",
    question: r.question,
    answer: r.answer,
    answeredBy: r.answered_by,
    locationDetail: r.location_detail,
    assignee: r.assignee,
    escalatedAt: r.escalated_at,
    escalatedBy: r.escalated_by,
    escalationNote: r.escalation_note,
    bumpCount: r.bump_count ?? 0,
    doneAt: r.done_at,
    doneBy: r.done_by,
    doneNote: r.done_note,
    donePhotoPath: r.done_photo_path,
    events: [],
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

  // The history of everything shown, oldest first, attached to its item.
  const byId = new Map([...open, ...done].map((r) => [r.id, r]));
  const ids = [...byId.keys()];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db()
      .from("handyman_events")
      .select("item_id, kind, actor, at, note, photo_path")
      .in("item_id", ids.slice(i, i + 200))
      .order("at", { ascending: true });
    for (const e of (data ?? []) as {
      item_id: string;
      kind: HandymanEvent["kind"];
      actor: string;
      at: string;
      note: string | null;
      photo_path: string | null;
    }[]) {
      byId.get(e.item_id)?.events.push({
        kind: e.kind,
        actor: e.actor,
        at: e.at,
        note: e.note,
        photoPath: e.photo_path,
      });
    }
  }

  const paths = [...open, ...done].flatMap((r) => [
    ...r.photoPaths,
    ...(r.donePhotoPath ? [r.donePhotoPath] : []),
    ...r.events.flatMap((e) => (e.photoPath ? [e.photoPath] : [])),
  ]);
  return { open, done, photoUrl: await signedUrls(paths) };
}

/** Open and urgent handyman jobs, for a home screen card. No due dates. */
export async function handymanCounts(
  venueId: string | null,
): Promise<{ open: number; urgent: number }> {
  let q = db()
    .from("handyman_items")
    .select("priority")
    .eq("active", true)
    .eq("trade", "handyman")
    .is("done_at", null);
  if (venueId) q = q.eq("venue_id", venueId);
  const { data } = await q;
  const rows = (data ?? []) as { priority: string }[];
  return {
    open: rows.length,
    urgent: rows.filter((r) => r.priority === "urgent").length,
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

export type RubenTask = {
  id: string;
  venueId: string;
  title: string;
  detail: string | null;
  due: string;
  needsPhoto: boolean;
  assignee: string;
};

/**
 * CH Tasks assigned to the handyman, by the full name on his PIN, so the
 * chef at J & T who shares his first name never lands here.
 */
export async function rubenTasks(): Promise<RubenTask[]> {
  const { data: pins } = await db()
    .from("handyman_pins")
    .select("label")
    .eq("active", true);
  const names = ((pins ?? []) as { label: string }[])
    .map((p) => p.label.trim())
    .filter((n) => n.includes(" "));
  if (names.length === 0) return [];
  const { data } = await db()
    .from("followups")
    .select("id, venue_id, title, detail, due, needs_photo, assignee")
    .eq("active", true)
    .is("done_at", null)
    .in("assignee", names)
    .order("due");
  return (
    (data ?? []) as {
      id: string;
      venue_id: string;
      title: string;
      detail: string | null;
      due: string;
      needs_photo: boolean;
      assignee: string;
    }[]
  ).map((t) => ({
    id: t.id,
    venueId: t.venue_id,
    title: t.title,
    detail: t.detail,
    due: t.due,
    needsPhoto: t.needs_photo,
    assignee: t.assignee,
  }));
}
