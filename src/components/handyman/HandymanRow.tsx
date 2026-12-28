"use client";

import { useEffect, useId, useState } from "react";

import {
  answerHandymanQuestion,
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
import { PRIORITY_LABEL, lateLabel } from "@/lib/handyman-math";

import { PhotoField } from "./PhotoField";
import type { HandymanItem, HistoryKind, TaskItem, Viewer } from "./types";

const KIND: Record<HistoryKind, string> = {
  added: "Added",
  done: "Marked done",
  reopened: "Reopened",
  escalated: "BEAST PRIORITY",
  bumped: "Still waiting",
  removed: "Removed",
  answered: "Answered",
  retagged: "Retagged",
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
function Line({ code, title, done }: { code: string; title: string; done?: boolean }) {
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

function Flag({ children, warn }: { children: React.ReactNode; warn?: boolean }) {
  return (
    <span
      className={`label text-[11px] font-medium ${warn ? "text-warn" : "text-ink"}`}
    >
      {children}
    </span>
  );
}

/** Mark done: a photo of it fixed if there is one, a note, and a name. */
function DonePanel({
  itemId,
  viewer,
  needsPhoto,
  busy,
  setError,
  onSubmit,
}: {
  itemId: string;
  viewer: Viewer;
  needsPhoto?: boolean;
  busy: boolean;
  setError: (e: string | null) => void;
  onSubmit: (data: FormData, name: string) => void;
}) {
  const [note, setNote] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const { name, setName, remembered } = useName(viewer !== "handyman");
  const nameId = useId();
  return (
    <div className="space-y-3 pb-4">
      <PhotoField
        itemId={itemId}
        kind="done"
        label={needsPhoto ? "Photo of it fixed (needed)" : "Photo of it fixed"}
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
      <button
        type="button"
        className="btn min-h-12 w-full"
        disabled={busy}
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
    <div className="mt-2 space-y-3">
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
        className="btn min-h-12 w-full sm:w-auto"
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

/**
 * One job, one line: VENUE > TASK, its urgency, and Done. B's PIN also gets a
 * one-tap BEAST button. Tapping the line opens everything else: the detail,
 * the photos, the dates, the question, the history.
 */
export function HandymanRow({
  item,
  viewer,
  canBeast = false,
  inBeastSection = false,
}: {
  item: HandymanItem;
  viewer: Viewer;
  canBeast?: boolean;
  inBeastSection?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [bumped, setBumped] = useState(false);
  const { run, error, setError, busy } = useRun(item.id, () => {
    setDoneOpen(false);
  });
  const open = !item.doneAt;
  const needsAnswer = Boolean(item.question && !item.answer);
  const urgent = open && item.priority === "urgent";

  return (
    <li className="border-divider border-0 border-b last:border-b-0">
      <div className="flex items-center gap-2 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="min-h-12 min-w-0 flex-1 py-1 text-left"
        >
          <Line code={item.venueCode} title={item.title} done={!open} />
          {/* Every job carries its date on the line: due, or how late, or
              when it was done. */}
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
            {open ? (
              item.daysLate > 0 ? (
                <Flag warn>
                  Due {item.dueLabel} · {lateLabel(item.daysLate)}
                </Flag>
              ) : (
                <Flag>Due {item.dueLabel}</Flag>
              )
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
          </span>
        </button>
        {open && canBeast && !item.escalated ? (
          <button
            type="button"
            className="btn-ghost text-warn min-h-12 shrink-0"
            // Narrow on purpose, so the job keeps the width. Inline because the
            // button class sets its own padding.
            // Two short lines so the full words fit beside Done on a phone.
            style={{
              padding: "0 8px",
              minWidth: 72,
              whiteSpace: "normal",
              lineHeight: 1.15,
              textAlign: "center",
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
            style={{ padding: "0 14px" }}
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
          needsPhoto={item.walkLinked}
          busy={busy}
          setError={setError}
          onSubmit={(data, name) =>
            void run(markHandymanDone, data).then((ok) => {
              if (ok && viewer !== "handyman" && name.trim()) rememberName(name);
            })
          }
        />
      ) : null}

      {expanded ? (
        <div className="space-y-3 pb-4">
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
                  <img src={url} alt="" className="h-24 w-24 rounded object-cover" />
                </a>
              ))}
            </div>
          ) : null}
          {item.detail ? (
            <p className="note whitespace-pre-line break-words">{item.detail}</p>
          ) : null}

          {item.question ? (
            <div className="bg-inset rounded-[6px] p-3">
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
                      if (ok && viewer !== "handyman" && name.trim()) rememberName(name);
                    })
                  }
                />
              )}
            </div>
          ) : null}

          {item.trade !== "handyman" ? (
            <p className="note text-warn break-words">
              Not handyman work: {TRADE[item.trade].toLowerCase()}. This one needs
              someone else. Kept here so it is not lost.
            </p>
          ) : null}

          {item.escalated && open ? (
            <p className="note text-warn break-words">
              <span className="font-medium">BEAST PRIORITY</span>
              {item.escalationNote ? `: ${item.escalationNote}` : ""}
            </p>
          ) : null}

          <dl className="label grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
            {open ? (
              <>
                <dt>Due</dt>
                <dd className={item.daysLate > 0 ? "text-warn" : "text-ink"}>
                  {item.dueLabel}
                  {item.daysLate > 0 ? ` · ${lateLabel(item.daysLate)}` : ""}
                </dd>
              </>
            ) : null}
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
              {item.doneNote ? <p className="note break-words">{item.doneNote}</p> : null}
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

          {(open && viewer === "staff") ||
          (open && canBeast && item.escalated) ||
          !open ||
          viewer === "admin" ? (
          <div className="flex flex-wrap gap-2">
            {open && viewer === "staff" ? (
              <button
                type="button"
                className="btn-ghost min-h-11"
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
                className="btn-ghost min-h-11"
                disabled={busy}
                onClick={() => void run(clearBeastPriority)}
              >
                Take off BEAST PRIORITY
              </button>
            ) : null}
            {!open ? (
              <button
                type="button"
                className="btn-ghost min-h-11"
                disabled={busy}
                onClick={() => void run(reopenHandymanItem)}
              >
                Not fixed, reopen
              </button>
            ) : null}
            {viewer === "admin" ? (
              <button
                type="button"
                className="btn-ghost text-muted min-h-11"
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

/** A CH Task assigned to Ruben: the same one line, and Done. */
export function TaskRow({ task, viewer }: { task: TaskItem; viewer: Viewer }) {
  const [expanded, setExpanded] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const { run, error, setError, busy } = useRun(task.id, () => setDoneOpen(false));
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
            {task.daysLate > 0 ? (
              <Flag warn>
                Due {task.dueLabel} · {lateLabel(task.daysLate)}
              </Flag>
            ) : (
              <Flag>Due {task.dueLabel}</Flag>
            )}
            <Flag>CH Task</Flag>
          </span>
        </button>
        <button
          type="button"
          className={`min-h-12 shrink-0 px-4 ${
            doneOpen ? "btn-ghost bg-ink text-paper hover:bg-ink" : "btn"
          }`}
          onClick={() => setDoneOpen(!doneOpen)}
        >
          Done
        </button>
      </div>
      {doneOpen ? (
        <DonePanel
          itemId={task.id}
          viewer={viewer}
          needsPhoto={task.needsPhoto}
          busy={busy}
          setError={setError}
          onSubmit={(data, name) =>
            void run(completeRubenTask, data).then((ok) => {
              if (ok && viewer !== "handyman" && name.trim()) rememberName(name);
            })
          }
        />
      ) : null}
      {expanded ? (
        <div className="space-y-2 pb-4">
          {task.detail ? (
            <p className="note whitespace-pre-line break-words">{task.detail}</p>
          ) : null}
          <p className="label text-[11px]">Due {task.dueLabel}</p>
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
