"use client";

import { useEffect, useRef, useState } from "react";

import { useT } from "@/components/Lang";
import {
  onAllClear,
  onNudge,
  serverAnswered,
  serverDidNotAnswer,
} from "@/lib/server-pulse";

type State = { locked: boolean; message: string | null; admin: boolean };

const CLEAR: State = { locked: false, message: null, admin: false };

/**
 * How often an open screen asks whether a hold is up.
 *
 * Once every five minutes, per device, and that is all. It was every thirty
 * seconds from every showing tab and once more on every page load, which made
 * it the single busiest address on the site: 6,130 asks in a day, nearly all
 * answered "no", each one a server function the host bills for. On 2026-12-06
 * the host paused the whole site for the month's allowance.
 *
 * The list nudges this to ask at once when it has reason to (see
 * nudgeHoldCheck), so a crew on a list still gets a hold inside a minute.
 */
const POLL_OPEN_MS = 300_000;
/** While a hold is up, so it lifts soon after the switch goes back off. */
const POLL_HELD_MS = 30_000;
/** How long one ask may hang before it is dropped and the next one scheduled. */
const POLL_TIMEOUT_MS = 8_000;
/**
 * After a miss, back off: thirty seconds, then a minute, two, four, and never
 * slower than the ordinary five. A server that is struggling does not need
 * every open phone asking it faster than usual whether it is struggling.
 */
const BACKOFF_FIRST_MS = 30_000;
const BACKOFF_MAX_MS = 300_000;
/** Misses in a row before the page says so. One slow reply is not an outage. */
const MISSES_BEFORE_SAYING = 2;
/** A nudge inside this long of the last ask is the same news and is dropped. */
const NUDGE_GAP_MS = 5_000;

/**
 * The last answer, kept where every tab and every page load on this device can
 * read it.
 *
 * The loop below lives and dies with the page, and a full page load starts a
 * new one that used to ask straight away. Somebody opening six lists in a row
 * asked six times in a minute. With the answer kept here, the new page reads
 * what the last one learned and waits out the rest of the five minutes, and
 * two tabs open side by side share one ask between them.
 *
 * Only ever an "all clear". A hold is never trusted from here: while one is
 * up, every page asks for itself.
 */
const SHARED_KEY = "ww-hold-asked";

function readShared(): number {
  try {
    const at = Number(window.localStorage.getItem(SHARED_KEY));
    return Number.isFinite(at) ? at : 0;
  } catch {
    // Private mode, or storage switched off. The page asks for itself.
    return 0;
  }
}

function writeShared(at: number | null): void {
  try {
    if (at === null) window.localStorage.removeItem(SHARED_KEY);
    else window.localStorage.setItem(SHARED_KEY, String(at));
  } catch {
    // Nothing to do: the next page simply asks.
  }
}

/**
 * The site-wide maintenance hold, watched from every open device.
 *
 * A deploy restarts the server under whoever is on the floor. This is the
 * courtesy that turns a screen quietly going stale into an honest "back in a
 * moment": the admin flips the switch before the deploy, every phone polls it
 * and drops a full-screen hold over the list, and the hold lifts on its own the
 * instant the switch goes back off. Nothing is saved by it and nothing is
 * blocked by it — the ticks already save themselves — it only keeps a person in
 * a walk-in from mistaking a restart for a broken app and sending a 911 text.
 *
 * Two things make it safe. It never navigates: the hold lies over the list, so
 * when it clears the crew are exactly where they were. And a poll that fails is
 * not an answer — while the server is mid-restart the fetch simply fails, the
 * last known state stands, and the hold clears only on the first real reply
 * that says it is off. So the hold stays up through the very restart it is
 * covering, which is the whole point.
 *
 * The admin running the deploy is let straight through — they get a thin banner
 * instead of the stop, because holding them out of the site they are deploying
 * would be the one place this switch could do harm.
 */
export function MaintenanceGate() {
  const t = useT();
  const [state, setState] = useState<State>(CLEAR);
  // The server has stopped answering while the phone still has signal. Not a
  // hold anybody set: the thing a hold exists to explain, happening unplanned.
  const [silent, setSilent] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // The poll loop is scheduled once and must see the current lock state without
  // re-subscribing, so it reads it from here rather than from a stale closure.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    let inFlight = false;
    // Tracked here rather than read back from React, so the very next tick
    // after a reply already knows whether a hold is up.
    let locked = stateRef.current.locked;
    let misses = 0;
    // When this device last asked, by this page or by another one.
    let askedAt = 0;

    // A miss with no signal is the phone's, not the server's, and the list
    // page already says "offline" for that. Only a miss while online counts.
    function missed() {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      serverDidNotAnswer();
      misses += 1;
      if (alive && misses >= MISSES_BEFORE_SAYING) setSilent(true);
    }

    function clearTimer() {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
    }

    function every(): number {
      if (locked) return POLL_HELD_MS;
      if (misses > 0)
        return Math.min(BACKOFF_FIRST_MS * 2 ** (misses - 1), BACKOFF_MAX_MS);
      return POLL_OPEN_MS;
    }

    /**
     * ONE loop per page, ever.
     *
     * This used to start a second loop every time the phone woke up, and a
     * third on the focus event that arrives with it, and none of them was ever
     * stopped. A phone that had been picked up fifty times in a shift was
     * running a hundred loops, and when it woke they all fired in the same
     * instant. By the end of a night that was most of the traffic on the site:
     * 19,472 of these in the eleven o'clock hour on 2026-11-10, against 346
     * for the busiest real page, and the server stopped answering anybody for
     * four minutes in the middle of close.
     *
     * So: the pending timer is always cleared before another is set, a second
     * ask never starts while one is out, and a page nobody is looking at does
     * not ask at all. The next ask is timed from the last one, not from now,
     * so waking a phone does not ask again unless the five minutes are up.
     */
    function schedule() {
      clearTimer();
      if (!alive || document.hidden) return;
      timer = window.setTimeout(
        poll,
        Math.max(0, askedAt + every() - Date.now()),
      );
    }

    /**
     * Whether another page on this device already has a fresh all-clear.
     * Never while a hold is up or the server is missing: those ask directly.
     */
    function alreadyAsked(): boolean {
      if (locked || misses > 0) return false;
      const at = readShared();
      if (at <= askedAt || Date.now() - at >= POLL_OPEN_MS) return false;
      askedAt = at;
      return true;
    }

    async function poll() {
      // Hidden pages do not ask. The wake handler picks the loop back up.
      if (!alive || inFlight || document.hidden) return;
      clearTimer();
      if (alreadyAsked()) {
        schedule();
        return;
      }
      inFlight = true;
      askedAt = Date.now();
      // A server that has stopped answering must not leave this hanging for
      // half a minute, holding a connection the crew's own taps need.
      const giveUp = new AbortController();
      const hung = window.setTimeout(() => giveUp.abort(), POLL_TIMEOUT_MS);
      try {
        const res = await fetch("/api/maintenance", {
          cache: "no-store",
          signal: giveUp.signal,
        });
        if (res.ok) {
          const next = (await res.json()) as State;
          locked = next.locked;
          misses = 0;
          serverAnswered();
          // Only an all-clear is shared. See SHARED_KEY.
          writeShared(next.locked ? null : askedAt);
          if (alive) {
            setState(next);
            setSilent(false);
          }
        } else {
          // Not ok: keep the last known state and back off.
          missed();
        }
      } catch {
        // Network down, server mid-restart, or the ask timed out. Hold
        // whatever we last knew.
        missed();
      } finally {
        window.clearTimeout(hung);
        inFlight = false;
        schedule();
      }
    }

    // A phone coming back to the foreground picks the loop up where it was:
    // at once if the five minutes ran out while it slept, otherwise when they
    // do. Going to the background stops the loop. Both events arrive together
    // on a wake; clearing the timer first makes the second one a no-op.
    function onWake() {
      if (document.hidden) {
        clearTimer();
        return;
      }
      schedule();
    }

    // Something else on the page has reason to think the answer changed.
    function onNudged() {
      if (!alive || inFlight || document.hidden) return;
      if (Date.now() - askedAt < NUDGE_GAP_MS) return;
      // Asked directly, whatever another page learned a minute ago.
      writeShared(null);
      void poll();
    }

    // Another ask on this page just came back saying no hold is up. That is
    // this loop's answer too, so the clock restarts from it and nothing is
    // sent. Never while a hold is up or the server has been missing: those
    // still ask for themselves, so the screen learns the moment it lifts.
    function onCleared() {
      if (!alive || inFlight || locked || misses > 0) return;
      askedAt = Date.now();
      writeShared(askedAt);
      schedule();
    }

    void poll();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    const offNudge = onNudge(onNudged);
    const offCleared = onAllClear(onCleared);
    return () => {
      alive = false;
      clearTimer();
      offNudge();
      offCleared();
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
    // Mount once; the loop reschedules itself and tracks the lock locally.
  }, []);

  // Only crews are stopped. showModal/close are idempotent-guarded because
  // calling either in the wrong state throws.
  const held = state.locked && !state.admin;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (held && !dialog.open) dialog.showModal();
    else if (!held && dialog.open) dialog.close();
  }, [held]);

  return (
    <>
      {/* The admin's own view of the switch they threw: enough to remember it
          is on, never enough to be in their way. */}
      {state.locked && state.admin ? (
        <div
          role="status"
          className="bg-warn text-on-warn fixed inset-x-0 top-0 z-50 px-4 py-2 text-center text-label font-medium tracking-[0.08em]"
        >
          Maintenance hold is ON · crews are seeing the wait screen
        </div>
      ) : null}

      {/* The server went quiet on its own. Said in one line, at the top, and
          not as a stop: the list still works, the checks still save on the
          phone, and the one thing a person needs is to know that so they do
          not give up and walk away. It clears itself on the first reply. */}
      {silent && !state.locked ? (
        <div
          role="status"
          className="bg-warn text-on-warn fixed inset-x-0 top-0 z-50 px-4 py-2 text-center text-label font-medium tracking-[0.08em]"
        >
          {t(
            "The server is not answering. Keep going: your checks are saved on this phone and go up on their own.",
            "El servidor no responde. Sigue: tus marcas se guardan en este teléfono y se envían solas.",
          )}
        </div>
      ) : null}

      {/* Full-screen stop for the crew. A dialog, so it traps focus and the
          back key cannot slip behind it, and it never navigates — the list is
          still underneath when the hold lifts. There is deliberately no way to
          dismiss it: the way out is the hold coming off. */}
      <dialog
        ref={dialogRef}
        className="ww-dialog"
        aria-labelledby="ww-maint-title"
        onCancel={(event) => event.preventDefault()}
      >
        <div className="ww-dialog-body text-center">
          <p className="label text-warn">{t("Hold on", "Un momento")}</p>
          <h1
            id="ww-maint-title"
            className="text-metric mt-3 leading-tight font-medium"
          >
            {t("Back in a moment", "Volvemos enseguida")}
          </h1>
          <p className="note text-muted mx-auto mt-4 max-w-sm leading-relaxed">
            {state.message ??
              t(
                "We're updating the app. Your work is saved — stay on this screen and it will pick up right where you left off.",
                "Estamos actualizando la app. Tu trabajo está guardado — quédate en esta pantalla y seguirá justo donde lo dejaste.",
              )}
          </p>
          <p className="label text-muted mt-8">
            {t("Nothing was lost", "No se perdió nada")}
          </p>
        </div>
      </dialog>
    </>
  );
}
