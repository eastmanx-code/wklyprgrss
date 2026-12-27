"use server";

import { revalidatePath } from "next/cache";

import { fullNameProblem } from "@/lib/name";
import { getSession, mayManage, mayReachVenue } from "@/lib/session";
import { PHOTO_BUCKET, db } from "@/lib/supabase";

/**
 * CH Tasks (followups in the database).
 *
 * Adding, editing, reassigning, cancelling and reopening are a CH leader's:
 * the admin PIN, which every CH leader holds. Marking done is the venue's: its
 * manager, for their own venue only, or any CH leader.
 */

export type ActionState = { error: string | null; ok?: boolean };

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TITLE = 300;
const MAX_DETAIL = 1000;
const MAX_ASSIGNEE = 80;
const MAX_NOTE = 500;

async function isLeader(): Promise<boolean> {
  return (await getSession())?.role === "admin";
}

function clean(value: FormDataEntryValue | null): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function validDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

function refresh() {
  revalidatePath("/tasks");
}

type OpenRow = { id: string; venue_id: string; needs_photo: boolean };

/** An open follow-up this session may mark done, or null. */
async function doable(id: string): Promise<OpenRow | null> {
  const session = await getSession();
  if (!mayManage(session)) return null;
  const { data } = await db()
    .from("followups")
    .select("id, venue_id, needs_photo, done_at, active")
    .eq("id", id)
    .maybeSingle();
  const row = data as
    | (OpenRow & { done_at: string | null; active: boolean })
    | null;
  if (!row || !row.active || row.done_at) return null;
  if (!mayReachVenue(session, row.venue_id)) return null;
  return row;
}

/**
 * A place for a photo, minted before it is taken so the picture goes straight
 * to storage and the action that writes the row only carries text. "ask" is
 * the leader's photo of what needs doing; "done" is the proof.
 */
export async function taskUploadTarget(
  id: string,
  kind: "ask" | "done",
): Promise<{ error: string | null; path?: string; signedUrl?: string }> {
  if (!UUID.test(id)) return { error: "Something went wrong. Try again." };
  if (kind === "ask") {
    if (!(await isLeader())) return { error: "CH leaders add tasks." };
  } else if (!(await doable(id))) {
    return { error: "That task is not open." };
  }
  const path = `followups/${kind}/${id}-${Date.now()}.jpg`;
  const { data, error } = await db()
    .storage.from(PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) return { error: "Could not start the upload." };
  return { error: null, path, signedUrl: data.signedUrl };
}

/** Add one. What, where, who and when; the rest is optional. */
export async function addTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (!(await isLeader())) return { error: "CH leaders add tasks." };

  const id = clean(formData.get("id"));
  const venueId = clean(formData.get("venueId"));
  const title = String(formData.get("title") ?? "").trim();
  const assignee = clean(formData.get("assignee"));
  const due = clean(formData.get("due"));
  const detail = String(formData.get("detail") ?? "").trim();
  const createdBy = clean(formData.get("createdBy"));
  const needsPhoto = formData.get("needsPhoto") === "on";
  const photoPath = clean(formData.get("photoPath"));

  if (!UUID.test(id)) return { error: "Something went wrong. Try again." };
  if (!UUID.test(venueId)) return { error: "Pick a location." };
  if (!title) return { error: "Say what needs doing." };
  if (title.length > MAX_TITLE) return { error: "Keep it shorter." };
  if (!assignee) return { error: "Who is it assigned to?" };
  if (assignee.length > MAX_ASSIGNEE) return { error: "That name is too long." };
  if (fullNameProblem(assignee)) {
    return { error: "Assign it to one person, first and last name." };
  }
  if (!validDate(due)) return { error: "Pick a due date." };
  if (detail.length > MAX_DETAIL) return { error: "The details are too long." };
  if (!createdBy) return { error: "Add your name once, under More." };
  if (createdBy.length > MAX_ASSIGNEE) return { error: "Your name is too long." };
  if (photoPath && !photoPath.startsWith(`followups/ask/${id}-`)) {
    return { error: "That photo did not upload. Try again." };
  }

  const { data: venue } = await db()
    .from("venues")
    .select("id")
    .eq("id", venueId)
    .maybeSingle();
  if (!venue) return { error: "That location is not available." };

  const { error } = await db()
    .from("followups")
    .insert({
      id,
      venue_id: venueId,
      title,
      detail: detail || null,
      assignee,
      due,
      needs_photo: needsPhoto,
      photo_path: photoPath || null,
      created_by: createdBy,
    });
  if (error) {
    // A double tap sends the same id twice; the first one landed.
    if (error.code === "23505") return { error: null, ok: true };
    return { error: "Could not add that. Try again." };
  }
  refresh();
  return { error: null, ok: true };
}

/** Mark one done: a full name, an optional note, a photo when asked for. */
export async function completeTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = clean(formData.get("id"));
  if (!UUID.test(id)) return { error: "Something went wrong." };
  const row = await doable(id);
  if (!row) return { error: "That task is not open." };

  const doneBy = clean(formData.get("doneBy"));
  const note = String(formData.get("note") ?? "").trim();
  const photoPath = clean(formData.get("photoPath"));
  const nameIssue = fullNameProblem(doneBy);
  if (nameIssue) return { error: nameIssue };
  if (note.length > MAX_NOTE) return { error: "Keep the note shorter." };
  if (photoPath && !photoPath.startsWith(`followups/done/${id}-`)) {
    return { error: "That photo did not upload. Try again." };
  }
  if (row.needs_photo && !photoPath) {
    return { error: "This one needs a done photo." };
  }

  // Guarded on done_at being null so two people tapping done at once cannot
  // both win.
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
  return { error: null, ok: true };
}

/** Change what, who or when on an open one. CH leaders only. */
export async function editTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (!(await isLeader())) return { error: "CH leaders edit tasks." };
  const id = clean(formData.get("id"));
  const venueId = clean(formData.get("venueId"));
  const title = String(formData.get("title") ?? "").trim();
  const assignee = clean(formData.get("assignee"));
  const due = clean(formData.get("due"));
  const detail = String(formData.get("detail") ?? "").trim();
  const needsPhoto = formData.get("needsPhoto") === "on";
  // "keep", "remove", or the path of a photo just uploaded for this task.
  const photo = clean(formData.get("photo")) || "keep";
  if (!UUID.test(id)) return { error: "Something went wrong." };
  if (!UUID.test(venueId)) return { error: "Pick a location." };
  if (!title) return { error: "Say what needs doing." };
  if (title.length > MAX_TITLE) return { error: "Keep it shorter." };
  if (!assignee) return { error: "Who is it assigned to?" };
  if (assignee.length > MAX_ASSIGNEE) return { error: "That name is too long." };
  if (fullNameProblem(assignee)) {
    return { error: "Assign it to one person, first and last name." };
  }
  if (!validDate(due)) return { error: "Pick a due date." };
  if (detail.length > MAX_DETAIL) return { error: "The details are too long." };
  if (
    photo !== "keep" &&
    photo !== "remove" &&
    !photo.startsWith(`followups/ask/${id}-`)
  ) {
    return { error: "That photo did not upload. Try again." };
  }

  const { data: venue } = await db()
    .from("venues")
    .select("id")
    .eq("id", venueId)
    .maybeSingle();
  if (!venue) return { error: "That location is not available." };

  // Everything a task was added with can be put right here, so a wrong venue
  // or a missing photo never means cancelling and adding it again.
  const changes: Record<string, unknown> = {
    venue_id: venueId,
    title,
    assignee,
    due,
    detail: detail || null,
    needs_photo: needsPhoto,
    updated_at: new Date().toISOString(),
  };
  if (photo === "remove") changes.photo_path = null;
  else if (photo !== "keep") changes.photo_path = photo;

  const { error } = await db()
    .from("followups")
    .update(changes)
    .eq("id", id)
    .eq("active", true)
    .is("done_at", null);
  if (error) return { error: "Could not save that. Try again." };
  refresh();
  return { error: null, ok: true };
}

/** Take one off the list without doing it. Kept in the table, just inactive. */
export async function cancelTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (!(await isLeader())) return { error: "CH leaders cancel tasks." };
  const id = clean(formData.get("id"));
  if (!UUID.test(id)) return { error: "Something went wrong." };
  const { error } = await db()
    .from("followups")
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("id", id)
    .is("done_at", null);
  if (error) return { error: "Could not cancel that. Try again." };
  refresh();
  return { error: null, ok: true };
}

/** Put a done one back on the list. CH leaders only. */
export async function reopenTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (!(await isLeader())) return { error: "CH leaders reopen tasks." };
  const id = clean(formData.get("id"));
  if (!UUID.test(id)) return { error: "Something went wrong." };
  const { error } = await db()
    .from("followups")
    .update({
      done_at: null,
      done_by: null,
      done_note: null,
      done_photo_path: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("active", true);
  if (error) return { error: "Could not reopen that. Try again." };
  refresh();
  return { error: null, ok: true };
}

/**
 * Add a note to a task's thread. CH leaders on any task; a manager on their
 * own venue's. Open or done: a note after the fact still belongs on the record.
 */
export async function addComment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await getSession();
  if (!mayManage(session)) return { error: "Sign in to comment." };
  const id = clean(formData.get("id"));
  const body = String(formData.get("body") ?? "").trim();
  const author = clean(formData.get("author"));
  if (!UUID.test(id)) return { error: "Something went wrong." };
  if (!body) return { error: "Write the comment first." };
  if (body.length > MAX_NOTE * 2) return { error: "Keep it shorter." };
  if (!author) return { error: "Add your name." };
  if (author.length > MAX_ASSIGNEE) return { error: "That name is too long." };

  const { data } = await db()
    .from("followups")
    .select("venue_id, active")
    .eq("id", id)
    .maybeSingle();
  const task = data as { venue_id: string; active: boolean } | null;
  if (!task || !task.active || !mayReachVenue(session, task.venue_id)) {
    return { error: "That task is not available." };
  }

  const { error } = await db()
    .from("followup_comments")
    .insert({ followup_id: id, body, author });
  if (error) return { error: "Could not add that. Try again." };
  refresh();
  return { error: null, ok: true };
}

/**
 * "Got it": the assignee or the venue's manager says they have seen the task.
 * Once per task; a second tap does nothing. An unacknowledged task reads as
 * such on the leader's screen, so silence is visible.
 */
export async function acknowledgeTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = clean(formData.get("id"));
  const by = clean(formData.get("by"));
  if (!UUID.test(id)) return { error: "Something went wrong." };
  const row = await doable(id);
  if (!row) return { error: "That task is not open." };
  const issue = fullNameProblem(by);
  if (issue) return { error: issue };
  const { error } = await db()
    .from("followups")
    .update({ ack_at: new Date().toISOString(), ack_by: by })
    .eq("id", id)
    .is("ack_at", null);
  if (error) return { error: "Could not save that. Try again." };
  refresh();
  return { error: null, ok: true };
}
