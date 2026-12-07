import Link from "@/components/Link";
import { redirect } from "next/navigation";

import { ClearFinished } from "@/components/ClearFinished";
import { StartOver } from "@/components/StartOver";
import {
  HouseHeading,
  VenueHero,
  type HouseProgress,
} from "@/components/VenueHero";
import { AddItemSlot } from "@/components/admin/AddItemSlot";
import { DocThumb } from "@/components/DocProof";
import { DonePill, PhotoPlaceholder, emptySlots } from "@/components/ui";
import { livePhotoPaths, signedUrls } from "@/lib/photos";
import { getSession, venueOfSession } from "@/lib/session";
import {
  WEEKLY_ITEM_TARGET,
  countUnapproved,
  getLeaderBoard,
  getVenue,
  houseStartWeek,
  resetGradesFor,
} from "@/lib/status";
import { newestWeek } from "@/lib/reset-gate";
import {
  currentWeekStart,
  deadlineFor,
  filingClosedUntil,
  formatDeadline,
  formatLastUpload,
  formatReopen,
  formatWeekStart,
  mostRecentCompletedWeek,
} from "@/lib/week";

export const dynamic = "force-dynamic";

export default async function VenuePage() {
  const session = await getSession();
  // A venue's own board, for whoever is confined to a venue. An admin has no
  // one venue and reads these through /admin instead.
  const own = venueOfSession(session);
  if (!own) redirect("/");

  const venue = await getVenue(own);
  if (!venue) redirect("/");

  // Only the halves this venue runs. A bar gets one section, not a kitchen
  // full of empty slots it can never fill.
  const board = await getLeaderBoard(venue.id, venue.houses);
  const unapproved = await countUnapproved(venue.id);
  // Reset waits on a grade for the week the signed-off work was filed in, or
  // any week since. Asking only about the week that most recently finished
  // locked a kitchen out for three weeks: its work was approved and graded,
  // nobody reset, and every week after that had nothing new to grade.
  const gradedWeek = mostRecentCompletedWeek();
  // Per house, because two people grade and each signs their own: a venue
  // reset on the strength of the dining room alone would clear a kitchen
  // nobody had looked at.
  const workWeeks = new Map(
    board.houses.map((house) => [
      house.house,
      newestWeek(
        [...house.approvedItemIds].flatMap((id) => {
          const latest = board.latest.get(id);
          return latest ? [latest.week_start] : [];
        }),
      ),
    ]),
  );
  const grades = await resetGradesFor(venue.id, gradedWeek, workWeeks);
  // Both shots, not just the headline one. A tile that showed only the after
  // made a before uploaded the same week invisible, which a leader read as the
  // second photo overriding the first.
  const thumbs = await signedUrls(livePhotoPaths([...board.latest.values()]));

  const progress = new Map<string, HouseProgress>(
    board.houses.map((house) => [
      house.house,
      {
        house: house.house,
        done: house.doneItemIds.size,
        total: WEEKLY_ITEM_TARGET,
        configured: house.items.length,
        redo: house.sentBackItemIds.size,
        status: house.status,
        scored: house.scored,
        scoredFrom: house.scored
          ? null
          : formatWeekStart(houseStartWeek(house.house)),
      },
    ]),
  );

  /**
   * Whether the board has rolled ahead of the calendar. True from the deadline
   * on Thursday until Monday morning, when the two line up again.
   */
  const closedWeek = currentWeekStart();
  const rolled = board.weekStart !== closedWeek;
  // Between the deadline and midnight nothing files. The board stays on the
  // week that just closed, and says so.
  const reopens = filingClosedUntil();

  return (
    <main>
      <header className="mb-6">
        <p className="label">Week of {formatWeekStart(board.weekStart)}</p>
        <h1 className="text-metric mt-2 truncate tracking-normal">
          {venue.name && venue.name !== venue.code ? venue.name : venue.code}
        </h1>
        {/* Say it, rather than let a board that read 10/10 last night read 0/10
            this morning with no explanation. The roll happens at the deadline
            and not at midnight on Sunday, which is the part nobody would guess.
            Only shown in the days between the two, when it is true. */}
        {reopens ? (
          <p className="note bg-warn text-on-warn mt-3 max-w-prose rounded-[8px] px-3 py-2 leading-relaxed">
            This week closed {formatDeadline(closedWeek)} and is with the
            graders. Filing opens again {formatReopen(reopens)}. Anything not
            graded needs new photos next week, all of it.
          </p>
        ) : rolled ? (
          <p className="note text-muted mt-3 max-w-prose leading-relaxed">
            The week of {formatWeekStart(closedWeek)} closed{" "}
            {formatDeadline(closedWeek)} and is with the graders. This board is
            next week&apos;s now, so anything you file counts toward{" "}
            {formatDeadline(board.weekStart)}.
          </p>
        ) : null}
      </header>

      {/* No countdown while filing is closed. The strip above has just
          said the week is over, and "0h left · due Thursday" under it was
          the page arguing with itself. */}
      {reopens ? null : (
        <VenueHero
          missed={board.houses.some(
            (house) => house.scored && house.status === "FAIL",
          )}
          deadlineMs={deadlineFor(board.weekStart).getTime()}
          deadlineLabel={formatDeadline(board.weekStart)}
        />
      )}

      {/* One section per house, front of house first.
      
          Two walks, two people, two scores — and one page, because it is one
          building and one deadline. Run together as a single grid of twenty
          they would have been one job nobody owned; separated, each list is
          the length it has always been and each has its own bar above it. */}
      {board.houses.map((house) => (
        <section key={house.house} className="mb-10">
          <HouseHeading progress={progress.get(house.house)!} />

          {/* Always ten tiles. A house with four items set up should read as
              six slots missing, not as a short but complete-looking board.

              One tile per row on a phone. Two columns left each card about
              140px of usable width, which is narrower than the task name it
              has to hold — names wrapped to a stack of fragments and the
              naming field ran out of room mid-placeholder. */}
          <ul className="stagger grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {house.items.map((item) => {
              const latest = board.latest.get(item.id);
              const docThumb =
                latest && latest.doc_url
                  ? thumbs.get(latest.doc_url)
                  : undefined;
              const thumb =
                latest && latest.photo_url
                  ? thumbs.get(latest.photo_url)
                  : undefined;
              const beforeThumb = latest?.before_photo_url
                ? thumbs.get(latest.before_photo_url)
                : undefined;
              const done = house.doneItemIds.has(item.id);
              const stale = board.staleWeeks.get(item.id) ?? 0;
              const rolling = board.rollingWeeks.get(item.id) ?? 0;

              return (
                <li key={item.id}>
                  <Link
                    href={`/venue/item/${item.id}`}
                    className="panel panel-link flex h-full flex-col p-3"
                  >
                    {latest?.doc_url ? (
                      <div className="relative aspect-square overflow-hidden rounded-xl bg-panel">
                        <DocThumb href={docThumb ?? null} />
                      </div>
                    ) : thumb ? (
                      <div className="relative aspect-square overflow-hidden rounded-xl bg-panel">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumb}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                        {/* The pair, inset. Small on purpose — the current
                            state is still the headline; this only says a
                            before exists and is one tap away. */}
                        {beforeThumb ? (
                          <span className="border-paper/80 absolute bottom-2 left-2 block size-12 overflow-hidden rounded-lg border-2 shadow-sm">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={beforeThumb}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <PhotoPlaceholder />
                    )}
                    <p className="caps mt-3 text-body leading-snug font-medium break-words">
                      {item.title}
                    </p>
                    {/* When it was submitted, and whether that is a problem.
                        "Jul 14 · 19d" makes you do the arithmetic; the second
                        line is the answer the arithmetic was for. Two weeks is
                        the threshold because one week behind is simply this
                        week not being done yet, which the pill below already
                        says. */}
                    <p className="label mt-1">
                      {latest
                        ? `Last photo · ${formatLastUpload(latest.created_at)}`
                        : "No photo yet"}
                    </p>
                    {latest && stale >= 2 ? (
                      <p className="label text-warn mt-1">
                        No new photo in {stale} weeks
                      </p>
                    ) : rolling >= 3 ? (
                      <p className="label text-warn mt-1">
                        Rolling {rolling} weeks
                      </p>
                    ) : null}
                    {/* The task as it stands, not what happened this week.
                        Every one of these is a different job in a different
                        part of the building, so a task signed off on Friday
                        asking for another photograph on Monday is asking for
                        waste. */}
                    <div className="mt-2">
                      {house.sentBackItemIds.has(item.id) ? (
                        <span className="pill pill-warn">Redo</span>
                      ) : house.approvedItemIds.has(item.id) ? (
                        <span className="pill pill-done">Approved</span>
                      ) : house.rollingItemIds.has(item.id) ? (
                        <span className="pill pill-rolling">Rolling</span>
                      ) : (
                        <DonePill done={done} />
                      )}
                    </div>
                    {/* The reason, on the tile, so it is visible while
                        deciding what to walk to rather than one tap further
                        in. Clamped: the full note is on the item screen. */}
                    {house.sentBackItemIds.has(item.id) &&
                    latest?.review_note ? (
                      <p className="note text-warn mt-2 line-clamp-2 leading-snug">
                        {latest.review_note}
                      </p>
                    ) : null}
                  </Link>
                </li>
              );
            })}

            {emptySlots(house.items.length, WEEKLY_ITEM_TARGET).map((slot) => (
              <AddItemSlot
                key={`slot-${house.house}-${slot}`}
                venueId={venue.id}
                house={house.house}
                index={slot}
              />
            ))}
          </ul>
        </section>
      ))}

      {/* Under both boards, not over them.
      
          Resetting used to lead the page, on the reasoning that it is the
          first thing to do in a week. With two lists above it that reasoning
          stopped holding: a control that changes the shape of both boards sat
          above either of them, so the first thing on the screen was a button
          about the boards rather than the boards. Whoever is resetting will
          scroll; whoever is walking the building should not have to. */}
      {/* One reset per house, each held by its own grade. A dining room graded
          this week clears itself without waiting on a kitchen grade that has
          not landed. */}
      {board.houses.map((house) => (
        <ClearFinished
          key={house.house}
          venueId={venue.id}
          house={house.house}
          finished={house.approvedItemIds.size}
          graded={grades.has(house.house)}
          gradedBy={grades.get(house.house)?.gradedBy ?? null}
          weekLabel={formatWeekStart(
            grades.get(house.house)?.weekStart ?? gradedWeek,
          )}
        />
      ))}

      <StartOver venueId={venue.id} pending={unapproved} />

      <p className="mt-8">
        <Link href="/board" className="label hover:text-ink">
          See how every venue is doing
        </Link>
      </p>
    </main>
  );
}
