import { createClient } from "@supabase/supabase-js";

import {
  isStoredSignature,
  storeSignature,
} from "../../src/lib/signature-store";

/**
 * Moves drawn signatures out of close_nights into file storage, a batch at a
 * time, while nobody is on the lists.
 *
 * New signatures go straight to storage (see signature-store). This clears the
 * ones written before that, and any a sign-off had to keep in the row because
 * storage would not take it. Each run takes the oldest rows still marked not
 * moved, uploads each drawing, and swaps the row's value for the pointer. A row
 * is only marked moved once every signature on it is a pointer.
 *
 * Runs every five minutes from 2 to 6 AM Pacific (10:00 to 13:59 UTC in
 * winter), after the last closes and before anyone opens. Once nothing is
 * left, each run reads one empty page and stops. Safe to run twice at once:
 * the swap only lands on a row that has not been signed, checked or reopened
 * since it was read.
 */
export const config = { schedule: "*/5 10-13 * * *" };

const BUCKET = "photos";
const BATCH = 150;
const AT_ONCE = 5;

type Row = {
  id: string;
  signature: string | null;
  verified_signature: string | null;
  certified_at: string | null;
  verified_at: string | null;
};

export default async function moveSignatures(): Promise<Response> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("move-signatures: missing Supabase environment");
    return new Response("not configured", { status: 503 });
  }
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // `is not null` reads only the row, not the stored drawing, so finding the
  // work costs nothing; the drawings are only read for the rows taken.
  const { data, error } = await db
    .from("close_nights")
    .select("id, signature, verified_signature, certified_at, verified_at")
    .eq("signature_moved", false)
    .or("signature.not.is.null,verified_signature.not.is.null")
    .order("id")
    .limit(BATCH);
  if (error) {
    console.error("move-signatures: read failed", error.message);
    return new Response("read failed", { status: 500 });
  }
  const rows = (data ?? []) as Row[];

  let moved = 0;
  let failed = 0;
  for (let i = 0; i < rows.length; i += AT_ONCE) {
    await Promise.all(
      rows.slice(i, i + AT_ONCE).map(async (row) => {
        const patch: Record<string, string | boolean> = {};
        let allStored = true;
        for (const [column, kind] of [
          ["signature", "sign"],
          ["verified_signature", "check"],
        ] as const) {
          const value = row[column];
          if (!value || isStoredSignature(value)) continue;
          const kept = await storeSignature(db, BUCKET, row.id, kind, value);
          if (kept.stored) patch[column] = kept.value;
          else allStored = false;
        }
        if (allStored) patch.signature_moved = true;
        if (Object.keys(patch).length === 0) {
          failed += 1;
          return;
        }
        // Only onto the row as it was read. Every write of a drawing also writes
        // its time (certified_at on a sign-off, verified_at on a check) and a
        // reopen clears certified_at, so matching the two times catches any
        // change between the read and this write; the row then waits for the
        // next run instead of being overwritten. Matching the drawing itself
        // put tens of kilobytes into the request URL, which the API refused.
        let update = db
          .from("close_nights")
          .update(patch)
          .eq("id", row.id)
          .eq("signature_moved", false);
        update = row.certified_at
          ? update.eq("certified_at", row.certified_at)
          : update.is("certified_at", null);
        update = row.verified_at
          ? update.eq("verified_at", row.verified_at)
          : update.is("verified_at", null);
        const { data: written, error: writeError } = await update.select("id");
        if (writeError) {
          console.error("move-signatures: write failed", row.id, writeError.message);
          failed += 1;
        } else if (!written || written.length === 0) failed += 1;
        else if (allStored) moved += 1;
        else failed += 1;
      }),
    );
  }

  console.log(
    `move-signatures: ${rows.length} read, ${moved} moved, ${failed} left for next run`,
  );
  return Response.json({ read: rows.length, moved, failed });
}
