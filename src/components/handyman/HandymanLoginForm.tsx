"use client";

import { useActionState } from "react";

import { handymanSignIn, type ActionState } from "@/app/handyman/actions";

const initial: ActionState = { error: null };

export function HandymanLoginForm() {
  const [state, formAction, pending] = useActionState(handymanSignIn, initial);
  return (
    <form action={formAction} className="panel space-y-6 p-6">
      <div className="space-y-3">
        <label className="label" htmlFor="pin">
          Your PIN
        </label>
        <input
          id="pin"
          name="pin"
          autoFocus
          type="password"
          inputMode="numeric"
          autoComplete="off"
          className="field tracking-[0.4em]"
          placeholder="••••••"
        />
      </div>
      {state.error ? (
        <p role="alert" className="text-body text-warn">
          {state.error}
        </p>
      ) : null}
      <button type="submit" className="btn mt-2 w-full" disabled={pending}>
        {pending ? "Checking…" : "Sign in"}
      </button>
    </form>
  );
}
