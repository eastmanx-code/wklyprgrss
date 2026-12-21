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
 * the swap only lands on a row whose value is still the drawing it read.
 */
export const config = { schedule: "*/5 10-13 * * *" };

const BUCKET = "photos";
const BATCH = 150;
const AT_ONCE = 5;

type Row = {
  id: string;
  signature: string | null;
  verified_signature: string | null;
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
    .select("id, signature, verified_signature")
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
        // Only onto the drawing that was read: a reopen or a re-sign between
        // the read and this write changes the row, and then it waits for the
        // next run instead of being overwritten.
        let update = db.from("close_nights").update(patch).eq("id", row.id);
        if (row.signature) update = update.eq("signature", row.signature);
        else update = update.is("signature", null);
        const { error: writeError } = await update;
        if (writeError) failed += 1;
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
