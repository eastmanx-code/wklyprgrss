"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { cleanTitle, dueFor, isPriority } from "@/lib/handyman-math";
import {
  endBeast,
  endHandymanSession,
  grantBeast,
  handymanViewer,
  isBeastPin,
  mayBeast,
  startHandymanSession,
  type HandymanViewer,
} from "@/lib/handyman-session";
import { pinHolder } from "@/lib/admin-pin";
import { fullNameProblem } from "@/lib/name";
import {
  pinMatches,
  startAdminSession,
  startManagerSession,
} from "@/lib/session";
import { PHOTO_BUCKET, db } from "@/lib/supabase";
import { todayPacific } from "@/lib/walkthroughs";

/**
 * HANDYMAN: the things to fix at each venue, and Ruben's list to fix them
 * from. Everyone signed in sees every venue, adds, and marks done, the same as
 * Ruben. A CH leader also escalates and removes.
 */

export type ActionState = { error: string | null; ok?: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TITLE = 300;
const MAX_NOTE = 500;
const MAX_NAME = 80;
const TRADES = [
  "handyman",
  "plumbing",
  "electrical",
  "refrigeration",
  "cleaning",
];

function clean(value: FormDataEntryValue | null): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function refresh() {
  revalidatePath("/handyman");
}

type Row = {
  id: string;
  venue_id: string;
  done_at: string | null;
  active: boolean;
  source: string;
  source_ref: string | null;
};

async function loadRow(id: string): Promise<Row | null> {
  if (!UUID.test(id)) return null;
  const { data } = await db()
    .from("handyman_items")
    .select("id, venue_id, done_at, active, source, source_ref")
    .eq("id", id)
    .maybeSingle();
  const row = data as Row | null;
  return row && row.active ? row : null;
}

type EventKind =
  | "added"
  | "done"
  | "reopened"
  | "escalated"
  | "bumped"
  | "removed"
  | "answered"
  | "edited"
  | "comment";

/**
 * The history row. Written after every change and never edited, so a reopen
 * or a remove never loses who did what before it.
 */
async function logEvent(
  itemId: string,
  kind: EventKind,
  actor: string,
  note: string | null = null,
  photoPath: string | null = null,
) {
  await db()
    .from("handyman_events")
    .insert({
      item_id: itemId,
      kind,
      actor,
      note: note || null,
      photo_path: photoPath || null,
    });
}

/** A name for the history when none was typed: the role, never blank. */
function actorOf(who: HandymanViewer, given: string): string {
  if (who.viewer === "handyman") return who.name;
  if (given && given.length <= MAX_NAME && !fullNameProblem(given))
    return given;
  return who.viewer === "admin" ? "CH leader" : "Venue staff";
}

/** B's own PIN may mark a job done without a photo. Everyone else needs one. */
async function photoOptional(who: HandymanViewer): Promise<boolean> {
  return who.viewer === "admin" && (await mayBeast());
}

/** B, when his own PIN closes a job in one tap without typing his name. */
const B_NAME = "Brian Eastman";

/** Who marked it done: a typed name if there is one, else B on his own PIN. */
async function doneByName(
  who: HandymanViewer,
  given: string,
): Promise<string | null> {
  const named = doerName(who, given);
  if (named) return named;
  return (await photoOptional(who)) ? B_NAME : null;
}

/** Who did it: Ruben by his PIN, anyone else by the full name they give. */
function doerName(who: HandymanViewer, given: string): string | null {
  if (who.viewer === "handyman") return who.name;
  if (!given || given.length > MAX_NAME || fullNameProblem(given)) return null;
  return given;
}

/*
 * A job that came from a walkthrough is one job on two pages. Done here signs
 * the walkthrough item off; reopened here reopens it. The walkthrough page does
 * the same back (app/walkthroughs/actions.ts).
 */
async function walkPropertyOf(commitmentId: string): Promise<string | null> {
  const { data } = await db()
    .from("walk_commitments")
    .select("walkthroughs(property_id)")
    .eq("id", commitmentId)
    .maybeSingle();
  const w = (
    data as {
      walkthroughs: { property_id: string } | { property_id: string }[] | null;
    } | null
  )?.walkthroughs;
  const one = Array.isArray(w) ? w[0] : w;
  return one?.property_id ?? null;
}

async function signWalkFromHandyman(
  row: Row,
  by: string,
  note: string | null,
  photoPath: string | null,
) {
  if (row.source !== "walk" || !row.source_ref || !UUID.test(row.source_ref))
    return;
  const { data } = await db()
    .from("walk_commitments")
    .update({
      signed_at: new Date().toISOString(),
      signed_by: by.slice(0, 80),
      note: note ? note.slice(0, 1000) : "Done on HANDYMAN.",
    })
    .eq("id", row.source_ref)
    .is("signed_at", null)
    .select("id");
  if (!data || data.length === 0) return;
  if (photoPath) {
    await db()
      .from("walk_photos")
      .insert({
        commitment_id: row.source_ref,
        path: photoPath,
        uploaded_by: by.slice(0, 80),
      });
  }
  const propertyId = await walkPropertyOf(row.source_ref);
  if (propertyId) {
    await db()
      .from("walk_events")
      .insert({
        property_id: propertyId,
        commitment_id: row.source_ref,
        kind: "signed",
        actor: by.slice(0, 80),
        detail: "from HANDYMAN",
      });
    revalidatePath("/walkthroughs");
  }
}

async function reopenWalkFromHandyman(row: Row, by: string) {
  if (row.source !== "walk" || !row.source_ref || !UUID.test(row.source_ref))
    return;
  await db()
    .from("walk_commitments")
    .update({
      signed_at: null,
      signed_by: null,
      reopened_at: new Date().toISOString(),
      reopened_by: by.slice(0, 80),
    })
    .eq("id", row.source_ref);
  const propertyId = await walkPropertyOf(row.source_ref);
  if (propertyId) {
    await db()
      .from("walk_events")
      .insert({
        property_id: propertyId,
        commitment_id: row.source_ref,
        kind: "reopened",
        actor: by.slice(0, 80),
        detail: "from HANDYMAN",
      });
    revalidatePath("/walkthroughs");
  }
}

/**
 * The HANDYMAN door. Ruben's PIN opens HANDYMAN and nothing else. A CH
 * leader's or a venue manager's PIN works here too, opens their usual
 * session, and lands back on HANDYMAN.
 */
export async function handymanSignIn(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const pin = clean(formData.get("pin"));
  if (!pin) return { error: "Enter your PIN." };
  const { data } = await db()
    .from("handyman_pins")
    .select("pin, label")
    .eq("active", true);
  const hit = ((data ?? []) as { pin: string; label: string }[]).find((r) =>
    pinMatches(pin, r.pin),
  );
  if (hit) {
    await startHandymanSession(hit.label);
    redirect("/handyman");
  }
  const holder = await pinHolder(pin);
  if (!holder) return { error: "That PIN didn't work." };
  await endBeast();
  if (holder.kind === "manager") await startManagerSession(holder.venueId);
  else {
    await startAdminSession(holder.house);
    if (await isBeastPin(pin)) await grantBeast();
  }
  redirect("/handyman");
}

export async function handymanSignOut() {
  await endHandymanSession();
  redirect("/handyman/login");
}

/** Where a photo goes, minted before it is taken. */
export async function handymanUploadTarget(
  id: string,
  kind: "ask" | "done",
): Promise<{ error: string | null; path?: string; signedUrl?: string }> {
  if (!UUID.test(id)) return { error: "Something went wrong. Try again." };
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };
  const path = `handyman/${kind}/${id}-${Date.now()}.jpg`;
  const { data, error } = await db()
    .storage.from(PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) return { error: "Could not start the upload." };
  return { error: null, path, signedUrl: data.signedUrl };
}

/** Add one: where, what, how urgent, and a photo if there is one. */
export async function addHandymanItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };

  const id = clean(formData.get("id"));
  const venueId = clean(formData.get("venueId"));
  const title = cleanTitle(String(formData.get("title") ?? ""));
  const priority = clean(formData.get("priority"));
  const photoPath = clean(formData.get("photoPath"));
  const trade = clean(formData.get("trade")) || "handyman";
  const locationDetail =
    clean(formData.get("where")).slice(0, MAX_TITLE) || null;
  const requestedBy = doerName(who, clean(formData.get("requestedBy")));

  if (!UUID.test(id)) return { error: "Something went wrong. Try again." };
  if (!UUID.test(venueId)) return { error: "Pick a location." };
  if (!title) return { error: "Say what needs fixing." };
  if (title.length > MAX_TITLE) return { error: "Keep it shorter." };
  if (!isPriority(priority)) return { error: "Pick how urgent it is." };
  if (!TRADES.includes(trade)) return { error: "Pick what kind of job it is." };
  // Ruben never does plumbing, electrical, HVAC or refrigeration (B, Dec 28).
  // Edit can still tag an existing job that way, so it shows as not
  // handyman work.
  if (["plumbing", "electrical", "refrigeration"].includes(trade)) {
    return {
      error:
        "Ruben does not do plumbing, electrical, HVAC or refrigeration. Call the vendor in your venue's mainframe.",
    };
  }
  if (!requestedBy) {
    return { error: "Your first and last name, so Ruben knows who asked." };
  }
  if (photoPath && !photoPath.startsWith(`handyman/ask/${id}-`)) {
    return { error: "That photo did not upload. Try again." };
  }

  const { data: venue } = await db()
    .from("venues")
    .select("id")
    .eq("id", venueId)
    .maybeSingle();
  if (!venue) return { error: "That venue is not available." };

  const { error } = await db()
    .from("handyman_items")
    .insert({
      id,
      venue_id: venueId,
      title,
      priority,
      due: dueFor(priority, todayPacific()),
      photo_paths: photoPath ? [photoPath] : [],
      requested_by: requestedBy,
      source: "app",
      first_flagged: todayPacific(),
      trade,
      location_detail: locationDetail,
    });
  if (error) return { error: "Could not add that. Try again." };
  await logEvent(id, "added", requestedBy, null, photoPath || null);
  refresh();
  return { error: null, ok: true };
}

/** Anyone: it's fixed. A photo of it fixed when there is one. */
export async function markHandymanDone(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };
  const doneBy = await doneByName(who, clean(formData.get("doneBy")));
  if (!doneBy)
    return { error: "Your first and last name, so we know who fixed it." };
  const id = clean(formData.get("id"));
  const note = String(formData.get("note") ?? "").trim();
  const photoPath = clean(formData.get("photoPath"));
  const row = await loadRow(id);
  if (!row || row.done_at) return { error: "That item is not open." };
  if (note.length > MAX_NOTE) return { error: "Keep the note shorter." };
  if (photoPath && !photoPath.startsWith(`handyman/done/${id}-`)) {
    return { error: "That photo did not upload. Try again." };
  }
  // Every Done stands on a photo of the job fixed (B, Dec 28). B's own PIN
  // can close one without, for jobs he saw done himself.
  if (!photoPath && !(await photoOptional(who))) {
    return { error: "Add a photo of it fixed first." };
  }
  const { error } = await db()
    .from("handyman_items")
    .update({
      done_at: new Date().toISOString(),
      done_by: doneBy,
      done_note: note || null,
      done_photo_path: photoPath || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .is("done_at", null);
  if (error) return { error: "Could not save that. Try again." };
  await logEvent(id, "done", doneBy, note || null, photoPath || null);
  await signWalkFromHandyman(row, doneBy, note || null, photoPath || null);
  refresh();
  return { error: null, ok: true };
}

/** Not fixed after all. Anyone puts it back on the list. */
export async function reopenHandymanItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };
  const row = await loadRow(clean(formData.get("id")));
  if (!row || !row.done_at) return { error: "That item is not done." };
  const { error } = await db()
    .from("handyman_items")
    .update({
      done_at: null,
      done_by: null,
      done_note: null,
      done_photo_path: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) return { error: "Could not reopen that. Try again." };
  const reopenedBy = actorOf(who, clean(formData.get("by")));
  await logEvent(
    row.id,
    "reopened",
    reopenedBy,
    String(formData.get("note") ?? "")
      .trim()
      .slice(0, MAX_NOTE) || null,
  );
  await reopenWalkFromHandyman(row, reopenedBy);
  refresh();
  return { error: null, ok: true };
}

/**
 * BEAST PRIORITY, B's alone: this one jumps the line. Urgent from now, due
 * tomorrow, at the top of Ruben's list with the note saying why.
 */
export async function escalateHandymanItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (who?.viewer !== "admin" || !(await mayBeast())) {
    return { error: "Only B sets BEAST PRIORITY." };
  }
  const row = await loadRow(clean(formData.get("id")));
  if (!row || row.done_at) return { error: "That item is not open." };
  const note = String(formData.get("note") ?? "").trim();
  if (note.length > MAX_NOTE) return { error: "Keep the note shorter." };
  const { error } = await db()
    .from("handyman_items")
    .update({
      escalated_at: new Date().toISOString(),
      escalated_by: actorOf(who, clean(formData.get("by"))),
      escalation_note: note || null,
      priority: "urgent",
      due: dueFor("urgent", todayPacific()),
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) return { error: "Could not save that. Try again." };
  await logEvent(
    row.id,
    "escalated",
    actorOf(who, clean(formData.get("by"))),
    note || null,
  );
  refresh();
  return { error: null, ok: true };
}

/** Staff: still waiting. Counted, so a bumped item reads as bumped. */
export async function bumpHandymanItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who || who.viewer === "handyman") return { error: "Staff bump items." };
  const row = await loadRow(clean(formData.get("id")));
  if (!row || row.done_at) return { error: "That item is not open." };
  const { data } = await db()
    .from("handyman_items")
    .select("bump_count")
    .eq("id", row.id)
    .maybeSingle();
  const count = ((data as { bump_count: number } | null)?.bump_count ?? 0) + 1;
  const { error } = await db()
    .from("handyman_items")
    .update({
      bump_count: count,
      bumped_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) return { error: "Could not bump that. Try again." };
  await logEvent(row.id, "bumped", actorOf(who, clean(formData.get("by"))));
  refresh();
  return { error: null, ok: true };
}

/** Anyone's note on a job. It changes nothing on the job: it goes in History. */
export async function addHandymanComment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };
  const row = await loadRow(clean(formData.get("id")));
  if (!row) return { error: "That item is gone." };
  const note = String(formData.get("note") ?? "").trim();
  if (note.length < 2) return { error: "Write a comment first." };
  if (note.length > MAX_NOTE) return { error: "Keep it shorter." };
  const by = doerName(who, clean(formData.get("by")));
  if (!by)
    return { error: "Your first and last name, so we know who wrote it." };
  await logEvent(row.id, "comment", by, note);
  await db()
    .from("handyman_items")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", row.id);
  refresh();
  return { error: null, ok: true };
}

/** A CH leader's: take one off the list (a duplicate, or not a handyman job). */
export async function removeHandymanItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (who?.viewer !== "admin") return { error: "CH leaders remove items." };
  const row = await loadRow(clean(formData.get("id")));
  if (!row) return { error: "That item is gone already." };
  const { error } = await db()
    .from("handyman_items")
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("id", row.id);
  if (error) return { error: "Could not remove that. Try again." };
  await logEvent(row.id, "removed", actorOf(who, clean(formData.get("by"))));
  refresh();
  return { error: null, ok: true };
}

/** B's: take BEAST PRIORITY back off. The priority and due date stay. */
export async function clearBeastPriority(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (who?.viewer !== "admin" || !(await mayBeast())) {
    return { error: "Only B sets BEAST PRIORITY." };
  }
  const row = await loadRow(clean(formData.get("id")));
  if (!row) return { error: "That item is gone." };
  const { error } = await db()
    .from("handyman_items")
    .update({
      escalated_at: null,
      escalated_by: null,
      escalation_note: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) return { error: "Could not save that. Try again." };
  await logEvent(
    row.id,
    "escalated",
    actorOf(who, clean(formData.get("by"))),
    "Taken off BEAST PRIORITY",
  );
  refresh();
  return { error: null, ok: true };
}

/** Anyone: the answer to a question B asked on an item. */
export async function answerHandymanQuestion(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };
  const row = await loadRow(clean(formData.get("id")));
  if (!row) return { error: "That item is gone." };
  const answer = String(formData.get("answer") ?? "").trim();
  if (answer.length < 2) return { error: "Write an answer first." };
  if (answer.length > MAX_NOTE) return { error: "Keep it shorter." };
  const by = doerName(who, clean(formData.get("by")));
  if (!by)
    return { error: "Your first and last name, so B knows who answered." };
  const { error } = await db()
    .from("handyman_items")
    .update({
      answer,
      answered_by: by,
      answered_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) return { error: "Could not save that. Try again." };
  await logEvent(row.id, "answered", by, answer);
  refresh();
  return { error: null, ok: true };
}

/** A CH Task assigned to Ruben, marked done from HANDYMAN. */
export async function completeRubenTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };
  const id = clean(formData.get("id"));
  if (!UUID.test(id)) return { error: "Something went wrong. Try again." };
  const doneBy = await doneByName(who, clean(formData.get("doneBy")));
  if (!doneBy)
    return { error: "Your first and last name, so we know who did it." };
  const note = String(formData.get("note") ?? "")
    .trim()
    .slice(0, MAX_NOTE);
  const photoPath = clean(formData.get("photoPath"));
  if (photoPath && !photoPath.startsWith(`handyman/done/${id}-`)) {
    return { error: "That photo did not upload. Try again." };
  }
  const { data: task } = await db()
    .from("followups")
    .select("id, needs_photo, done_at, active")
    .eq("id", id)
    .maybeSingle();
  const t = task as {
    needs_photo: boolean;
    done_at: string | null;
    active: boolean;
  } | null;
  if (!t || !t.active || t.done_at) return { error: "That task is not open." };
  if (!photoPath && !(await photoOptional(who))) {
    return { error: "Add a photo of it done first." };
  }
  const { error } = await db()
    .from("followups")
    .update({
      done_at: new Date().toISOString(),
      done_by: doneBy,
      done_note: note || null,
      done_photo_path: photoPath || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .is("done_at", null);
  if (error) return { error: "Could not save that. Try again." };
  refresh();
  revalidatePath("/tasks");
  return { error: null, ok: true };
}

/**
 * Anyone: fix a job's title, venue, urgency, trade, where exactly, or who is
 * on it. Every change is written to the history with the before and after.
 */
export async function editHandymanItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const who = await handymanViewer();
  if (!who) return { error: "Sign in first." };
  const id = clean(formData.get("id"));
  if (!UUID.test(id)) return { error: "Something went wrong. Try again." };
  const { data: current } = await db()
    .from("handyman_items")
    .select(
      "id, venue_id, title, priority, trade, location_detail, assignee, active",
    )
    .eq("id", id)
    .maybeSingle();
  const cur = current as {
    venue_id: string;
    title: string;
    priority: string;
    trade: string;
    location_detail: string | null;
    assignee: string | null;
    active: boolean;
  } | null;
  if (!cur || !cur.active) return { error: "That job is gone." };

  const title = cleanTitle(String(formData.get("title") ?? ""));
  const venueId = clean(formData.get("venueId"));
  const priority = clean(formData.get("priority"));
  const trade = clean(formData.get("trade"));
  const where = clean(formData.get("where")).slice(0, MAX_TITLE) || null;
  const assignee = clean(formData.get("assignee")).slice(0, MAX_NAME) || null;
  if (!title) return { error: "Say what needs fixing." };
  if (title.length > MAX_TITLE) return { error: "Keep it shorter." };
  if (!UUID.test(venueId)) return { error: "Pick a location." };
  if (!isPriority(priority)) return { error: "Pick how urgent it is." };
  if (!TRADES.includes(trade)) return { error: "Pick what kind of job it is." };

  const changes: string[] = [];
  const update: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (title !== cur.title) {
    changes.push(`title was "${cur.title}"`);
    update.title = title;
  }
  if (venueId !== cur.venue_id) {
    const { data: venue } = await db()
      .from("venues")
      .select("code")
      .eq("id", venueId)
      .maybeSingle();
    if (!venue) return { error: "That venue is not available." };
    changes.push(`moved to ${(venue as { code: string }).code}`);
    update.venue_id = venueId;
  }
  if (priority !== cur.priority) {
    changes.push(`urgency ${cur.priority} to ${priority}`);
    update.priority = priority;
    update.due = dueFor(priority, todayPacific());
  }
  if (trade !== cur.trade) {
    changes.push(`${cur.trade} to ${trade}`);
    update.trade = trade;
  }
  if (where !== cur.location_detail) {
    changes.push(where ? `where: ${where}` : "where cleared");
    update.location_detail = where;
  }
  if (assignee !== cur.assignee) {
    changes.push(assignee ? `with ${assignee}` : "nobody on it");
    update.assignee = assignee;
  }
  if (changes.length === 0) return { error: null, ok: true };

  const { error } = await db()
    .from("handyman_items")
    .update(update)
    .eq("id", id);
  if (error) return { error: "Could not save that. Try again." };
  await logEvent(
    id,
    "edited",
    actorOf(who, clean(formData.get("by"))),
    changes.join("; "),
  );
  refresh();
  return { error: null, ok: true };
}
