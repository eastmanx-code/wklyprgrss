"use client";

import { useEffect, useRef, useState } from "react";

import { addTask, taskUploadTarget } from "@/app/tasks/actions";
import { compressToJpeg, decodeMessage } from "@/lib/compress";

import { readRememberedName, rememberName, SignedAs } from "./SignedAs";

type Venue = { id: string; code: string; name: string | null };

const VENUE_KEY = "ch-tasks-venue";

function plusDays(today: string, n: number): string {
  const at = new Date(`${today}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/** "Fri, Jan 2" beside the Due label, so the day of the week is never a guess. */
function weekdayDate(iso: string): string {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

type Field = "venue" | "title" | "assignee" | "due" | "name";

/** A problem with one box, printed right under that box. */
function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="text-body text-warn">
      {message}
    </p>
  ) : null;
}

/** "Jan 2" for the confirm line. */
function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Adding a CH task: where, what, who, when, one button.
 *
 * Built to be done in ten seconds on a phone. The location is remembered and
 * so is your name, shown in plain words with Not you? beside it for a shared
 * iPad. The due date starts a week out with one-tap shortcuts; the assignee
 * box offers that venue's people by full name. Details and a photo are one
 * tap away, never in the way.
 */
export function TaskComposer({
  venues,
  assigneesByVenue,
  today,
  defaultVenueId,
}: {
  venues: Venue[];
  /** Names used at each location before, and its managers. Never shared. */
  assigneesByVenue: Record<string, string[]>;
  today: string;
  defaultVenueId: string;
}) {
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [venueId, setVenueId] = useState(defaultVenueId);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState(() => plusDays(today, 7));
  const [detail, setDetail] = useState("");
  const [needsPhoto, setNeedsPhoto] = useState(false);
  const [myName, setMyName] = useState("");
  const [remembered, setRemembered] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>(
    {},
  );
  const [added, setAdded] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const titleInput = useRef<HTMLInputElement | null>(null);

  // Remembered between visits. Read once after hydration so the server render
  // and the first client render agree.
  useEffect(() => {
    try {
      const v = localStorage.getItem(VENUE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v && venues.some((x) => x.id === v)) setVenueId(v);
      const n = readRememberedName();
      if (n) {
        setMyName(n);
        setRemembered(n);
      }
    } catch {
      // Private window. Defaults stand.
    }
  }, [venues]);

  function rememberVenue(value: string) {
    try {
      localStorage.setItem(VENUE_KEY, value);
    } catch {
      // Not remembered next time, that is all.
    }
  }

  async function onPhoto(file: File | undefined) {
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
    const target = await taskUploadTarget(id, "ask");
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
    setPhotoPath(target.path);
    setPreview(URL.createObjectURL(upload));
    setUploading(false);
  }

  function clearFieldError(field: Field) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function onAdd() {
    setError(null);
    setAdded(null);
    // Every problem at once, each under its own box, so nobody fixes one,
    // taps Add, and only then hears about the next.
    const problems: Partial<Record<Field, string>> = {};
    if (!venueId) problems.venue = "Pick a location.";
    if (!title.trim()) problems.title = "Say what needs doing.";
    if (!assignee.trim()) problems.assignee = "Who is it assigned to?";
    else if (assignee.trim().split(/\s+/).length < 2) {
      problems.assignee = "One person, first and last name.";
    }
    if (!due) problems.due = "Pick a due date.";
    if (myName.trim().split(/\s+/).length < 2) {
      problems.name = "Your first and last name, so the task shows who asked.";
    }
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;
    setSaving(true);
    const data = new FormData();
    data.set("id", id);
    data.set("venueId", venueId);
    data.set("title", title.trim());
    data.set("assignee", assignee.trim());
    data.set("due", due);
    data.set("detail", detail.trim());
    data.set("createdBy", myName.trim());
    if (needsPhoto) data.set("needsPhoto", "on");
    if (photoPath) data.set("photoPath", photoPath);
    const result = await addTask({ error: null }, data);
    setSaving(false);
    if (result.error) return setError(result.error);

    rememberName(myName);
    setRemembered(myName.trim());
    const code = venues.find((v) => v.id === venueId)?.code ?? "";
    setAdded(`Added to ${code} for ${assignee.trim()}, due ${shortDate(due)}.`);
    // Ready for the next one at the same place: keep the location, clear the
    // rest. The assignee is cleared on purpose, so Enter on the next task can
    // never send it to the last person; the due date goes back to a week out.
    setTitle("");
    setAssignee("");
    setDue(plusDays(today, 7));
    setDetail("");
    setNeedsPhoto(false);
    setPhotoPath(null);
    setPreview(null);
    setId(crypto.randomUUID());
    if (fileInput.current) fileInput.current.value = "";
    titleInput.current?.focus();
  }

  const chips: { label: string; days: number }[] = [
    { label: "Today", days: 0 },
    { label: "Tomorrow", days: 1 },
    { label: "1 wk", days: 7 },
    { label: "2 wk", days: 14 },
  ];

  return (
    <div className="space-y-5">
      {/* Where and what, side by side on a computer: the two things every
          task has. On a phone they stack, location first. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <div className="space-y-2">
          <label className="label" htmlFor="task-venue">
            Location
          </label>
          <span className="select-wrap">
            <select
              id="task-venue"
              className="field"
              value={venueId}
              onChange={(e) => {
                setVenueId(e.target.value);
                rememberVenue(e.target.value);
                clearFieldError("venue");
              }}
            >
              <option value="" disabled>
                Pick a location
              </option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code}
                  {v.name && v.name !== v.code ? ` · ${v.name}` : ""}
                </option>
              ))}
            </select>
          </span>
          <FieldError message={fieldErrors.venue} />
        </div>

        <div className="space-y-2">
          <label className="label" htmlFor="task-title">
            What needs doing
          </label>
          <input
            id="task-title"
            ref={titleInput}
            className="field"
            maxLength={300}
            placeholder="Describe the task"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              clearFieldError("title");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void onAdd();
              }
            }}
          />
          <FieldError message={fieldErrors.title} />
        </div>
      </div>

      {/* Who and when. The date box is the answer; the four shortcut buttons
          under it set it in one tap, and the one that matches is filled. The
          weekday sits beside the word Due. */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          {/* Same flex row as the Due label beside it, so the two boxes sit
              on one line. */}
          <div className="flex items-baseline">
            <label className="label" htmlFor="task-assignee">
              Assignee
            </label>
          </div>
          <input
            id="task-assignee"
            className="field"
            list="task-assignee-names"
            autoComplete="off"
            maxLength={80}
            placeholder="First and last name"
            value={assignee}
            onChange={(e) => {
              setAssignee(e.target.value);
              clearFieldError("assignee");
            }}
          />
          <FieldError message={fieldErrors.assignee} />
          <datalist id="task-assignee-names">
            {(assigneesByVenue[venueId] ?? []).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <label className="label" htmlFor="task-due">
              Due
            </label>
            <span className="label text-ink">{weekdayDate(due)}</span>
          </div>
          <input
            id="task-due"
            type="date"
            className="field"
            min={today}
            value={due}
            onChange={(e) => {
              setDue(e.target.value);
              clearFieldError("due");
            }}
          />
          <div className="grid grid-cols-4 gap-2">
            {chips.map((c) => {
              const value = plusDays(today, c.days);
              const on = due === value;
              return (
                <button
                  key={c.label}
                  type="button"
                  aria-pressed={on}
                  className={`btn-ghost min-h-11 px-1 ${
                    on ? "bg-ink text-paper hover:bg-ink" : ""
                  }`}
                  onClick={() => {
                    setDue(value);
                    clearFieldError("due");
                  }}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
          <FieldError message={fieldErrors.due} />
        </div>
      </div>

      <button
        type="button"
        className="btn-ghost min-h-11"
        aria-expanded={more}
        onClick={() => setMore((m) => !m)}
      >
        {more ? "Hide details" : "Add details or a photo"}
      </button>

      {more ? (
        <div className="border-divider space-y-5 border-0 border-t pt-5">
          <div className="space-y-2">
            <span className="label">Photo</span>
            <div className="flex min-h-12 flex-wrap items-center gap-3">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={preview}
                  alt="What needs doing"
                  className="bg-inset h-12 w-12 shrink-0 rounded object-cover"
                />
              ) : null}
              {/* No capture attribute: the phone offers the camera and the
                  photo library both. */}
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => onPhoto(e.target.files?.[0] ?? undefined)}
              />
              <button
                type="button"
                className="btn-ghost min-h-11"
                disabled={uploading}
                onClick={() => fileInput.current?.click()}
              >
                {uploading
                  ? "Uploading…"
                  : preview
                    ? "Change photo"
                    : "Add a photo of the problem"}
              </button>
              {preview && !uploading ? (
                <button
                  type="button"
                  className="btn-ghost min-h-11"
                  onClick={() => {
                    setPhotoPath(null);
                    setPreview(null);
                    if (fileInput.current) fileInput.current.value = "";
                  }}
                >
                  Remove
                </button>
              ) : null}
              <label className="text-body flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-[var(--ink)]"
                  checked={needsPhoto}
                  onChange={(e) => setNeedsPhoto(e.target.checked)}
                />
                Require a photo when done
              </label>
            </div>
          </div>

          <div className="space-y-2">
            <label className="label" htmlFor="task-detail">
              Details
            </label>
            <textarea
              id="task-detail"
              className="field resize-y"
              rows={3}
              maxLength={1000}
              placeholder="Anything the assignee needs to know"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
            />
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-body text-warn">
          {error}
        </p>
      ) : null}
      {added ? (
        <p role="status" className="text-body">
          {added}
        </p>
      ) : null}

      {/* Who is adding sits beside the button that adds, so the name is read
          at the moment it is used. A shared iPad shows the last person's
          name with Not you? beside it; a first visit gets the box here instead
          of an error on Add. Stacked on a phone, button full width. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="sm:w-1/2">
          <SignedAs
            key={remembered ?? ""}
            id="task-me"
            verb="Adding"
            label="Added by"
            name={myName}
            setName={(v) => {
              setMyName(v);
              clearFieldError("name");
            }}
            remembered={remembered}
            error={fieldErrors.name}
          />
        </div>
        <button
          type="button"
          className="btn w-full sm:w-auto sm:min-w-48"
          disabled={saving || uploading}
          onClick={onAdd}
        >
          {saving ? "Adding…" : "Add task"}
        </button>
      </div>
    </div>
  );
}
