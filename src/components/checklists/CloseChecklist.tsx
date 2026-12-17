"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { compressToJpeg } from "@/lib/compress";
import { deviceId } from "@/lib/device";
import {
  blobFor,
  canQueue,
  enqueue,
  enqueueProof,
  flush,
  pending as pendingWork,
  proofKey,
  queueWorks,
  queued,
  tickKey,
  whyNotQueued,
  type Held,
  type Op,
  type ProofOp,
  type TickOp,
} from "@/lib/outbox";
import { noteTrouble, flushTrouble, words, type Trouble } from "@/lib/trouble";
import { shouldCompleteOnBlur } from "@/lib/close-tick";
import {
  nudgeHoldCheck,
  reportAllClear,
  serverAnswered,
  serverDidNotAnswer,
  serverLooksUp,
} from "@/lib/server-pulse";
import { useSpanish, useT } from "@/components/Lang";
import { SHIFT_WORDS, type Phase } from "@/lib/checklists";
import {
  dayOfSection,
  isCadenceOnly,
  isOptionalSection,
  owedTonightOnList,
} from "@/lib/due";
import type { CloseItem, ProofKind } from "@/lib/close-checklist";
import {
  captureTarget,
  certifyNight,
  recordCapture,
  reopenNight,
  reportTrouble,
  saveNote,
  markClosedAlone,
  verifyNight,
  tickItem,
} from "@/app/checklists/actions";

/**
 * Write down why a capture did not make it.
 *
 * Never awaited, never thrown from, never shown to anybody on this screen.
 * Every call site is already handling something that matters more, and the
 * person holding the phone can do nothing about the report either way.
 */
const note = (trouble: Trouble) => noteTrouble(trouble, reportTrouble);

/** Weekday names for the "this list runs" line, English then Spanish. */
const DAY_SHORT: Record<string, [string, string]> = {
  SUNDAY: ["Sun", "Dom"],
  MONDAY: ["Mon", "Lun"],
  TUESDAY: ["Tue", "Mar"],
  WEDNESDAY: ["Wed", "Mié"],
  THURSDAY: ["Thu", "Jue"],
  FRIDAY: ["Fri", "Vie"],
  SATURDAY: ["Sat", "Sáb"],
};

export type SavedNight = {
  /** item id -> initials */
  ticks: Record<string, string>;
  /** "itemId:shotIndex" -> what was captured */
  proof: Record<
    string,
    { kind: string; body: string | null; url: string | null }
  >;
  certifiedBy: string | null;
  certifiedAt: string | null;
  /** Why it was signed with items open, when it was. */
  openReason: string | null;
  /**
   * The second signature. Somebody else on the crew saying the work is done.
   *
   * Separate from the first because they are two different claims: I did this,
   * and I checked it. One box was being asked to carry both, and on the first
   * night it carried neither.
   */
  verifiedBy: string | null;
  verifiedAt: string | null;
  /**
   * When the signer said nobody else was in the building, or null.
   *
   * Not a second signature. It is what stands where one would be on a night
   * there was nobody to give it.
   */
  closedAloneAt: string | null;
  /** Certifications this night has already had, oldest first. */
  history: {
    certifiedBy: string | null;
    certifiedAt: string | null;
    reason: string | null;
  }[];
};

type Capture = { url: string; kind: "photo" | "video" };

/**
 * What the device is holding, in words.
 *
 * "3 saved on this device" does not say whether the photograph made it, which
 * is the one thing worth knowing when the signal drops mid-shot.
 */
function describeHeld(ticks: number, proof: number, es = false): string {
  const parts: string[] = [];
  if (ticks > 0)
    parts.push(
      es
        ? `${ticks} ${ticks === 1 ? "marca" : "marcas"}`
        : `${ticks} ${ticks === 1 ? "tick" : "ticks"}`,
    );
  if (proof > 0)
    parts.push(
      es
        ? `${proof} ${proof === 1 ? "foto" : "fotos"}`
        : `${proof} ${proof === 1 ? "photo" : "photos"}`,
    );
  return parts.join(es ? " y " : " and ");
}

/**
 * One capture slot: the item's stable id and which of that item's shots.
 *
 * Keyed by id, not the item's number, because the number is the row's board
 * position and a manager reordering the list changes it. State keyed by
 * position gets remapped to a different item the moment the board is refreshed
 * after a move — which is how a signed list came back with its first box
 * unchecked and two items reported missing. The id never moves, and this is
 * the same shape the saved proof already uses ("itemId:shotIndex").
 */
const slotKey = (itemId: string, shot: number) => `${itemId}:${shot}`;

/**
 * A close checklist, for review. Nothing is saved yet.
 *
 * Two rules shape the whole thing. Evidence is the check: an item that owes a
 * photo or a video cannot be hand-ticked, and capturing the proof is what
 * completes it. And the initials on every tick are what make a shared iPad
 * legible afterwards — four people work a close, and "who did the restrooms"
 * has to have an answer.
 */

/** How often an open list asks the server whether anything changed. */
const CHECK_EVERY_MS = 60_000;
/** How long after the last touch a list keeps asking. Then it waits. */
const CHECK_IDLE_AFTER_MS = 120_000;
/** How long one ask may hang before it is dropped. */
const CHECK_TIMEOUT_MS = 8_000;

/**
 * What a row still owes, as one plain instruction.
 *
 * "To check this off: take the photo, then add your initials." Written to be
 * read once by somebody who has never seen the app, so it names the action and
 * the order and nothing else.
 */
function owedWords(
  owed: { kind: ProofKind }[],
  needsInitials: boolean,
  t: (en: string, es: string) => string,
): string {
  const count = (kind: ProofKind) => owed.filter((s) => s.kind === kind).length;
  const photos = count("photo");
  const videos = count("video");
  const written = count("note");
  const en: string[] = [];
  const es: string[] = [];
  if (photos > 0) {
    en.push(photos === 1 ? "take the photo" : `take the ${photos} photos`);
    es.push(photos === 1 ? "toma la foto" : `toma las ${photos} fotos`);
  }
  if (videos > 0) {
    en.push(videos === 1 ? "record the video" : `record the ${videos} videos`);
    es.push(videos === 1 ? "graba el video" : `graba los ${videos} videos`);
  }
  if (written > 0) {
    en.push("write it in the box below");
    es.push("escríbelo en el cuadro de abajo");
  }
  const tailEn = needsInitials ? ", then add your initials" : "";
  const tailEs = needsInitials ? ", luego pon tus iniciales" : "";
  return t(
    `To check this off: ${en.join(", ")}${tailEn}.`,
    `Para marcarlo: ${es.join(", ")}${tailEs}.`,
  );
}

export function CloseChecklist({
  slug,
  stamp,
  phase,
  items,
  night,
  referenceUrls,
  saved,
  carry = true,
  soloSignoff = false,
  satisfiedEarlier,
}: {
  slug: string;
  /**
   * A fingerprint of the rows this page was drawn from: the items, tonight's
   * ticks, proof and signatures. The list asks the server for the current one
   * and fetches a fresh page only when it differs from this.
   */
  stamp: string;
  /** Open, mid or close. The words a person signs their name to come from it. */
  phase: Phase;
  items: CloseItem[];
  /**
   * Weekly and monthly items already done earlier in this period, by id.
   *
   * A cadence item is owed every night until it is done once, then it clears
   * for the rest of the week or month. This is worked out on the server, where
   * the earlier nights live; a box ticked tonight is not in here, so it still
   * shows, done. Absent or false means not yet done, so still owed.
   */
  satisfiedEarlier?: Record<string, boolean>;
  /**
   * Whether a blank row inherits the initials of the row above it.
   *
   * On for almost every list: one person walks it top to bottom and types their
   * initials once. Off for a list two people work at the same time, where the
   * carry would put the first person's letters on the second person's work.
   */
  carry?: boolean;
  /**
   * Whether this list asks for a second signature after the first.
   *
   * Off for almost every list: once the work is signed, someone else on the
   * crew checks it and signs too. On for a list genuinely worked alone, where
   * no second person is ever in the space to check it — a retail opener, a
   * closing lead on a quiet night. There the second-signature prompt is noise
   * that leaves a finished list reading as unfinished, so it is not shown. The
   * list is complete on the one signature either way; this only hides the ask.
   */
  soloSignoff?: boolean;
  /**
   * The night this list is on, as currentNight sees it.
   *
   * Passed rather than worked out here so the screen and the server agree.
   * A phone with the wrong date would otherwise ask for the wrong day's deep
   * clean and mark the right one missed.
   */
  night: string;
  /** Storage path -> signed URL, for the reference shots. Minted server-side. */
  referenceUrls: Record<string, string>;
  saved: SavedNight;
}) {
  const router = useRouter();
  const CLOSE_CHECKLIST = items;

  /**
   * What tonight actually asks for.
   *
   * A deep clean list is seven items under seven day headings and one of them
   * is tonight's. Counting all seven meant a bartender who did exactly the job
   * saw 0 of 7 and a button offering to sign with seven not done, so doing it
   * right read as failing and nobody touched those lists. Every other list has
   * no day headings, so this is all of it and nothing changes.
   *
   * The rows for the other days still render. Hiding them would take away the
   * one place a person can see what is coming, and somebody who gets ahead on
   * tomorrow's should be able to tick it.
   */
  const [done, setDone] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      items.map((item) => [
        item.id ?? "",
        Boolean(saved.ticks[item.id ?? ""]),
      ]),
    ),
  );
  /**
   * A list of nothing but weekly or monthly work: a monthly deep clean. Its jobs
   * are picked off across the period, so one not done yet is not owed tonight
   * until the period's last night, and the one somebody ticks tonight is what
   * tonight's signature covers. Without this a cook who did one job of twelve
   * was offered only "Sign as failed · 11 not done".
   */
  const cadenceOnly = isCadenceOnly(items);
  const isDue = (item: CloseItem) =>
    owedTonightOnList(
      item.section,
      night,
      item.days,
      Boolean(satisfiedEarlier?.[item.id ?? ""]),
      cadenceOnly,
    ) ||
    (cadenceOnly && Boolean(done[item.id ?? ""]));
  const dueItems = items.filter(isDue);
  const CLOSE_TOTAL = dueItems.length;
  // The list arrived with no rows on it. On a phone that means the page did
  // not load, not that the shift is done — the 6:18pm deep clean signed as
  // "complete" over an untouched fridge was exactly this, a blank render
  // offered a clean bill. Nothing here can be signed; it can only be reloaded.
  const blankLoad = items.length === 0;
  /**
   * The list loaded, and nothing on it is owed tonight.
   *
   * Seneca's weekday server close on a Friday: fifty seven rows, every one of
   * them Sunday to Thursday, because Friday and Saturday have their own list.
   * The count read "0/0 done" and the line under it said "All done. Sign to
   * finish." over a page of unticked boxes, and the signature it offered was
   * one the server refuses. Nothing was wrong with the list. The screen just
   * had no words for a night off, so it borrowed the words for a finished one.
   */
  const nothingTonight = !blankLoad && CLOSE_TOTAL === 0;
  // The nights this list does run, read off its own rows, so the screen can
  // say when to come back. Only when every row names its days; a list that
  // mixes scheduled rows with headings is left to say nothing.
  const runsOn = (() => {
    if (!nothingTonight) return null;
    const order = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
    const seen = new Set<string>();
    for (const item of items) {
      if (!item.days || item.days.length === 0) return null;
      for (const day of item.days) seen.add(day.trim().toUpperCase());
    }
    const days = order.filter((day) => seen.has(day));
    return days.length > 0 ? days : null;
  })();
  const shotsOfKind = (kind: ProofKind) =>
    dueItems.flatMap((item) => item.proof ?? []).filter((s) => s.kind === kind)
      .length;
  const PHOTO_SHOTS = shotsOfKind("photo");
  const VIDEO_SHOTS = shotsOfKind("video");
  const NOTE_SHOTS = shotsOfKind("note");

  // Saved proof is already keyed "itemId:shotIndex", the exact shape slotKey
  // now produces, so each entry drops straight in with no id-to-number lookup.
  const [captures, setCaptures] = useState<Record<string, Capture>>(() =>
    Object.fromEntries(
      Object.entries(saved.proof)
        .filter(([, v]) => v.kind !== "note" && v.url)
        .map(([k, v]) => [
          k,
          { url: v.url as string, kind: v.kind as "photo" | "video" },
        ]),
    ),
  );
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(saved.proof)
        .filter(([, v]) => v.kind === "note" && v.body)
        .map(([k, v]) => [k, v.body as string]),
    ),
  );
  const [rowInitials, setRowInitials] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      items
        .filter((item) => saved.ticks[item.id ?? ""])
        .map((item) => [item.id ?? "", saved.ticks[item.id ?? ""]]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [initialsWanted, setInitialsWanted] = useState<string | null>(null);

  /**
   * Initials typed but not yet ticked survive a reload.
   *
   * A reload is not rare on a shift: a phone that slept, a tab the browser
   * threw away, a site update landing while a list is open. The ticks were
   * always safe on the server. The letters carried down the rows below the
   * last tick were not, and after a reload those rows came back blank, which
   * read as the work being erased. Kept on this phone for this list and this
   * night, and read back once after mount so the server's copy and the
   * phone's never disagree about the first paint.
   */
  const initialsKey = `ww_initials:${slug}:${night}`;
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(initialsKey);
    } catch {
      // No storage, or a private window. The carry works within the page.
    }
    if (!raw) return;
    let kept: Record<string, string>;
    try {
      kept = JSON.parse(raw) as Record<string, string>;
    } catch {
      return;
    }
    // Applied after the first paint, the same way the queue's replay is,
    // so the phone's copy lands on top of the server's rather than racing it.
    const apply = window.setTimeout(() => {
      setRowInitials((current) => {
        const merged = { ...current };
        for (const [itemId, said] of Object.entries(kept)) {
          if (merged[itemId] === undefined && said.trim())
            merged[itemId] = said;
        }
        return merged;
      });
    }, 0);
    return () => window.clearTimeout(apply);
    // Once, on mount: the key never changes for a mounted list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      window.sessionStorage.setItem(initialsKey, JSON.stringify(rowInitials));
    } catch {
      // Same as above. Nothing to do about it and nothing lost that was saved.
    }
  }, [initialsKey, rowInitials]);
  /**
   * The row whose box was tapped before it had what it needs.
   *
   * The box only ever checks or unchecks. It used to do three different
   * things depending on the row: open the keyboard, drop into a text box, or
   * launch the camera. Nobody could tell which from looking, so a tap that
   * did not check read as the app misbehaving. Now a tap that cannot check
   * leaves the box empty and this row says, in words, what is still owed.
   */
  const [nudged, setNudged] = useState<string | null>(null);
  const [certifier, setCertifier] = useState(saved.certifiedBy ?? "");
  /**
   * Why the work is not done, in the signer's words.
   *
   * Required the moment anything is open. The stop screen made a person
   * read what they were leaving; it did not make them account for it, and
   * a deep clean got signed at 6:18pm over an untouched fridge with nothing
   * said. Now the sentence they are certifying is a failure, and a failure
   * has a reason or it has no signature.
   */
  const [openReason, setOpenReason] = useState(saved.openReason ?? "");
  const [signed, setSigned] = useState(Boolean(saved.certifiedAt));
  /**
   * Signed, as facts rather than a sentence.
   *
   * It used to hold the finished English line, which meant the banner on a
   * signed list stayed English after somebody switched the app to Spanish:
   * the words had been baked in at the moment of signing. The screen reads
   * these back in whatever language the phone is set to.
   */
  const [certified, setCertified] = useState<{
    by: string | null;
    done: number | null;
  } | null>(saved.certifiedAt ? { by: saved.certifiedBy, done: null } : null);
  const [shortfall, setShortfall] = useState<string | null>(null);
  /** Work written here that the server has not taken yet. */
  const [outstanding, setOutstanding] = useState(0);
  const [heldProof, setHeldProof] = useState(0);
  const [offline, setOffline] = useState(false);

  /** Which language the list is being read in. Set once, on this device. */
  const spanish = useSpanish();
  const t = useT();

  // One reading of an item, used everywhere the person is shown it. The record
  // and the reports stay English on purpose; the screen follows the reader.
  const titleOf = (item: CloseItem) =>
    spanish && item.titleEs ? item.titleEs : item.title;
  const [confirmingEmpty, setConfirmingEmpty] = useState(false);
  /**
   * Whether the signing block is showing while work is still outstanding.
   *
   * It used to be on screen from the moment the list opened — the attestation,
   * the name field and the signature pad, all sitting under a list at nought
   * done. The whole difficulty this product exists to solve is getting people
   * to do the checklist rather than sign it, and a pad already waiting for a
   * finger is an invitation to do the second. Signing with items open is still
   * completely allowed; it now takes a deliberate tap to reach.
   */
  const [signingOpen, setSigningOpen] = useState(false);
  const signDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = signDialog.current;
    if (!dialog) return;
    if (signingOpen && !dialog.open) dialog.showModal();
    if (!signingOpen && dialog.open) dialog.close();
  }, [signingOpen]);
  const [reopenPin, setReopenPin] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [reopenError, setReopenError] = useState<string | null>(null);

  /**
   * The second signature, kept apart from the first all the way down.
   *
   * Two claims, two names, two pads. Sharing any of it would let one person's
   * finger stand for both, which is the exact thing this is here to stop.
   */
  const [verified, setVerified] = useState<{ by: string | null } | null>(
    saved.verifiedAt ? { by: saved.verifiedBy } : null,
  );
  const [closedAlone, setClosedAlone] = useState(Boolean(saved.closedAloneAt));
  const [markingAlone, setMarkingAlone] = useState(false);
  const [verifier, setVerifier] = useState("");
  const [verifierSigned, setVerifierSigned] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const verifierSignatureRef = useRef<string | null>(null);

  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const notesRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const initialsRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const objectUrls = useRef<string[]>([]);
  const byPointer = useRef(false);
  /**
   * The item whose checkbox is being tapped right now.
   *
   * A tap on the card blurs the focused initials field before the card's own
   * click fires. Both paths complete the tick, so a single tap toggled twice
   * and cancelled itself out, leaving the box unchecked. The pointer sets this
   * on the way down; the blur handler sees it and stands aside, leaving the
   * click to be the one toggle.
   */
  const togglingId = useRef<string | null>(null);
  const signatureRef = useRef<string | null>(null);
  /** True for a few seconds after this device does something, so a poll that
      set off before the change landed cannot come back and undo it. A flag on
      a timer rather than a timestamp: reading the clock during render is not
      allowed, and the question here is only "recently?". */
  const justTouched = useRef(false);
  const quiet = useRef<number | null>(null);
  const draining = useRef(false);

  useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  /**
   * Send what is queued: on arrival, whenever the network comes back, and on
   * a slow timer for the case the browser never fires an online event, which
   * happens when a phone was asleep in a pocket rather than genuinely offline.
   *
   * The timer is thirty seconds because a queued tick is already safe on the
   * device; nothing is lost by taking half a minute to notice, and polling
   * harder on a phone in a cold room only spends battery.
   */
  useEffect(() => {
    const mark = () => setOffline(!navigator.onLine);
    mark();

    // Asked rather than assumed. A store that exists and will not open reads
    // as usable right up to the moment a photograph needs keeping, so the one
    // place that can afford to wait for the real answer waits for it. The
    // offline banner is wired up either way: knowing there is no signal is
    // worth having on a phone that cannot queue, and is worth more.
    void queueWorks().then((works) => {
      if (!works) return;
      void pendingWork().then((held) => {
        setOutstanding(held.total);
        setHeldProof(held.proof);
      });
      void rehydrate();
      void drain();
    });

    // Outside the drain on purpose. A phone whose store will not open never
    // reaches the drain, and that phone is exactly the one whose refusals are
    // waiting to be told about.
    void flushTrouble(reportTrouble);

    const back = () => {
      mark();
      void flushTrouble(reportTrouble);
      void drain();
    };
    const id = window.setInterval(() => void drain(), 30_000);
    window.addEventListener("online", back);
    window.addEventListener("offline", mark);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", back);
      window.removeEventListener("offline", mark);
    };
    // Mounted once. drain reads refs and state setters, both stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Four people work a close on four phones. Everything already persists, but
   * a device that was sitting on this page when someone else ticked item 3 had
   * no way to find out — so two MODs could each believe they were looking at
   * the night and be looking at different ones.
   *
   * Polled rather than subscribed. A close runs a couple of hours on a handful
   * of devices; fifteen seconds is well inside the time it takes to walk to
   * the next thing, and it costs one query rather than a realtime connection
   * to hold open on a phone that keeps sleeping. Only while the tab is
   * actually in front of someone.
   *
   * Never while offline, which is the whole reason the queue exists. Every
   * route here is force-dynamic, so a refresh is a fetch to the server for a
   * fresh payload; with no signal that fetch fails, Next falls back to a hard
   * navigation, and a hard navigation with no connection is the browser's own
   * offline page. The person is then looking at an error instead of the list
   * they were halfway through, within fifteen seconds of walking into the one
   * place this product is for. The queue underneath was working the whole
   * time and never got the chance to prove it.
   *
   * And never while the server is not answering, which is the same trap with
   * signal bars showing. On 2026-11-10 it went quiet for four minutes: every
   * refresh hung, came back as a timeout, and Next reloaded the page onto the
   * timeout. The maintenance check keeps a pulse; when the last ask got no
   * reply this waits, and picks up again on the first one that does.
   *
   * A wake fires two events at once, so anything inside four seconds of the
   * last refresh is the same wake and is dropped.
   *
   * And only while somebody is using the screen. "In front of someone" was
   * taken to mean the tab is showing, and a tab can show for a day with nobody
   * there: on 2026-12-05 one list left up on an office computer asked for
   * itself 3,897 times, one in every fourteen requests the whole site served,
   * and the next afternoon the host paused the site for the month's allowance.
   * So the loop stops two minutes after the last touch, and the first touch
   * after that asks at once, which is the moment the answer matters.
   *
   * And it no longer asks for the page. It asks one small question, "is this
   * still the stamp?", and fetches the page only when the answer is no. Nearly
   * every ask used to come back with a page identical to the one on screen,
   * at about a second of server time each. Once a minute rather than every
   * fifteen seconds, because every tick this person makes already comes back
   * carrying the whole night; the ask is only for somebody looking and not
   * ticking, and it is skipped when a fresh page arrived inside the minute.
   */
  const stampRef = useRef(stamp);
  const freshAt = useRef(0);
  useEffect(() => {
    // A new page from the server, whoever asked for it: a tick, a signature,
    // or the refresh below.
    stampRef.current = stamp;
    freshAt.current = Date.now();
  }, [stamp, saved]);

  useEffect(() => {
    let alive = true;
    let last = 0;
    let asking = false;
    let touched = Date.now();
    const idle = () => Date.now() - touched > CHECK_IDLE_AFTER_MS;

    const check = async (soon: boolean) => {
      if (asking) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (document.visibilityState !== "visible") return;
      if (idle()) return;
      const now = Date.now();
      // A wake fires two events at once; and a page that just arrived from
      // the server already is the answer.
      if (now - last < 4_000) return;
      if (now - freshAt.current < (soon ? 4_000 : CHECK_EVERY_MS - 5_000))
        return;
      last = now;
      asking = true;
      const giveUp = new AbortController();
      const hung = window.setTimeout(() => giveUp.abort(), CHECK_TIMEOUT_MS);
      try {
        const res = await fetch(
          `/api/list-state?slug=${encodeURIComponent(slug)}`,
          { cache: "no-store", signal: giveUp.signal },
        );
        if (!alive) return;
        if (res.ok) {
          serverAnswered();
          const body = (await res.json()) as { stamp?: string; held?: boolean };
          // The same answer tells the hold check whether a hold is up, so
          // it does not have to ask on its own while this list is in use.
          if (body.held) nudgeHoldCheck();
          else if (body.held === false) reportAllClear();
          if (body.stamp && body.stamp !== stampRef.current) router.refresh();
        } else if (res.status === 401 || res.status === 404) {
          // Signed out, or the list was renamed or switched off. The server
          // answered; the page is what knows where to send people, exactly as
          // it did when this loop asked for the page every time.
          serverAnswered();
          router.refresh();
        } else {
          serverDidNotAnswer();
          nudgeHoldCheck();
        }
      } catch {
        // Timed out or failed with signal showing. Say so, and let the hold
        // check confirm it; never fetch the page off the back of a miss.
        if (alive && (typeof navigator === "undefined" || navigator.onLine)) {
          serverDidNotAnswer();
          nudgeHoldCheck();
        }
      } finally {
        window.clearTimeout(hung);
        asking = false;
      }
    };

    // Looking at the screen again counts as using it.
    const wake = () => {
      touched = Date.now();
      void check(true);
    };
    const touch = () => {
      const wasIdle = idle();
      touched = Date.now();
      if (wasIdle) void check(true);
    };
    const id = window.setInterval(() => void check(false), CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    const quiet = { passive: true } as const;
    window.addEventListener("pointerdown", touch, quiet);
    window.addEventListener("keydown", touch, quiet);
    window.addEventListener("scroll", touch, quiet);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("scroll", touch);
    };
  }, [router, slug]);

  /**
   * Server state, merged in.
   *
   * Not while a save is in flight, and not within a few seconds of this
   * person's own last action: a poll that set off before their tick landed
   * would come back without it and undo it in front of them.
   *
   * Ticks follow the server exactly, including removals — someone un-ticking
   * the restrooms because they were not actually done has to reach the other
   * phones, or the next person signs an attestation that says ten of ten when
   * the record says nine. Captures and notes are only ever added: replacing a
   * photo this device just took would swap a local file for a signed URL and
   * reload the image for nothing, and rewriting a note would fight whoever is
   * typing it.
   */
  useEffect(() => {
    // Queued writes have not reached the server, so what the server just sent
    // back does not know about them. Letting it through would untick a row in
    // front of somebody who ticked it thirty seconds ago in a cold room, which
    // is the exact failure the queue exists to prevent.
    if (saving || justTouched.current || outstanding > 0) return;

    setDone((current) => {
      let changed = false;
      const next = { ...current };
      for (const item of items) {
        const id = item.id ?? "";
        const on = Boolean(saved.ticks[id]);
        if (on !== Boolean(next[id])) {
          next[id] = on;
          changed = true;
        }
      }
      return changed ? next : current;
    });

    setRowInitials((current) => {
      let changed = false;
      const next = { ...current };
      for (const item of items) {
        const id = item.id ?? "";
        const theirs = saved.ticks[id];
        if (theirs && next[id] !== theirs) {
          next[id] = theirs;
          changed = true;
        }
      }
      return changed ? next : current;
    });

    // The saved key ("itemId:shotIndex") already is the slot key, so it merges
    // straight in — no position lookup that a reorder could send to the wrong
    // item.
    setCaptures((current) => {
      let changed = false;
      const next = { ...current };
      for (const [key, value] of Object.entries(saved.proof)) {
        if (value.kind === "note" || !value.url) continue;
        if (!next[key]) {
          next[key] = {
            url: value.url,
            kind: value.kind as "photo" | "video",
          };
          changed = true;
        }
      }
      return changed ? next : current;
    });

    setNotes((current) => {
      let changed = false;
      const next = { ...current };
      for (const [key, value] of Object.entries(saved.proof)) {
        if (value.kind !== "note" || !value.body) continue;
        if (!next[key]) {
          next[key] = value.body;
          changed = true;
        }
      }
      return changed ? next : current;
    });

    // Somebody else signed it. Lock, so this device cannot keep working a
    // night that is already a record.
    setCertified((current) =>
      saved.certifiedAt && current === null
        ? { by: saved.certifiedBy, done: null }
        : current,
    );
  }, [saved, saving, items, outstanding]);

  /** A shot is met by a capture, or — for a note — by words in the box. */
  const shotFilled = (itemId: string, index: number, kind: ProofKind) =>
    kind === "note"
      ? Boolean(notes[slotKey(itemId, index)]?.trim())
      : Boolean(captures[slotKey(itemId, index)]);

  /** An item owing proof is complete only when every one of its shots is in. */
  const shotsTaken = (item: CloseItem) =>
    (item.proof ?? []).filter((shot, index) =>
      shotFilled(item.id ?? "", index, shot.kind),
    ).length;
  const doneCount = dueItems.filter((item) => done[item.id ?? ""]).length;
  const openItems = dueItems.filter((item) => !done[item.id ?? ""]);
  const untouched = doneCount === 0;

  /**
   * The initials on a row, carried down from the row before it.
   *
   * Every item still stores its own, because a single value stamped across the
   * night would record who opened the app rather than who did the work. What
   * changed is who pays for that. On a close four people share one pad and
   * each types their own, which is the case this was written for. On a prep
   * open one person walks twenty six items alone at six in the morning, and
   * asking them to open a phone keyboard twenty six times to type the same two
   * letters is most of what the app costs them.
   *
   * So it carries and stays editable. Alone, you type once. When somebody
   * takes over they overtype the row they are on and it carries theirs from
   * there. The record is identical either way: initials per item, entered by
   * the person who did it.
   */
  const initialsFor = (item: CloseItem) => {
    const own = rowInitials[item.id ?? ""];
    if (own !== undefined) return own;
    // A shared list carries nothing: every row is blank until the person who
    // did it signs it, so two bartenders working it at once do not stamp each
    // other's work. Only the row's own initials count, never a neighbour's.
    if (!carry) return "";
    const index = CLOSE_CHECKLIST.findIndex((it) => it.id === item.id);
    const mine = dayOfSection(CLOSE_CHECKLIST[index]?.section);
    // The nearest row above that somebody has signed for. Above rather than
    // anywhere, so a list worked top to bottom carries forward and never
    // reaches back to put an earlier person's letters on later work.
    for (let i = index - 1; i >= 0; i -= 1) {
      /**
       * Never across a night.
       *
       * The carry was written for a close list, where one person walks
       * twenty six items in order and typing the same two letters twenty six
       * times is most of what the app costs them. A rota list is the opposite
       * shape: seven rows, seven different nights, one of them tonight. Left
       * alone, Monday's letters were carried onto Tuesday through Sunday, so
       * the screen showed somebody had initialled all seven days when they
       * had initialled one, and six rows marked ANOTHER NIGHT wore a name
       * that nobody had put there.
       *
       * On a rota list this stops the carry dead, which is the right answer:
       * each night is one job and whoever does it types their own. Lists with
       * no day headings are untouched, and so are headings like CLOSING SQUAD
       * and FIRST CUTS, which group work rather than schedule it.
       */
      if (dayOfSection(CLOSE_CHECKLIST[i].section) !== mine) break;
      const said = rowInitials[CLOSE_CHECKLIST[i].id ?? ""];
      if (said?.trim()) return said;
    }
    return "";
  };

  /** Nothing happens on a row until it is signed for. */
  function haveInitials(item: CloseItem) {
    const id = item.id ?? "";
    if (initialsFor(item).trim()) return true;
    setInitialsWanted(id);
    initialsRefs.current[id]?.focus();
    return false;
  }

  /** One queued tick, in the shape the server action reads. */
  function sendable(op: TickOp): FormData {
    const data = new FormData();
    data.set("slug", op.slug);
    data.set("itemId", op.itemId);
    data.set("initials", op.initials);
    data.set("on", String(op.on));
    data.set("clientAt", op.clientAt);
    return data;
  }

  /**
   * One queued capture, all three steps of it.
   *
   * A photograph is not one write. The server mints a signed URL against
   * tonight's row, the bytes go straight to storage, and only then does a row
   * point at them. Any of the three can fail on a bad connection, and the
   * whole thing has to be safe to repeat: the first two steps leave nothing
   * behind worth keeping, and the third upserts on (night, item, shot), so a
   * retry overwrites its own earlier attempt rather than doubling it.
   *
   * A thrown error means the network; a returned one means the server said no.
   * The queue treats those differently and this has to preserve the
   * difference, so the fetch failures are rethrown rather than swallowed.
   */
  async function sendProof(op: ProofOp, blob: Blob) {
    const target = await captureTarget(
      op.slug,
      op.itemId,
      op.shotIndex,
      op.shot,
      op.extension,
    );
    if (target.error || !target.signedUrl || !target.path) {
      // The server had an opinion — a certified night, a list that moved.
      // Repeating the call will not change it.
      note({
        step: "send",
        detail: target.error ?? "no signed url came back",
        slug: op.slug,
        itemId: op.itemId,
        shotIndex: op.shotIndex,
        bytes: blob.size,
      });
      return {
        error:
          target.error ??
          t("Could not start the upload.", "No se pudo empezar la subida."),
      };
    }

    const response = await fetch(target.signedUrl, {
      method: "PUT",
      headers: {
        // The bytes' own word first. A compressed photograph always says
        // image/jpeg; an original that would not compress says what it is.
        "content-type":
          blob.type ||
          (op.shot === "photo" ? "image/jpeg" : "application/octet-stream"),
      },
      body: blob,
    });
    if (!response.ok) {
      // Storage said no. Not the network — the network answered — so this is
      // the one worth a row: a signed URL that expired while the phone was in
      // a cellar, or bytes storage would not take.
      note({
        step: "send",
        detail: `storage ${response.status}`,
        slug: op.slug,
        itemId: op.itemId,
        shotIndex: op.shotIndex,
        bytes: blob.size,
      });
      throw new Error(`upload ${response.status}`);
    }

    const data = new FormData();
    data.set("slug", op.slug);
    data.set("itemId", op.itemId);
    data.set("shotIndex", String(op.shotIndex));
    data.set("kind", op.shot);
    data.set("path", target.path);
    data.set("initials", op.initials);
    const recorded = await recordCapture({ error: null }, data);
    // The bytes are up and nothing points at them. The one failure that
    // leaves litter in storage, so it is worth being able to find later.
    if (recorded.error) {
      note({
        step: "record",
        detail: recorded.error,
        slug: op.slug,
        itemId: op.itemId,
        shotIndex: op.shotIndex,
        bytes: blob.size,
      });
    }
    return recorded;
  }

  /**
   * Empty the queue, if anything is in it and the network will take it.
   *
   * Guarded against running twice at once: the interval, the online event and
   * a fresh tap can all arrive together, and three drains racing would send
   * the same tick three times. Harmless on the server, which upserts, but it
   * spends a phone's radio for nothing.
   */
  async function drain() {
    if (draining.current || !canQueue()) return;
    draining.current = true;
    try {
      const { refused, lost, left } = await flush((op: Op, blob?: Blob) =>
        op.kind === "tick"
          ? tickItem({ error: null }, sendable(op))
          : sendProof(op, blob!),
      );
      setOutstanding(left.total);
      setHeldProof(left.proof);
      // The queue described a photograph it could no longer produce. This
      // used to happen in silence, which is the worst way for it to happen:
      // the thumbnail is on the screen, the person believes the job is
      // evidenced, and nothing anywhere says otherwise until the morning.
      for (const gone of lost) {
        note({
          step: "vanished",
          detail: "the queue no longer had the bytes",
          slug: gone.slug,
          itemId: gone.itemId,
          shotIndex: gone.shotIndex,
          bytes: gone.bytes,
        });
      }
      // A refusal is the one thing worth interrupting for. The work is gone
      // and the person who did it is the only one who can decide what now.
      if (refused.length > 0) setShortfall(refused[0]);
      else if (lost.length > 0) {
        setShortfall(
          lost.length === 1
            ? t(
                "One photo did not save and has to be taken again. Find it on the list and retake it.",
                "Una foto no se guardó y hay que tomarla otra vez. Búscala en la lista y vuelve a tomarla.",
              )
            : t(
                `${lost.length} photos did not save and have to be taken again. Find them on the list and retake them.`,
                `${lost.length} fotos no se guardaron y hay que tomarlas otra vez. Búscalas en la lista y vuelve a tomarlas.`,
              ),
        );
      }
      // Whatever is waiting goes up on the back of a drain that worked. The
      // report needs signal and so does everything else here, so the moment
      // one write lands is the moment to try.
      void flushTrouble(reportTrouble);
    } finally {
      draining.current = false;
    }
  }

  /**
   * A tick goes to the queue, not to the network.
   *
   * The tap has to land whether or not there is signal, because the place the
   * list gets walked is the cellar and the walk-in. Nothing here awaits the
   * server: the row is already ticked on screen by the time this runs, the
   * write is durable in the browser before this returns, and the sending is
   * somebody else's problem a few lines down.
   *
   * Falls back to the old direct call where the queue will not take it, which
   * is private windows on some browsers. Worse behaviour offline, same
   * behaviour on. The fallback turns on the queue actually refusing rather
   * than on the browser looking like it might, because the browsers that lose
   * work are the ones that look fine and are not.
   */
  async function persistTick(item: CloseItem, on: boolean) {
    const op: TickOp = {
      kind: "tick",
      key: tickKey(slug, item.id ?? ""),
      slug,
      itemId: item.id ?? "",
      initials: initialsFor(item),
      on,
      clientAt: new Date().toISOString(),
    };

    if (canQueue() && (await enqueue(op))) {
      const held = await pendingWork();
      setOutstanding(held.total);
      setHeldProof(held.proof);
      void drain();
      return;
    }

    // Nowhere to keep it, so it goes now or not at all.
    setSaving(true);
    let sent = false;
    let why = "";
    try {
      const result = await tickItem({ error: null }, sendable(op));
      sent = !result.error;
      if (result.error) {
        why = result.error;
        setShortfall(result.error);
      }
    } catch (problem) {
      why = words(problem);
      setShortfall(
        t(
          "Could not save that. Check your signal and tap it again.",
          "No se pudo guardar. Revisa tu señal y tócalo otra vez.",
        ),
      );
    } finally {
      setSaving(false);
    }

    // The same blind spot as the photograph, one door over. A tick that could
    // not be queued goes straight to the network with nothing underneath it,
    // and until now that left no trace at all: the person was told on screen
    // and nobody could tell afterwards whether they had tapped and lost it,
    // or never tapped. A tick is the whole product. It gets a row too.
    note({
      step: "store",
      detail: ["tick", whyNotQueued(), why].filter(Boolean).join(" · "),
      slug,
      itemId: item.id ?? null,
      recovered: sent,
    });
  }

  /** Marks the moment, so the next poll defers to this device. */
  function touch() {
    justTouched.current = true;
    if (quiet.current !== null) window.clearTimeout(quiet.current);
    quiet.current = window.setTimeout(() => {
      justTouched.current = false;
    }, 4_000);
  }

  function toggle(item: CloseItem) {
    if (locked) return;
    touch();
    const id = item.id ?? "";
    if (done[id]) {
      setDone((c) => ({ ...c, [id]: false }));
      // The initials come off with the check. They are the signature on the
      // row, and a row that reads as signed but not done would tick itself
      // again the next time somebody brushed past its field.
      setRowInitials((c) => {
        if (!(id in c)) return c;
        const next = { ...c };
        delete next[id];
        return next;
      });
      setNudged(null);
      if (item.proof) {
        setCaptures((c) => {
          const next = { ...c };
          item.proof!.forEach(
            (_, index) => delete next[slotKey(id, index)],
          );
          return next;
        });
        setNotes((c) => {
          const next = { ...c };
          item.proof!.forEach(
            (_, index) => delete next[slotKey(id, index)],
          );
          return next;
        });
      }
      void persistTick(item, false);
      return;
    }

    // Evidence is the check, and the box does not go and fetch it.
    //
    // A tap here used to launch the camera, or drop the cursor into the note,
    // depending on what the row owed. Three row types, three different things
    // happening under one box. Now the box stays empty and the row lights up
    // what is missing, the same way on every row, and the person taps the
    // control they can already see. Proof still comes before the tick, and
    // the last thing to land still completes the row on its own.
    //
    // Length, not truthiness: an empty array is truthy, and this branch once
    // reached for shot zero of a list with no shots and threw inside a click
    // handler, so the card did nothing, forever, without saying so.
    if (item.proof && item.proof.length > 0) {
      const owed = item.proof.some(
        (shot, index) => !shotFilled(id, index, shot.kind),
      );
      if (owed) {
        setNudged(id);
        return;
      }
    }

    // Nothing left to collect, so this tap is the signature.
    if (!haveInitials(item)) return;

    setNudged(null);
    setDone((c) => ({ ...c, [id]: true }));
    void persistTick(item, true);
  }

  /**
   * Bring back the previews for captures still sitting on this device.
   *
   * The server's copy of the night knows nothing about a photograph that has
   * not gone up yet, so after a reload the thumbnail would be missing and the
   * shot would read as never taken — which is how somebody takes it twice, or
   * decides the camera is broken. The bytes are here; this points the image
   * back at them.
   */
  async function rehydrate() {
    if (!canQueue()) return;
    const held = await queued();
    for (const op of held) {
      if (op.kind !== "proof" || op.slug !== slug) continue;
      const item = items.find((row) => row.id === op.itemId);
      if (!item) continue;
      const blob = await blobFor(op.key);
      if (!blob) continue;
      const url = URL.createObjectURL(blob);
      objectUrls.current.push(url);
      setCaptures((current) => ({
        ...current,
        [slotKey(item.id ?? "", op.shotIndex)]: { url, kind: op.shot },
      }));
    }
  }

  /**
   * A capture lands on the device, then goes up on its own.
   *
   * It used to hold the whole three-step upload open before the thumbnail
   * appeared: signed URL, bytes, row. On a good connection that is a second
   * of nothing happening, and on a bad one it is the shot being lost. Now the
   * bytes are safe here before this returns and the sending is the drain's
   * problem, so the picture appears immediately and a cellar with no signal
   * behaves exactly like a bar with five bars.
   *
   * That also means the tick gate can close on time. An item owing a
   * photograph cannot be hand-ticked, and the thing that satisfies the gate is
   * a capture being present — which is now true the moment it is taken rather
   * than whenever the network gets round to it.
   */
  async function onCapture(
    item: CloseItem,
    shotIndex: number,
    file: File | undefined,
  ) {
    if (locked || !file || !item.proof) return;
    const kind = item.proof[shotIndex].kind;
    if (kind === "note") return;

    touch();
    setSaving(true);

    let upload: Blob = file;
    // Normally empty for a photograph, because a photograph is re-encoded to
    // JPEG before it leaves the phone. It carries the truth in the one case
    // where that did not happen.
    let extension = kind === "video" ? (file.name.split(".").pop() ?? "") : "";
    if (kind === "photo") {
      try {
        upload = await compressToJpeg(file);
      } catch (problem) {
        // A photograph that will not shrink still counts. Sending the whole
        // original costs bytes; refusing it costs a list nobody can sign.
        // It goes up under its own name, because a HEIC filed as a .jpg is a
        // picture nobody can open later, which is its own kind of losing it.
        upload = file;
        extension = file.name.split(".").pop() ?? "";
        // Recovered, so nobody is told. Worth a row anyway: this is the
        // branch that sends a four megabyte original up a bar's wifi, and if
        // one model of phone is always in it that is the thing to know.
        note({
          step: "read",
          detail: `${words(problem)} · ${file.type || "no type"}`,
          slug,
          itemId: item.id ?? null,
          shotIndex,
          bytes: file.size,
          recovered: true,
        });
      }
    }

    const op: ProofOp = {
      kind: "proof",
      key: proofKey(slug, item.id ?? "", shotIndex),
      slug,
      itemId: item.id ?? "",
      shotIndex,
      shot: kind,
      extension,
      initials: initialsFor(item),
      bytes: upload.size,
      clientAt: new Date().toISOString(),
    };

    const held: Held = canQueue()
      ? await enqueueProof(op, upload)
      : { stored: false, reason: "unavailable", why: whyNotQueued() };

    // Kept, but only the second way. Not a failure and nobody is told; the
    // row is how we find out the fallback is carrying a phone, and which.
    if (held.stored && held.fellBack) {
      note({
        step: "store",
        detail: `blob refused, buffer kept · ${held.fellBack}`,
        slug,
        itemId: item.id ?? null,
        shotIndex,
        bytes: upload.size,
        recovered: true,
      });
    }

    if (!held.stored) {
      // Nowhere to keep it, so it goes now or not at all. Whether that worked
      // decides the row: a queue that would not take the bytes is a warning
      // when the send covered for it and an outage when it did not.
      let wrong: string | null = null;
      let sent = false;
      let why = "";
      try {
        wrong = (await sendProof(op, upload)).error;
        sent = !wrong;
      } catch (problem) {
        why = words(problem);
        wrong =
          held.reason === "full"
            ? t(
                "This phone is holding all the photos it can and there is no signal to send them. Find signal and try again.",
                "Este teléfono ya guarda todas las fotos que puede y no hay señal para enviarlas. Busca señal e inténtalo otra vez.",
              )
            : t(
                "Could not upload that. Check your signal and try again.",
                "No se pudo subir. Revisa tu señal e inténtalo otra vez.",
              );
      }
      note({
        step: "store",
        detail: [
          held.reason === "full" ? "queue full" : "queue unavailable",
          // The browser's own words. Without them every refusal reads the
          // same and none of them names a fix: a full phone, a tab holding
          // an older version open, and a storage layer that has given up on
          // the origin are three problems with one string between them.
          held.why,
          why,
        ]
          .filter(Boolean)
          .join(" · "),
        slug,
        itemId: item.id ?? null,
        shotIndex,
        bytes: upload.size,
        recovered: sent,
      });
      if (wrong) {
        setSaving(false);
        setShortfall(wrong);
        return;
      }
    }

    const url = URL.createObjectURL(upload);
    objectUrls.current.push(url);
    const shotKey = slotKey(item.id ?? "", shotIndex);
    setCaptures((current) => ({ ...current, [shotKey]: { url, kind } }));
    setSaving(false);

    if (held.stored) {
      const waiting = await pendingWork();
      setOutstanding(waiting.total);
      setHeldProof(waiting.proof);
      void drain();
    }

    // Worked out here rather than inside the updater. A state updater has to
    // be a pure function of what it is given — React is free to run it twice —
    // and the old version reached for the camera's focus and fired a save from
    // inside one.
    const all = item.proof.every((shot, index) =>
      shot.kind === "note"
        ? Boolean(notes[slotKey(item.id ?? "", index)]?.trim())
        : index === shotIndex ||
          Boolean(captures[slotKey(item.id ?? "", index)]),
    );
    // The last shot is in. Now the signature — and if it is not there yet, ask
    // for it rather than leaving a finished job looking unfinished.
    if (all && haveInitials(item)) {
      setDone((c) => ({ ...c, [item.id ?? ""]: true }));
      void persistTick(item, true);
    }
  }

  async function certify() {
    if (locked) return;
    const missing: string[] = [];
    if (!certifier.trim()) missing.push(t("your name", "tu nombre"));
    if (!signed || !signatureRef.current)
      missing.push(t("your signature", "tu firma"));
    if (openItems.length > 0 && openReason.trim().length < 3)
      missing.push(t("why it is not done", "por qué no está hecho"));
    if (missing.length > 0) {
      setShortfall(
        `${t("Still needed", "Todavía falta")}: ${missing.join(t(" and ", " y "))}.`,
      );
      return;
    }

    /**
     * Nothing gets signed over work the server has not seen yet.
     *
     * The signature is a claim about a state, and the record it freezes is
     * read from the database rather than from this screen. So a night signed
     * while three ticks are still queued on this phone freezes a record
     * saying those three are open, under an attestation that says they are
     * done, and the two disagree for ever.
     *
     * The second half is worse. Certifying locks the night, and a locked
     * night refuses the writes that arrive after it — which is correct on its
     * own and fatal here, because the queue drops a refused write rather than
     * retrying it. The three ticks and the photograph are then gone, having
     * been taken by somebody who watched them appear on screen.
     *
     * Neither could happen before the queue existed: a tick either landed or
     * visibly failed. So the drain runs first, and if anything is still held
     * the signature waits. Refusing to sign is recoverable. Signing over lost
     * work is not.
     */
    if (canQueue()) {
      const before = await pendingWork();
      if (before.total > 0) {
        setSaving(true);
        setShortfall(
          t(
            "Sending what this device is still holding…",
            "Enviando lo que todavía tiene este teléfono…",
          ),
        );
        await drain();
        const held = await pendingWork();
        setOutstanding(held.total);
        setHeldProof(held.proof);
        setSaving(false);
        if (held.total > 0) {
          setShortfall(
            `${describeHeld(held.total - held.proof, held.proof, spanish)} ${t(
              "still to reach the server. Wait for them to send, or find signal, then sign.",
              "todavía no llegan al servidor. Espera a que se envíen, o busca señal, y luego firma.",
            )}`,
          );
          return;
        }
        setShortfall(null);
      }
    }
    // The one gate. Signing with items open is the design; signing a night
    // nobody touched is almost certainly a mistake.
    if (untouched && !confirmingEmpty) {
      setShortfall(null);
      setConfirmingEmpty(true);
      return;
    }
    setShortfall(null);
    setConfirmingEmpty(false);
    void (async () => {
      const data = new FormData();
      data.set("slug", slug);
      data.set("certifiedBy", certifier.trim());
      data.set("attestation", attestationText);
      data.set("signature", signatureRef.current ?? "");
      data.set("openReason", openItems.length > 0 ? openReason.trim() : "");
      data.set("device", deviceId());
      data.set(
        "openAtSigning",
        JSON.stringify(openItems.map((i) => `${i.number} · ${i.title}`)),
      );
      setSaving(true);
      const r = await certifyNight({ error: null }, data);
      setSaving(false);
      if (r.error) {
        setShortfall(r.error);
        setCertified(null);
      }
    })();
    setCertified(
      // "all ten" was written when there was one hard-coded ten-line list.
      // A venue writes its own now, and a six-line list was being told it had
      // finished ten.
      { by: certifier.trim() || null, done: doneCount },
    );
  }

  /**
   * The second person signs.
   *
   * Deliberately not gated on a code. This is a witness, not a permission:
   * everybody who can walk a list can also check somebody else's, and a code
   * in front of it would mean the list that most needs a second pair of eyes
   * at three in the morning is the one that cannot get them.
   *
   * The server refuses the same name twice and records which phone each
   * signature came off, so one person signing both is visible in the report
   * rather than prevented here with a rule that would also block real pairs.
   */
  async function check() {
    if (!verifier.trim()) {
      setCheckError(t("Put your name in.", "Escribe tu nombre."));
      return;
    }
    if (!verifierSigned || !verifierSignatureRef.current) {
      setCheckError(t("A signature is required.", "Se requiere una firma."));
      return;
    }
    const data = new FormData();
    data.set("slug", slug);
    data.set("verifiedBy", verifier.trim());
    data.set("signature", verifierSignatureRef.current);
    data.set("device", deviceId());

    setChecking(true);
    let result: { error: string | null };
    try {
      result = await verifyNight({ error: null }, data);
    } catch {
      setChecking(false);
      setCheckError(
        t(
          "Could not save that. Check your signal and try again.",
          "No se pudo guardar. Revisa tu señal e inténtalo otra vez.",
        ),
      );
      return;
    }
    setChecking(false);
    if (result.error) {
      setCheckError(result.error);
      return;
    }
    setCheckError(null);
    setVerified({ by: verifier.trim() });
  }

  /**
   * "Nobody else is here." The signer says they closed alone, and that is
   * what the record shows in place of a second signature. Asked for on
   * purpose, behind a disclosure, so it is a thing somebody says and not a
   * thing somebody taps past.
   */
  async function closeAlone() {
    const data = new FormData();
    data.set("slug", slug);
    data.set("device", deviceId());
    setMarkingAlone(true);
    let result: { error: string | null };
    try {
      result = await markClosedAlone({ error: null }, data);
    } catch {
      setMarkingAlone(false);
      setCheckError(
        t(
          "Could not save that. Check your signal and try again.",
          "No se pudo guardar. Revisa tu señal e inténtalo otra vez.",
        ),
      );
      return;
    }
    setMarkingAlone(false);
    if (result.error) {
      setCheckError(result.error);
      return;
    }
    setCheckError(null);
    setClosedAlone(true);
  }

  /**
   * Back to a working night. The ticks and the proof stay — reopening exists
   * because one thing was wrong, and making everyone redo the other nine is
   * how you teach a crew to sign first and check later.
   */
  async function reopen() {
    if (reopenReason.trim().length < 3) {
      setReopenError("Say why you are reopening this. It goes on the record.");
      return;
    }
    const data = new FormData();
    data.set("slug", slug);
    data.set("pin", reopenPin);
    data.set("reason", reopenReason.trim());
    setSaving(true);
    const result = await reopenNight({ error: null }, data);
    setSaving(false);
    if (result.error) {
      setReopenError(result.error);
      return;
    }
    setReopenError(null);
    setReopenPin("");
    setReopenReason("");
    setCertified(null);
    setSigned(false);
    setCertifier("");
    signatureRef.current = null;
    // "Closed alone" was said about the signature just undone.
    setClosedAlone(false);
    // The check went with the signature it was checking.
    setVerified(null);
    setVerifier("");
    setVerifierSigned(false);
    setCheckError(null);
    verifierSignatureRef.current = null;
    // Local state unlocks the page immediately; the refresh is what brings
    // back the history the server just wrote. Without it the night reopens
    // and shows no sign it was ever signed, which is the opposite of the
    // point. Skipped with no signal for the same reason as the poll: the
    // reopen already succeeded on the server, and a failed refresh would
    // throw the person off the page to show them something they can wait for.
    if (
      (typeof navigator === "undefined" || navigator.onLine) &&
      serverLooksUp()
    )
      router.refresh();
  }

  // Named by phase. This sentence is the record of who stood behind the shift,
  // and it said "tonight's close" on a prep open worked at six in the morning.
  //
  // Said in the reader's language, because this is the one line in the app
  // where not understanding it actually matters. A signature is a claim, and a
  // claim nobody can read is not one.
  const shift = SHIFT_WORDS[phase] ?? SHIFT_WORDS.close;
  const name = certifier.trim();
  const attestationText = spanish
    ? doneCount === CLOSE_TOTAL
      ? `${name ? `Yo, ${name},` : "Yo"} completé todos los puntos de ${shift.shiftEs}. ${shift.readyEs} Me hago responsable del trabajo de mi equipo ${shift.whenEs}.`
      : `${name ? `Yo, ${name},` : "Yo"} completé ${doneCount} de los ${CLOSE_TOTAL} puntos de ${shift.shiftEs}, y estoy certificando ${shift.shiftEs} como REPROBADO, con los siguientes sin hacer.${openReason.trim() ? ` Mi razón: ${openReason.trim()}.` : ""} Me hago responsable del trabajo de mi equipo ${shift.whenEs}, incluyendo lo que estoy dejando sin terminar.`
    : doneCount === CLOSE_TOTAL
      ? `${name ? `I, ${name},` : "I"} have completed every item on ${shift.shift}. ${shift.ready} I hold myself accountable for this team's work ${shift.when}.`
      : `${name ? `I, ${name},` : "I"} have completed ${doneCount} of the ${CLOSE_TOTAL} items on ${shift.shift}, and I am certifying ${shift.shift} as FAILED, with the following not done.${openReason.trim() ? ` My reason: ${openReason.trim()}.` : ""} I hold myself accountable for this team's work ${shift.when}, including what I am leaving unfinished.`;
  /** Signed is finished. Nothing about the night moves after it is certified. */
  const locked = certified !== null;

  /**
   * Signed with boxes still open. The one signal that survives a page reload —
   * a reason is stored only when the night was certified with work left open —
   * so it is what the locked banner keys the "a manager can reopen this to
   * finish it" teaching on. This is the Starlite MDR case: signed early, then
   * the person who finished the rest could not sign a locked list.
   */
  const signedWithOpen = locked && Boolean(saved.openReason);

  /**
   * The banner over a signed list. Named by who, and by how much when this
   * device is the one that signed it — a list reopened on another phone knows
   * the name from the record and not the count.
   */
  const certifiedLabel = !certified
    ? null
    : certified.done === null
      ? `${t("Signed by", "Firmada por")} ${certified.by ?? "—"}`
      : certified.done === CLOSE_TOTAL
        ? `${t("Signed", "Firmada")} · ${t("all", "las")} ${CLOSE_TOTAL}`
        : `${t("Signed as failed", "Firmada como reprobada")} · ${certified.done} ${t("of", "de")} ${CLOSE_TOTAL}, ${
            CLOSE_TOTAL - certified.done
          } ${t("not done", "sin hacer")}`;

  /** The signature itself: the statement, the name, the pad, the button. */
  const signBlock = (
    <>
      <div className="border-ink mt-2.5 border-l-2 pl-4">
        <p className="attest">{attestationText}</p>
        {openItems.length > 0 ? (
          <ul className="mt-3 space-y-1.5">
            {openItems.map((item) => (
              /* Hanging indent: a wrapped title lines up under the title,
                   not under the number. */
              <li
                key={item.id ?? item.number}
                className="text-warn text-label leading-snug tracking-[0.08em] break-words pl-7 -indent-7"
              >
                {item.number} · {titleOf(item)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="mt-5 space-y-4">
        {openItems.length > 0 || (locked && saved.openReason) ? (
          <div className="space-y-2">
            <label className="label text-warn" htmlFor="open-reason">
              {t(
                "Why is this not done? (required)",
                "¿Por qué no está hecho? (requerido)",
              )}
            </label>
            <textarea
              id="open-reason"
              className="field min-h-[5.5rem]"
              placeholder={t(
                "Out of time, out of product, something broken, nobody on that station…",
                "Sin tiempo, sin producto, algo roto, nadie en esa estación…",
              )}
              autoCorrect="on"
              value={openReason}
              disabled={locked}
              onChange={(event) => setOpenReason(event.target.value)}
            />
            <p className="note text-muted">
              {t(
                "This goes on the record next to the items, and the manager reads it in the morning.",
                "Esto queda en el registro junto a los puntos, y el gerente lo lee en la mañana.",
              )}
            </p>
          </div>
        ) : null}

        <div className="space-y-2">
          <label className="label" htmlFor="certifier">
            {t(
              "Who did this work (required)",
              "Quién hizo el trabajo (requerido)",
            )}
          </label>
          <input
            id="certifier"
            className="field"
            placeholder={t("First and last name", "Nombre y apellido")}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={certifier}
            disabled={locked}
            onChange={(event) => setCertifier(event.target.value)}
          />
        </div>

        <SignaturePad
          signed={signed}
          onSignedChange={setSigned}
          locked={locked}
          onInk={(dataUrl) => {
            signatureRef.current = dataUrl;
          }}
        />

        {shortfall ? (
          <p role="alert" className="text-body text-warn">
            {shortfall}
          </p>
        ) : null}

        {confirmingEmpty ? (
          <div className="border-warn/40 rounded-[8px] border p-4">
            <p className="note text-warn">
              {t(
                "Nothing on this list was checked. Sign anyway?",
                "No se marcó nada en esta lista. ¿Firmar de todos modos?",
              )}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void certify()}
              >
                {t("Yes, sign it", "Sí, firmar")}
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setConfirmingEmpty(false)}
              >
                {t("Go back", "Regresar")}
              </button>
            </div>
          </div>
        ) : null}

        <button
          type="button"
          className="btn w-full"
          onClick={() => void certify()}
          disabled={locked || saving}
        >
          {saving
            ? t("Saving…", "Guardando…")
            : (certifiedLabel ??
              (doneCount === CLOSE_TOTAL
                ? t("Sign this list", "Firmar esta lista")
                : `${t("Sign as failed", "Firmar como reprobada")} · ${
                    CLOSE_TOTAL - doneCount
                  } ${t("not done", "sin hacer")}`))}
        </button>

        {/* The second signature.
                  Only after the first, because checking work nobody has signed
                  for is checking a claim that has not been made yet. Its own
                  name box and its own pad: sharing either would let one
                  person's finger stand for both, which is the thing this is
                  here to stop.

                  Not shown on a solo list, where no second person is ever
                  there to sign and the ask only makes a finished list look
                  unfinished. */}
        {locked && !soloSignoff ? (
          <div className="border-divider border-t pt-4">
            {verified ? (
              <p className="label">
                {t("Checked by", "Revisada por")} · {verified.by ?? "—"}
              </p>
            ) : closedAlone ? (
              <div>
                <p className="label">
                  {t("Closed alone", "Cerró sin nadie más")}
                  {certified?.by ? ` · ${certified.by}` : ""}
                </p>
                <p className="note text-muted mt-1.5 leading-relaxed">
                  {t(
                    "No second signature. The report shows this list as closed alone.",
                    "Sin segunda firma. El reporte muestra esta lista como cerrada sin nadie más.",
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="label text-warn">
                    {t(
                      "Waiting on a second signature",
                      "Falta una segunda firma",
                    )}
                  </p>
                  <p className="note text-muted mt-1.5 leading-relaxed">
                    {t(
                      "Somebody else who worked tonight checks this and signs. Not the person who did it. The MOD or a leader in the space signs. A second team member signs only if no leader is here.",
                      "Otra persona que trabajó esta noche lo revisa y firma. No quien lo hizo. Firma el MOD o un líder en el espacio. Un segundo miembro del equipo firma solo si no hay ningún líder.",
                    )}
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="label" htmlFor="verifier">
                    {t(
                      "Who checked it (required)",
                      "Quién lo revisó (requerido)",
                    )}
                  </label>
                  <input
                    id="verifier"
                    className="field"
                    placeholder={t("First and last name", "Nombre y apellido")}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={verifier}
                    onChange={(event) => setVerifier(event.target.value)}
                  />
                </div>

                <SignaturePad
                  signed={verifierSigned}
                  onSignedChange={setVerifierSigned}
                  locked={false}
                  onInk={(dataUrl) => {
                    verifierSignatureRef.current = dataUrl;
                  }}
                />

                {checkError ? (
                  <p role="alert" className="text-body text-warn">
                    {checkError}
                  </p>
                ) : null}

                <button
                  type="button"
                  className="btn w-full"
                  onClick={() => void check()}
                  disabled={checking}
                >
                  {checking
                    ? t("Saving…", "Guardando…")
                    : t("I checked this work", "Yo revisé este trabajo")}
                </button>

                {/* The other true answer. On a night the last manager left
                    before the close was finished there is nobody to sign
                    second, and the only way past this prompt was to sign it
                    yourself under a shorter name. Behind a disclosure so it
                    is said on purpose. */}
                <details className="border-divider border-t pt-3">
                  <summary className="label inline-flex min-h-11 cursor-pointer items-center underline underline-offset-4">
                    {t("Nobody else is here?", "¿No hay nadie más?")}
                  </summary>
                  <p className="note text-muted mt-2 leading-relaxed">
                    {t(
                      "If you are the last person in the building, say so. No second signature is asked for, and the report shows this list as closed alone under your name.",
                      "Si eres la última persona en el edificio, dilo. No se pide segunda firma, y el reporte muestra esta lista como cerrada sin nadie más, con tu nombre.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="btn-ghost mt-3 w-full"
                    onClick={() => void closeAlone()}
                    disabled={markingAlone}
                  >
                    {markingAlone
                      ? t("Saving…", "Guardando…")
                      : t("I closed alone", "Cerré sin nadie más")}
                  </button>
                </details>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );

  return (
    <div className="space-y-3">
      {/* Compact and pinned: it is on screen the whole way down, and the
          bottom of a phone belongs to the back/out bar. */}
      {locked ? (
        <section className="panel border-ink bg-ink text-paper px-4 py-3">
          <p className="text-title tracking-[0.08em]">{certifiedLabel}</p>
          {signedWithOpen ? (
            /* The exact trap from the floor: it was signed with boxes still
               open, so it locked, and the closer who then finished them was
               told the list would not let them sign. The banner names the way
               out instead of leaving them stuck — a manager reopens it below,
               the crew finishes, and it is signed again. */
            <p className="text-label text-warn mt-1 leading-relaxed tracking-[0.08em]">
              {t(
                "This was signed with boxes still open. If that work is now done, a manager reopens it below so the crew can finish and sign it.",
                "Se firmó con casillas aún abiertas. Si ese trabajo ya está hecho, un gerente la reabre abajo para que el equipo lo termine y lo firme.",
              )}
            </p>
          ) : (
            <p className="text-label mt-1 tracking-[0.08em] opacity-70">
              {t(
                "Signed and locked. Nothing on this list can change now.",
                "Firmada y cerrada. Ya nada de esta lista puede cambiar.",
              )}
            </p>
          )}

          {/* Behind a disclosure, not a button on the banner. Reopening a
              signed night should take a decision, and the person who needs it
              will find it — the person who does not should not trip over it.
              Opened by default only when it was signed with work still open,
              because that is the night that actually needs finishing. */}
          <details className="mt-3" open={signedWithOpen}>
            <summary className="text-label inline-flex min-h-11 cursor-pointer items-center tracking-[0.08em] underline underline-offset-4 opacity-70">
              {t("Reopen with a manager PIN", "Reabrir con el PIN de un gerente")}
            </summary>

            <div className="mt-3 space-y-3">
              <p className="text-label leading-relaxed tracking-[0.08em] opacity-70">
                {t(
                  "A manager enters their PIN and a reason, and the night unlocks so the crew can finish. Ticks and photos already on it stay. Sign it again when the work is done. The record shows it was certified, reopened, and certified again.",
                  "Un gerente pone su PIN y un motivo, y la noche se reabre para que el equipo termine. Las marcas y fotos que ya tiene se quedan. Fírmala de nuevo cuando el trabajo esté hecho. El registro muestra que se certificó, se reabrió y se volvió a certificar.",
                )}
              </p>
              <input
                className="field bg-paper/10 border-paper/25 text-paper placeholder:text-paper/40"
                inputMode="numeric"
                autoComplete="off"
                placeholder={t("Manager PIN", "PIN de gerente")}
                type="password"
                value={reopenPin}
                onChange={(event) => setReopenPin(event.target.value)}
              />
              <input
                className="field bg-paper/10 border-paper/25 text-paper placeholder:text-paper/40"
                autoComplete="off"
                placeholder={t(
                  "Why you are reopening this (required)",
                  "Por qué la reabres (requerido)",
                )}
                value={reopenReason}
                onChange={(event) => setReopenReason(event.target.value)}
              />
              {reopenError ? (
                <p role="alert" className="text-body text-warn">
                  {reopenError}
                </p>
              ) : null}
              <button
                type="button"
                className="bg-warn text-on-warn inline-flex min-h-11 items-center rounded px-4 text-body tracking-[0.08em]"
                disabled={saving}
                onClick={() => void reopen()}
              >
                {saving
                  ? t("Unlocking…", "Reabriendo…")
                  : t("Unlock this night", "Reabrir esta noche")}
              </button>
            </div>
          </details>
        </section>
      ) : null}

      {/* Says the tick is safe, which is the only thing anybody wants to know
          when the signal drops mid-list. Silence would read as the taps not
          landing, and somebody who thinks they lost six ticks starts again on
          paper. Nothing here is an error: a queued tick is stored on the
          device and goes up on its own. */}
      {outstanding > 0 || offline ? (
        <p
          className="bg-warn text-on-warn -mx-4 mb-1 px-4 py-2 text-label tracking-[0.08em]"
          role="status"
        >
          {outstanding > 0
            ? `${describeHeld(outstanding - heldProof, heldProof, spanish)} ${t(
                "saved on this device",
                "guardadas en este teléfono",
              )}${
                offline
                  ? t(
                      " · no signal, it goes up when it returns",
                      " · sin señal, se sube cuando regrese",
                    )
                  : t(" · sending", " · enviando")
              }`
            : t(
                "No signal. Keep going, everything is saved here.",
                "Sin señal. Sigue trabajando, todo se guarda aquí.",
              )}
        </p>
      ) : null}

      <section className="border-card-border bg-paper sticky top-0 z-30 -mx-4 mb-1 border-b px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-title tabular-nums tracking-[0.08em]">
            {doneCount}/{CLOSE_TOTAL} {t("done", "hechos")}
          </p>
          <p className="label">
            {[
              PHOTO_SHOTS
                ? `${PHOTO_SHOTS} ${
                    PHOTO_SHOTS === 1 ? t("photo", "foto") : t("photos", "fotos")
                  }`
                : null,
              VIDEO_SHOTS ? `${VIDEO_SHOTS} ${t("video", "video")}` : null,
              NOTE_SHOTS ? `${NOTE_SHOTS} ${t("written", "escritas")}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        {/* One block per item, in order, showing which are open rather than how
            many. Filled left to right it read as a progress bar and item 7
            being the one nobody ever does was invisible. */}
        <div className="mt-2.5 flex gap-[3px]" aria-hidden>
          {dueItems.map((item) => (
            <span
              key={item.id ?? item.number}
              className={`h-1.5 flex-1 rounded-[1px] ${
                done[item.id ?? ""] ? "bg-ink" : "bg-warn/50"
              }`}
            />
          ))}
        </div>

        {/* What to do next, in one line that stays on screen. A list of
            thirty items puts the signature a long scroll below the last
            tick, and a closer who ticked everything and walked away had
            done the work and left no record of it. The line names the
            next open item while there is one, and says sign when there
            is not, with the button to get there. */}
        {!locked ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p
              className={`label ${openItems.length === 0 ? "text-warn" : ""}`}
              role="status"
            >
              {nothingTonight
                ? cadenceOnly
                  ? t("Pick a job, tick it, then sign.", "Elige un trabajo, márcalo y firma.")
                  : t("Nothing on this list tonight.", "Nada en esta lista hoy.")
                : openItems.length === 0
                ? t("All done. Sign to finish.", "Todo hecho. Firma para terminar.")
                : `${t("Next", "Sigue")} · ${openItems[0].number}${
                    openItems.length > 1
                      ? ` · ${openItems.length} ${t("left", "faltan")}`
                      : ""
                  }`}
            </p>
            {nothingTonight ? null : (
              <button
                type="button"
                className={
                  openItems.length === 0
                    ? "btn min-h-9 px-3 py-1"
                    : "btn-ghost min-h-9 px-3 py-1"
                }
                onClick={() =>
                  document
                    .getElementById("sign-off")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
              >
                {openItems.length === 0
                  ? t("Sign", "Firmar")
                  : t("Sign off", "Firma")}
              </button>
            )}
          </div>
        ) : null}

        {/* The list of numbers that used to sit here is gone.
            "Still open 1 · 2 · 3 … 26" was three problems at once. It said
            "open" a hand's width under a heading reading "Open checklist",
            where open is the shift, so one word carried two meanings on one
            screen. On an untouched list it printed all twenty six across two
            lines, which made "you have not started" the largest thing in front
            of somebody who knew that. And a number is not something a person
            can act on: 17 only helps once you have scrolled and counted to it.

            The blocks above say the same thing and say it by position, which
            is how somebody actually finds their place, and the count says the
            rest. */}
      </section>

      <ul className="space-y-3">
        {CLOSE_CHECKLIST.map((item, index) => {
          const isDone = Boolean(done[item.id ?? ""]);
          const shots = item.proof ?? [];
          const taken = shotsTaken(item);

          const mine = initialsFor(item);
          const wanted = initialsWanted === (item.id ?? "") && !mine.trim();
          // What the row still owes, for the line that answers a tap on a box
          // that could not check. Only while something is actually missing, so
          // the line clears itself the moment the last shot lands.
          const owedShots = shots.filter(
            (shot, shotIndex) =>
              !shotFilled(item.id ?? "", shotIndex, shot.kind),
          );
          const nudgedHere =
            nudged === (item.id ?? "") && !isDone && owedShots.length > 0;

          /**
           * A heading, when this item starts a new run of one.
           *
           * Compared against the item before it rather than grouped into
           * buckets: the list is already in the order somebody walks it, and
           * bucketing would quietly reorder a list to suit its headings. A
           * heading that appears twice down the page is a list that says so.
           */
          const heading =
            item.section && item.section !== CLOSE_CHECKLIST[index - 1]?.section
              ? item.section
              : null;
          // How much of this run is done, because "FIRST CUTS 4/9" is the
          // question the person under that heading is actually asking.
          const run = heading
            ? CLOSE_CHECKLIST.filter((other) => other.section === item.section)
            : [];
          const runDone = run.filter((other) => done[other.id ?? ""]).length;

          /**
           * A heading that names a day is a rota, not a grouping.
           *
           * Six of the seven rows on a deep clean list belong to other nights.
           * They stay on the page, because this is the only place somebody can
           * see what is coming and because getting ahead should be possible,
           * but they are not what tonight is asking for and must not look like
           * six things left undone.
           */
          const sectionDay = dayOfSection(item.section);
          // Scheduled to specific nights either way — by a weekday heading, or
          // by an explicit day set (the server list, the handed-off bar jobs).
          // A scheduled item that is not tonight's greys out rather than
          // reading as undone, the same as the deep clean rota always has.
          const dayScoped =
            sectionDay !== null || Boolean(item.days && item.days.length > 0);
          const notTonight = dayScoped && !isDue(item);
          // Optional work is never owed, so it is out of the count above. It is
          // not greyed like another night's job: it can be done tonight, by the
          // person holding the phone, and should look like it can. It carries
          // its own tag instead, on every row, because only the first row of a
          // run shows the heading.
          const optional = isOptionalSection(item.section);

          return (
            <li
              key={item.id ?? item.number}
              className={`panel p-0 ${notTonight ? "opacity-45" : ""}`}
            >
              {heading ? (
                <p
                  className={`label border-divider flex items-baseline justify-between gap-3 border-b px-4 py-2.5 ${
                    notTonight || optional ? "text-muted" : "text-warn"
                  }`}
                >
                  <span className="break-words">{heading}</span>
                  <span className="shrink-0 tabular-nums">
                    {optional
                      ? null
                      : sectionDay === null
                      ? `${runDone}/${run.length}`
                      : notTonight
                        ? t("another night", "otra noche")
                        : t("tonight", "esta noche")}
                  </span>
                </p>
              ) : null}
              {/* Stacked on a phone, side by side from sm up.
                  The initials box is 88px of a 358px card, and beside a 28px
                  checkbox it left about 180px for the title — "Full close
                  restroom walkthrough" in four words a line. On a phone the
                  box drops to its own row under the task and the title gets
                  the whole width; on a tablet there is room for both and the
                  column of boxes is worth keeping. */}
              <div className="flex flex-col items-stretch sm:flex-row sm:items-start">
                <button
                  type="button"
                  onPointerDown={() => {
                    byPointer.current = true;
                    togglingId.current = item.id ?? "";
                  }}
                  onClick={(event) => {
                    toggle(item);
                    // Keyboard focus keeps its ring; a tap does not leave one
                    // behind on the card it just acted on.
                    if (byPointer.current) event.currentTarget.blur();
                    byPointer.current = false;
                    togglingId.current = null;
                  }}
                  aria-pressed={isDone}
                  className="flex w-full items-start gap-3.5 p-4 pb-2 text-left sm:pb-4"
                >
                  <span
                    aria-hidden
                    className={`mt-px grid size-7 shrink-0 place-items-center rounded border ${
                      isDone
                        ? "bg-ink border-ink"
                        : nudgedHere
                          ? "border-warn ring-warn/50 ring-2"
                          : "border-muted"
                    }`}
                  >
                    {isDone ? (
                      <span className="text-paper text-sm leading-none">✓</span>
                    ) : null}
                  </span>

                  <span className="flex min-w-0 flex-1 flex-col gap-2">
                    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                      <span className="label shrink-0 tabular-nums">
                        {item.number}
                      </span>
                      {/* Title stays white when checked — the card records what
                        was done, and a greyed title reads as cancelled. */}
                      <span className="text-title leading-tight tracking-[0.08em] break-words">
                        {titleOf(item)}
                      </span>
                      {optional ? (
                        <span className="text-muted ring-muted/60 inline-flex h-[22px] shrink-0 items-center rounded px-2 text-label tracking-[0.08em] ring-1 ring-inset">
                          {t("Optional", "Opcional")}
                        </span>
                      ) : null}
                      {/* Says how many, because three separate photographs is a
                        different job from one and a MOD scanning the list
                        should see that before opening the card. */}
                      {shots.length > 0 ? (
                        <span className="text-muted ring-muted/60 inline-flex h-[22px] shrink-0 items-center rounded px-2 text-label tracking-[0.08em] ring-1 ring-inset">
                          {shots.length > 1
                            ? `${taken}/${shots.length} ${shots[0].kind === "video" ? "videos" : "photos"}`
                            : shots[0].kind === "video"
                              ? t("Video", "Video")
                              : shots[0].kind === "note"
                                ? t("Written", "Escrito")
                                : t("Photo", "Foto")}
                        </span>
                      ) : null}
                    </span>

                    {/* Caps throughout — house style, no exceptions. Bulleted
                      when there is more than one line. */}
                    {item.detail.length === 1 ? (
                      <span
                        className={`text-[14px] leading-relaxed ${
                          isDone ? "text-ink/40" : "text-ink/65"
                        }`}
                      >
                        {item.detail[0]}
                      </span>
                    ) : (
                      <span
                        className={`flex flex-col gap-1 text-[13px] leading-snug ${
                          isDone ? "text-ink/40" : "text-ink/65"
                        }`}
                      >
                        {item.detail.map((line) => (
                          <span
                            key={line}
                            className="relative break-words pl-3.5 before:absolute before:top-[0.62em] before:left-0 before:h-px before:w-1.5 before:bg-current"
                          >
                            {line}
                          </span>
                        ))}
                      </span>
                    )}
                    {/* Said in words, on the row, the moment a tap could not
                        check it. The box staying empty with nothing said is
                        what read as the app ignoring the tap. */}
                    {nudgedHere ? (
                      <span
                        role="status"
                        className="text-warn text-label leading-snug tracking-[0.08em]"
                      >
                        {owedWords(owedShots, !mine.trim(), t)}
                      </span>
                    ) : null}
                  </span>
                </button>

                {/* Not inside the button — an input cannot live in one — so it
                  sits beside it on a tablet and below it on a phone.

                  The whole cell lights up until it is filled, rather than a
                  stripe on the box: the thing being asked for is the area, and
                  a border on a dark field is easy to miss. On sm and up it is
                  a fixed width so the boxes hold a column whether or not the
                  prompt shows. */}
                <span
                  className={`mx-3 mb-3 flex shrink-0 items-center justify-end gap-3 rounded-lg px-2 py-1.5 sm:m-2 sm:w-[5.5rem] sm:flex-col sm:justify-start sm:gap-2 sm:px-0 sm:py-2 ${
                    wanted ? "bg-warn/15 ring-warn/50 ring-1" : ""
                  }`}
                >
                  <input
                    ref={(node) => {
                      initialsRefs.current[item.id ?? ""] = node;
                    }}
                    className="field order-2 h-11 min-h-0 w-16 px-1.5 text-center tracking-[0.1em] sm:order-1"
                    placeholder="––"
                    maxLength={4}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={mine}
                    disabled={isDone || locked}
                    aria-label={`${t("Initials for", "Iniciales para")} ${titleOf(item)}`}
                    onChange={(event) => {
                      setRowInitials((c) => ({
                        ...c,
                        [item.id ?? ""]: event.target.value,
                      }));
                      if (event.target.value.trim()) setInitialsWanted(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        event.currentTarget.blur();
                      }
                    }}
                    onBlur={() => {
                      const id = item.id ?? "";
                      // One-way: a blur may only complete a row, never
                      // undo a done one, and never when the blur is the card's
                      // own tap. The rule is in close-tick.ts, under test.
                      const hasInitials =
                        (rowInitials[id] ?? "").trim().length > 0;
                      const proofIn = shots.every((shot, index) =>
                        shotFilled(id, index, shot.kind),
                      );
                      if (
                        shouldCompleteOnBlur({
                          itemId: id,
                          done: Boolean(done[id]),
                          // Typed on this row, by this person. Never a
                          // neighbour's letters carried down.
                          hasInitials,
                          proofIn,
                          togglingId: togglingId.current,
                        })
                      ) {
                        toggle(item);
                      } else if (
                        hasInitials &&
                        !proofIn &&
                        !done[id] &&
                        togglingId.current !== id
                      ) {
                        // Initialled before the photo or the written answer.
                        // The box stays empty, and an empty box with letters
                        // beside it and no reason given reads as broken. Say
                        // what is still owed, the same words a tap on the box
                        // would have given.
                        setNudged(id);
                      }
                    }}
                  />
                  {/* Left of the box on a phone, under it on a tablet — either
                    way it reads into the thing it is asking for. */}
                  {/* Always labelled, not only once it is being asked for.
                    An unlabelled box with a "––" placeholder is a box nobody
                    knows the purpose of until the app tells them off, and now
                    that the signature comes after the work rather than
                    gatekeeping it, this is the control that finishes a line. */}
                  <span
                    className={`label order-1 text-center sm:order-2 ${
                      wanted ? "text-warn" : "text-muted"
                    }`}
                  >
                    {wanted
                      ? t("Initial it", "Pon tus iniciales")
                      : t("Initials", "Iniciales")}
                  </span>
                </span>
              </div>

              {/* What right looks like, above what the item owes.

                  Deliberately in that order: this is the thing you look at
                  before you start, and the capture controls are the thing you
                  reach for after. It reads as a strip of small pictures rather
                  than a gallery — a MOD wants to check the well against the
                  photo, not browse. Tapping one opens it full size.

                  A named shot nobody has photographed yet still shows. It says
                  what the standard is in words, which is where every one of
                  these started. */}
              {item.reference && item.reference.length > 0 ? (
                <div className="border-divider border-t px-4 py-4 sm:pl-[3.6rem]">
                  <p className="label mb-2.5">
                    {t("What right looks like", "Así se ve bien")}
                  </p>
                  <ul className="flex flex-wrap gap-3">
                    {item.reference.map((ref, index) => {
                      const url = ref.path
                        ? referenceUrls[ref.path]
                        : undefined;
                      return (
                        <li key={index} className="w-[8.5rem]">
                          {url ? (
                            <a href={url} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={url}
                                alt={ref.caption}
                                className="bg-inset h-24 w-full rounded object-cover"
                              />
                            </a>
                          ) : (
                            <span className="bg-inset label text-muted flex h-24 w-full items-center justify-center rounded px-2 text-center">
                              {t("No photo yet", "Todavía sin foto")}
                            </span>
                          )}
                          <span className="text-ink/65 mt-1.5 block text-[12px] leading-snug break-words">
                            {ref.caption}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {/* One control per shot. Two things that both need proving are
                  rarely in the same place, so each names what it has to show
                  and is taken on its own. */}
              {shots.length > 0 ? (
                <div className="border-divider space-y-3.5 border-t px-4 py-5 sm:pl-[3.6rem]">
                  {shots.map((shot, index) => {
                    const key = slotKey(item.id ?? "", index);
                    const got = captures[key];
                    return (
                      <div
                        key={key}
                        className="flex flex-wrap items-start gap-x-3 gap-y-2"
                      >
                        <input
                          ref={(node) => {
                            inputs.current[key] = node;
                          }}
                          type="file"
                          accept={shot.kind === "video" ? "video/*" : "image/*"}
                          // Photos force the rear camera, so the proof is a
                          // live shot and not a picture from the roll. Video
                          // does not: on iOS the forced camera opens straight
                          // into the recorder, and on some versions that
                          // recorder flashes open and dismisses without ever
                          // returning a file — the "weird flashing thing" a
                          // closer hit at 3am with two walkthroughs he could
                          // not film. Without it, iOS shows its sheet, which
                          // records reliably and also lets a video already
                          // taken be attached instead of lost.
                          capture={shot.kind === "video" ? undefined : "environment"}
                          className="sr-only"
                          onChange={(event) =>
                            onCapture(item, index, event.target.files?.[0])
                          }
                        />

                        {locked && !got && shot.kind !== "note" ? (
                          <p className="label text-muted">
                            {t("Not captured", "Sin tomar")}
                          </p>
                        ) : shot.kind === "note" ? (
                          <div className="w-full">
                            <textarea
                              ref={(node) => {
                                notesRefs.current[key] = node;
                              }}
                              rows={3}
                              className={`field w-full resize-none ${
                                nudgedHere && !(notes[key] ?? "").trim()
                                  ? "ring-warn ring-2"
                                  : ""
                              }`}
                              disabled={locked}
                              placeholder={t("What was said", "Qué se dijo")}
                              value={notes[key] ?? ""}
                              onChange={(event) => {
                                const text = event.target.value;
                                touch();
                                setNotes((c) => ({ ...c, [key]: text }));
                                // Written words are the capture. Completing the
                                // last shot completes the item, same as a photo.
                                const all = shots.every((other, otherIndex) =>
                                  otherIndex === index
                                    ? Boolean(text.trim())
                                    : shotFilled(
                                        item.id ?? "",
                                        otherIndex,
                                        other.kind,
                                      ),
                                );
                                if (all && initialsFor(item).trim()) {
                                  setDone((c) => ({
                                    ...c,
                                    [item.id ?? ""]: true,
                                  }));
                                } else if (!all) {
                                  setDone((c) => ({
                                    ...c,
                                    [item.id ?? ""]: false,
                                  }));
                                }
                              }}
                              aria-label={shot.prompt}
                              onBlur={async () => {
                                const data = new FormData();
                                data.set("slug", slug);
                                data.set("itemId", item.id ?? "");
                                data.set("shotIndex", String(index));
                                data.set("initials", initialsFor(item));
                                data.set("body", notes[key] ?? "");
                                setSaving(true);
                                const r = await saveNote({ error: null }, data);
                                setSaving(false);
                                if (r.error) {
                                  setShortfall(r.error);
                                  return;
                                }
                                const all = shots.every((other, otherIndex) =>
                                  otherIndex === index
                                    ? Boolean((notes[key] ?? "").trim())
                                    : shotFilled(
                                        item.id ?? "",
                                        otherIndex,
                                        other.kind,
                                      ),
                                );
                                // Written, but not yet signed for. Ask, rather
                                // than firing a save the server will refuse.
                                if (all && haveInitials(item)) {
                                  void persistTick(item, true);
                                }
                              }}
                            />
                          </div>
                        ) : got ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="pill pill-done">
                              {shot.kind === "video"
                                ? t("Recorded", "Grabado")
                                : t("Taken", "Tomada")}
                            </span>
                            {locked ? null : (
                              <button
                                type="button"
                                className="btn-ghost"
                                onClick={() => inputs.current[key]?.click()}
                              >
                                Retake
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            // No initials gate. Take the photo first; the
                            // signature is asked for once the work is in.
                            onClick={() => inputs.current[key]?.click()}
                            className={`bg-warn text-on-warn inline-flex min-h-11 items-center gap-2.5 rounded px-4 text-body tracking-[0.08em] ${
                              nudgedHere
                                ? "ring-ink ring-offset-surface ring-2 ring-offset-2"
                                : ""
                            }`}
                          >
                            <CaptureGlyph kind={shot.kind} />
                            {shot.kind === "video"
                              ? t("Record", "Grabar")
                              : t("Photograph", "Tomar foto")}
                          </button>
                        )}

                        {/* Beside the control, not under it. The spec is the
                            mechanism, so it keeps its width; putting it on the
                            same line as the button is what stops three shots
                            from costing half a screen. */}
                        <p className="text-ink/50 min-w-0 flex-1 self-center text-[12px] leading-snug">
                          {shot.prompt}
                        </p>

                        {got && shot.kind !== "note" ? (
                          <div className="w-full">
                            {got.kind === "video" ? (
                              <video
                                src={got.url}
                                controls
                                playsInline
                                className="bg-inset max-h-72 w-full rounded-lg"
                              />
                            ) : (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={got.url}
                                alt=""
                                className="bg-inset max-h-72 w-full rounded-lg object-contain"
                              />
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <section id="sign-off" className="panel mt-5 scroll-mt-28">
        <p
          className={
            openItems.length > 0 || blankLoad ? "label text-warn" : "label"
          }
        >
          {blankLoad
            ? t("This list did not load", "Esta lista no cargó")
            : nothingTonight
              ? t("Nothing due tonight", "Nada para hoy")
            : openItems.length > 0
              ? `${t("Not done", "Sin hacer")} · ${openItems.length}`
              : `${t("All", "Las")} ${CLOSE_TOTAL} ${t("complete", "completas")}`}
        </p>

        {/* A reopened night says so, on its face. The record is only worth
            keeping if somebody can read it without database access — and a
            second signature with no sign of the first is exactly the thing
            this was built to avoid. */}
        {saved.history.length > 0 ? (
          <div className="border-warn/40 mt-3 rounded-[8px] border p-4">
            <p className="label text-warn">
              {t("Reopened", "Reabierta")}{" "}
              {saved.history.length === 1
                ? t("once", "una vez")
                : `${saved.history.length} ${t("times", "veces")}`}
            </p>
            <ul className="mt-2 space-y-1.5">
              {saved.history.map((entry, index) => (
                <li key={index} className="label leading-snug">
                  {t("Signed by", "Firmada por")} {entry.certifiedBy ?? "—"}
                  {entry.certifiedAt
                    ? ` at ${new Date(entry.certifiedAt).toLocaleTimeString(
                        "en-US",
                        {
                          timeZone: "America/Los_Angeles",
                          hour: "numeric",
                          minute: "2-digit",
                        },
                      )}`
                    : ""}
                  {entry.reason ? ` · ${entry.reason}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Everything below is the signature. Held back until the work is
            done, the night is already a record, or somebody deliberately asks
            for it. A blank load is none of those: it gets a reload, because
            signing an empty screen is how a finished shift became a lie. */}
        {blankLoad && !locked ? (
          <div className="border-warn/40 mt-4 rounded-[8px] border p-4">
            <p className="note text-warn leading-relaxed">
              {t(
                "This list came up empty, so it did not load right. Reload the page and the items will come back. Do not sign an empty list.",
                "Esta lista salió vacía, así que no cargó bien. Recarga la página y los puntos volverán. No firmes una lista vacía.",
              )}
            </p>
            <button
              type="button"
              className="btn mt-4 w-full"
              onClick={() => window.location.reload()}
            >
              {t("Reload the list", "Recargar la lista")}
            </button>
          </div>
        ) : nothingTonight && !locked ? (
          <p className="note mt-3 leading-relaxed">
            {cadenceOnly
              ? t(
                  "These jobs are spread across the period. Do any of them, tick it, and sign for what you did. The rest stay open for another night.",
                  "Estos trabajos se reparten en el periodo. Haz cualquiera, márcalo y firma lo que hiciste. Los demás quedan para otra noche.",
                )
              : t(
                  "Nothing on this list is owed tonight, so there is nothing to sign. The rows above belong to other nights.",
                  "Nada de esta lista toca hoy, así que no hay nada que firmar. Los puntos de arriba son de otras noches.",
                )}
            {runsOn ? (
              <>
                {" "}
                {t("This list runs", "Esta lista toca")}:{" "}
                {runsOn
                  .map((day) => t(DAY_SHORT[day][0], DAY_SHORT[day][1]))
                  .join(" · ")}
                .
              </>
            ) : null}
          </p>
        ) : openItems.length === 0 || locked ? (
          signBlock
        ) : (
          <>
            <button
              type="button"
              className="btn mt-4 w-full"
              onClick={() => setSigningOpen(true)}
            >
              {t("Sign as failed", "Firmar como reprobada")} · {openItems.length}{" "}
              {t("not done", "sin hacer")}
            </button>

            {/* Signing with work not done is a full-screen stop, not a
                paragraph that unfolds under a small button. The items left
                are the page; the signature comes after them. A tap outside
                or the back key goes back to the list, never past it. */}
            <dialog
              ref={signDialog}
              className="ww-dialog"
              onCancel={(event) => {
                event.preventDefault();
                setSigningOpen(false);
              }}
              onClose={() => setSigningOpen(false)}
            >
              <div className="ww-dialog-body">
                <p className="label text-warn">
                  {t("Stop · this list fails", "Alto · esta lista reprueba")}
                </p>
                <h2 className="text-metric mt-2 leading-tight font-medium">
                  {openItems.length}{" "}
                  {openItems.length === 1
                    ? t("item not done", "punto sin hacer")
                    : t("items not done", "puntos sin hacer")}
                </h2>
                <p className="note mt-3 leading-relaxed">
                  {t(
                    "Signing now certifies a failed list. Your name goes on the failure, the manager sees exactly what was left, and you have to say why before it will take your signature. Go back and finish, or say why and own it.",
                    "Firmar ahora certifica una lista reprobada. Tu nombre va en la falla, el gerente ve exactamente qué quedó, y tienes que decir por qué antes de que acepte tu firma. Regresa y termina, o di por qué y hazte responsable.",
                  )}
                </p>
                <ul className="mt-4 space-y-2">
                  {openItems.map((item) => (
                    <li
                      key={item.id ?? item.number}
                      className="bg-warn text-on-warn rounded-[4px] px-4 py-3 text-body leading-snug font-medium break-words"
                    >
                      {item.number} · {titleOf(item)}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="btn mt-5 w-full"
                  onClick={() => setSigningOpen(false)}
                >
                  {t("Go back and finish", "Regresar y terminar")}
                </button>
                <div className="border-divider mt-6 border-t pt-6">
                  {signBlock}
                </div>
              </div>
            </dialog>
          </>
        )}
      </section>
    </div>
  );
}

function CaptureGlyph({ kind }: { kind: "photo" | "video" }) {
  return (
    <span
      aria-hidden
      className="relative h-[13px] w-4 shrink-0 rounded-[2px] border border-current"
    >
      <span
        className={`absolute inset-[3px] border border-current ${
          kind === "video" ? "rounded-full bg-current" : "rounded-full"
        }`}
      />
    </span>
  );
}

/** Drawn with a finger, kept with the night. */
function SignaturePad({
  signed,
  onSignedChange,
  locked,
  onInk,
}: {
  signed: boolean;
  onSignedChange: (value: boolean) => void;
  locked: boolean;
  onInk: (dataUrl: string) => void;
}) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<{ x: number; y: number }[][]>([]);
  const drawing = useRef(false);

  function paint() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(rect.width * dpr)) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.strokeStyle = getComputedStyle(document.documentElement)
      .getPropertyValue("--ink")
      .trim();
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of strokes.current) {
      if (stroke.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (const point of stroke.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.stroke();
    }
  }

  useEffect(() => {
    paint();
    window.addEventListener("resize", paint);
    return () => window.removeEventListener("resize", paint);
  });

  function pointFrom(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="label">Signature (required)</p>
        {locked ? null : (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              strokes.current = [];
              onSignedChange(false);
              paint();
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="bg-panel border-card-border relative touch-none overflow-hidden rounded-lg border">
        <canvas
          ref={canvasRef}
          className="block h-28 w-full"
          onPointerDown={(event) => {
            if (locked) return;
            drawing.current = true;
            onSignedChange(true);
            strokes.current.push([pointFrom(event)]);
            // Pointer capture is flaky in some embedded webviews; a signature
            // still draws without it, so never let it throw the whole pad over.
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // No capture; pointermove still fires on the canvas.
            }
          }}
          onPointerMove={(event) => {
            if (!drawing.current) return;
            strokes.current[strokes.current.length - 1]?.push(pointFrom(event));
            paint();
          }}
          onPointerUp={(event) => {
            drawing.current = false;
            onInk(event.currentTarget.toDataURL("image/png"));
          }}
          onPointerCancel={(event) => {
            drawing.current = false;
            onInk(event.currentTarget.toDataURL("image/png"));
          }}
          onPointerLeave={(event) => {
            if (!drawing.current) return;
            drawing.current = false;
            onInk(event.currentTarget.toDataURL("image/png"));
          }}
        />
        {!signed ? (
          <div className="label pointer-events-none absolute inset-0 grid place-items-center">
            {t("Sign here with your finger", "Firma aquí con el dedo")}
          </div>
        ) : null}
      </div>
      <p className="label">
        {t(
          "Kept with this list's record, alongside what was not done when you signed.",
          "Se guarda con el registro de esta lista, junto con lo que quedó sin hacer cuando firmaste.",
        )}
      </p>
    </div>
  );
}
