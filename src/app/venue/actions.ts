"use server";

import { revalidatePath } from "next/cache";

import { docPath, photoPath } from "@/lib/photos";
import { getSession, mayReachVenue } from "@/lib/session";
import { newestWeek } from "@/lib/reset-gate";
import { ITEM_COLUMNS, housesFor, resetGradesFor } from "@/lib/status";
import { PHOTO_BUCKET, db } from "@/lib/supabase";
import { HOUSES, type House, type Item } from "@/lib/types";
import {
  filingClosedUntil,
  filingWeekStart,
  mostRecentCompletedWeek,
} from "@/lib/week";

export type SubmitState = { error: string | null; ok?: boolean };

export type UploadTarget = { path: string; signedUrl: string; token: string };

export type UploadTargets = {
  error: string | null;
  after?: UploadTarget;
  before?: UploadTarget;
};

const MAX_COMMENT_LENGTH = 2000;
const MAX_NAME_LENGTH = 120;


/**
 * The refusal every filing action gives between the deadline and midnight.
 * Said once here so the three of them cannot drift apart.
 */
const FILING_CLOSED =
  "Filing is closed until Friday. This week is with the graders, and anything not graded needs new photos next week.";

/**
 * The item, if this session may work on it and it is still active.
 *
 * A leader may work on their own venue's items; an admin may work on any.
 * Admins were previously refused outright, which made the setup flow on the
 * admin page dead-end at a redirect — and the rule has always been that admin
 * and venue differ only in who can approve.
 *
 * The venue is read from the item itself, never from the request.
 */
async function ownedItem(itemId: string) {
  const session = await getSession();
  if (!session) return null;

  const { data } = await db()
    .from("items")
    .select(ITEM_COLUMNS)
    .eq("id", itemId)
    .eq("active", true)
    .maybeSingle();

  const item = (data as Item | null) ?? null;
  if (!item) return null;
  // Written as `role === "leader"`, this let a manager — who is not a leader
  // and not an admin — through to every venue's board, which is the whole
  // thing the manager level exists to stop.
  if (!mayReachVenue(session, item.venue_id)) return null;
  return item;
}

/**
 * Whether this week's entry on an item has been approved.
 *
 * Once a week is approved, only an admin changes its photos. A leader could
 * otherwise swap the approved picture, or file a second entry over it, and
 * the board would show a photo nobody signed off on (decided 2026-12-19).
 */
async function approvedThisWeek(itemId: string, weekStart: string) {
  const { data } = await db()
    .from("submissions")
    .select("review")
    .eq("item_id", itemId)
    .eq("week_start", weekStart)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data as { review: string }[] | null)?.[0]?.review === "approved";
}

const APPROVED_PHOTO_LOCKED =
  "This week is approved. Only an admin can change its photos now.";

async function venueCode(venueId: string): Promise<string> {
  const { data } = await db()
    .from("venues")
    .select("code")
    .eq("id", venueId)
    .maybeSingle();
  return (data as { code: string } | null)?.code ?? "unknown";
}

/**
 * Hands the browser short-lived, path-scoped upload URLs so the photo goes
 * straight to storage.
 *
 * Photos used to travel through the server action as form data, which meant a
 * multi-hundred-KB body crossing the serverless boundary on every submit — the
 * thing most likely to fail on a phone, and the hardest to diagnose when it
 * did. The browser now PUTs the file to Supabase directly and the action only
 * ever carries text.
 *
 * The paths are generated here, not accepted from the client, so a signed URL
 * can only ever write to this item's folder.
 */
export async function createUploadTargets(
  itemId: string,
  includeBefore: boolean,
): Promise<UploadTargets> {
  if (filingClosedUntil()) return { error: FILING_CLOSED };

  const item = await ownedItem(itemId);
  if (!item) return { error: "That item is no longer available." };

  const code = await venueCode(item.venue_id);
  const weekStart = filingWeekStart();

  async function sign(suffix: string): Promise<UploadTarget | null> {
    const path = photoPath(code, item!.id, suffix);
    const { data, error } = await db()
      .storage.from(PHOTO_BUCKET)
      .createSignedUploadUrl(path);
    if (error || !data) return null;
    return { path, signedUrl: data.signedUrl, token: data.token };
  }

  const after = await sign(weekStart);
  if (!after) return { error: "Couldn't start the upload. Try again." };

  if (!includeBefore) return { error: null, after };

  const before = await sign(`${weekStart}-before`);
  if (!before) return { error: "Couldn't start the upload. Try again." };

  return { error: null, after, before };
}

/**
 * The document equivalent of createUploadTargets: a signed URL the browser PUTs
 * a PDF straight to, scoped to this item's folder.
 *
 * Separate from the photo targets because the two are alternatives — a leader
 * files a photo or a document, never both — and the path has to end `.pdf` so
 * the proof reads back as a document rather than an image. The path is minted
 * here, never taken from the client, exactly as the photo path is.
 */
export async function createDocUploadTarget(
  itemId: string,
): Promise<{ error: string | null; doc?: UploadTarget }> {
  if (filingClosedUntil()) return { error: FILING_CLOSED };

  const item = await ownedItem(itemId);
  if (!item) return { error: "That item is no longer available." };

  const code = await venueCode(item.venue_id);
  const path = docPath(code, item.id, filingWeekStart());
  const { data, error } = await db()
    .storage.from(PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) return { error: "Couldn't start the upload. Try again." };
  return { error: null, doc: { path, signedUrl: data.signedUrl, token: data.token } };
}

/**
 * Records the submission. Text only — the photos are already in storage by the
 * time this runs, and the paths are re-derived against this item so a tampered
 * path can't point somewhere else.
 */
export async function submitItem(
  _prev: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  const itemId = String(formData.get("itemId") ?? "");
  const comment = String(formData.get("comment") ?? "").trim();
  const author = String(formData.get("author") ?? "").trim();
  const assistedRaw = String(formData.get("assistedBy") ?? "").trim();
  const assistedBy = assistedRaw || null;
  const progress = String(formData.get("progress") ?? "");
  const photoUrl = String(formData.get("photoPath") ?? "").trim();
  const docUrl = String(formData.get("docPath") ?? "").trim();
  const beforeRaw = String(formData.get("beforePhotoPath") ?? "").trim();

  if (progress !== "done" && progress !== "another_cycle") {
    return { error: "Say whether this is done or needs another cycle." };
  }
  if (!author) return { error: "Say who wrote this update." };
  if (author.length > MAX_NAME_LENGTH)
    return { error: "That name is too long." };
  if (assistedBy && assistedBy.length > MAX_NAME_LENGTH) {
    return { error: "That assisted-by list is too long." };
  }
  if (!comment) return { error: "A comment is required." };
  if (comment.length > MAX_COMMENT_LENGTH) {
    return { error: "That comment is too long." };
  }
  // Proof of one kind or the other. A photo or a document, never neither.
  if (!photoUrl && !docUrl) {
    return { error: "A photo or document is required." };
  }
  if (filingClosedUntil()) return { error: FILING_CLOSED };

  const item = await ownedItem(itemId);
  if (!item) return { error: "That item is no longer available." };

  // A path is only accepted if it sits inside this item's own folder.
  const prefix = `${await venueCode(item.venue_id)}/${item.id}/`;
  if (photoUrl && !photoUrl.startsWith(prefix)) {
    return { error: "Something went wrong. Try again." };
  }
  if (docUrl && !docUrl.startsWith(prefix)) {
    return { error: "Something went wrong. Try again." };
  }
  const beforePhotoUrl = beforeRaw || null;
  if (beforePhotoUrl && !beforePhotoUrl.startsWith(prefix)) {
    return { error: "Something went wrong. Try again." };
  }

  // Server time only: the client clock never decides which week this counts
  // for. And the week ends at the deadline, not at midnight on Sunday, so work
  // filed on a Friday counts toward the deadline it is actually preparing for
  // rather than the one that has already passed.
  const weekStart = filingWeekStart();

  const session = await getSession();
  if (session?.role !== "admin" && (await approvedThisWeek(item.id, weekStart))) {
    const orphans = [photoUrl, docUrl, beforePhotoUrl].filter(Boolean) as string[];
    if (orphans.length) await db().storage.from(PHOTO_BUCKET).remove(orphans);
    return { error: APPROVED_PHOTO_LOCKED };
  }

  const { error: insertError } = await db().from("submissions").insert({
    item_id: item.id,
    week_start: weekStart,
    photo_url: photoUrl || null,
    doc_url: docUrl || null,
    before_photo_url: beforePhotoUrl,
    comment,
    author,
    assisted_by: assistedBy,
    progress,
  });

  if (insertError) {
    // Don't leave orphaned objects behind in storage.
    const orphans = [photoUrl, docUrl, beforePhotoUrl].filter(
      (path): path is string => Boolean(path),
    );
    if (orphans.length) {
      await db().storage.from(PHOTO_BUCKET).remove(orphans);
    }
    return { error: "Could not save that. Try again." };
  }

  revalidatePath("/venue");
  revalidatePath(`/venue/item/${item.id}`);
  // Navigation happens on the client: redirect() throwing out of an action
  // dispatched from useActionState is exactly the kind of failure that shows a
  // blank error screen with nothing to diagnose.
  return { error: null, ok: true };
}

/**
 * Amends this week's entry in place.
 *
 * Everything here used to be append-only, so fixing a typo meant re-typing the
 * comment, re-picking both photos, and ending up with two entries under the
 * same week — which reads in the history as two separate weeks of work. A
 * leader described exactly that. Correcting a record you just wrote is not a
 * second week of work and should not look like one.
 *
 * Only the newest entry of the current week, and only while it is pending or
 * already approved. Photos are optional: leave them alone and the existing
 * ones stay. An amended entry that had been approved goes back to pending —
 * the admin approved what it said before, not what it says now.
 *
 * A sent-back entry is deliberately not editable. That flow already asks for a
 * fresh photo and comment, and quietly editing the rejected one past a review
 * is not the same thing.
 */
export async function editSubmission(
  _prev: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  const submissionId = String(formData.get("submissionId") ?? "");
  const comment = String(formData.get("comment") ?? "").trim();
  const author = String(formData.get("author") ?? "").trim();
  const assistedRaw = String(formData.get("assistedBy") ?? "").trim();
  const assistedBy = assistedRaw || null;
  const progress = String(formData.get("progress") ?? "");
  const photoUrl = String(formData.get("photoPath") ?? "").trim();
  const docUrl = String(formData.get("docPath") ?? "").trim();
  const beforeRaw = String(formData.get("beforePhotoPath") ?? "").trim();
  const dropBefore = String(formData.get("dropBefore") ?? "") === "true";

  if (progress !== "done" && progress !== "another_cycle") {
    return { error: "Say whether this is done or needs another cycle." };
  }
  if (!author) return { error: "Say who wrote this update." };
  if (author.length > MAX_NAME_LENGTH)
    return { error: "That name is too long." };
  if (assistedBy && assistedBy.length > MAX_NAME_LENGTH) {
    return { error: "That assisted-by list is too long." };
  }
  if (!comment) return { error: "A comment is required." };
  if (comment.length > MAX_COMMENT_LENGTH) {
    return { error: "That comment is too long." };
  }
  if (filingClosedUntil()) return { error: FILING_CLOSED };

  const { data: row } = await db()
    .from("submissions")
    .select(
      "id, item_id, week_start, photo_url, doc_url, before_photo_url, review",
    )
    .eq("id", submissionId)
    .maybeSingle();

  const existing = row as {
    id: string;
    item_id: string;
    week_start: string;
    photo_url: string | null;
    doc_url: string | null;
    before_photo_url: string | null;
    review: string;
  } | null;
  if (!existing) return { error: "That entry is no longer available." };

  const item = await ownedItem(existing.item_id);
  if (!item) return { error: "That item is no longer available." };

  if (existing.week_start !== filingWeekStart()) {
    return { error: "Only this week's entry can be edited." };
  }
  if (existing.review === "sent_back") {
    return { error: "That entry was sent back. Submit a new one instead." };
  }

  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const changesFiles = Boolean(photoUrl || docUrl || beforeRaw || dropBefore);
  if (existing.review === "approved" && changesFiles && !isAdmin) {
    const orphans = [photoUrl, docUrl, beforeRaw].filter(Boolean) as string[];
    if (orphans.length) await db().storage.from(PHOTO_BUCKET).remove(orphans);
    return { error: APPROVED_PHOTO_LOCKED };
  }

  // Newest wins everywhere else in the app; editing an older entry of the same
  // week would change something no screen is showing.
  const { data: newest } = await db()
    .from("submissions")
    .select("id")
    .eq("item_id", item.id)
    .eq("week_start", existing.week_start)
    .order("created_at", { ascending: false })
    .limit(1);
  if ((newest as { id: string }[] | null)?.[0]?.id !== existing.id) {
    return { error: "A newer entry has been added. Edit that one instead." };
  }

  const prefix = `${await venueCode(item.venue_id)}/${item.id}/`;
  if (photoUrl && !photoUrl.startsWith(prefix)) {
    return { error: "Something went wrong. Try again." };
  }
  if (docUrl && !docUrl.startsWith(prefix)) {
    return { error: "Something went wrong. Try again." };
  }
  if (beforeRaw && !beforeRaw.startsWith(prefix)) {
    return { error: "Something went wrong. Try again." };
  }

  const nextBefore = dropBefore ? null : beforeRaw || existing.before_photo_url;

  const { error: updateError } = await db()
    .from("submissions")
    .update({
      comment,
      author,
      assisted_by: assistedBy,
      progress,
      photo_url: photoUrl || existing.photo_url,
      doc_url: docUrl || existing.doc_url,
      before_photo_url: nextBefore,
      // Back to pending only if it had been approved — the admin signed off on
      // what this said before. Not when an admin makes the change: the person
      // who approves is the one changing it.
      ...(existing.review === "approved" && !isAdmin
        ? { review: "pending", reviewed_at: null }
        : {}),
    })
    .eq("id", existing.id);

  if (updateError) {
    // The new files are already up; drop them rather than leave them orphaned.
    const orphans = [photoUrl, docUrl, beforeRaw].filter(Boolean) as string[];
    if (orphans.length) {
      await db().storage.from(PHOTO_BUCKET).remove(orphans);
    }
    return { error: "Could not save that. Try again." };
  }

  // Replaced proof is dead the moment the row stops pointing at it.
  const replaced = [
    photoUrl && existing.photo_url !== photoUrl ? existing.photo_url : null,
    docUrl && existing.doc_url !== docUrl ? existing.doc_url : null,
    existing.before_photo_url && existing.before_photo_url !== nextBefore
      ? existing.before_photo_url
      : null,
  ].filter(Boolean) as string[];
  if (replaced.length) {
    await db().storage.from(PHOTO_BUCKET).remove(replaced);
  }

  revalidatePath("/venue");
  revalidatePath(`/venue/item/${item.id}`);
  return { error: null, ok: true };
}

/**
 * The venue this session may clear, or null.
 *
 * A leader clears their own; an admin clears whichever venue they are looking
 * at. Same rule as item management — the venue owns its own list.
 */
async function ownedVenue(venueId: string): Promise<string | null> {
  const session = await getSession();
  return mayReachVenue(session, venueId) ? venueId : null;
}

/**
 * Deletes entries and the photographs they point at.
 *
 * Approved entries are skipped. Once an admin has signed off on a week, that
 * entry is the record of it, and a leader deleting their own record is the one
 * thing this product cannot allow. Everything still pending is fair game —
 * which is exactly the mess a first week of testing leaves behind.
 *
 * Returns how many went.
 */
async function purge(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;

  // Pending only. Approved work is the record of a signed-off week, and a
  // rejection is the instruction to do the job again — clearing either would
  // let a leader delete the very thing they owe.
  const { data } = await db()
    .from("submissions")
    .select("id, photo_url, before_photo_url, review")
    .in("id", ids)
    .is("cleared_at", null)
    .eq("review", "pending");

  const rows = (data ?? []) as {
    id: string;
    photo_url: string;
    before_photo_url: string | null;
    review: string;
  }[];
  if (rows.length === 0) return 0;

  // Stamped, not deleted. Every read filters on this, so the board, the
  // history and every score behave exactly as they would if the row were
  // gone — and the row is not gone. The photographs stay where they are and
  // age out on the same retention the rest of them use.
  await db()
    .from("submissions")
    .update({ cleared_at: new Date().toISOString() })
    .in(
      "id",
      rows.map((row) => row.id),
    );

  return rows.length;
}

/** Removes one entry a leader filed and did not mean to keep. */
export async function deleteSubmission(
  _prev: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  const submissionId = String(formData.get("submissionId") ?? "");
  if (!submissionId) return { error: "That entry is not available." };

  const { data } = await db()
    .from("submissions")
    .select("id, item_id, review")
    .eq("id", submissionId)
    .maybeSingle();
  const row = data as { id: string; item_id: string; review: string } | null;
  if (!row) return { error: "That entry is not available." };

  const item = await ownedItem(row.item_id);
  if (!item) return { error: "That entry is not available." };
  if (row.review === "approved") {
    return { error: "That one is approved. Ask an admin to change it." };
  }
  if (row.review === "sent_back") {
    return {
      error:
        "That one was sent back. File a new photo to replace it — clearing it would take away what you have to redo.",
    };
  }

  const gone = await purge([row.id]);
  if (gone === 0) return { error: "Could not delete that. Try again." };

  revalidatePath("/venue");
  revalidatePath(`/venue/item/${row.item_id}`);
  revalidatePath("/board");
  return { error: null, ok: true };
}

/**
 * Clears everything this venue has filed that nobody has approved yet.
 *
 * The button a first week needs. A new leader's first act is to test with
 * whatever is in front of them, and until now the only way to undo that lived
 * on an admin screen they cannot open — so the mess stayed on their board and
 * they had to ask someone to remove it.
 */
export async function clearUnapproved(
  _prev: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  const venueId = await ownedVenue(String(formData.get("venueId") ?? ""));
  if (!venueId) return { error: "That venue is not available." };

  // Retired items too: their entries are just as much a leftover test.
  const { data: items } = await db()
    .from("items")
    .select("id")
    .eq("venue_id", venueId);
  const itemIds = ((items ?? []) as { id: string }[]).map((row) => row.id);
  if (itemIds.length === 0) return { error: null, ok: true };

  const { data: subs } = await db()
    .from("submissions")
    .select("id")
    .in("item_id", itemIds)
    .eq("review", "pending");

  await purge(((subs ?? []) as { id: string }[]).map((row) => row.id));

  revalidatePath("/venue");
  revalidatePath("/board");
  revalidatePath(`/board/${venueId}`);
  return { error: null, ok: true };
}

/**
 * Clears every finished task off the board.
 *
 * Monday's move. A task that has been signed off is done — the job happened,
 * it was photographed, an admin agreed — and the only thing left is to take it
 * off so the slot can hold the next job. Doing that one task at a time, buried
 * on each item's own screen, is how a board ends up ten-deep in finished work
 * and reading 0/10 on a Monday morning.
 *
 * Retire, not delete: the week it was part of keeps every photograph and
 * comment, which is the entire record this thing exists to build.
 */
export async function clearApproved(
  _prev: SubmitState,
  formData: FormData,
): Promise<SubmitState> {
  const venueId = await ownedVenue(String(formData.get("venueId") ?? ""));
  if (!venueId) return { error: "That venue is not available." };

  // Whoever resets signs off on it. A board changing shape is the one action
  // here that nobody can see the author of afterwards — the tasks are simply
  // gone from the grid — so the name is taken at the point of doing it.
  const by = String(formData.get("by") ?? "").trim();
  if (!by) return { error: "Say who is resetting the board." };
  if (by.length > MAX_NAME_LENGTH) return { error: "That name is too long." };

  // The gate, enforced here and not only by hiding the button: a venue may not
  // clear its board until the finished week has been graded.
  //
  // Per house, on the same rule the screen uses, so the button and the action
  // cannot disagree. They did: this read the grade with `maybeSingle`, written
  // when a week had exactly one grade row per venue. Once each house got its
  // own row, every venue that runs both returned two, PostgREST refused to
  // collapse them into one object, and the null it returned instead was read
  // as "not graded" — so sixteen of twenty-one venues were told the week had
  // not been graded by a screen that was naming both the people who graded it.
  // The five venues with a single house kept resetting normally, which is why
  // it looked like nobody wanted to.
  // One house at a time, so a dining room graded this week can clear its own
  // finished work without waiting on a kitchen grade that never came. A single
  // missing grade used to freeze the whole board, with the leader no way to act
  // and only an admin able to unfreeze it. Named house clears itself on its own
  // grade; no house named is the old whole-venue reset, kept for the callers
  // that still send none, and it still needs every house it owes graded.
  const requestedHouse = String(formData.get("house") ?? "").trim();
  const house: House | null =
    requestedHouse === "FOH" || requestedHouse === "HOH"
      ? requestedHouse
      : null;

  // The grade has to cover the week the work was filed in, or any week since,
  // not only the week that most recently finished. A kitchen whose ten were
  // approved and graded, and that never reset, was asked every week after for
  // a grade on a week it had filed nothing in. The rule is in reset-gate.ts
  // and is read through the same function the screen uses.
  const gradedWeek = mostRecentCompletedWeek();
  const { data: venueRow } = await db()
    .from("venues")
    .select("houses")
    .eq("id", venueId)
    .maybeSingle();
  const owed = housesFor(
    { houses: (venueRow as { houses: House[] } | null)?.houses ?? HOUSES },
    gradedWeek,
  );
  const target = house ? owed.filter((h) => h === house) : owed;
  if (house && target.length === 0) {
    // A house the venue does not run, or one that does not count this week.
    return { error: "Nothing to reset there." };
  }

  const { data: items } = await db()
    .from("items")
    .select("id, house")
    .eq("venue_id", venueId)
    .eq("active", true);
  const mine = ((items ?? []) as { id: string; house: House }[]).filter(
    (row) => (house ? row.house === house : true),
  );
  const itemIds = mine.map((row) => row.id);

  const { data: subs } =
    itemIds.length === 0
      ? { data: [] }
      : await db()
          .from("submissions")
          .select("item_id, review, week_start, created_at")
          .in("item_id", itemIds)
          .is("cleared_at", null)
          .order("created_at", { ascending: false });

  // Newest per task decides it. An older approval that a later photograph has
  // already replaced is not the state of the task.
  const newest = new Map<string, { review: string; week_start: string }>();
  for (const row of (subs ?? []) as {
    item_id: string;
    review: string;
    week_start: string;
  }[]) {
    if (!newest.has(row.item_id)) newest.set(row.item_id, row);
  }

  // Approved only. Anything sent back stays put and stays locked — a task the
  // admin rejected is the one thing a reset must not be able to make disappear.
  const finished = mine.filter(
    (row) => newest.get(row.id)?.review === "approved",
  );

  // The newest week each house's finished work was filed in, which is the
  // week its grade has to cover.
  const workWeeks = new Map<House, string | null>(
    HOUSES.map((h) => [
      h,
      newestWeek(
        finished
          .filter((row) => row.house === h)
          .map((row) => newest.get(row.id)!.week_start),
      ),
    ]),
  );
  const grades = await resetGradesFor(venueId, gradedWeek, workWeeks);
  if (!target.every((h) => grades.has(h))) {
    return { error: "That week has not been graded yet." };
  }

  if (finished.length === 0) return { error: null, ok: true };

  await db()
    .from("items")
    .update({ active: false })
    .in(
      "id",
      finished.map((row) => row.id),
    );

  revalidatePath("/venue");
  revalidatePath("/board");
  revalidatePath(`/board/${venueId}`);
  return { error: null, ok: true };
}
