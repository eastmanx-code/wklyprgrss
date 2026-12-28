"use client";

import { useEffect, useId, useState } from "react";

import {
  bumpHandymanItem,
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
import type { HandymanItem, Viewer } from "./types";

/** Only the sources worth saying: added here or from the open list goes unsaid. */
const SOURCE: Partial<Record<HandymanItem["source"], string>> = {
  whatsapp: "from WhatsApp",
  walk: "from a walkthrough",
};

const KIND: Record<HandymanItem["history"][number]["kind"], string> = {
  added: "Added",
  done: "Marked done",
  reopened: "Reopened",
  escalated: "BEAST PRIORITY",
  bumped: "Still waiting",
  removed: "Removed",
};

type Panel = null | "done" | "escalate";

/**
 * One thing to fix. The photo is the first thing on the left and opens full
 * size. Anyone marks it done or puts a done one back; staff can say it is
 * still waiting; a CH leader escalates or removes it.
 */
export function HandymanCard({
  item,
  viewer,
  showVenue,
  canBeast = false,
}: {
  item: HandymanItem;
  viewer: Viewer;
  showVenue: boolean;
  /** B's PIN only: may set BEAST PRIORITY. */
  canBeast?: boolean;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bumped, setBumped] = useState(false);
  const [name, setName] = useState("");
  const [remembered, setRemembered] = useState<string | null>(null);
  const nameId = useId();

  useEffect(() => {
    if (panel !== "done") return;
    const n = readRememberedName();
    if (n) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(n);
      setRemembered(n);
    }
  }, [panel]);

  async function run(
    action: (prev: ActionState, data: FormData) => Promise<ActionState>,
    data: FormData = new FormData(),
  ): Promise<boolean> {
    setBusy(true);
    setError(null);
    data.set("id", item.id);
    if (!data.has("by")) data.set("by", readRememberedName() ?? "");
    const result = await action({ error: null }, data);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return false;
    }
    setPanel(null);
    setNote("");
    setPhotoPath(null);
    return true;
  }

  const open = !item.doneAt;
  const late = open && item.daysLate > 0;
  const urgent = open && item.priority === "urgent";

  const toggle = (p: Panel) =>
    panel === p
      ? "btn-ghost bg-ink text-paper hover:bg-ink min-h-11"
      : "btn-ghost min-h-11";

  return (
    <li
      className={`bg-inset rounded-[6px] p-4 ring-1 ring-inset ${
        item.escalated && open
          ? "ring-warn"
          : late
            ? "ring-warn/40"
            : "ring-transparent"
      }`}
    >
      <div className="flex items-start gap-3">
        {item.photoUrls.length > 0 ? (
          <div className="flex shrink-0 flex-col gap-2">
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
                  className="h-20 w-20 rounded object-cover"
                />
              </a>
            ))}
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <p
            className={`text-body break-words ${open ? "" : "text-muted line-through"}`}
          >
            {item.title}
          </p>
          <p className="label mt-1 flex flex-wrap gap-x-2 gap-y-1">
            {showVenue ? (
              <>
                <span className="text-ink font-medium">{item.venueCode}</span>
                <span>·</span>
              </>
            ) : null}
            <span className={urgent ? "text-warn font-medium" : "text-ink"}>
              {PRIORITY_LABEL[item.priority].en}
            </span>
            <span>·</span>
            {open ? (
              late ? (
                <span
                  className="text-warn font-medium"
                  title={`due ${item.dueLabel}`}
                >
                  {lateLabel(item.daysLate)}
                </span>
              ) : (
                <span>due {item.dueLabel}</span>
              )
            ) : (
              <span>
                done {item.doneLabel}
                {item.doneBy ? ` by ${item.doneBy}` : ""}
              </span>
            )}
          </p>
          {item.detail ? (
            <p className="note text-muted mt-2 whitespace-pre-line break-words">
              {item.detail}
            </p>
          ) : null}
          {item.escalated && open ? (
            <p className="note text-warn mt-2 break-words">
              <span className="font-medium">BEAST PRIORITY</span>
              {item.escalationNote ? `: ${item.escalationNote}` : ""}
            </p>
          ) : null}
          {!open && (item.doneNote || item.donePhotoUrl) ? (
            <div className="mt-2 flex items-start gap-3">
              {item.donePhotoUrl ? (
                <a href={item.donePhotoUrl} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.donePhotoUrl}
                    alt="Fixed"
                    className="h-16 w-16 shrink-0 rounded object-cover"
                  />
                </a>
              ) : null}
              {item.doneNote ? (
                <p className="note break-words">{item.doneNote}</p>
              ) : null}
            </div>
          ) : null}
          <p className="label text-muted mt-2">
            {item.requestedBy ? `${item.requestedBy} · ` : ""}
            {item.createdLabel}
            {SOURCE[item.source] ? ` · ${SOURCE[item.source]}` : ""}
            {item.bumpCount > 0 ? (
              <span className="text-warn">
                {" "}
                · asked again {item.bumpCount}×
              </span>
            ) : null}
          </p>
        </div>
      </div>

      {item.history.length > 0 ? (
        <details className="mt-3">
          <summary className="label hover:text-ink cursor-pointer">
            History · {item.history.length}
          </summary>
          <ol className="border-divider mt-2 space-y-2 border-0 border-l pl-3">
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

      <div className="mt-3 flex flex-wrap gap-2">
        {open ? (
          <button
            type="button"
            className={toggle("done")}
            onClick={() => setPanel(panel === "done" ? null : "done")}
          >
            Done
          </button>
        ) : null}
        {open && canBeast && !item.escalated ? (
          <button
            type="button"
            className={toggle("escalate")}
            onClick={() => setPanel(panel === "escalate" ? null : "escalate")}
          >
            BEAST PRIORITY
          </button>
        ) : null}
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

      {panel === "done" ? (
        <div className="mt-3 space-y-3">
          <PhotoField
            itemId={item.id}
            kind="done"
            label="Photo of it fixed"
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
            className="btn w-full sm:w-auto"
            disabled={busy}
            onClick={() => {
              const data = new FormData();
              data.set("note", note);
              data.set("doneBy", name);
              if (photoPath) data.set("photoPath", photoPath);
              void run(markHandymanDone, data).then((ok) => {
                if (ok && viewer !== "handyman") rememberName(name);
              });
            }}
          >
            {busy ? "Saving…" : "Mark done"}
          </button>
        </div>
      ) : null}

      {panel === "escalate" ? (
        <div className="mt-3 space-y-3">
          <p className="note text-muted">
            Puts it in BEAST PRIORITY at the top of Ruben&apos;s list, urgent, due tomorrow.
          </p>
          <textarea
            className="field resize-y"
            rows={2}
            maxLength={500}
            placeholder="Why (optional)"
            aria-label="Why"
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button
            type="button"
            className="btn w-full sm:w-auto"
            disabled={busy}
            onClick={() => {
              const data = new FormData();
              data.set("note", note);
              data.set("by", readRememberedName() ?? "");
              void run(escalateHandymanItem, data);
            }}
          >
            {busy ? "Saving…" : "Make it BEAST PRIORITY"}
          </button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-body text-warn mt-2">
          {error}
        </p>
      ) : null}
    </li>
  );
}
