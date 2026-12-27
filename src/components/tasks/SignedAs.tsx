"use client";

import { useState } from "react";

export const NAME_KEY = "ch-tasks-my-name";

export function readRememberedName(): string | null {
  try {
    const n = localStorage.getItem(NAME_KEY);
    return n && n.trim() ? n.trim() : null;
  } catch {
    return null;
  }
}

export function rememberName(value: string) {
  try {
    localStorage.setItem(NAME_KEY, value.trim());
  } catch {
    // Not remembered next time, that is all.
  }
}

/**
 * Who is adding, commenting or marking done. On a shared iPad the last
 * person's name is remembered, so it is shown in plain words with a Not you?
 * button beside it, never filled in quietly. Without a remembered name the box
 * is open, and it stays open while it is typed in: it only folds back to the
 * line once a name has been saved by a successful action.
 */
export function SignedAs({
  id,
  verb,
  label,
  name,
  setName,
  remembered,
  error,
}: {
  id: string;
  /** "Adding", "Commenting", "Marking done". */
  verb: string;
  /** The box's label when it is open: "Added by", "Your name". */
  label: string;
  name: string;
  setName: (v: string) => void;
  /** The name saved on this device, or null when there is none yet. */
  remembered: string | null;
  /** A problem with the name, printed right under it. */
  error?: string;
}) {
  const [switching, setSwitching] = useState(false);

  const problem = error ? (
    <p role="alert" className="text-body text-warn">
      {error}
    </p>
  ) : null;

  if (remembered && !switching) {
    return (
      <div className="space-y-2">
        <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-body">
            {verb} as <span className="font-medium">{remembered}</span>
          </p>
          <button
            type="button"
            className="btn-ghost min-h-11"
            onClick={() => {
              setSwitching(true);
              setName("");
            }}
          >
            Not you?
          </button>
        </div>
        {problem}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="field"
        autoComplete="name"
        maxLength={80}
        placeholder="Your first and last name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {problem}
    </div>
  );
}
