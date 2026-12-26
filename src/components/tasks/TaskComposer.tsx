"use client";

import { useEffect, useRef, useState } from "react";

import { addTask, taskUploadTarget } from "@/app/tasks/actions";
import { compressToJpeg, decodeMessage } from "@/lib/compress";

type Venue = { id: string; code: string; name: string | null };

const VENUE_KEY = "ch-tasks-venue";
const NAME_KEY = "ch-tasks-my-name";

function plusDays(today: string, n: number): string {
  const at = new Date(`${today}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/**
 * Adding a CH task: where, what, who, when, one button.
 *
 * Built to be done in ten seconds on a phone. The location and your own name
 * are remembered; the due date starts a week out with one-tap chips for the
 * usual ones; the assignee box offers every name already used. Details and a
 * photo are under More for when they help, never in the way.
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
  const [nameSaved, setNameSaved] = useState(false);
  const [more, setMore] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      const n = localStorage.getItem(NAME_KEY);
      if (n) {
        setMyName(n);
        setNameSaved(true);
      }
    } catch {
      // Private window. Defaults stand.
    }
  }, [venues]);

  function remember(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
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

  async function onAdd() {
    setError(null);
    setAdded(null);
    if (!venueId) return setError("Pick a location.");
    if (!title.trim()) return setError("Say what needs doing.");
    if (!assignee.trim()) return setError("Who is it assigned to?");
    if (assignee.trim().split(/\s+/).length < 2) {
      return setError("Assign it to one person, first and last name.");
    }
    if (!due) return setError("Pick a due date.");
    if (!myName.trim()) {
      setMore(true);
      return setError("Add your name once so the task shows who asked.");
    }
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

    remember(NAME_KEY, myName.trim());
    setNameSaved(true);
    const code = venues.find((v) => v.id === venueId)?.code ?? "";
    setAdded(`Added to ${code} for ${assignee.trim()}.`);
    // Ready for the next one at the same place: keep location, assignee and
    // due date, clear the rest, cursor back in the first box.
    setTitle("");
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
                remember(VENUE_KEY, e.target.value);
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
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void onAdd();
              }
            }}
          />
        </div>
      </div>

      {/* Who and when. The date box is the answer; the four shortcuts beside
          the word Due set it in one tap and underline when they match. */}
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
            onChange={(e) => setAssignee(e.target.value)}
          />
          <datalist id="task-assignee-names">
            {(assigneesByVenue[venueId] ?? []).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>

        <div className="space-y-2">
          {/* The shortcuts ride in the label row, beside the word Due, so the
              date box lines up with the assignee box and nothing dangles. */}
          <div className="flex items-baseline justify-between gap-3">
            <label className="label" htmlFor="task-due">
              Due
            </label>
            <span className="flex gap-3">
              {chips.map((c) => {
                const value = plusDays(today, c.days);
                const on = due === value;
                return (
                  <button
                    key={c.label}
                    type="button"
                    aria-pressed={on}
                    className={`label underline-offset-4 ${
                      on ? "text-ink underline" : "hover:text-ink"
                    }`}
                    onClick={() => setDue(value)}
                  >
                    {c.label}
                  </button>
                );
              })}
            </span>
          </div>
          <input
            id="task-due"
            type="date"
            className="field"
            min={today}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </div>
      </div>

      {more ? (
        <div className="border-divider grid gap-4 border-0 border-t pt-5 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="label" htmlFor="task-me">
              Your name
            </label>
            <input
              id="task-me"
              className="field"
              maxLength={80}
              autoComplete="name"
              placeholder="First and last"
              value={myName}
              onChange={(e) => setMyName(e.target.value)}
            />
          </div>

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
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => onPhoto(e.target.files?.[0] ?? undefined)}
              />
              <button
                type="button"
                className="btn-ghost min-h-11"
                disabled={uploading}
                onClick={() => fileInput.current?.click()}
              >
                {uploading ? "Uploading…" : preview ? "Retake" : "Add a photo"}
              </button>
              <label className="label flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={needsPhoto}
                  onChange={(e) => setNeedsPhoto(e.target.checked)}
                />
                Needs a done photo
              </label>
            </div>
          </div>

          <div className="space-y-2 sm:col-span-2">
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
        <p role="status" className="label text-ink">
          {added}
        </p>
      ) : null}

      {/* The button on the right on a computer, full width on a phone, with
          the quiet links beside it. */}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="label flex flex-wrap gap-x-4 gap-y-1">
          <button
            type="button"
            className="hover:text-ink min-h-8"
            aria-expanded={more}
            onClick={() => setMore((m) => !m)}
          >
            {more ? "Fewer options ↑" : "Details, photo ↓"}
          </button>
          {nameSaved && !more ? (
            <span>
              as {myName} ·{" "}
              <button
                type="button"
                className="hover:text-ink underline underline-offset-4"
                onClick={() => setMore(true)}
              >
                change
              </button>
            </span>
          ) : null}
        </p>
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
