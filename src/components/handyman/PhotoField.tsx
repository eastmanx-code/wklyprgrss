"use client";

import { useRef, useState } from "react";

import { handymanUploadTarget } from "@/app/handyman/actions";
import { compressToJpeg, decodeMessage } from "@/lib/compress";

/**
 * One photo, taken or picked, shrunk on the phone and sent straight to
 * storage. The path comes back to the form, which saves it with the item.
 */
export function PhotoField({
  itemId,
  kind,
  label,
  path,
  setPath,
  setError,
}: {
  itemId: string;
  kind: "ask" | "done";
  label: string;
  path: string | null;
  setPath: (p: string | null) => void;
  setError: (e: string | null) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    let upload: File;
    try {
      upload = await compressToJpeg(file);
    } catch (thrown) {
      setUploading(false);
      setError(decodeMessage(thrown));
      return;
    }
    const target = await handymanUploadTarget(itemId, kind);
    if (target.error || !target.signedUrl || !target.path) {
      setUploading(false);
      setError(target.error ?? "Could not start the upload.");
      return;
    }
    try {
      const res = await fetch(target.signedUrl, {
        method: "PUT",
        headers: { "content-type": "image/jpeg" },
        body: upload,
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      setUploading(false);
      setError("Could not upload that. Check your signal and try again.");
      return;
    }
    setPath(target.path);
    setPreview(URL.createObjectURL(upload));
    setUploading(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {path && preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview}
          alt=""
          className="h-16 w-16 shrink-0 rounded object-cover"
        />
      ) : null}
      {/* No capture attribute: the phone offers the camera and the library. */}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className="btn-ghost min-h-11"
        disabled={uploading}
        onClick={() => input.current?.click()}
      >
        {uploading ? "Uploading…" : path ? "Change photo" : label}
      </button>
      {path && !uploading ? (
        <button
          type="button"
          className="btn-ghost min-h-11"
          onClick={() => {
            setPath(null);
            setPreview(null);
          }}
        >
          Remove photo
        </button>
      ) : null}
    </div>
  );
}
