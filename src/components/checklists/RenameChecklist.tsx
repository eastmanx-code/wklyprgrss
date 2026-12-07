"use client";

import { useActionState } from "react";

import { renameChecklist, type ManageState } from "@/app/checklists/manage";

const initial: ManageState = { error: null };

/**
 * The list's name, changeable by a manager.
 *
 * Closed by default and under the header, the same as the Spanish name: a
 * rename is rare, and the person on this screen is usually here to change a
 * line. Says up front what moves and what does not, because "rename" on a
 * record people sign is a word that makes them ask whether history goes too.
 */
export function RenameChecklist({
  checklistId,
  role,
  roleEs,
}: {
  checklistId: string;
  role: string;
  roleEs: string | null;
}) {
  const [state, action, pending] = useActionState(renameChecklist, initial);

  return (
    <details className="panel-quiet mb-3">
      <summary className="label cursor-pointer">Rename this list</summary>

      <form action={action} className="mt-4 space-y-3">
        <input type="hidden" name="checklistId" value={checklistId} />
        <label className="block">
          <span className="label text-muted">New name</span>
          <input
            name="role"
            className="field mt-1"
            defaultValue={role}
            maxLength={40}
            required
            autoComplete="off"
          />
        </label>
        <label className="block">
          <span className="label text-muted">In Spanish · optional</span>
          <input
            name="roleEs"
            className="field mt-1"
            defaultValue={roleEs ?? ""}
            maxLength={40}
            autoComplete="off"
          />
        </label>
        <p className="note text-muted leading-relaxed">
          The crew sees the new name on the clipboard right away. Every line,
          every signed night and every photo stays with this list. If another
          list already uses the name you type, this one joins it under that
          position.
        </p>
        {state.error ? (
          <p role="alert" className="text-body text-warn">
            {state.error}
          </p>
        ) : null}
        <button type="submit" className="btn btn-sm" disabled={pending}>
          {pending ? "Renaming…" : "Rename"}
        </button>
      </form>
    </details>
  );
}
