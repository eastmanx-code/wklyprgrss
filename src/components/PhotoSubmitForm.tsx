"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useRouter } from "next/navigation";

import { compressToJpeg, decodeMessage, formatKb } from "@/lib/compress";
import {
  createDocUploadTarget,
  createUploadTargets,
  editSubmission,
  submitItem,
  type SubmitState,
} from "@/app/venue/actions";

/** The entry being amended, when this form is opened to fix one. */
export type Editing = {
  submissionId: string;
  comment: string;
  author: string;
  assistedBy: string;
  progress: "done" | "another_cycle";
  beforeUrl: string | null;
  wasApproved: boolean;
};

/** "a photo, your name and a comment" — a sentence, not a bulleted list. */
function listOut(entries: string[]): string {
  if (entries.length < 2) return entries[0] ?? "";
  return `${entries.slice(0, -1).join(", ")} and ${entries[entries.length - 1]}`;
}

/** The four things a week needs, in the order they appear on the form. */
type Needed = "photo" | "progress" | "author" | "comment";

const NEEDED_LABEL: Record<Needed, string> = {
  photo: "a photo or document",
  progress: "where this is at",
  author: "your name",
  comment: "a comment",
};

const initialState: SubmitState = { error: null };

const AUTHOR_KEY = "ww_author";

/**
 * How long a remembered name stays valid. Long enough to cover one person
 * doing all ten items in a sitting; short enough that the next shift on a
 * shared venue iPad starts blank instead of quietly filing work under whoever
 * used it last.
 */
const AUTHOR_TTL_MS = 8 * 60 * 60 * 1000;

/** Never changes mid-session, so there is nothing to subscribe to. */
const subscribeToNothing = () => () => {};

function readSavedAuthor(): string {
  try {
    const raw = localStorage.getItem(AUTHOR_KEY);
    if (!raw) return "";
    const saved = JSON.parse(raw) as { name?: string; at?: number };
    if (!saved?.name || typeof saved.at !== "number") return "";
    if (Date.now() - saved.at > AUTHOR_TTL_MS) return "";
    return saved.name;
  } catch {
    // Storage disabled, or an older plain-string value — start blank.
    return "";
  }
}

/** Empty on the server, so the first client render matches and hydration is clean. */
const noSavedAuthor = () => "";

export function PhotoSubmitForm({
  doneHref,
  itemId,
  currentPhotoUrl = null,
  editing = null,
  photosLocked = false,
}: {
  /** Where to land after submitting — the board the person came from. */
  doneHref: string;
  itemId: string;
  /** This week's photo, if one is already in. Shown so the well isn't empty. */
  currentPhotoUrl?: string | null;
  /**
   * Set when this form is amending an existing entry rather than adding one.
   * The photos become optional — leave them and the ones already filed stay.
   */
  editing?: Editing | null;
  /**
   * This week is approved and the person is not an admin: the photos and the
   * document stay as approved. The comment can still be fixed.
   */
  photosLocked?: boolean;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    editing ? editSubmission : submitItem,
    initialState,
  );
  const [uploading, setUploading] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  // A document (PDF) that stands in for the photo. Mutually exclusive with the
  // photo wells: picking one clears the other, because a submission carries one
  // kind of proof, not both.
  const [doc, setDoc] = useState<File | null>(null);
  const [beforePhoto, setBeforePhoto] = useState<File | null>(null);
  const [beforePreview, setBeforePreview] = useState<string | null>(null);
  const [comment, setComment] = useState(editing?.comment ?? "");
  /** Cleared explicitly, rather than just not re-picked. */
  const [beforeDropped, setBeforeDropped] = useState(false);
  // Ten items a week is a lot of retyping, so the name is remembered. `null`
  // means untouched — fall back to whatever was saved last time.
  const savedAuthor = useSyncExternalStore(
    subscribeToNothing,
    readSavedAuthor,
    noSavedAuthor,
  );
  const [typedAuthor, setTypedAuthor] = useState<string | null>(null);
  const author = typedAuthor ?? editing?.author ?? savedAuthor;
  const [assistedBy, setAssistedBy] = useState(editing?.assistedBy ?? "");
  const [progress, setProgress] = useState<"done" | "another_cycle" | null>(
    editing?.progress ?? null,
  );
  const [processing, setProcessing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  // What a submit press found missing. Only ever set by pressing submit, so
  // the form doesn't scold anyone for fields they haven't reached yet.
  const [pressed, setPressed] = useState<Needed[]>([]);
  const previewRef = useRef<string | null>(null);
  const beforePreviewRef = useRef<string | null>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const authorRef = useRef<HTMLInputElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      if (beforePreviewRef.current)
        URL.revokeObjectURL(beforePreviewRef.current);
    };
  }, []);

  useEffect(() => {
    // Pure navigation, not state — the action reports success and the client
    // moves, so a redirect thrown from the action can't blank the screen.
    if (state.ok) router.push(doneHref);
  }, [state.ok, router, doneHref]);

  async function handleBeforePick(event: React.ChangeEvent<HTMLInputElement>) {
    const original = event.target.files?.[0];
    if (!original) return;

    setProcessing(true);
    setLocalError(null);
    try {
      // No timeout out here: every call inside that can hang carries its own,
      // and a ceiling on the whole pipeline would cut the fallback decoder off
      // before it got its turn.
      const compressed = await compressToJpeg(original);
      if (beforePreviewRef.current)
        URL.revokeObjectURL(beforePreviewRef.current);
      const url = URL.createObjectURL(compressed);
      beforePreviewRef.current = url;
      setBeforePhoto(compressed);
      setBeforePreview(url);
    } catch (error) {
      setLocalError(decodeMessage(error));
    } finally {
      setProcessing(false);
    }
  }

  async function handlePick(event: React.ChangeEvent<HTMLInputElement>) {
    const original = event.target.files?.[0];
    if (!original) return;

    setProcessing(true);
    setLocalError(null);
    try {
      const compressed = await compressToJpeg(original);
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      const url = URL.createObjectURL(compressed);
      previewRef.current = url;
      setPhoto(compressed);
      setPreview(url);
      // A photo and a document are alternatives, so taking a photo drops any
      // document that was attached.
      setDoc(null);
    } catch (error) {
      setLocalError(decodeMessage(error));
      setPhoto(null);
      setPreview(null);
    } finally {
      setProcessing(false);
    }
  }

  /**
   * Attach a PDF as the proof instead of a photo.
   *
   * No compression pass: a document is uploaded as-is, so this stays
   * synchronous and never touches the image decoder. Picking one clears the
   * photo and the before, because the submission then carries a document rather
   * than a before/after pair.
   */
  function handleDocPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const isPdf =
      file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      setLocalError("That has to be a PDF.");
      return;
    }
    setLocalError(null);
    setDoc(file);
    setPhoto(null);
    setPreview(null);
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    setBeforePhoto(null);
    setBeforePreview(null);
    if (beforePreviewRef.current) {
      URL.revokeObjectURL(beforePreviewRef.current);
      beforePreviewRef.current = null;
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Say what is missing, mark it, and go to it — rather than refusing to
    // move. The button used to be disabled until all four were in, which on a
    // phone reads as a broken submit: someone who skipped "where is this at" —
    // the one field that is buttons rather than a box, and so the easiest to
    // scroll past — tapped a dead control, got nothing back, and left thinking
    // the week was filed.
    if (unmet.length > 0) {
      setPressed(unmet);
      const first = unmet[0];
      const target = {
        photo: photoRef,
        progress: progressRef,
        author: authorRef,
        comment: commentRef,
      }[first].current;
      // scroll-behavior is set globally and already answers to
      // prefers-reduced-motion, so this is smooth or instant to taste.
      target?.scrollIntoView({ block: "center" });
      // Only the two text fields; focus means nothing on a photo well or a
      // pair of buttons, and on a phone it would open a keyboard over them.
      if (first === "author" || first === "comment") target?.focus();
      return;
    }

    setPressed([]);
    // unmet already covers this; the compiler needs it said out loud.
    if (!progress) return;

    try {
      localStorage.setItem(
        AUTHOR_KEY,
        JSON.stringify({ name: author.trim(), at: Date.now() }),
      );
    } catch {
      // Not important enough to block the submission.
    }

    setLocalError(null);
    setUploading(true);
    try {
      // Photos go straight to storage; the action only ever carries text.
      // When amending, only the wells that were actually re-picked need a
      // target — the rest of the entry keeps what it already points at.
      const targets =
        photo || beforePhoto
          ? await createUploadTargets(itemId, Boolean(beforePhoto))
          : { error: null, after: undefined, before: undefined };
      if (targets.error || (photo && !targets.after)) {
        setLocalError(targets.error ?? "Couldn't start the upload.");
        return;
      }

      const put = async (
        target: { signedUrl: string },
        file: File,
        contentType = "image/jpeg",
      ) => {
        const response = await fetch(target.signedUrl, {
          method: "PUT",
          headers: { "content-type": contentType },
          body: file,
        });
        if (!response.ok) {
          throw new Error(`Upload failed (${response.status})`);
        }
      };

      if (photo && targets.after) await put(targets.after, photo);
      if (beforePhoto && targets.before) await put(targets.before, beforePhoto);

      // A document is its own upload: a separate signed target scoped to this
      // item, PUT as a PDF rather than a JPEG. Only when one is attached, and
      // never alongside a photo, since picking either clears the other.
      let docPath: string | null = null;
      if (doc) {
        const docTarget = await createDocUploadTarget(itemId);
        if (docTarget.error || !docTarget.doc) {
          setLocalError(docTarget.error ?? "Couldn't start the upload.");
          return;
        }
        await put(docTarget.doc, doc, "application/pdf");
        docPath = docTarget.doc.path;
      }

      const data = new FormData();
      if (editing) {
        data.set("submissionId", editing.submissionId);
        if (beforeDropped && !beforePhoto) data.set("dropBefore", "true");
      } else {
        data.set("itemId", itemId);
      }
      data.set("comment", comment);
      data.set("author", author);
      data.set("assistedBy", assistedBy);
      data.set("progress", progress);
      if (photo && targets.after) data.set("photoPath", targets.after.path);
      if (beforePhoto && targets.before) {
        data.set("beforePhotoPath", targets.before.path);
      }
      if (docPath) data.set("docPath", docPath);
      formAction(data);
    } catch (error) {
      // Surface it in the form rather than throwing to the error screen, which
      // tells the person nothing and loses everything they typed.
      setLocalError(
        error instanceof Error
          ? `Couldn't upload that photo. ${error.message}`
          : "Couldn't upload that photo. Check your signal and try again.",
      );
    } finally {
      setUploading(false);
    }
  }

  const unmet: Needed[] = [];
  // Amending keeps the proof already filed unless a new one is picked, so an
  // untouched well is not missing proof. A document counts as proof too.
  if (!photo && !doc && !editing) unmet.push("photo");
  if (!progress) unmet.push("progress");
  if (!author.trim()) unmet.push("author");
  if (!comment.trim()) unmet.push("comment");

  // Derived, not stored: a mark clears the moment its field is filled, so
  // nobody is left staring at a warning about something they've just done.
  const flagged = pressed.filter((need) => unmet.includes(need));
  const marked = (need: Needed) => flagged.includes(need);

  const busy = pending || processing || uploading;
  // A week already submitted shows its photo in the well, so "a photo" would
  // read as a lie — what's missing is a fresh one for this submission.
  const needLabel = (need: Needed) =>
    need === "photo" && currentPhotoUrl ? "a new photo" : NEEDED_LABEL[need];
  const shortfall =
    flagged.length > 0
      ? `Still needed: ${listOut(flagged.map(needLabel))}.`
      : null;
  // The shortfall wins: if it's set, the submit never ran, so anything below
  // it is from an earlier attempt.
  const error = shortfall ?? localError ?? state.error;

  return (
    <form onSubmit={handleSubmit} className="panel space-y-5">
      {/* Only for work executed inside the week. On an ongoing item the
          previous week's photo is the before, so this stays empty. */}
      <div className="space-y-2">
        <span className="label">Before (optional)</span>

        <label className="block cursor-pointer">
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={handleBeforePick}
            disabled={busy || photosLocked}
          />
          <div className="dotfield relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl">
            {(beforePreview ?? (beforeDropped ? null : editing?.beforeUrl)) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={
                  beforePreview ??
                  (beforeDropped ? "" : (editing?.beforeUrl ?? ""))
                }
                alt=""
                className="h-full w-full object-contain"
              />
            ) : (
              <span className="label text-ink bg-paper rounded-full px-3 py-1.5 shadow-[0_0_0_4px_var(--color-paper)]">
                Only if you shot one this week
              </span>
            )}
          </div>
        </label>

        {beforePhoto ? (
          <p className="label">Before ready · {formatKb(beforePhoto.size)}</p>
        ) : null}

        {/* Only when amending: a before attached by mistake had no way off
            the entry except filing a whole second one. */}
        {editing?.beforeUrl && !beforePhoto && !beforeDropped && !photosLocked ? (
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={() => setBeforeDropped(true)}
          >
            Remove before
          </button>
        ) : null}
        {beforeDropped && !beforePhoto ? (
          <p className="label">
            Before will be removed ·{" "}
            <button
              type="button"
              className="underline underline-offset-4"
              onClick={() => setBeforeDropped(false)}
            >
              keep it
            </button>
          </p>
        ) : null}
      </div>

      <div className="space-y-2" ref={photoRef}>
        {/* "After" only when the work is actually finished. A leader logging
            a job mid-week was being asked for an After of something not yet
            done, and the honest thing to shoot — where it stands right now —
            had no name on the form. The label follows the done / another
            cycle answer below, so the pair reads Before and In progress until
            the week it reads Before and After. */}
        <span className={marked("photo") ? "label text-warn" : "label"}>
          {progress === "another_cycle"
            ? "In progress (required)"
            : beforePhoto || editing?.beforeUrl
              ? "After (required)"
              : "Photo (required)"}
          {marked("photo")
            ? currentPhotoUrl
              ? " · take a new one"
              : " · still needed"
            : ""}
        </span>

        <label className="block cursor-pointer">
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={handlePick}
            disabled={busy || photosLocked}
          />
          <div
            className={`bg-panel relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl ${
              marked("photo") ? "ring-warn ring-1" : ""
            }`}
          >
            {preview || currentPhotoUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={preview ?? currentPhotoUrl ?? ""}
                  alt=""
                  className="h-full w-full object-contain"
                />
                {!preview ? (
                  <span className="label text-ink bg-paper absolute bottom-3 rounded-full px-3 py-1.5">
                    {photosLocked
                      ? "Approved · only an admin can change it"
                      : "This week\u2019s · tap to replace"}
                  </span>
                ) : null}
              </>
            ) : (
              <span className="label">
                {processing ? "Processing…" : "Tap to take or choose a photo"}
              </span>
            )}
          </div>
        </label>

        {photo ? (
          <p className="label">
            Ready · {formatKb(photo.size)}. Tap to retake.
          </p>
        ) : null}
      </div>

      {/* A document instead of a photo. For an item whose deliverable is a
          sheet or a checklist rather than a picture: the PDF stands in for the
          photo, and attaching one clears the photo wells above. */}
      <div className="space-y-2">
        <span className="label">Or attach a document (PDF)</span>
        <label className="block cursor-pointer">
          <input
            type="file"
            accept="application/pdf"
            className="sr-only"
            onChange={handleDocPick}
            disabled={busy || photosLocked}
          />
          <div className="dotfield flex items-center justify-center rounded-xl px-4 py-6 text-center">
            <span className="label text-ink bg-paper rounded-full px-3 py-1.5 shadow-[0_0_0_4px_var(--color-paper)]">
              {photosLocked
                ? "Approved · only an admin can change it"
                : doc
                  ? "Document attached · tap to replace"
                  : "Tap to choose a PDF"}
            </span>
          </div>
        </label>
        {doc ? (
          <p className="label">
            {doc.name} · {formatKb(doc.size)}
          </p>
        ) : null}
      </div>

      {/* The leader decides this, not the admin. Nothing can be approved until
          they've said the work is actually finished. */}
      <div className="space-y-2" ref={progressRef}>
        <span className={marked("progress") ? "label text-warn" : "label"}>
          Where is this at? (required)
          {marked("progress") ? " · pick one" : ""}
        </span>
        {/* A ring rather than a border: it draws outside the box, so marking
            these can't shift the two buttons around. */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setProgress("done")}
            aria-pressed={progress === "done"}
            className={`${progress === "done" ? "btn" : "btn-ghost"} ${
              marked("progress") ? "ring-warn ring-1" : ""
            }`}
            disabled={busy}
          >
            This is done
          </button>
          <button
            type="button"
            onClick={() => setProgress("another_cycle")}
            aria-pressed={progress === "another_cycle"}
            className={`${progress === "another_cycle" ? "btn" : "btn-ghost"} ${
              marked("progress") ? "ring-warn ring-1" : ""
            }`}
            disabled={busy}
          >
            One more cycle
          </button>
        </div>
        {progress === "another_cycle" ? (
          <p className="label">
            Still counts for this week. It stays open and can&apos;t be approved
            until it&apos;s done.
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <label
          className={marked("author") ? "label text-warn" : "label"}
          htmlFor="author"
        >
          Who wrote this (required)
          {marked("author") ? " · still needed" : ""}
        </label>
        <input
          id="author"
          name="author"
          ref={authorRef}
          className={`field ${marked("author") ? "border-warn" : ""}`}
          aria-invalid={marked("author")}
          placeholder="Your name"
          autoComplete="name"
          value={author}
          onChange={(event) => setTypedAuthor(event.target.value)}
          disabled={busy}
        />
        {author && typedAuthor === null ? (
          <button
            type="button"
            className="label hover:text-ink"
            onClick={() => setTypedAuthor("")}
          >
            Not {author}? Tap to change
          </button>
        ) : null}
      </div>

      <div className="space-y-2">
        <label className="label" htmlFor="assistedBy">
          Who assisted (optional)
        </label>
        <input
          id="assistedBy"
          name="assistedBy"
          className="field"
          placeholder="Anyone who helped"
          value={assistedBy}
          onChange={(event) => setAssistedBy(event.target.value)}
          disabled={busy}
        />
      </div>

      <div className="space-y-2">
        <label
          className={marked("comment") ? "label text-warn" : "label"}
          htmlFor="comment"
        >
          Comment on progress (required)
          {marked("comment") ? " · still needed" : ""}
        </label>
        <textarea
          id="comment"
          name="comment"
          rows={4}
          ref={commentRef}
          className={`field resize-none ${
            marked("comment") ? "border-warn" : ""
          }`}
          aria-invalid={marked("comment")}
          placeholder="What changed this week?"
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          disabled={busy}
        />
      </div>

      {error ? (
        <p role="alert" className="text-body text-warn">
          {error}
        </p>
      ) : null}

      {/* Only disabled while something is actually in flight. Incomplete is
          handled on press, with a message naming what's left. */}
      {editing ? (
        <p className="label">
          {photosLocked
            ? "Amending this week\u2019s entry. It is approved, so the photos stay as they are and only an admin can change them. Saving a new comment sends it back for review."
            : "Amending this week\u2019s entry. Leave a photo alone to keep the one already filed."}
          {!photosLocked && editing.wasApproved
            ? " It was approved, so saving sends it back for review."
            : ""}
        </p>
      ) : null}

      <button type="submit" className="btn w-full" disabled={busy}>
        {uploading
          ? "Uploading…"
          : pending
            ? "Saving…"
            : editing
              ? "Save changes"
              : "Submit this week"}
      </button>
    </form>
  );
}
