"use client";

import { useEffect, useId, useState } from "react";

import {
  addHandymanComment,
  answerHandymanQuestion,
  editHandymanItem,
  bumpHandymanItem,
  clearBeastPriority,
  completeRubenTask,
  escalateHandymanItem,
  markHandymanDone,
  removeHandymanItem,
  reopenHandymanItem,
  type ActionState,
} from "@/app/handyman/actions";
import {
  readRememberedName,
  rememberName,
  SignedAs,
} from "@/components/tasks/SignedAs";
import { PRIORITIES, PRIORITY_LABEL, byVenueOrder } from "@/lib/handyman-math";

import { PhotoField } from "./PhotoField";
import type {
  HandymanItem,
  HistoryKind,
  TaskItem,
  Trade,
  VenueOption,
  Viewer,
} from "./types";

const KIND: Record<HistoryKind, string> = {
  added: "Added",
  done: "Marked done",
  reopened: "Reopened",
  escalated: "BEAST PRIORITY",
  bumped: "Still waiting",
  removed: "Removed",
  answered: "Answered",
  retagged: "Retagged",
  edited: "Edited",
  comment: "Comment",
};

const TRADE: Record<HandymanItem["trade"], string> = {
  handyman: "Handyman",
  plumbing: "Plumbing",
  electrical: "Electrical",
  refrigeration: "Refrigeration",
  cleaning: "Cleaning",
};

type Run = (
  action: (prev: ActionState, data: FormData) => Promise<ActionState>,
  data?: FormData,
) => Promise<boolean>;

/** The name typed or remembered on this phone, for anyone but Ruben. */
function useName(active: boolean) {
  const [name, setName] = useState("");
  const [remembered, setRemembered] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const n = readRememberedName();
    if (n) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(n);
      setRemembered(n);
    }
  }, [active]);
  return { name, setName, remembered };
}

function useRun(id: string, onDone: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run: Run = async (action, data = new FormData()) => {
    setBusy(true);
    setError(null);
    data.set("id", id);
    if (!data.has("by")) data.set("by", readRememberedName() ?? "");
    const result = await action({ error: null }, data);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return false;
    }
    onDone();
    return true;
  };
  return { run, error, setError, busy };
}

/** The one line: VENUE > TASK. Big enough to read at arm's length. */
function Line({
  code,
  title,
  done,
}: {
  code: string;
  title: string;
  done?: boolean;
}) {
  return (
    <p
      className={`text-[15px] leading-snug font-medium break-words ${
        done ? "text-muted line-through" : "text-ink"
      }`}
    >
      <span className="text-muted">{code} &gt; </span>
      {title}
    </p>
  );
}

function Flag({
  children,
  warn,
}: {
  children: React.ReactNode;
  warn?: boolean;
}) {
  return (
    <span
      className={`label text-[11px] font-medium ${warn ? "text-warn" : "text-ink"}`}
    >
      {children}
    </span>
  );
}

/** Days since first listed. A yellow box once a job has waited a month. */
export const AGING_DAYS = 30;
function Age({ days }: { days: number }) {
  const text = days === 1 ? "1 day" : `${days} days`;
  return days >= AGING_DAYS ? (
    <span className="label bg-warn text-on-warn rounded-sm px-1.5 text-[11px] font-semibold">
      {text}
    </span>
  ) : (
    <Flag>{text}</Flag>
  );
}

/** Mark done: a photo of it fixed if there is one, a note, and a name. */
function DonePanel({
  itemId,
  viewer,
  busy,
  setError,
  onSubmit,
}: {
  itemId: string;
  viewer: Viewer;
  busy: boolean;
  setError: (e: string | null) => void;
  onSubmit: (data: FormData, name: string) => void;
}) {
  const [note, setNote] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const { name, setName, remembered } = useName(viewer !== "handyman");
  const nameId = useId();
  return (
    <div className="space-y-4 pb-4">
      <PhotoField
        itemId={itemId}
        kind="done"
        label="Photo of it fixed (needed)"
        path={photoPath}
        setPath={setPhotoPath}
        setError={setError}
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
      {viewer !== "handyman" ? (
        <SignedAs
          key={remembered ?? ""}
          id={nameId}
          verb="Marking done"
          label="Your name"
          name={name}
          setName={setName}
          remembered={remembered}
        />
      ) : null}
      {/* Every Done needs a photo, so the button waits for one. */}
      <button
        type="button"
        className="btn w-full"
        disabled={busy || !photoPath}
        onClick={() => {
          const data = new FormData();
          data.set("note", note);
          data.set("doneBy", name);
          if (photoPath) data.set("photoPath", photoPath);
          onSubmit(data, name);
        }}
      >
        {busy ? "Saving…" : "Mark done"}
      </button>
    </div>
  );
}

/** The reply to a question B asked on an item. */
function AnswerBox({
  viewer,
  busy,
  onSubmit,
}: {
  viewer: Viewer;
  busy: boolean;
  onSubmit: (data: FormData, name: string) => void;
}) {
  const [answer, setAnswer] = useState("");
  const { name, setName, remembered } = useName(viewer !== "handyman");
  const nameId = useId();
  return (
    <div className="mt-4 space-y-4">
      <textarea
        className="field resize-y"
        rows={2}
        maxLength={500}
        placeholder="Your answer"
        aria-label="Your answer"
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
      />
      {viewer !== "handyman" ? (
        <SignedAs
          key={remembered ?? ""}
          id={nameId}
          verb="Answering"
          label="Your name"
          name={name}
          setName={setName}
          remembered={remembered}
        />
      ) : null}
      <button
        type="button"
        className="btn w-full sm:w-auto"
        disabled={busy || answer.trim().length < 2}
        onClick={() => {
          const data = new FormData();
          data.set("answer", answer);
          data.set("by", name);
          onSubmit(data, name);
        }}
      >
        {busy ? "Saving…" : "Send answer"}
      </button>
    </div>
  );
}

/** A note anyone leaves on a job. It lands in History with their name. */
function CommentBox({
  viewer,
  busy,
  onSubmit,
}: {
  viewer: Viewer;
  busy: boolean;
  onSubmit: (data: FormData, name: string, clear: () => void) => void;
}) {
  const [note, setNote] = useState("");
  const { name, setName, remembered } = useName(viewer !== "handyman");
  const ids = useId();
  return (
    <div className="space-y-4">
      <div>
        <label className="label" htmlFor={`${ids}-c`}>
          Comment
        </label>
        <textarea
          id={`${ids}-c`}
          className="field resize-y"
          rows={2}
          maxLength={500}
          placeholder="Parts on order or need access first"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {viewer !== "handyman" && note.trim() ? (
        <SignedAs
          key={remembered ?? ""}
          id={`${ids}-n`}
          verb="Commenting"
          label="Your name"
          name={name}
          setName={setName}
          remembered={remembered}
        />
      ) : null}
      {note.trim() ? (
        <button
          type="button"
          className="btn w-full sm:w-auto"
          disabled={busy || note.trim().length < 2}
          onClick={() => {
            const data = new FormData();
            data.set("note", note);
            data.set("by", name);
            onSubmit(data, name, () => setNote(""));
          }}
        >
          {busy ? "Saving…" : "Add comment"}
        </button>
      ) : null}
    </div>
  );
}

const TRADES: Trade[] = [
  "handyman",
  "plumbing",
  "electrical",
  "refrigeration",
  "cleaning",
];

/** Fix what a job says: title, venue, urgency, trade, where, who is on it. */
function EditPanel({
  item,
  venues,
  busy,
  onCancel,
  onSubmit,
}: {
  item: HandymanItem;
  venues: VenueOption[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (data: FormData) => void;
}) {
  const [title, setTitle] = useState(item.title);
  const [venueId, setVenueId] = useState(item.venueId);
  const [priority, setPriority] = useState(item.priority);
  const [trade, setTrade] = useState<Trade>(item.trade);
  const [where, setWhere] = useState(item.locationDetail ?? "");
  const [assignee, setAssignee] = useState(item.assignee ?? "");
  const ids = useId();
  return (
    <div className="bg-inset space-y-4 rounded-[6px] p-4">
      <div>
        <label className="label" htmlFor={`${ids}-t`}>
          The job
        </label>
        <input
          id={`${ids}-t`}
          className="field"
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value.replace(/,/g, " "))}
        />
      </div>
      <div>
        <label className="label" htmlFor={`${ids}-w`}>
          Where exactly
        </label>
        <input
          id={`${ids}-w`}
          className="field"
          maxLength={120}
          placeholder="Back hallway left of the walk-in"
          value={where}
          onChange={(e) => setWhere(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label className="label" htmlFor={`${ids}-v`}>
            Location
          </label>
          <select
            id={`${ids}-v`}
            className="field"
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
          >
            {[...venues]
              .sort((a, b) => byVenueOrder(a.code, b.code))
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code}
                </option>
              ))}
          </select>
        </div>
        <div className="min-w-0">
          <label className="label" htmlFor={`${ids}-p`}>
            Urgency
          </label>
          <select
            id={`${ids}-p`}
            className="field"
            value={priority}
            onChange={(e) =>
              setPriority(e.target.value as HandymanItem["priority"])
            }
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p].en}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`${ids}-k`}>
          Kind of job
        </label>
        <select
          id={`${ids}-k`}
          className="field"
          value={trade}
          onChange={(e) => setTrade(e.target.value as Trade)}
        >
          {TRADES.map((t) => (
            <option key={t} value={t}>
              {TRADE[t]}
            </option>
          ))}
        </select>
      </div>
      {trade !== "handyman" ? (
        <div>
          <label className="label" htmlFor={`${ids}-a`}>
            Who is on it
          </label>
          <input
            id={`${ids}-a`}
            className="field"
            maxLength={80}
            placeholder="Plumber or company"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
          />
        </div>
      ) : null}
      <div className="flex gap-3">
        <button
          type="button"
          className="btn flex-1"
          disabled={busy || !title.trim()}
          onClick={() => {
            const data = new FormData();
            data.set("title", title);
            data.set("venueId", venueId);
            data.set("priority", priority);
            data.set("trade", trade);
            data.set("where", where);
            data.set("assignee", trade !== "handyman" ? assignee : "");
            onSubmit(data);
          }}
        >
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * One job, one line: VENUE > TASK, its urgency, and Done. B's PIN also gets a
 * one-tap BEAST button. Tapping the line opens everything else: the detail,
 * the photos, the dates, the question, the history.
 */
export function HandymanRow({
  item,
  viewer,
  venues = [],
  canBeast = false,
  inBeastSection = false,
}: {
  item: HandymanItem;
  viewer: Viewer;
  venues?: VenueOption[];
  canBeast?: boolean;
  inBeastSection?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [bumped, setBumped] = useState(false);
  const { run, error, setError, busy } = useRun(item.id, () => {
    setDoneOpen(false);
    setEditing(false);
  });
  const open = !item.doneAt;
  const needsAnswer = Boolean(item.question && !item.answer);
  const urgent = open && item.priority === "urgent";

  return (
    <li className="border-divider border-0 border-b last:border-b-0">
      <div className="flex items-center gap-2 py-4">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="min-h-12 min-w-0 flex-1 text-left"
        >
          <Line code={item.venueCode} title={item.title} done={!open} />
          {item.locationDetail ? (
            <p className="note text-muted mt-1 break-words">
              {item.locationDetail}
            </p>
          ) : null}
          {/* Every job carries one date on the line: the day it was first
              listed and how many days it has waited, or when it was done.
              HANDYMAN has no due dates. */}
          <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
            {open ? (
              <>
                <Flag>
                  Listed {item.firstFlaggedLabel ?? item.createdLabel}
                </Flag>
                <Age days={item.ageDays} />
              </>
            ) : (
              <Flag>
                Done {item.doneLabel}
                {item.doneBy ? ` · ${item.doneBy}` : ""}
              </Flag>
            )}
            {item.escalated && open && !inBeastSection ? (
              <Flag warn>BEAST PRIORITY</Flag>
            ) : null}
            {urgent ? <Flag warn>Urgent</Flag> : null}
            {needsAnswer ? <Flag warn>Needs answer</Flag> : null}
            {item.trade !== "handyman" ? (
              <Flag warn>{TRADE[item.trade]} · not handyman</Flag>
            ) : null}
            {item.trade !== "handyman" && open ? (
              item.assignee ? (
                <Flag>With {item.assignee}</Flag>
              ) : (
                <Flag warn>Nobody on it</Flag>
              )
            ) : null}
          </span>
        </button>
        {open && canBeast && !item.escalated ? (
          <button
            type="button"
            className="btn-ghost text-warn min-h-12 shrink-0"
            // A yellow outline so it reads as a live button, not a greyed one,
            // and the same size as Done so the pair lines up down the list.
            // Two short lines so the full words fit beside Done on a phone.
            // Inline because the button class sets its own padding and fill.
            style={{
              padding: "0 6px",
              width: 80,
              whiteSpace: "normal",
              lineHeight: 1.2,
              textAlign: "center",
              fontWeight: 600,
              fontSize: "var(--t-label)",
              letterSpacing: "var(--track-label)",
              background: "transparent",
              boxShadow: "inset 0 0 0 1.5px var(--color-warn)",
            }}
            disabled={busy}
            aria-label="Make it BEAST PRIORITY"
            title="BEAST PRIORITY"
            onClick={() => void run(escalateHandymanItem)}
          >
            Beast
            <br />
            priority
          </button>
        ) : null}
        {open ? (
          <button
            type="button"
            className={`min-h-12 shrink-0 ${
              doneOpen ? "btn-ghost bg-ink text-paper hover:bg-ink" : "btn"
            }`}
            style={{ padding: 0, width: 80 }}
            onClick={() => setDoneOpen(!doneOpen)}
          >
            Done
          </button>
        ) : null}
      </div>

      {doneOpen ? (
        <DonePanel
          itemId={item.id}
          viewer={viewer}
          busy={busy}
          setError={setError}
          onSubmit={(data, name) =>
            void run(markHandymanDone, data).then((ok) => {
              if (ok && viewer !== "handyman" && name.trim())
                rememberName(name);
            })
          }
        />
      ) : null}

      {expanded ? (
        <div className="space-y-4 pb-4">
          {item.photoUrls.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {item.photoUrls.map((url, i) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open photo ${i + 1}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt=""
                    className="h-24 w-24 rounded object-cover"
                  />
                </a>
              ))}
            </div>
          ) : null}
          {item.detail ? (
            <p className="note whitespace-pre-line break-words">
              {item.detail}
            </p>
          ) : null}

          {item.question ? (
            <div className="bg-inset rounded-[6px] p-4">
              <p className="note break-words">
                <span className="text-warn font-medium">B asked: </span>
                {item.question}
              </p>
              {item.answer ? (
                <p className="note mt-2 break-words">
                  <span className="font-medium">
                    {item.answeredBy ?? "Answer"}:{" "}
                  </span>
                  {item.answer}
                </p>
              ) : (
                <AnswerBox
                  viewer={viewer}
                  busy={busy}
                  onSubmit={(data, name) =>
                    void run(answerHandymanQuestion, data).then((ok) => {
                      if (ok && viewer !== "handyman" && name.trim())
                        rememberName(name);
                    })
                  }
                />
              )}
            </div>
          ) : null}

          {item.trade !== "handyman" ? (
            <p className="note text-warn break-words">
              Not handyman work: {TRADE[item.trade].toLowerCase()}. This one
              needs someone else. Kept here so it is not lost.
            </p>
          ) : null}

          {item.escalated && open ? (
            <p className="note text-warn break-words">
              <span className="font-medium">BEAST PRIORITY</span>
              {item.escalationNote ? `: ${item.escalationNote}` : ""}
            </p>
          ) : null}

          <dl className="label grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
            <dt>Urgency</dt>
            <dd className="text-ink">{PRIORITY_LABEL[item.priority].en}</dd>
            <dt>Added</dt>
            <dd className="text-ink">
              {item.createdLabel}
              {item.requestedBy ? ` · ${item.requestedBy}` : ""}
            </dd>
            {item.firstFlaggedLabel ? (
              <>
                <dt>First flagged</dt>
                <dd className="text-ink">{item.firstFlaggedLabel}</dd>
              </>
            ) : null}
            {item.walkLinked ? (
              <>
                <dt>Walkthrough</dt>
                <dd className="text-ink">Done here signs it off there too</dd>
              </>
            ) : null}
            {item.bumpCount > 0 ? (
              <>
                <dt>Asked again</dt>
                <dd className="text-warn">{item.bumpCount}×</dd>
              </>
            ) : null}
          </dl>

          {!open && (item.doneNote || item.donePhotoUrl) ? (
            <div className="flex items-start gap-3">
              {item.donePhotoUrl ? (
                <a href={item.donePhotoUrl} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.donePhotoUrl}
                    alt="Fixed"
                    className="h-20 w-20 shrink-0 rounded object-cover"
                  />
                </a>
              ) : null}
              {item.doneNote ? (
                <p className="note break-words">{item.doneNote}</p>
              ) : null}
            </div>
          ) : null}

          {item.history.length > 0 ? (
            <details>
              <summary className="label hover:text-ink min-h-11 cursor-pointer py-3">
                History · {item.history.length}
              </summary>
              <ol className="border-divider space-y-2 border-0 border-l pl-3">
                {item.history.map((h, i) => (
                  <li key={i} className="flex items-start gap-3">
                    {h.photoUrl ? (
                      <a href={h.photoUrl} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={h.photoUrl}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded object-cover"
                        />
                      </a>
                    ) : null}
                    <div className="min-w-0">
                      <p className="note break-words">
                        {KIND[h.kind]} by {h.actor}
                        {h.note ? `: ${h.note}` : ""}
                      </p>
                      <p className="label text-muted">{h.when}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}

          {open ? (
            <CommentBox
              viewer={viewer}
              busy={busy}
              onSubmit={(data, name, clear) =>
                void run(addHandymanComment, data).then((ok) => {
                  if (!ok) return;
                  clear();
                  if (viewer !== "handyman" && name.trim()) rememberName(name);
                })
              }
            />
          ) : null}

          {editing ? (
            <EditPanel
              item={item}
              venues={venues}
              busy={busy}
              onCancel={() => setEditing(false)}
              onSubmit={(data) => void run(editHandymanItem, data)}
            />
          ) : null}

          <div className="flex flex-wrap gap-3">
            {open && !editing ? (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            ) : null}
            {open && viewer === "staff" ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={busy || bumped}
                onClick={() =>
                  void run(bumpHandymanItem).then((ok) => ok && setBumped(true))
                }
              >
                {bumped ? "Sent" : "Still waiting"}
              </button>
            ) : null}
            {open && canBeast && item.escalated ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={busy}
                onClick={() => void run(clearBeastPriority)}
              >
                Take off BEAST PRIORITY
              </button>
            ) : null}
            {!open ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={busy}
                onClick={() => void run(reopenHandymanItem)}
              >
                Not fixed, reopen
              </button>
            ) : null}
            {viewer === "admin" ? (
              <button
                type="button"
                className="btn-ghost text-muted"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Take this off the list?")) {
                    void run(removeHandymanItem);
                  }
                }}
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-body text-warn pb-3">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/** A CH Task assigned to Ruben: the same one line, and Done. */
export function TaskRow({ task, viewer }: { task: TaskItem; viewer: Viewer }) {
  const [expanded, setExpanded] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const { run, error, setError, busy } = useRun(task.id, () =>
    setDoneOpen(false),
  );
  return (
    <li className="border-divider border-0 border-b last:border-b-0">
      <div className="flex items-center gap-2 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="min-h-12 min-w-0 flex-1 py-1 text-left"
        >
          <Line code={task.venueCode} title={task.title} />
          <span className="mt-1 flex flex-wrap gap-x-3">
            <Flag>CH Task</Flag>
          </span>
        </button>
        <button
          type="button"
          className={`min-h-12 shrink-0 ${
            doneOpen ? "btn-ghost bg-ink text-paper hover:bg-ink" : "btn"
          }`}
          style={{ padding: 0, width: 80 }}
          onClick={() => setDoneOpen(!doneOpen)}
        >
          Done
        </button>
      </div>
      {doneOpen ? (
        <DonePanel
          itemId={task.id}
          viewer={viewer}
          busy={busy}
          setError={setError}
          onSubmit={(data, name) =>
            void run(completeRubenTask, data).then((ok) => {
              if (ok && viewer !== "handyman" && name.trim())
                rememberName(name);
            })
          }
        />
      ) : null}
      {expanded ? (
        <div className="space-y-2 pb-4">
          {task.detail ? (
            <p className="note whitespace-pre-line break-words">
              {task.detail}
            </p>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-body text-warn pb-3">
          {error}
        </p>
      ) : null}
    </li>
  );
}
