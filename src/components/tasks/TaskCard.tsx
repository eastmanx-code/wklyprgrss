"use client";

import { useEffect, useId, useRef, useState } from "react";

import {
  acknowledgeTask,
  addComment,
  cancelTask,
  completeTask,
  editTask,
  reopenTask,
  taskUploadTarget,
  type ActionState,
} from "@/app/tasks/actions";
import { compressToJpeg, decodeMessage } from "@/lib/compress";

import {
  readRememberedName,
  rememberName as saveName,
  SignedAs,
} from "./SignedAs";

export type TaskCardData = {
  id: string;
  venueCode: string;
  title: string;
  detail: string | null;
  assignee: string;
  due: string;
  dueLabel: string;
  daysLate: number;
  dueToday: boolean;
  needsPhoto: boolean;
  photoUrl: string | null;
  createdBy: string;
  createdLabel: string;
  doneAt: string | null;
  doneLabel: string | null;
  doneBy: string | null;
  doneNote: string | null;
  donePhotoUrl: string | null;
  ackBy: string | null;
  ackLabel: string | null;
  comments: { id: string; body: string; author: string; when: string }[];
};

type Panel = null | "done" | "edit" | "comment";

/**
 * One CH task. The line says what, where, who and when, with lateness in the
 * warning colour. Under it, the thread of comments, and the buttons the
 * session is allowed: Done and Comment for the venue, plus Edit, Cancel and
 * Reopen for a CH leader. One panel open at a time, so a phone never shows a
 * wall of forms.
 */
export function TaskCard({
  task,
  isLeader,
  canAct,
  assignees,
}: {
  task: TaskCardData;
  isLeader: boolean;
  /** May mark done and comment: a CH leader, or this venue's manager. */
  canAct: boolean;
  assignees: string[];
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [name, setName] = useState("");
  const [remembered, setRemembered] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Read after hydration so the server render and the first client render
  // agree.
  useEffect(() => {
    const n = readRememberedName();
    if (n) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(n);
      setRemembered(n);
    }
  }, []);

  function rememberName(value: string) {
    saveName(value);
    setRemembered(value.trim());
  }

  async function run(
    action: (prev: ActionState, data: FormData) => Promise<ActionState>,
    data: FormData,
  ): Promise<boolean> {
    setBusy(true);
    setError(null);
    data.set("id", task.id);
    const result = await action({ error: null }, data);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return false;
    }
    setPanel(null);
    return true;
  }

  const open = !task.doneAt;
  const late = open && task.daysLate > 0;

  return (
    <li
      className={`bg-inset rounded-[6px] p-4 ring-1 ring-inset ${
        late ? "ring-warn/40" : "ring-transparent"
      }`}
    >
      <div className="flex items-start gap-3">
        {task.photoUrl ? (
          <a href={task.photoUrl} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={task.photoUrl}
              alt=""
              className="h-14 w-14 shrink-0 rounded object-cover"
            />
          </a>
        ) : null}
        <div className="min-w-0 flex-1">
          <p
            className={`text-body break-words ${open ? "" : "text-muted line-through"}`}
          >
            {task.title}
          </p>
          <p className="label mt-1 flex flex-wrap gap-x-2 gap-y-1">
            <span className="text-ink">{task.venueCode}</span>
            <span>·</span>
            <span className="text-ink">{task.assignee}</span>
            <span>·</span>
            {open ? (
              late ? (
                <span className="text-warn font-medium">
                  due {task.dueLabel} · {task.daysLate}{" "}
                  {task.daysLate === 1 ? "day" : "days"} late
                </span>
              ) : task.dueToday ? (
                <span className="text-ink font-medium">due today</span>
              ) : (
                <span>due {task.dueLabel}</span>
              )
            ) : (
              <span>
                done {task.doneLabel}
                {task.doneBy ? ` by ${task.doneBy}` : ""}
              </span>
            )}
            {open && task.needsPhoto ? (
              <>
                <span>·</span>
                <span>photo needed</span>
              </>
            ) : null}
          </p>
          {task.detail ? (
            <p className="note text-muted mt-2 whitespace-pre-line break-words">
              {task.detail}
            </p>
          ) : null}
          {!open && (task.doneNote || task.donePhotoUrl) ? (
            <div className="mt-2 flex items-start gap-3">
              {task.donePhotoUrl ? (
                <a href={task.donePhotoUrl} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={task.donePhotoUrl}
                    alt="Done"
                    className="h-14 w-14 shrink-0 rounded object-cover"
                  />
                </a>
              ) : null}
              {task.doneNote ? (
                <p className="note break-words">{task.doneNote}</p>
              ) : null}
            </div>
          ) : null}
          <p className="label text-muted mt-2">
            added by {task.createdBy} · {task.createdLabel}
            {open ? (
              task.ackBy ? (
                <>
                  {" · "}
                  <span className="whitespace-nowrap">
                    seen by {task.ackBy} {task.ackLabel}
                  </span>
                </>
              ) : (
                <>
                  {" · "}
                  <span
                    className={`whitespace-nowrap ${late ? "text-warn" : ""}`}
                  >
                    not seen yet
                  </span>
                </>
              )
            ) : null}
          </p>
        </div>
      </div>

      {task.comments.length > 0 ? (
        <ul className="border-divider mt-3 space-y-2 border-0 border-t pt-3">
          {task.comments.map((c) => (
            <li key={c.id}>
              <p className="note whitespace-pre-line break-words">{c.body}</p>
              <p className="label text-muted mt-0.5">
                {c.author} · {c.when}
              </p>
            </li>
          ))}
        </ul>
      ) : null}

      {canAct ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {open && !task.ackBy && !isLeader ? (
            <button
              type="button"
              className="btn min-h-11"
              disabled={busy}
              onClick={() => {
                // Asked every time, with the remembered name filled in, so a
                // shared iPad never records the last person as having seen it.
                const who = (
                  window.prompt("Your first and last name", name.trim()) || ""
                ).trim();
                if (!who) return;
                setName(who);
                const data = new FormData();
                data.set("by", who);
                void run(acknowledgeTask, data).then((ok) => {
                  if (ok) rememberName(who);
                });
              }}
            >
              Got it
            </button>
          ) : null}
          {open ? (
            <button
              type="button"
              className={
                panel === "done"
                  ? "btn-ghost bg-ink text-paper hover:bg-ink min-h-11"
                  : "btn-ghost min-h-11"
              }
              onClick={() => setPanel(panel === "done" ? null : "done")}
            >
              Done
            </button>
          ) : null}
          <button
            type="button"
            className={
              panel === "comment"
                ? "btn-ghost bg-ink text-paper hover:bg-ink min-h-11"
                : "btn-ghost min-h-11"
            }
            onClick={() => setPanel(panel === "comment" ? null : "comment")}
          >
            Comment
            {task.comments.length > 0 ? ` (${task.comments.length})` : ""}
          </button>
          {isLeader && open ? (
            <button
              type="button"
              className={
                panel === "edit"
                  ? "btn-ghost bg-ink text-paper hover:bg-ink min-h-11"
                  : "btn-ghost min-h-11"
              }
              onClick={() => setPanel(panel === "edit" ? null : "edit")}
            >
              Edit
            </button>
          ) : null}
          {isLeader && !open ? (
            <button
              type="button"
              className="btn-ghost min-h-11"
              disabled={busy}
              onClick={() => void run(reopenTask, new FormData())}
            >
              Reopen
            </button>
          ) : null}
        </div>
      ) : null}

      {panel === "comment" ? (
        <CommentForm
          name={name}
          remembered={remembered}
          setName={setName}
          busy={busy}
          onSubmit={async (body) => {
            const data = new FormData();
            data.set("body", body);
            data.set("author", name);
            const ok = await run(addComment, data);
            if (ok) rememberName(name);
            return ok;
          }}
        />
      ) : null}

      {panel === "done" ? (
        <DoneForm
          taskId={task.id}
          needsPhoto={task.needsPhoto}
          name={name}
          remembered={remembered}
          setName={setName}
          busy={busy}
          setError={setError}
          onSubmit={async (note, photoPath) => {
            const data = new FormData();
            data.set("doneBy", name);
            data.set("note", note);
            if (photoPath) data.set("photoPath", photoPath);
            const ok = await run(completeTask, data);
            if (ok) rememberName(name);
          }}
        />
      ) : null}

      {panel === "edit" ? (
        <EditForm
          task={task}
          assignees={assignees}
          busy={busy}
          onSave={(title, assignee, due) => {
            const data = new FormData();
            data.set("title", title);
            data.set("assignee", assignee);
            data.set("due", due);
            void run(editTask, data);
          }}
          onCancelTask={() => {
            if (window.confirm("Take this task off the list?")) {
              void run(cancelTask, new FormData());
            }
          }}
        />
      ) : null}

      {error ? (
        <p role="alert" className="text-body text-warn mt-2">
          {error}
        </p>
      ) : null}
    </li>
  );
}

function CommentForm({
  name,
  remembered,
  setName,
  busy,
  onSubmit,
}: {
  name: string;
  remembered: string | null;
  setName: (v: string) => void;
  busy: boolean;
  onSubmit: (body: string) => Promise<boolean>;
}) {
  const [body, setBody] = useState("");
  const id = useId();
  return (
    <div className="mt-3 space-y-3">
      <textarea
        className="field resize-y"
        rows={2}
        maxLength={1000}
        placeholder="Add a comment"
        aria-label="Comment"
        autoFocus
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <SignedAs
        key={remembered ?? ""}
        id={id}
        verb="Commenting"
        label="Your name"
        name={name}
        setName={setName}
        remembered={remembered}
      />
      <button
        type="button"
        className="btn w-full sm:w-auto"
        disabled={busy || !body.trim()}
        onClick={async () => {
          if (await onSubmit(body.trim())) setBody("");
        }}
      >
        {busy ? "Saving…" : "Post comment"}
      </button>
    </div>
  );
}

function DoneForm({
  taskId,
  needsPhoto,
  name,
  remembered,
  setName,
  busy,
  setError,
  onSubmit,
}: {
  taskId: string;
  needsPhoto: boolean;
  name: string;
  remembered: string | null;
  setName: (v: string) => void;
  busy: boolean;
  setError: (v: string | null) => void;
  onSubmit: (note: string, photoPath: string | null) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const id = useId();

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
    const target = await taskUploadTarget(taskId, "done");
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

  return (
    <div className="mt-3 space-y-3">
      <SignedAs
        key={remembered ?? ""}
        id={id}
        verb="Marking done"
        label="Your name"
        name={name}
        setName={setName}
        remembered={remembered}
      />
      <textarea
        className="field resize-y"
        rows={2}
        maxLength={500}
        placeholder="Note (optional)"
        aria-label="Note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt="Done"
            className="h-14 w-14 shrink-0 rounded object-cover"
          />
        ) : null}
        {/* No capture attribute: the phone offers the camera and the photo
            library both. */}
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
              : needsPhoto
                ? "Add the done photo"
                : "Add a photo (optional)"}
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
      </div>
      <button
        type="button"
        className="btn w-full sm:w-auto"
        disabled={busy || uploading || (needsPhoto && !photoPath)}
        onClick={() => void onSubmit(note.trim(), photoPath)}
      >
        {busy ? "Saving…" : "Mark done"}
      </button>
    </div>
  );
}

function EditForm({
  task,
  assignees,
  busy,
  onSave,
  onCancelTask,
}: {
  task: TaskCardData;
  assignees: string[];
  busy: boolean;
  onSave: (title: string, assignee: string, due: string) => void;
  onCancelTask: () => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [assignee, setAssignee] = useState(task.assignee);
  const [due, setDue] = useState(task.due);
  const listId = `edit-names-${task.id}`;
  return (
    <div className="mt-3 space-y-3">
      <input
        className="field"
        aria-label="What needs doing"
        maxLength={300}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <input
          className="field"
          aria-label="Assignee"
          list={listId}
          autoComplete="off"
          maxLength={80}
          value={assignee}
          onChange={(e) => setAssignee(e.target.value)}
        />
        <datalist id={listId}>
          {assignees.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <input
          type="date"
          className="field"
          aria-label="Due"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => onSave(title.trim(), assignee.trim(), due)}
        >
          {busy ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          className="btn-ghost text-warn min-h-11"
          disabled={busy}
          onClick={onCancelTask}
        >
          Cancel task
        </button>
      </div>
    </div>
  );
}
