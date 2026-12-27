import "server-only";

import type { FollowupRow } from "./followups-math";
import { signedUrls } from "./photos";
import { db } from "./supabase";

/**
 * CH Tasks: a CH leader assigns a follow-up to a venue and a named assignee
 * with a due date, and the venue's manager marks it done.
 *
 * Its own section on purpose. Not the nightly checklists (owed every night),
 * not the weekly board (graded), not the walkthroughs (tied to a walk). A
 * one-off with a due date that closes once. Called "followups" in the code and
 * the database; "CH Tasks" on the screen.
 */

export type Followup = FollowupRow & {
  title: string;
  detail: string | null;
  needsPhoto: boolean;
  photoUrl: string | null;
  createdBy: string;
  createdAt: string;
  doneBy: string | null;
  doneNote: string | null;
  donePhotoUrl: string | null;
  ackAt: string | null;
  ackBy: string | null;
  comments: TaskComment[];
};

export type TaskComment = {
  id: string;
  body: string;
  author: string;
  createdAt: string;
};

export type VenueOption = { id: string; code: string; name: string | null };

type Row = {
  id: string;
  venue_id: string;
  title: string;
  detail: string | null;
  assignee: string;
  due: string;
  needs_photo: boolean;
  photo_path: string | null;
  created_by: string;
  created_at: string;
  done_at: string | null;
  done_by: string | null;
  done_note: string | null;
  done_photo_path: string | null;
  ack_at: string | null;
  ack_by: string | null;
};

/** Done items older than this drop off the page; open ones never do. */
const DONE_WINDOW_DAYS = 60;

/**
 * Every active follow-up a session may see: all of them for a CH leader, one
 * venue's for a manager. Open ones whatever their age, done ones from the last
 * sixty days, which is what the dials measure.
 */
export async function loadFollowups(
  venueId: string | null,
): Promise<Followup[]> {
  const since = new Date(
    Date.now() - DONE_WINDOW_DAYS * 86_400_000,
  ).toISOString();
  let query = db()
    .from("followups")
    .select(
      "id, venue_id, title, detail, assignee, due, needs_photo, photo_path, created_by, created_at, done_at, done_by, done_note, done_photo_path, ack_at, ack_by",
    )
    .eq("active", true)
    .or(`done_at.is.null,done_at.gte.${since}`)
    .order("due", { ascending: true })
    .limit(2000);
  if (venueId) query = query.eq("venue_id", venueId);
  const { data } = await query;
  const rows = (data ?? []) as Row[];

  const urls = await signedUrls(
    rows
      .flatMap((r) => [r.photo_path, r.done_photo_path])
      .filter((p): p is string => Boolean(p)),
  );

  const commentsOf = new Map<string, TaskComment[]>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data: commentRows } = await db()
      .from("followup_comments")
      .select("id, followup_id, body, author, created_at")
      .in("followup_id", ids.slice(i, i + 200))
      .order("created_at", { ascending: true });
    for (const c of (commentRows ?? []) as {
      id: string;
      followup_id: string;
      body: string;
      author: string;
      created_at: string;
    }[]) {
      const list = commentsOf.get(c.followup_id) ?? [];
      list.push({
        id: c.id,
        body: c.body,
        author: c.author,
        createdAt: c.created_at,
      });
      commentsOf.set(c.followup_id, list);
    }
  }

  return rows.map((r) => ({
    id: r.id,
    venueId: r.venue_id,
    title: r.title,
    detail: r.detail,
    assignee: r.assignee,
    due: r.due,
    doneAt: r.done_at,
    needsPhoto: r.needs_photo,
    photoUrl: r.photo_path ? (urls.get(r.photo_path) ?? null) : null,
    createdBy: r.created_by,
    createdAt: r.created_at,
    doneBy: r.done_by,
    doneNote: r.done_note,
    donePhotoUrl: r.done_photo_path
      ? (urls.get(r.done_photo_path) ?? null)
      : null,
    ackAt: r.ack_at,
    ackBy: r.ack_by,
    comments: commentsOf.get(r.id) ?? [],
  }));
}

/** Active venues for the location picker, by code. */
/**
 * Every venue a task can go to: the ones on the weekly board and the ones on
 * checklists. A venue can be on checklists without a weekly board (JNTS), and
 * its manager still gets tasks.
 */
export async function followupVenues(): Promise<VenueOption[]> {
  const { data } = await db()
    .from("venues")
    .select("id, code, name")
    .or("active.eq.true,close_active.eq.true")
    .order("code");
  return (data ?? []) as VenueOption[];
}

export type AssigneeBank = {
  /** Per venue: names used there before, then its managers. */
  byVenue: Record<string, string[]>;
};

/**
 * One clean spelling of a person's name. PIN labels carry roles two ways,
 * "Sergio Rosas · Ironside GM" and "Josh Villa (FSON manager)", and some are
 * all capitals or all lower case. Both tags come off and each word is
 * capitalised, so the box offers "Jason McLeod", never "JASON (ISFO manager)".
 */
export function tidyName(raw: string): string {
  const bare = raw
    .split("·")[0]
    .replace(/\([^)]*\)/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return bare
    .split(" ")
    .map((w) =>
      w === w.toLowerCase() || w === w.toUpperCase()
        ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
        : w,
    )
    .join(" ");
}

/** Add Task takes first and last, so the box only ever offers both. */
function isFullName(name: string): boolean {
  return name.split(" ").filter(Boolean).length >= 2;
}

/**
 * The names the assignee box offers, per location, so picking STOC suggests
 * the people who get STOC's tasks and nobody from anywhere else. Most used
 * there first, then that venue's managers by their PIN names. Picking from the
 * list instead of typing keeps one person to one spelling, which is what keeps
 * the by-assignee bars honest.
 */
export async function assigneeBank(): Promise<AssigneeBank> {
  const [{ data: used }, { data: pins }] = await Promise.all([
    db()
      .from("followups")
      .select("venue_id, assignee")
      .order("created_at", { ascending: false })
      .limit(2000),
    db().from("admin_pins").select("label, venue_id"),
  ]);

  const managers = new Map<string, string[]>();
  for (const p of (pins ?? []) as {
    label: string | null;
    venue_id: string | null;
  }[]) {
    const name = tidyName(p.label ?? "");
    if (!isFullName(name)) continue;
    if (p.venue_id) {
      const list = managers.get(p.venue_id) ?? [];
      list.push(name);
      managers.set(p.venue_id, list);
    }
  }

  const counts = new Map<string, Map<string, { label: string; n: number }>>();
  for (const r of (used ?? []) as { venue_id: string; assignee: string }[]) {
    const label = tidyName(r.assignee);
    if (!isFullName(label)) continue;
    const perVenue = counts.get(r.venue_id) ?? new Map();
    const key = label.toLowerCase();
    const hit = perVenue.get(key);
    if (hit) hit.n += 1;
    else perVenue.set(key, { label, n: 1 });
    counts.set(r.venue_id, perVenue);
  }

  const byVenue: Record<string, string[]> = {};
  const venueIds = new Set([...counts.keys(), ...managers.keys()]);
  for (const venueId of venueIds) {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (name: string) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(name);
    };
    [...(counts.get(venueId)?.values() ?? [])]
      .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
      .forEach((c) => push(c.label));
    (managers.get(venueId) ?? []).forEach(push);
    byVenue[venueId] = out.slice(0, 40);
  }
  return { byVenue };
}

/**
 * Suggestions for one venue only: names used there before, then its managers.
 * Never another location's names, so STOC's box only offers STOC's people.
 */
export function namesFor(bank: AssigneeBank, venueId: string): string[] {
  return bank.byVenue[venueId] ?? [];
}

/**
 * Open and overdue counts for one venue, for the banner on its screens, or
 * for every venue when venueId is null (a CH leader's home).
 */
export async function openFollowupCounts(
  venueId: string | null,
  today: string,
): Promise<{ open: number; overdue: number }> {
  let query = db()
    .from("followups")
    .select("due")
    .eq("active", true)
    .is("done_at", null);
  if (venueId) query = query.eq("venue_id", venueId);
  const { data } = await query;
  const rows = (data ?? []) as { due: string }[];
  return {
    open: rows.length,
    overdue: rows.filter((r) => r.due < today).length,
  };
}

export type OpenTaskLine = {
  id: string;
  title: string;
  assignee: string;
  due: string;
  daysLate: number;
};

/**
 * The open tasks themselves for one venue, oldest due first, for the venue's
 * own screens. A count with a link was easy to walk past; the lines are what
 * the assignee needs to see every time the screen opens.
 */
export async function openFollowupsForVenue(
  venueId: string,
  today: string,
): Promise<OpenTaskLine[]> {
  const { data } = await db()
    .from("followups")
    .select("id, title, assignee, due")
    .eq("venue_id", venueId)
    .eq("active", true)
    .is("done_at", null)
    .order("due", { ascending: true })
    .limit(50);
  return (
    (data ?? []) as {
      id: string;
      title: string;
      assignee: string;
      due: string;
    }[]
  ).map((r) => ({
    ...r,
    daysLate: Math.max(
      0,
      Math.round(
        (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.due}T00:00:00Z`)) /
          86_400_000,
      ),
    ),
  }));
}
