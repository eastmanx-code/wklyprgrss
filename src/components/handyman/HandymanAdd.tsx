"use client";

import { useEffect, useId, useState } from "react";

import { addHandymanItem } from "@/app/handyman/actions";
import {
  readRememberedName,
  rememberName,
  SignedAs,
} from "@/components/tasks/SignedAs";
import { PRIORITIES, PRIORITY_LABEL, byVenueOrder, type Priority } from "@/lib/handyman-math";

import { PhotoField } from "./PhotoField";
import type { VenueOption, Viewer } from "./types";

const WHEN: Record<Priority, string> = {
  urgent: "by tomorrow",
  high: "within 3 days",
  normal: "within a week",
  low: "within 2 weeks",
};

function newId(): string {
  return crypto.randomUUID();
}

/**
 * Add one thing to fix: where, what, how urgent, a photo if there is one.
 * Staff start on their own venue and can pick another.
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
  const [trade, setTrade] = useState("handyman");
  const [where, setWhere] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [remembered, setRemembered] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const titleId = useId();
  const venueFieldId = useId();
  const whereId = useId();
  const tradeId = useId();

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
    data.set("trade", trade);
    data.set("where", where);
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
    setWhere("");
    setTrade("handyman");
    setPriority("normal");
    setPhotoPath(null);
  }

  return (
    <div className="space-y-4">
      {venues.length > 0 ? (
        <div className="space-y-2">
          <label className="label" htmlFor={venueFieldId}>
            Location
          </label>
          <select
            id={venueFieldId}
            className="field"
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
          >
            <option value="" disabled>
              Pick a location
            </option>
            {[...venues].sort((a, b) => byVenueOrder(a.code, b.code)).map((v) => (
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
          The job, short
        </label>
        {/* Short and plain, the way it reads on the list: VENUE > TASK.
            A comma becomes a space as it is typed; titles never carry one. */}
        <input
          id={titleId}
          className="field min-h-12"
          maxLength={120}
          placeholder="Repair back door"
          value={title}
          onChange={(e) => setTitle(e.target.value.replace(/,/g, " "))}
        />
      </div>

      <div className="space-y-2">
        <label className="label" htmlFor={whereId}>
          Where exactly
        </label>
        <input
          id={whereId}
          className="field min-h-12"
          maxLength={120}
          placeholder="Back hallway, left of the walk-in"
          value={where}
          onChange={(e) => setWhere(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <label className="label" htmlFor={tradeId}>
          Kind of job
        </label>
        <select
          id={tradeId}
          className="field min-h-12"
          value={trade}
          onChange={(e) => setTrade(e.target.value)}
        >
          <option value="handyman">Handyman</option>
          <option value="plumbing">Plumbing</option>
          <option value="electrical">Electrical</option>
          <option value="refrigeration">Refrigeration</option>
          <option value="cleaning">Cleaning</option>
        </select>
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
        disabled={busy || !title.trim() || !venueId}
        onClick={() => void submit()}
      >
        {busy ? "Adding…" : "Add to the list"}
      </button>
    </div>
  );
}
