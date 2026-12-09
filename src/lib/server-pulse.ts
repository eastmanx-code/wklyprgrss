/**
 * Whether the server answered the last time this page asked it anything.
 *
 * On 2026-11-10 the server stopped answering for four minutes in the middle of
 * close. Phones were online the whole time, so nothing that watches for "no
 * signal" noticed. Every open list kept asking for a fresh copy every fifteen
 * seconds, each ask hung for half a minute, and when one finally came back as
 * an error Next reloaded the page onto it: the crew lost the list they were
 * halfway through to a timeout screen.
 *
 * The maintenance check already asks the server something small on a timer, so
 * it keeps this up to date for free. Anything about to ask for something big
 * looks here first and waits a beat if the last answer was no answer.
 *
 * Module state, on purpose: one page, one truth, no provider to thread through.
 */
let lastAnsweredAt = 0;
let lastSilentAt = 0;

export function serverAnswered(): void {
  lastAnsweredAt = Date.now();
}

export function serverDidNotAnswer(): void {
  lastSilentAt = Date.now();
}

/** True until a miss is more recent than a reply. Unknown counts as up. */
export function serverLooksUp(): boolean {
  return lastSilentAt <= lastAnsweredAt;
}

/**
 * A way for anything that asks the server something to say "ask about the
 * hold now", and for the one loop that owns that question to hear it.
 *
 * The hold check went from once a minute to once every five, because it was
 * the busiest address on the site and nearly every answer was "no". On its own
 * that would leave a phone on a list five minutes behind a hold, and five
 * minutes behind noticing the server had gone quiet. The list already asks the
 * server something small while somebody is using it, so when that ask goes
 * unanswered, or comes back saying a hold is up, it nudges here and the hold
 * check runs at once instead of waiting out its clock.
 */
const nudged = new Set<() => void>();

export function onNudge(listener: () => void): () => void {
  nudged.add(listener);
  return () => {
    nudged.delete(listener);
  };
}

export function nudgeHoldCheck(): void {
  for (const listener of nudged) listener();
}

/**
 * The other direction: something on the page has just heard from the server
 * that no hold is up, so the hold check can count that as its own answer.
 *
 * An open list asks the server a small question once a minute while somebody
 * is using it, and that answer already says whether a hold is up. The hold
 * check asking the same thing on its own clock as well was a second server
 * call for nothing: 980 a day after the first cut. Now a list in use carries
 * both, and the hold check only asks for itself when nothing else has.
 */
const cleared = new Set<() => void>();

export function onAllClear(listener: () => void): () => void {
  cleared.add(listener);
  return () => {
    cleared.delete(listener);
  };
}

export function reportAllClear(): void {
  for (const listener of cleared) listener();
}
