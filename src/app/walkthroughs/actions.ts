"use server";

import { revalidatePath } from "next/cache";

import { signedUrl } from "@/lib/photos";
import { getSession, mayManage, mayReachVenue } from "@/lib/session";
import { PHOTO_BUCKET, db } from "@/lib/supabase";

/**
 * Closing a walkthrough commitment: a photo, then a name on it.
 *
 * The proof is the check, the same rule the close lists live by. A commitment
 * cannot be signed without a photo behind it, and only an admin can reopen one
 * that was, in case the picture did not show what was asked.
 *
 * The photos themselves stay editable after the sign-off. A wrong or blurry
 * picture is the venue's to swap without the office reopening the item, and
 * the swap leaves the signature and its time alone, so fixing a photo never
 * turns an on-time item late. The one floor: a signed item always keeps at
 * least one photo, so the new one goes on before the old one comes off. Every
 * add and removal lands in the change log.
 */

export type SignState = { error: string | null; ok?: boolean };

/** The commitment, its building, and whether this session may touch it. */
async function reach(commitmentId: string): Promise<{
  propertyId: string;
  signed: boolean;
  isAdmin: boolean;
  category: string;
} | null> {
  if (!commitmentId) return null;
  const { data: commit } = await db()
    .from("walk_commitments")
    .select("id, signed_at, owner, walkthrough_id, category")
    .eq("id", commitmentId)
    .maybeSingle();
  const c = commit as {
    signed_at: string | null;
    owner: string;
    walkthrough_id: string;
    category: string;
  } | null;
  if (!c) return null;
  // B's items are not signed off here at all.
  if (c.owner === "B") return null;

  const { data: walk } = await db()
    .from("walkthroughs")
    .select("property_id")
    .eq("id", c.walkthrough_id)
    .maybeSingle();
  const propertyId = (walk as { property_id: string } | null)?.property_id;
  if (!propertyId) return null;

  const { data: prop } = await db()
    .from("walk_properties")
    .select("venue_id")
    .eq("id", propertyId)
    .maybeSingle();
  const venueId = (prop as { venue_id: string | null } | null)?.venue_id ?? null;

  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const allowed =
    isAdmin || (venueId != null && mayReachVenue(session, venueId));
  if (!allowed) return null;

  return {
    propertyId,
    signed: Boolean(c.signed_at),
    isAdmin,
    category: c.category,
  };
}

/**
 * Writes one line to the change log. Fire and forget: a missing log line must
 * never fail the act it was meant to record, so the error is swallowed. The
 * actor is the name where the act carries one and the role where it does not.
 */
async function logWalkEvent(
  propertyId: string,
  commitmentId: string | null,
  kind: string,
  actor: string,
  detail?: string,
): Promise<void> {
  await db()
    .from("walk_events")
    .insert({
      property_id: propertyId,
      commitment_id: commitmentId,
      kind,
      actor: (actor.trim() || "someone").slice(0, 80),
      detail: detail ? detail.slice(0, 300) : null,
    });
}


/*
 * A walkthrough item that is also a HANDYMAN job is one job on two pages.
 * Signing it off here closes the HANDYMAN job; reopening it here reopens it.
 * HANDYMAN does the same back (app/handyman/actions.ts).
 */
async function syncHandymanDone(
  commitmentId: string,
  by: string,
  note: string | null,
): Promise<void> {
  const { data } = await db()
    .from("handyman_items")
    .update({
      done_at: new Date().toISOString(),
      done_by: by.trim().slice(0, 80) || "Walkthrough",
      done_note: note ? note.slice(0, 500) : "Signed off on the walkthrough.",
      updated_at: new Date().toISOString(),
    })
    .eq("source", "walk")
    .eq("source_ref", commitmentId)
    .eq("active", true)
    .is("done_at", null)
    .select("id");
  for (const row of (data ?? []) as { id: string }[]) {
    await db().from("handyman_events").insert({
      item_id: row.id,
      kind: "done",
      actor: by.trim().slice(0, 80) || "Walkthrough",
      note: "Signed off on the walkthrough",
    });
  }
  if (data && data.length > 0) revalidatePath("/handyman");
}

async function syncHandymanReopen(commitmentId: string, by: string): Promise<void> {
  const { data } = await db()
    .from("handyman_items")
    .update({
      done_at: null,
      done_by: null,
      done_note: null,
      done_photo_path: null,
      updated_at: new Date().toISOString(),
    })
    .eq("source", "walk")
    .eq("source_ref", commitmentId)
    .eq("active", true)
    .not("done_at", "is", null)
    .select("id");
  for (const row of (data ?? []) as { id: string }[]) {
    await db().from("handyman_events").insert({
      item_id: row.id,
      kind: "reopened",
      actor: by,
      note: "Reopened on the walkthrough",
    });
  }
  if (data && data.length > 0) revalidatePath("/handyman");
}

/**
 * A signed URL to put one photo behind. The bytes are re-encoded to JPEG in the
 * browser first, the same as every other photo in the app.
 */
export async function walkPhotoUploadUrl(
  commitmentId: string,
  wantPath?: string,
): Promise<{ error: string | null; path?: string; signedUrl?: string }> {
  const ok = await reach(commitmentId);
  if (!ok) return { error: "That commitment is not yours to sign." };

  // The offline queue decides the path when the photo is taken and asks for a
  // URL to that exact key, so a retry re-uploads the same object rather than
  // scattering a new one each attempt. Only a path under this commitment's own
  // folder is honoured; anything else falls back to a fresh one, so a bad value
  // can never point the upload somewhere it should not go.
  const path =
    wantPath && wantPath.startsWith(`walk/${commitmentId}/`)
      ? wantPath
      : `walk/${commitmentId}/${Date.now()}.jpg`;
  // upsert, because the retry that makes a fixed path worth having is the one
  // where the bytes already landed and only the record was lost. Re-putting the
  // same photo over itself is the safe way through that.
  const { data, error } = await db()
    .storage.from(PHOTO_BUCKET)
    .createSignedUploadUrl(path, { upsert: true });
  if (error || !data) return { error: "Could not start the upload." };
  return { error: null, path, signedUrl: data.signedUrl };
}

/** Records a photo that has landed in storage. */
export async function attachWalkPhoto(
  commitmentId: string,
  path: string,
  uploadedBy: string,
): Promise<{ error: string | null }> {
  const ok = await reach(commitmentId);
  if (!ok) return { error: "That commitment is not yours to sign." };
  if (!path.startsWith(`walk/${commitmentId}/`)) {
    return { error: "Something went wrong. Try again." };
  }
  // Idempotent on the path. The offline queue replays a photo whenever its
  // upload landed but the record did not, so the same path can arrive twice;
  // recording it twice would show the manager two of one photo. A row already
  // here means this exact photo is already counted, so the replay is done.
  const { data: already } = await db()
    .from("walk_photos")
    .select("id")
    .eq("path", path)
    .maybeSingle();
  if (already) return { error: null };

  const { error } = await db().from("walk_photos").insert({
    commitment_id: commitmentId,
    path,
    uploaded_by: uploadedBy.trim().slice(0, 80) || "manager",
  });
  if (error) return { error: "Could not save that photo." };
  await logWalkEvent(
    ok.propertyId,
    commitmentId,
    "photo_added",
    uploadedBy.trim() || "manager",
    ok.signed ? "after sign-off" : undefined,
  );
  revalidatePath(`/walkthroughs/${ok.propertyId}`);
  return { error: null };
}

/**
 * Puts a name to a commitment, once a photo is behind it. The row locks after
 * this; nothing but an admin reopen changes it.
 */
export async function signWalkCommitment(
  _prev: SignState,
  formData: FormData,
): Promise<SignState> {
  const id = String(formData.get("id") ?? "");
  const signedBy = String(formData.get("signedBy") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  const ok = await reach(id);
  if (!ok) return { error: "That commitment is not yours to sign." };
  if (ok.signed) return { error: "That is already signed." };
  if (signedBy.length < 2) return { error: "Put your name to it." };

  const { count } = await db()
    .from("walk_photos")
    .select("id", { count: "exact", head: true })
    .eq("commitment_id", id);
  if (!count || count < 1) {
    return { error: "A photo has to be on it before you can sign." };
  }

  const { error } = await db()
    .from("walk_commitments")
    .update({
      signed_at: new Date().toISOString(),
      signed_by: signedBy.slice(0, 80),
      note: note ? note.slice(0, 1000) : null,
    })
    .eq("id", id)
    .is("signed_at", null);
  if (error) return { error: "Could not save that. Try again." };

  await logWalkEvent(ok.propertyId, id, "signed", signedBy);
  await syncHandymanDone(id, signedBy, note || null);
  revalidatePath(`/walkthroughs/${ok.propertyId}`);
  revalidatePath("/walkthroughs");
  return { error: null, ok: true };
}

/**
 * Pulls a photo back off a commitment. The one that landed on the wrong item,
 * or the one that does not show the work, is the manager's to fix, so this is
 * scoped the same as the sign-off and needs no admin. On a signed item it
 * refuses only the last photo: the sign-off stands on a picture, so the
 * replacement goes on first. The storage object is removed too, best effort,
 * so nothing is orphaned.
 */
export async function removeWalkPhoto(
  _prev: SignState,
  formData: FormData,
): Promise<SignState> {
  const photoId = String(formData.get("photoId") ?? "");
  if (!photoId) return { error: "No photo given." };

  const { data: photo } = await db()
    .from("walk_photos")
    .select("id, path, commitment_id, uploaded_by")
    .eq("id", photoId)
    .maybeSingle();
  const p = photo as {
    path: string;
    commitment_id: string;
    uploaded_by: string | null;
  } | null;
  if (!p) return { error: "That photo is already gone." };

  const ok = await reach(p.commitment_id);
  if (!ok) return { error: "That is not yours to change." };
  if (ok.signed) {
    const { count } = await db()
      .from("walk_photos")
      .select("id", { count: "exact", head: true })
      .eq("commitment_id", p.commitment_id);
    if (!count || count <= 1) {
      return {
        error: "Add the new photo first, then take this one off.",
      };
    }
  }

  const { error } = await db().from("walk_photos").delete().eq("id", photoId);
  if (error) return { error: "Could not remove that. Try again." };

  if (p.path) {
    // Best effort: a leftover file in a private bucket is harmless, and a
    // failed cleanup must not fail the removal the manager asked for.
    await db().storage.from(PHOTO_BUCKET).remove([p.path]);
  }

  // A removal has no typed name, so the role answers for it, and the log keeps
  // whose photo came off.
  await logWalkEvent(
    ok.propertyId,
    p.commitment_id,
    "photo_removed",
    ok.isAdmin ? "admin" : "manager",
    [
      p.uploaded_by ? `was ${p.uploaded_by}'s photo` : null,
      ok.signed ? "after sign-off" : null,
    ]
      .filter(Boolean)
      .join(", ") || undefined,
  );

  revalidatePath(`/walkthroughs/${ok.propertyId}`);
  revalidatePath("/walkthroughs");
  return { error: null, ok: true };
}

/**
 * A fresh signed URL for one walkthrough photo.
 *
 * The private bucket's URLs lapse after an hour. A photo strip left open past
 * that shows a "tap to retry" tile, and retrying against the same lapsed URL
 * can never succeed, so a photo that is still there reads as broken with no way
 * back. This re-signs the path by photo id so the retry has a live URL to load.
 * It reads only, and is scoped through reach() so a photo re-signs only for
 * someone who may see the building it belongs to; a signed or display-only item
 * is fine, since nothing here changes the item.
 */
export async function refreshWalkPhotoUrl(
  photoId: string,
): Promise<string | null> {
  if (!photoId) return null;

  const { data: photo } = await db()
    .from("walk_photos")
    .select("path, commitment_id")
    .eq("id", photoId)
    .maybeSingle();
  const p = photo as { path: string; commitment_id: string } | null;
  if (!p?.path) return null;

  const ok = await reach(p.commitment_id);
  if (!ok) return null;

  return signedUrl(p.path);
}

/**
 * Answers an open question and closes it. A question is not signed with a
 * photo, it is answered in words, so this is its version of the sign-off: an
 * answer and a name, no photo. Same venue scope as everything else here, so a
 * building only answers its own questions. The answer lands in the note, the
 * name and time in the same columns a sign-off uses, so an answered question
 * reads back exactly like a closed item.
 */
export async function answerWalkQuestion(
  _prev: SignState,
  formData: FormData,
): Promise<SignState> {
  const id = String(formData.get("id") ?? "");
  const answeredBy = String(formData.get("answeredBy") ?? "").trim();
  const answer = String(formData.get("answer") ?? "").trim();

  const ok = await reach(id);
  if (!ok) return { error: "That question is not yours to answer." };
  if (ok.category !== "open_question") {
    return { error: "That item is not a question." };
  }
  if (ok.signed) return { error: "That question is already answered." };
  if (answer.length < 2) return { error: "Write an answer first." };
  if (answeredBy.length < 2) return { error: "Put your name to it." };

  const { error } = await db()
    .from("walk_commitments")
    .update({
      signed_at: new Date().toISOString(),
      signed_by: answeredBy.slice(0, 80),
      note: answer.slice(0, 1000),
    })
    .eq("id", id)
    .is("signed_at", null);
  if (error) return { error: "Could not save that. Try again." };

  await logWalkEvent(ok.propertyId, id, "question_answered", answeredBy);
  revalidatePath(`/walkthroughs/${ok.propertyId}`);
  revalidatePath("/walkthroughs");
  return { error: null, ok: true };
}

/**
 * Reopens a signed commitment. Admin only, because the whole point is that a
 * manager cannot un-sign their own work; the office reopens it when the photo
 * did not show what was asked. The photos stay, so the record is intact.
 */
export async function reopenWalkCommitment(
  _prev: SignState,
  formData: FormData,
): Promise<SignState> {
  const id = String(formData.get("id") ?? "");

  const session = await getSession();
  if (session?.role !== "admin") return { error: "Admins reopen these." };

  const ok = await reach(id);
  if (!ok) return { error: "That commitment is not available." };

  const { error } = await db()
    .from("walk_commitments")
    .update({
      signed_at: null,
      signed_by: null,
      reopened_at: new Date().toISOString(),
      reopened_by: "admin",
    })
    .eq("id", id);
  if (error) return { error: "Could not reopen that." };

  await logWalkEvent(ok.propertyId, id, "reopened", "admin");
  await syncHandymanReopen(id, "CH leader");
  revalidatePath(`/walkthroughs/${ok.propertyId}`);
  revalidatePath("/walkthroughs");
  return { error: null, ok: true };
}

/** Guard used by the page to decide whether to show the sign controls. */
export async function canSignWalkthroughs(): Promise<boolean> {
  return mayManage(await getSession());
}
