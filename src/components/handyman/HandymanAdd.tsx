"use client";

import { useEffect, useId, useState } from "react";

import { addHandymanItem } from "@/app/handyman/actions";
import {
  readRememberedName,
  rememberName,
  SignedAs,
} from "@/components/tasks/SignedAs";
import { PRIORITIES, PRIORITY_LABEL, type Priority } from "@/lib/handyman-math";

import { PhotoField } from "./PhotoField";
import type { VenueOption, Viewer } from "./types";

const WHEN: Record<Priority, string> = {
  urgent: "fix by tomorrow",
  high: "within 3 days",
  normal: "within a week",
  low: "within 2 weeks",
};

function newId(): string {
  return crypto.randomUUID();
}

/**
 * Add one thing to fix. What it is, how urgent, a photo if there is one.
 * Staff add for their own venue; Ruben and a CH leader pick the venue.
 */
export function HandymanAdd({
  viewer,
  venues,
  defaultVenueId,
}: {
  viewer: Viewer;
  venues: VenueOption[];
  defaultVenueId: string;
}) {
  const [id, setId] = useState(newId);
  const [venueId, setVenueId] = useState(defaultVenueId);
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [remembered, setRemembered] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const titleId = useId();
  const venueFieldId = useId();

  useEffect(() => {
    const n = readRememberedName();
    if (n) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(n);
      setRemembered(n);
    }
  }, []);

  const needsName = viewer !== "handyman";

  async function submit() {
    setBusy(true);
    setError(null);
    setAdded(null);
    const data = new FormData();
    data.set("id", id);
    data.set("venueId", venueId);
    data.set("title", title);
    data.set("priority", priority);
    if (photoPath) data.set("photoPath", photoPath);
    if (needsName) data.set("requestedBy", name);
    const result = await addHandymanItem({ error: null }, data);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (needsName) {
      rememberName(name);
      setRemembered(name.trim());
    }
    setAdded(title.trim());
    setId(newId());
    setTitle("");
    setPriority("normal");
    setPhotoPath(null);
  }

  return (
    <div className="space-y-4">
      {viewer !== "staff" ? (
        <div className="space-y-2">
          <label className="label" htmlFor={venueFieldId}>
            Where
          </label>
          <select
            id={venueFieldId}
            className="field"
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.code}
                {v.name && v.name !== v.code ? ` · ${v.name}` : ""}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="space-y-2">
        <label className="label" htmlFor={titleId}>
          What needs fixing
        </label>
        <textarea
          id={titleId}
          className="field resize-y"
          rows={2}
          maxLength={300}
          placeholder="Back door sticks and won't lock"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="label mb-2">How urgent</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PRIORITIES.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={priority === p}
              onClick={() => setPriority(p)}
              className={`min-h-11 rounded-[6px] px-3 py-2 text-left ring-1 ring-inset ${
                priority === p
                  ? p === "urgent"
                    ? "bg-warn text-on-warn ring-warn"
                    : "bg-ink text-paper ring-ink"
                  : "ring-card-border hover:ring-muted"
              }`}
            >
              <span className="text-body block font-medium">
                {PRIORITY_LABEL[p].en}
              </span>
              <span
                className={`label block ${priority === p ? "text-current opacity-80" : ""}`}
              >
                {WHEN[p]}
              </span>
            </button>
          ))}
        </div>
      </fieldset>

      <PhotoField
        itemId={id}
        kind="ask"
        label="Add a photo"
        path={photoPath}
        setPath={setPhotoPath}
        setError={setError}
      />

      {needsName ? (
        <SignedAs
          key={remembered ?? ""}
          id={nameId}
          verb="Adding"
          label="Your name"
          name={name}
          setName={setName}
          remembered={remembered}
        />
      ) : null}

      {error ? (
        <p role="alert" className="text-body text-warn">
          {error}
        </p>
      ) : null}
      {added ? (
        <p role="status" className="text-body">
          Added: <span className="font-medium">{added}</span>
        </p>
      ) : null}

      <button
        type="button"
        className="btn w-full sm:w-auto"
        disabled={busy || !title.trim()}
        onClick={() => void submit()}
      >
        {busy ? "Adding…" : "Add to the list"}
      </button>
    </div>
  );
}
