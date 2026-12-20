import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Drawn signatures live in file storage, not in the nights table.
 *
 * Every signature used to be written into close_nights as a base64 PNG, about
 * 60 KB each. By December 2026 that was 893 MB of a 1.3 GB database, on a
 * table whose rows are otherwise a few hundred bytes. Nothing in the app reads
 * the picture back; it is the record of who signed. Kept in storage, the table
 * is small again and a full read of it no longer drags a gigabyte off disk.
 *
 * The column keeps its name and meaning, "a signature is on file". What it
 * holds is a pointer, `storage:` and the object path in the photos bucket. A
 * value starting `data:` is a signature still waiting to be moved.
 *
 * No server-only import: the background mover runs outside Next.js and uses
 * this file too, with its own client.
 */
export const SIGNATURE_POINTER = "storage:";

export type SignatureKind = "sign" | "check";

const DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;

/** True when the value is already a pointer to storage. */
export function isStoredSignature(value: string | null | undefined): boolean {
  return Boolean(value?.startsWith(SIGNATURE_POINTER));
}

/**
 * Puts one drawn signature in storage and returns the pointer to keep.
 *
 * Never throws and never loses the signature: anything that goes wrong returns
 * the drawing as it came in, which is how every signature was kept before
 * this, and the mover picks it up later. A crew member at 2am must not be
 * refused a sign-off because a file upload hiccupped.
 */
export async function storeSignature(
  client: SupabaseClient,
  bucket: string,
  nightId: string,
  kind: SignatureKind,
  dataUrl: string,
): Promise<{ value: string; stored: boolean }> {
  const match = DATA_URL.exec(dataUrl);
  if (!match) return { value: dataUrl, stored: false };
  const [, type, base64] = match;
  try {
    const bytes = Buffer.from(base64, "base64");
    if (bytes.length === 0) return { value: dataUrl, stored: false };
    const ext = type === "jpeg" ? "jpg" : type;
    const path = `signatures/${nightId}/${kind}-${Date.now()}.${ext}`;
    const { error } = await client.storage
      .from(bucket)
      .upload(path, bytes, { contentType: `image/${type}`, upsert: false });
    if (error) return { value: dataUrl, stored: false };
    return { value: `${SIGNATURE_POINTER}${path}`, stored: true };
  } catch {
    return { value: dataUrl, stored: false };
  }
}
