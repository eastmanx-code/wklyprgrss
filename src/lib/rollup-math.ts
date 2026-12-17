/**
 * The arithmetic behind the report, with nothing to fetch.
 *
 * Deliberately free of imports — no `server-only`, no database — so the same
 * function runs on the server and can be checked against fixtures somebody
 * worked out by hand. A report that has never been tested is a report that
 * gets believed and should not be. Same reasoning as night.ts.
 *
 * Three definitions carry the whole thing, and they are the arguable part.
 *
 * An item is OPEN on a night when there is no tick for it, and the nights that
 * count are the nights the venue was RUNNING — nights it opened at least one
 * list. Not only the nights somebody opened that particular list: a venue that
 * never touches its close checklist has not scored zero misses, it has missed
 * everything, and a denominator that skipped those nights would report the
 * venue with the worst habits as the cleanest.
 *
 * But a night before a venue joined, or a night it was dark, is not a night it
 * missed anything. Counting all thirty made a venue in its first week read
 * "30 of 30" on every single line: nothing ranked, nothing moved, and the one
 * panel whose whole job is putting the worst thing at the top put everything
 * at the top. Four nights on the board is a small denominator and an honest
 * one, and the nights strip is where "they are barely using it" belongs.
 *
 * One ruler. A list is DONE AND SIGNED, or it is not: either nobody signed
 * it, or it was signed with something not done. Every number here is lists
 * counted that way, and the three states add up to the total. Items appear
 * only in the ranked list of what keeps getting left, which is a list of
 * items and reads as one. A night used to count only when every list was
 * signed, which put the bar where nobody clears it, and the strip and the
 * score and the ring each used a different ruler, so one night read as 99%
 * and 80% and 0 of 4 at once.
 */

export type MissedRow = {
  house: "FOH" | "HOH";
  role: string;
  phase: "open" | "mid" | "close";
  /** The list's room, when it has one, so three deep cleans read apart. */
  room: string | null;
  item: string;
  /** The same item in Spanish, where somebody has written it. */
  itemEs: string | null;
  /** Nights the item finished with no tick against it. */
  open: number;
  of: number;
  /**
   * Who signed the list off on the nights this item was still open, most
   * nights first. The accountability the data can actually name: ticks carry
   * no author and there is no "opened by", so the only named person on a night
   * is whoever certified the list. A missed item on a signed list means they
   * put their name to it as done while this was open. Almost every list is
   * signed, so this is almost always a name; the few open nights where nobody
   * signed at all are counted in unsignedNights instead, with no one to name.
   */
  signedShortBy: { who: string; nights: number }[];
  /** Open nights where the list was never signed, so no one can be named. */
  unsignedNights: number;
  /**
   * Nights running, counted back from the newest night the item was owed.
   *
   * A thing missed fourteen nights scattered across a month is a habit; a
   * thing missed the last six nights it was owed is on fire right now. The
   * streak is the second reading, and it is the one that decides whether this
   * is a conversation to have tonight or one to have this week. Nights the
   * item was not owed are skipped, not counted and not breaking the run, so a
   * deep clean owed one night a week streaks on its own day.
   */
  streak: number;
  /**
   * The same two counts over only the last few nights the item was owed, so
   * the view can say whether a long-standing miss is getting worse or cooling
   * off. recentOf is how many of those nights there were, up to seven.
   */
  recentOpen: number;
  recentOf: number;
};

/** How many nights the report looks back over. */
export const WINDOW_NIGHTS = 30;

/**
 * Two buckets, no legend. A night where every list was done and signed, or a
 * night where something was not. Three shades needed a key to read, and a
 * strip that needs a key is a strip nobody reads.
 */
export type NightState = "c" | "m";

/**
 * A list, by name, for the lines that say which ones. `by` is the signer, set
 * only on a list that was signed with something still open: the person who put
 * their name to it as done. A never-signed list has no one to name.
 *
 * `ticked` and `owed` are set only on a list that was worked and never signed:
 * how many boxes were checked off, over how many were on it that night. They
 * are what tells it apart from a list nobody opened.
 */
export type NamedList = {
  role: string;
  room: string | null;
  phase: string;
  by?: string | null;
  ticked?: number;
  owed?: number;
};

export type Rollup = {
  /** Nights the venue was running, not nights on the calendar. */
  nights: number;
  /** Nights where every list was done and signed. */
  certified: number;
  /** Lists done and signed, over every list on every running night. */
  done: number;
  of: number;
  /**
   * Per running night, oldest first: lists done and signed, over lists that
   * exist. The strip reads each night as done-or-not in one character; this
   * keeps the share, so a page can draw one venue's nightly line beside the
   * others. Of is the same every night, the venue's list count.
   */
  series: { night: string; done: number; of: number }[];
  /** One character per night, oldest first. */
  strip: string;
  /**
   * Which lists, on the most recent running night. The question a manager
   * actually asks of "12 of 15" is "which three", and a report that makes
   * him ask is a report he stops reading.
   */
  /**
   * Three piles, worst first, the same three the night page and the morning
   * email use. Never opened: not signed and not one box ticked. Never signed:
   * boxes ticked and nobody put a name to it. Not done: signed with something
   * still open. The first two used to be one pile called "not signed", and the
   * page read it out as "never opened, nobody did these" over a list with
   * seventeen of thirty four boxes ticked.
   */
  latest: {
    night: string;
    neverOpened: NamedList[];
    neverSigned: NamedList[];
    notDone: NamedList[];
  } | null;
  missed: MissedRow[];
  /**
   * Per position: items done over items owed across the running nights, and
   * how many of those nights the position opened a list at all. The second
   * number is what explains the first. A barback at 50% who opened the list
   * on two nights of four and did everything on both is not half a barback.
   */
  /** Per position, lists done and signed over lists owed, same ruler. */
  byRole: { role: string; done: number; of: number }[];
  certifiers: { who: string; nights: number }[];
};

export type GroupRow = { code: string; done: number; of: number };

export type ChecklistRow = {
  id: string;
  venue_id: string;
  house: "FOH" | "HOH";
  role: string;
  phase: "open" | "mid" | "close";
  /** So three deep cleans can be told apart when one of them is unsigned. */
  room?: string | null;
  /**
   * The night the list was made, as YYYY-MM-DD. A list added today was not
   * there to be done last week. Without this a new list was owed on every
   * night in the window and read as "missed 29 of 29" the afternoon it went
   * live. Absent on fixtures, which is a list that has always existed.
   */
  since?: string | null;
};
/**
 * Whether an item was owed on a night.
 *
 * Passed in rather than imported, because this module is a leaf on purpose:
 * no imports is what lets scripts/check-rollup.mjs compile and run it with no
 * database and no bundler. The real rule lives in due.ts and the caller hands
 * it over; the fixtures hand over the same one, so what is proved here is what
 * runs.
 *
 * Defaults to "everything, always", which is what every list without day
 * headings means and what this file assumed before deep clean lists existed.
 */
export type IsDue = (item: ItemRow, night: string) => boolean;

const ALWAYS: IsDue = () => true;

/**
 * The nights of the window this venue was actually running.
 *
 * A night with no row on any of its lists is a night the app was not in use
 * there — before the venue joined, or a Monday it was shut. Neither is a night
 * it left something open.
 *
 * Read off the rows rather than from a start date on the venue, because a
 * start date is a thing somebody has to remember to set and this is a thing
 * that cannot be wrong.
 */
function runningNights(nights: NightRow[], window: string[]): string[] {
  const had = new Set(nights.map((n) => n.night));
  return window.filter((night) => had.has(night));
}

export type ItemRow = {
  id: string;
  checklist_id: string;
  title: string;
  title_es?: string | null;
  /**
   * The heading, because one that names a weekday is a rota.
   *
   * A deep clean item is owed one night in seven. Counting it against all
   * seven made every one of them look six sevenths missed for ever, put them
   * at the top of the list of things nobody does, and dragged the venue's
   * whole score down for running the list correctly.
   */
  section?: string | null;
  /** The weekdays this item is owed, when it runs only on some. Empty or
      absent means every night. Takes precedence over a weekday heading. */
  days?: string[] | null;
};
/**
 * One line of a night's frozen list, as much of it as the rollup needs.
 *
 * certifyNight snapshots the whole list at the signature; the loader hands
 * over just the id, the name it went by that night, its rota heading, the
 * days it was owed, and whether it was ticked.
 */
export type SignedItem = {
  item_id: string;
  title?: string | null;
  section?: string | null;
  days?: string[] | null;
  ticked: boolean;
};
export type NightRow = {
  id: string;
  checklist_id: string;
  night: string;
  certified_at: string | null;
  certified_by: string | null;
  /**
   * The list as it was signed, frozen on the night. When it is here a
   * certified night is scored from it — the items that existed that night,
   * owed and ticked as they were — so reordering, renaming or retiring an item
   * afterwards never reaches back into a recorded night. Absent on a night
   * still open, and on the hand-worked fixtures, both of which fall back to the
   * current items and live ticks, the behaviour from before the snapshot.
   */
  signed?: SignedItem[] | null;
};
export type TickRow = { night_id: string; item_id: string };

export type Loaded = {
  checklists: ChecklistRow[];
  items: ItemRow[];
  nights: NightRow[];
  ticks: TickRow[];
};

/**
 * A list cut into runs of at most `size`, in order.
 *
 * The loader asks for rows by id, and an id list rides in the address of the
 * request. Six hundred night ids in one address is a request the database
 * front door can refuse outright, so the ids go over in runs.
 */
export function chunksOf<T>(rows: readonly T[], size: number): T[][] {
  const step = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += step) out.push(rows.slice(i, i + step));
  return out;
}

/**
 * A job per entry, a few at a time, answers in the order asked.
 *
 * The loader used to start every read at once: four side by side for one
 * venue, eighteen for the all-locations page. On 2026-11-16 at 12:30 at night
 * one phone asked for the store page fourteen times in ten seconds, and
 * between them those reports wanted more database connections than exist.
 * Every other request in the company queued behind them for six minutes, and
 * a bartender two venues away could not finish her close. A report is never
 * worth more than a small share of the database.
 */
export async function atMost<T, R>(
  limit: number,
  jobs: readonly T[],
  run: (job: T, index: number) => Promise<R>,
): Promise<R[]> {
  const width = Math.max(1, Math.floor(limit));
  const out = new Array<R>(jobs.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= jobs.length) return;
      out[i] = await run(jobs[i], i);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(width, jobs.length) }, worker),
  );
  return out;
}

/**
 * The nights whose ticks the report has to read from the tick table.
 *
 * A signed night carries its frozen list, ticks and all, and presentOn scores
 * it from that. Only a night with no frozen list, one still open or never
 * signed, is scored from live ticks. That is about one night in twenty, which
 * is the difference between reading two thousand ticks and sixty thousand.
 *
 * It matters because a single read stops at a thousand rows. The loader used to
 * ask for every tick in the window in one go, so Born & Raised, with thirteen
 * thousand, was scored on an arbitrary thousand of them and a list somebody had
 * half worked read as never opened.
 */
export function nightsNeedingTicks(nights: readonly NightRow[]): string[] {
  return nights.filter((n) => !n.signed).map((n) => n.id);
}

/**
 * Every night each wanted item was ticked, oldest first, no repeats.
 *
 * Read the same way presentOn reads a night: from the frozen list where the
 * night has one, from live ticks where it does not. The weekly and monthly
 * rule needs this for every night of the window, signed or not, and now that
 * live ticks are only loaded for unsigned nights the frozen lists are where
 * the rest of the answer is.
 */
export function tickNightsOf(
  data: Pick<Loaded, "nights" | "ticks">,
  wanted: (itemId: string) => boolean,
): Map<string, string[]> {
  const held = new Map<string, Set<string>>();
  const add = (itemId: string, night: string) => {
    const set = held.get(itemId) ?? new Set<string>();
    set.add(night);
    held.set(itemId, set);
  };
  const liveNight = new Map<string, string>();
  for (const n of data.nights) {
    if (n.signed) {
      for (const s of n.signed)
        if (s.ticked && wanted(s.item_id)) add(s.item_id, n.night);
    } else liveNight.set(n.id, n.night);
  }
  for (const t of data.ticks) {
    if (!wanted(t.item_id)) continue;
    const night = liveNight.get(t.night_id);
    if (night) add(t.item_id, night);
  }
  const out = new Map<string, string[]>();
  for (const [id, nights] of held) out.set(id, [...nights].sort());
  return out;
}

/** One item as it stood on one night: owed then, and ticked then. */
type Present = {
  id: string;
  title: string;
  section: string | null;
  due: boolean;
  ticked: boolean;
};

/**
 * The items on a list on one night, each with whether it was owed and ticked.
 *
 * A certified night is read from its frozen snapshot, so it is measured
 * against the list that existed that night — an item added since is not there,
 * and one retired since still is. Any other night (one still open, or a
 * fixture with no snapshot) falls back to the checklist's current items and
 * the live ticks, which is the behaviour from before snapshots existed.
 */
function presentOn(
  list: ChecklistRow,
  night: string,
  row: NightRow | undefined,
  itemsOf: Map<string, ItemRow[]>,
  ticked: Set<string>,
  isDue: IsDue,
): Present[] {
  // Not yet made: nothing on it, so it is on no night's bill. A night row
  // that somehow predates the list still counts, as a record of real work.
  if (!row && list.since && night < list.since) return [];
  if (row?.signed) {
    return row.signed.map((s) => ({
      id: s.item_id,
      title: s.title ?? "",
      section: s.section ?? null,
      due: isDue(
        {
          id: s.item_id,
          checklist_id: list.id,
          title: s.title ?? "",
          section: s.section ?? null,
          days: s.days ?? null,
        },
        night,
      ),
      ticked: s.ticked,
    }));
  }
  return (itemsOf.get(list.id) ?? []).map((it) => ({
    id: it.id,
    title: it.title,
    section: it.section ?? null,
    due: isDue(it, night),
    ticked: row ? ticked.has(`${row.id}:${it.id}`) : false,
  }));
}

/**
 * Whether an item is weekly or monthly work, owed once in its period.
 *
 * Passed in for the same reason IsDue is: the rule lives in due.ts and this
 * module stays a leaf. Defaults to "nothing is", which is every fixture and
 * every list written before cadence headings existed.
 */
export type IsCadence = (item: { section?: string | null }) => boolean;

const NEVER_CADENCE: IsCadence = () => false;

/**
 * Whether a list was on a night's bill at all.
 *
 * It is when something on it was owed that night, or somebody did something
 * on it. It is not on a night it asks for nothing: a bathroom attendant list
 * that runs Thursday to Sunday, on a Tuesday; a list nobody has written items
 * for.
 *
 * A list of nothing but weekly or monthly work stands by for most of its
 * period. It is on the bill the night it is signed, and on the last night of a
 * period that closed with work on it never done. A night somebody ticked one
 * of its six jobs and did not sign is a list in progress, not a list nobody
 * signed: the week is not over. That is the night page's rule, word for word.
 *
 * The night page and the morning email have always left those lists out of the
 * count. This report counted every list every night, so Born & Raised read 622
 * of 817 here on the same nights the email said 38 of 42, and a weekly manager
 * list was named under "never opened, nobody did these" six nights out of
 * seven for being weekly. One ruler now: a list that owed nothing is in
 * neither half of the ratio and in none of the piles.
 */
function onTheBill(
  present: Present[],
  certified: boolean,
  cadenceOnly: boolean,
): boolean {
  if (!present.some((i) => i.due || i.ticked)) return false;
  if (cadenceOnly && !certified) return present.some((i) => i.due && !i.ticked);
  return true;
}

/**
 * The arithmetic, separated from the fetching so it can be tested against
 * fixtures. Every number on the report comes out of here, and a report that
 * has never been checked against a case somebody worked out by hand is a
 * report that gets believed and should not be.
 */
export function computeRollup(
  data: Loaded,
  window: string[],
  isDue: IsDue = ALWAYS,
  isCadence: IsCadence = NEVER_CADENCE,
): Rollup {
  const { checklists, items, nights, ticks } = data;

  // One venue's rows. Every caller passes one; the running nights of two
  // venues merged together would credit each with the other's nights.
  const live = runningNights(nights, window);

  const ticked = new Set(ticks.map((t) => `${t.night_id}:${t.item_id}`));
  const itemsOf = new Map<string, ItemRow[]>();
  for (const item of items) {
    const list = itemsOf.get(item.checklist_id) ?? [];
    list.push(item);
    itemsOf.set(item.checklist_id, list);
  }
  const nightAt = new Map<string, NightRow>();
  for (const night of nights)
    nightAt.set(`${night.checklist_id}:${night.night}`, night);

  // What was on each list on each running night — read from the frozen
  // snapshot where the night was signed against one, the current items
  // otherwise. Every count below reads this rather than joining today's list
  // to an old night.
  const presentAt = new Map<string, Present[]>();
  for (const list of checklists) {
    for (const night of live) {
      presentAt.set(
        `${list.id}:${night}`,
        presentOn(
          list,
          night,
          nightAt.get(`${list.id}:${night}`),
          itemsOf,
          ticked,
          isDue,
        ),
      );
    }
  }
  const at = (listId: string, night: string) =>
    presentAt.get(`${listId}:${night}`) ?? [];

  // Lists that are nothing but weekly or monthly work, judged on the items
  // they carry now, the same way the night page judges them.
  const cadenceOnly = new Set(
    checklists
      .filter((list) => {
        const own = itemsOf.get(list.id) ?? [];
        return own.length > 0 && own.every(isCadence);
      })
      .map((list) => list.id),
  );
  const owedOn = (list: ChecklistRow, night: string) =>
    onTheBill(
      at(list.id, night),
      Boolean(nightAt.get(`${list.id}:${night}`)?.certified_at),
      cadenceOnly.has(list.id),
    );

  // Done and signed: a signature, and every item owed that night ticked.
  const complete = (list: ChecklistRow, night: string, row?: NightRow) =>
    Boolean(row?.certified_at) &&
    at(list.id, night)
      .filter((i) => i.due)
      .every((i) => i.ticked);
  const named = (list: ChecklistRow): NamedList => ({
    role: list.role,
    room: list.room ?? null,
    phase: list.phase,
  });

  // Per night, across every checklist the venue runs: how many were done and
  // signed, and which were not, sorted into the three ways of not being.
  let certified = 0;
  let done = 0;
  let owed = 0;
  let latest: Rollup["latest"] = null;
  const series: Rollup["series"] = [];
  const strip = live
    .map((night) => {
      const neverOpened: NamedList[] = [];
      const neverSigned: NamedList[] = [];
      const notDone: NamedList[] = [];
      let doneThisNight = 0;
      let owedThisNight = 0;
      for (const list of checklists) {
        if (!owedOn(list, night)) continue;
        owedThisNight += 1;
        const row = nightAt.get(`${list.id}:${night}`);
        if (complete(list, night, row)) {
          done += 1;
          doneThisNight += 1;
        } else if (row?.certified_at) {
          // Signed with something still open: name who signed it.
          const by = (row.certified_by ?? "").trim().replace(/\s+/g, " ");
          notDone.push({
            ...named(list),
            by: by && by.toLowerCase() !== "null" ? by : null,
          });
        } else {
          // Not signed. Whether anything on it was ticked is the difference
          // between a list nobody did and one somebody worked and never put a
          // name to. Any tick counts, owed that night or not, the same rule
          // the night page uses to call a list untouched.
          const present = at(list.id, night);
          const tickedCount = present.filter((i) => i.ticked).length;
          if (tickedCount === 0) neverOpened.push(named(list));
          else
            neverSigned.push({
              ...named(list),
              ticked: tickedCount,
              owed: present.filter((i) => i.due || i.ticked).length,
            });
        }
      }
      // The night's own share, so the group screen can draw a line per venue.
      series.push({ night, done: doneThisNight, of: owedThisNight });
      owed += owedThisNight;
      const short = neverOpened.length + neverSigned.length + notDone.length;
      if (short === 0) certified += 1;
      // The window is oldest first, so the last one through here is the most
      // recent night, which is the one somebody reads in the morning.
      latest = { night, neverOpened, neverSigned, notDone };
      const state: NightState = short === 0 ? "c" : "m";
      return state;
    })
    .join("");
  // Lists on the bill, summed over the running nights. Not lists times nights:
  // see owedOn.
  const of = owed;

  // What keeps getting left open. Every night the venue was running is a
  // chance to have done it, whether or not anyone opened this list.
  //
  // Ranked over every item that was on a list on any running night: the ones
  // there now, and any that show up only in a snapshot because they have since
  // been retired, so a chronically missed item does not vanish from the record
  // the night it is removed. An item is named the way it went by — its current
  // title while it is live, otherwise the title from the most recent night it
  // was signed against.
  const listOf = new Map(checklists.map((c) => [c.id, c]));
  const catalog = new Map<
    string,
    {
      checklist_id: string;
      title: string;
      itemEs: string | null;
      active: boolean;
      seen: string;
    }
  >();
  for (const it of items) {
    catalog.set(it.id, {
      checklist_id: it.checklist_id,
      title: it.title,
      itemEs: it.title_es ?? null,
      active: true,
      seen: "",
    });
  }
  for (const night of nights) {
    if (!night.signed) continue;
    for (const s of night.signed) {
      const held = catalog.get(s.item_id);
      if (held?.active) continue; // a live item is named by its current title
      if (!held || night.night > held.seen) {
        catalog.set(s.item_id, {
          checklist_id: night.checklist_id,
          title: s.title ?? "",
          itemEs: held?.itemEs ?? null,
          active: false,
          seen: night.night,
        });
      }
    }
  }

  const RECENT = 7;
  const missed: MissedRow[] = [...catalog.entries()]
    .map(([id, cat]) => {
      const list = listOf.get(cat.checklist_id);
      if (!list) return null;
      // Oldest first, one entry per night the item was owed: true where it
      // was missed. A night it was not on the list, or not owed, is skipped
      // entirely, so it neither counts against the item nor breaks a streak.
      // On the nights it was missed, tally who signed the list off anyway, so
      // the row can name who put their name to it as done while it was open.
      const owedMissed: boolean[] = [];
      const signerNights = new Map<string, number>();
      let unsignedNights = 0;
      for (const night of live) {
        const entry = at(list.id, night).find((p) => p.id === id);
        if (!entry || !entry.due) continue;
        const missedTonight = !entry.ticked;
        owedMissed.push(missedTonight);
        if (!missedTonight) continue;
        const row = nightAt.get(`${list.id}:${night}`);
        const who = row?.certified_at
          ? (row.certified_by ?? "").trim().replace(/\s+/g, " ")
          : "";
        if (who && who.toLowerCase() !== "null") {
          signerNights.set(who, (signerNights.get(who) ?? 0) + 1);
        } else {
          unsignedNights += 1;
        }
      }
      const signedShortBy = [...signerNights.entries()]
        .map(([who, nights]) => ({ who, nights }))
        .sort((a, b) => b.nights - a.nights || a.who.localeCompare(b.who));
      const asked = owedMissed.length;
      const open = owedMissed.filter(Boolean).length;
      // Nights running: trailing misses from the newest owed night back, until
      // the first night it was actually done.
      let streak = 0;
      for (let i = owedMissed.length - 1; i >= 0 && owedMissed[i]; i -= 1) {
        streak += 1;
      }
      const recent = owedMissed.slice(-RECENT);
      return {
        house: list.house,
        role: list.role,
        phase: list.phase,
        room: list.room ?? null,
        item: cat.title,
        itemEs: cat.itemEs,
        open,
        of: asked,
        streak,
        recentOpen: recent.filter(Boolean).length,
        recentOf: recent.length,
        signedShortBy,
        unsignedNights,
      };
    })
    .filter(
      (row): row is MissedRow => row !== null && row.of > 0 && row.open > 0,
    )
    // Count first, then rate. Sorted by rate, a deep clean job owed one night
    // and missed once sat at 100% above restrooms missed three nights of
    // four, on a panel called "what keeps getting left open". A thing missed
    // once has not kept doing anything.
    .sort((a, b) => b.open - a.open || b.open / b.of - a.open / a.of);

  // Per position, the same ruler: its lists, done and signed, over every
  // running night.
  const byRole = [...new Set(checklists.map((c) => c.role))]
    .map((role) => {
      const lists = checklists.filter((c) => c.role === role);
      let done = 0;
      let of = 0;
      for (const list of lists) {
        for (const night of live) {
          if (!owedOn(list, night)) continue;
          of += 1;
          if (complete(list, night, nightAt.get(`${list.id}:${night}`)))
            done += 1;
        }
      }
      return { role, done, of };
    })
    .filter((row) => row.of > 0)
    .sort((a, b) => b.done / b.of - a.done / a.of);

  // Keyed on the name as typed with case and spacing folded, so "Nikki
  // Milner" and "nikki milner" are one person, and shown the way it was
  // first typed. A signature with no name, or the word null a phone once
  // sent, is nobody and is not a signer.
  const counts = new Map<string, { who: string; nights: number }>();
  for (const night of nights) {
    if (!night.certified_at || !night.certified_by) continue;
    const who = night.certified_by.trim().replace(/\s+/g, " ");
    if (!who || who.toLowerCase() === "null") continue;
    const key = who.toLowerCase();
    const held = counts.get(key) ?? { who, nights: 0 };
    held.nights += 1;
    counts.set(key, held);
  }
  const certifiers = [...counts.values()].sort((a, b) => b.nights - a.nights);

  return {
    nights: live.length,
    certified,
    done,
    of,
    series,
    strip,
    latest,
    missed,
    byRole,
    certifiers,
  };
}

/** Per venue, over the same window and the same denominator. */
export function computeGroup(
  data: Loaded,
  window: string[],
  codeOf: Map<string, string>,
  isDue: IsDue = ALWAYS,
  isCadence: IsCadence = NEVER_CADENCE,
): GroupRow[] {
  const { checklists, items, nights, ticks } = data;
  const ticked = new Set(ticks.map((t) => `${t.night_id}:${t.item_id}`));
  const itemsOf = new Map<string, ItemRow[]>();
  for (const item of items) {
    const list = itemsOf.get(item.checklist_id) ?? [];
    list.push(item);
    itemsOf.set(item.checklist_id, list);
  }
  const nightAt = new Map<string, NightRow>();
  for (const night of nights)
    nightAt.set(`${night.checklist_id}:${night.night}`, night);

  // Running nights per venue, not one set shared. Venues join in different
  // weeks and close on different days, and a shared set would score a venue
  // against nights its neighbour was open.
  const venueOf = new Map(checklists.map((c) => [c.id, c.venue_id]));
  const liveAt = new Map<string, Set<string>>();
  for (const night of nights) {
    const venue = venueOf.get(night.checklist_id);
    if (!venue) continue;
    const held = liveAt.get(venue);
    if (held) held.add(night.night);
    else liveAt.set(venue, new Set([night.night]));
  }

  const totals = new Map<string, { done: number; of: number }>();
  for (const list of checklists) {
    const code = codeOf.get(list.venue_id) ?? "—";
    const running = totals.get(code) ?? { done: 0, of: 0 };
    const live = liveAt.get(list.venue_id);
    for (const night of window) {
      if (!live?.has(night)) continue;
      // Lists, the same ruler as everywhere else: done and signed means a
      // signature and every item owed that night signed off — read from the
      // night's own frozen list where it has one, the current items otherwise.
      const row = nightAt.get(`${list.id}:${night}`);
      const present = presentOn(list, night, row, itemsOf, ticked, isDue);
      // Only a list that was on the night's bill, the same test computeRollup
      // applies.
      const own = itemsOf.get(list.id) ?? [];
      if (
        !onTheBill(
          present,
          Boolean(row?.certified_at),
          own.length > 0 && own.every(isCadence),
        )
      )
        continue;
      running.of += 1;
      if (
        row?.certified_at &&
        present.filter((i) => i.due).every((i) => i.ticked)
      )
        running.done += 1;
    }
    totals.set(code, running);
  }

  return [...totals.entries()]
    .map(([code, t]) => ({ code, ...t }))
    .filter((row) => row.of > 0)
    .sort((a, b) => b.done / b.of - a.done / a.of);
}
