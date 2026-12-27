import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";

import { DocLink, DocThumb } from "@/components/DocProof";
import { PhotoView } from "@/components/PhotoView";

import {
  approveAllForVenue,
  moveItem,
  reviewSubmission,
  setItemActive,
} from "@/app/admin/actions";
import { AddItemForm } from "@/components/admin/AddItemForm";
import { ChangeVerdict } from "@/components/admin/ChangeVerdict";
import { SendBack } from "@/components/admin/SendBack";
import { GradeWeek } from "@/components/admin/GradeWeek";
import { CarryWeek } from "@/components/admin/CarryWeek";
import { AddItemSlot } from "@/components/admin/AddItemSlot";
import { RenameItemForm } from "@/components/admin/RenameItemForm";
import { SubmitButton } from "@/components/admin/SubmitButton";
import { VenuePinForm } from "@/components/admin/VenuePinForm";
import { WipeVenue } from "@/components/admin/WipeVenue";
import {
  Attribution,
  BackLink,
  DonePill,
  PhotoPlaceholder,
  ReviewPill,
  StatusPill,
  emptySlots,
} from "@/components/ui";
import { livePhotoPaths, signedUrls } from "@/lib/photos";
import { notAdminGoesTo } from "@/lib/app";
import { getSession } from "@/lib/session";
import {
  WEEKLY_ITEM_TARGET,
  boardAutoFailed,
  doneItemIdsFrom,
  getItems,
  getSubmissionsForItems,
  getVenue,
  gradesFor,
  carriedByHouse,
  houseScored,
  latestByItem,
  statusFor,
} from "@/lib/status";
import { HOUSES, houseName, type House } from "@/lib/types";
import {
  currentWeekStart,
  filingWeekStart,
  formatLastUpload,
  formatTimestamp,
  formatWeekStart,
  mostRecentCompletedWeek,
} from "@/lib/week";

export const dynamic = "force-dynamic";

export default async function AdminVenuePage({
  params,
}: {
  params: Promise<{ venueId: string }>;
}) {
  const { venueId } = await params;
  const session = await getSession();
  if (session?.role !== "admin") redirect(notAdminGoesTo(Boolean(session)));

  const venue = await getVenue(venueId);
  if (!venue) notFound();

  const items = await getItems(venue.id, { includeInactive: true });
  const activeItems = items.filter((item) => item.active);
  const submissions = await getSubmissionsForItems(
    items.map((item) => item.id),
  );
  const photos = await signedUrls(livePhotoPaths(submissions));

  /**
   * The week venues are filing into right now, the same week their own board
   * shows. From Thursday's deadline until Monday that is next week, not the
   * calendar one: reading the calendar week here put a photo filed on Saturday
   * under "carried from" a week that had not started, and counted the closed
   * week's auto-fail as "0 awaiting review" over a card that said Needs review.
   * The closed week is graded in its own section below.
   */
  const weekStart = filingWeekStart();
  const calendarWeek = currentWeekStart();
  const thisWeek = submissions.filter((s) => s.week_start === weekStart);
  const doneThisWeek = doneItemIdsFrom(thisWeek);

  // Newest surviving submission per item — the one under review.
  const latestThisWeek = latestByItem(thisWeek);
  /**
   * And the newest of any week, for tasks that carried over.
   *
   * A task that was not finished stays on the board into the new week, so the
   * work under review is not always this week's. Reading only the current week
   * meant that at midnight on Monday this screen went blind: no photograph, no
   * review pill, no approve or send-back, and a card that said "last photo Aug
   * 4" directly above "nothing submitted yet".
   */
  const latestEver = latestByItem(submissions);
  // Only work the leader has called done is actually reviewable — and a
  // carried-over task is every bit as reviewable as one filed this morning.
  const reviewable = (item: { id: string }) => {
    const s = latestThisWeek.get(item.id) ?? latestEver.get(item.id);
    return s?.review === "pending" && s.progress === "done";
  };

  /**
   * The screen, house by house.
   *
   * Two people review, one per half, so every count on this page is one half's
   * count. A venue-wide "4 awaiting review" told neither of them how much of
   * it was theirs.
   */
  const houses = HOUSES.filter((house) => venue.houses.includes(house)).map(
    (house) => {
      const all = items.filter((item) => item.house === house);
      const active = all.filter((item) => item.active);
      const done = active.filter((item) => doneThisWeek.has(item.id)).length;
      // Short of the ten when the deadline went is a locked fail that refiles
      // next week, so there is nothing on it for the owner to rule on — its
      // filed cards leave the review queue the way a board that filed nothing
      // never had any. Before the deadline this is always false, so the grid
      // behaves exactly as it did while filing is still open.
      const autoFailed = boardAutoFailed(done, weekStart, new Date());
      return {
        house,
        all,
        active,
        done,
        autoFailed,
        awaitingReview: autoFailed ? 0 : active.filter(reviewable).length,
        status: statusFor(done, active.length, weekStart, new Date()),
        scored: houseScored(house, weekStart),
      };
    },
  );

  // The week the venue is waiting on a grade for.
  const gradedWeek = mostRecentCompletedWeek();
  const grades = await gradesFor(venue.id, gradedWeek);
  const carried = await carriedByHouse(gradedWeek);

  /**
   * How much of the week being graded still has no verdict.
   *
   * The grade stamp and the reviewing are two separate buttons and nothing
   * connected them: twenty-one boards were stamped closed on Thursday evening
   * and only thirteen had been ruled on, so eight venues carry a grade with
   * every one of their ten still pending. Scored off approvals they read as
   * nought, and last week the same eight read tens and nines.
   *
   * Counted against the graded week rather than the current one, because that
   * is the week the button below closes.
   */
  const gradedWeekSubs = latestByItem(
    submissions.filter((s) => s.week_start === gradedWeek),
  );
  const pendingFor = (house: House) => {
    // A board that auto-failed the graded week — short of its ten when the
    // deadline went — has nothing to grade: the owner closes it out as the
    // fail it already is without ruling on cards that cannot change the
    // verdict, so it does not hold the grade shut. Keyed off the filed count
    // (items with a surviving submission that week), the same as the queue and
    // the venue board.
    const filed = activeItems.filter(
      (item) => item.house === house && gradedWeekSubs.has(item.id),
    ).length;
    if (boardAutoFailed(filed, gradedWeek, new Date())) return 0;
    return activeItems.filter((item) => {
      if (item.house !== house) return false;
      const s = gradedWeekSubs.get(item.id);
      return s?.review === "pending" && s.progress === "done";
    }).length;
  };

  const byItem = new Map<string, typeof submissions>();
  for (const submission of submissions) {
    const list = byItem.get(submission.item_id) ?? [];
    list.push(submission);
    byItem.set(submission.item_id, list);
  }

  return (
    <main>
      <BackLink href="/admin">All venues</BackLink>

      <header className="mt-4 mb-6">
        <p className="label">Venue</p>
        <h1 className="mt-2 font-mono text-metric font-medium">{venue.code}</h1>
        <p className="label mt-3">Week of {formatWeekStart(weekStart)}</p>
        {weekStart !== calendarWeek ? (
          <p className="note text-muted mt-1 max-w-prose leading-relaxed">
            The week of {formatWeekStart(calendarWeek)} has closed and is graded
            below. The cards show what venues are filing for next week.
          </p>
        ) : null}
        <div className="mt-2 space-y-1.5">
          {houses.map((house) => (
            <div key={house.house} className="flex items-center gap-2">
              <StatusPill status={house.status} />
              <span className="label">
                {houseName(house.house)} · {house.done}/{WEEKLY_ITEM_TARGET}
                {house.scored ? "" : " · practice"}
              </span>
            </div>
          ))}
        </div>
      </header>

      {/* The grade gates their reset, so it leads — it is the thing a venue is
          waiting on, not a footnote under the review grid. */}
      <GradeWeek
        venueId={venue.id}
        weekStart={gradedWeek}
        weekLabel={formatWeekStart(gradedWeek)}
        mine={session.house ?? null}
        houses={HOUSES.filter((house) => venue.houses.includes(house)).map(
          (house) => ({
            house,
            gradedBy: grades.get(house)?.gradedBy ?? null,
            pending: pendingFor(house),
            // Practice halves are still gradeable, just not binding.
            scored: houseScored(house, gradedWeek),
          }),
        )}
      />

      {/* For the week a grader was out: hold the board instead of failing it. */}
      <CarryWeek
        venueId={venue.id}
        weekStart={gradedWeek}
        weekLabel={formatWeekStart(gradedWeek)}
        mine={session.house ?? null}
        houses={HOUSES.filter((house) => venue.houses.includes(house)).map(
          (house) => ({
            house,
            carriedBy: carried.get(house)?.get(venue.id) ?? null,
            graded: Boolean(grades.get(house)?.gradedBy),
            scored: houseScored(house, gradedWeek),
          }),
        )}
      />

      {/* This week at a glance: see it, approve it, or send it back.

          One grid per house, front of house first. Approve-all is per house
          for the same reason the grade is: one person walked the dining room
          and another the kitchen, and a single button would have signed off
          work in the name of somebody who never saw it. */}
      {houses.map((group) => (
        <section key={group.house} className="mb-8">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="label">
              {houseName(group.house)} · {group.awaitingReview} awaiting review
              {group.scored ? "" : " · practice"}
            </h2>
            {group.awaitingReview > 0 ? (
              <form action={approveAllForVenue}>
                <input type="hidden" name="venueId" value={venue.id} />
                <input type="hidden" name="weekStart" value={weekStart} />
                <input type="hidden" name="house" value={group.house} />
                <SubmitButton className="btn btn-sm" pendingLabel="Approving…">
                  Approve all
                </SubmitButton>
              </form>
            ) : null}
          </div>

          {/* One tile per row on a phone — see /venue for why two columns are too
            narrow for a task name. */}
          <ul className="stagger grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {group.active.map((item) => {
              // This week's if there is one, otherwise the task as it stands —
              // an unfinished task carries into the new week and is still the
              // thing being judged.
              const submission =
                latestThisWeek.get(item.id) ?? latestEver.get(item.id);
              // Only an older week's work carries. One filed for this week or
              // ahead of it is not carried from anywhere.
              const carried = submission
                ? submission.week_start < weekStart
                : false;
              // The pill says Needs review only where this screen can rule on
              // it, the same test as the heading's count: pending, called done
              // by the leader, on a board that has not auto-failed. A card still
              // rolling, or on a locked fail, gets no review pill.
              const showReview =
                submission &&
                (submission.review !== "pending" ||
                  (submission.progress === "done" && !group.autoFailed));
              const url =
                submission && submission.photo_url
                  ? photos.get(submission.photo_url)
                  : undefined;
              const docUrl =
                submission && submission.doc_url
                  ? photos.get(submission.doc_url)
                  : undefined;
              // Falls back to the last-ever upload, so a stale item still says
              // how long it has been neglected rather than just "nothing yet".
              const lastEver = byItem.get(item.id)?.[0];

              return (
                <li key={item.id} className="panel flex flex-col p-3">
                  <Link
                    href={`/venue/item/${item.id}`}
                    className="flex flex-1 flex-col"
                  >
                    <div className="relative">
                      {submission?.doc_url ? (
                        <div className="bg-inset aspect-square overflow-hidden rounded-[8px]">
                          <DocThumb href={docUrl ?? null} />
                        </div>
                      ) : url ? (
                        <div className="bg-inset aspect-square overflow-hidden rounded-[8px]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={url}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <PhotoPlaceholder />
                      )}
                      {submission && showReview ? (
                        <span className="absolute top-2 right-2">
                          <ReviewPill review={submission.review} />
                        </span>
                      ) : null}
                      {/* The leader's answer, on the photograph.
                        Said as a line of its own — "Leader says: this is
                        done" — it was a sixth stacked row of uppercase under
                        the picture, and in a five-column board it wrapped to
                        two. The card stopped being readable at a glance,
                        which is the only thing a card is for. In the corner it
                        costs no row at all and answers the question from
                        across the grid. Backed, because the rolling pill is an
                        outline and an outline on a photograph is nothing. */}
                      {submission ? (
                        <span className="bg-panel absolute bottom-2 left-2 rounded-[4px]">
                          <span
                            className={
                              submission.progress === "another_cycle"
                                ? "pill pill-rolling"
                                : "pill pill-done"
                            }
                          >
                            {submission.progress === "another_cycle"
                              ? "One more cycle"
                              : "This is done"}
                          </span>
                        </span>
                      ) : null}
                    </div>

                    <p className="caps mt-3 text-body leading-snug font-medium break-words">
                      {item.title}
                    </p>
                    {/* Just the date. "Last photo · " is four words of chrome
                      in front of three of content, and in a narrow column it
                      pushed a one-line fact onto two. Under a photograph, a
                      date is the photograph's date. */}
                    <p className="label mt-1">
                      {lastEver
                        ? formatLastUpload(lastEver.created_at)
                        : "No photo yet"}
                    </p>
                    {carried ? (
                      <p className="label text-warn mt-1">
                        Carried from {formatWeekStart(submission!.week_start)}
                      </p>
                    ) : null}
                  </Link>

                  {submission ? (
                    <>
                      <p className="text-muted mt-1.5 line-clamp-3 text-body leading-relaxed">
                        {submission.comment}
                      </p>
                      <Attribution
                        author={submission.author}
                        assistedBy={submission.assisted_by}
                      />

                      {/* Stacked and bottom-aligned: at five columns a tile is
                          too narrow for two pills side by side, and pushing them
                          down keeps every card's actions on the same line. */}
                      {/* A decision already made is not a decision to make.
                        Every card carried a review button regardless of state,
                        so a screen reading "0 awaiting review" still offered
                        ten of them — and Approve on a rejected task would have
                        signed off work that was never redone.

                        Buttons appear on work that is genuinely undecided,
                        whichever week it came from — a task filed last week and
                        never reviewed still needs a verdict. A verdict already
                        given is reopened by a new photograph, not by a button
                        that quietly overwrites it. */}
                      <div className="mt-auto flex flex-col gap-2 pt-3">
                        {submission.review !== "pending" ? (
                          <ChangeVerdict
                            submissionId={submission.id}
                            venueId={venue.id}
                            review={submission.review}
                          />
                        ) : null}

                        {/* Can't approve work the leader hasn't called done —
                            and nothing at all on a board that auto-failed the
                            count, because its week is a locked fail with
                            nothing left to rule on. Its heading already reads
                            "0 awaiting review", so an Approve or Send back
                            button here would contradict it. */}
                        {!group.autoFailed &&
                        submission.review === "pending" &&
                        submission.progress === "done" ? (
                          <form action={reviewSubmission}>
                            <input
                              type="hidden"
                              name="submissionId"
                              value={submission.id}
                            />
                            <input
                              type="hidden"
                              name="venueId"
                              value={venue.id}
                            />
                            <input
                              type="hidden"
                              name="review"
                              value="approved"
                            />
                            <SubmitButton pendingLabel="Approving…">
                              Approve
                            </SubmitButton>
                          </form>
                        ) : null}

                        {!group.autoFailed &&
                        submission.review === "pending" ? (
                          <SendBack
                            submissionId={submission.id}
                            venueId={venue.id}
                          />
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <p className="label mt-2">Never submitted</p>
                  )}
                </li>
              );
            })}

            {/* Fillable in place — the board is where you can see what's
                missing, so it's where it should be added. */}
            {emptySlots(group.active.length, WEEKLY_ITEM_TARGET).map((slot) => (
              <AddItemSlot
                key={`slot-${group.house}-${slot}`}
                venueId={venue.id}
                house={group.house}
                index={slot}
              />
            ))}
          </ul>
        </section>
      ))}

      {/* Setup, not weekly work — tucked away so the review grid leads. */}
      <details className="mt-8">
        <summary className="label cursor-pointer select-none">
          Manage venue · items, order, PIN
        </summary>

        <div className="mt-4">
          <AddItemForm venueId={venue.id} />
        </div>

        <section className="mt-8">
          <h2 className="label mb-3">Items</h2>

          {items.length === 0 ? (
            <p className="text-body text-muted">
              No items yet. Add the first above.
            </p>
          ) : (
            houses.map((group) => (
              <div key={group.house} className="mb-6">
                <h3 className="label mb-2">{houseName(group.house)}</h3>
                {/* Numbered within its own house, because the positions are.
                Numbered across the venue the kitchen would have run 11 to 20
                and the up arrow at the top of it would have looked broken —
                it moves within the house, and there is nothing above. */}
                <ul className="space-y-3">
                  {group.all.map((item, index) => {
                    const history = byItem.get(item.id) ?? [];
                    return (
                      <li
                        key={item.id}
                        className={`panel ${item.active ? "" : "opacity-60"}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="label w-5 shrink-0">
                            {index + 1}
                          </span>
                          <RenameItemForm
                            itemId={item.id}
                            venueId={venue.id}
                            title={item.title}
                          />
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {item.active ? (
                            <DonePill done={doneThisWeek.has(item.id)} />
                          ) : (
                            <span className="pill pill-pending">Inactive</span>
                          )}

                          <form action={moveItem}>
                            <input
                              type="hidden"
                              name="itemId"
                              value={item.id}
                            />
                            <input
                              type="hidden"
                              name="venueId"
                              value={venue.id}
                            />
                            <input type="hidden" name="direction" value="up" />
                            <button
                              type="submit"
                              className="btn-ghost"
                              disabled={index === 0}
                              aria-label="Move up"
                            >
                              ↑
                            </button>
                          </form>

                          <form action={moveItem}>
                            <input
                              type="hidden"
                              name="itemId"
                              value={item.id}
                            />
                            <input
                              type="hidden"
                              name="venueId"
                              value={venue.id}
                            />
                            <input
                              type="hidden"
                              name="direction"
                              value="down"
                            />
                            <button
                              type="submit"
                              className="btn-ghost"
                              disabled={index === group.all.length - 1}
                              aria-label="Move down"
                            >
                              ↓
                            </button>
                          </form>

                          <form action={setItemActive}>
                            <input
                              type="hidden"
                              name="itemId"
                              value={item.id}
                            />
                            <input
                              type="hidden"
                              name="venueId"
                              value={venue.id}
                            />
                            <input
                              type="hidden"
                              name="active"
                              value={item.active ? "false" : "true"}
                            />
                            <button type="submit" className="btn-ghost">
                              {item.active ? "Deactivate" : "Reactivate"}
                            </button>
                          </form>
                        </div>

                        <details className="mt-3">
                          <summary className="label cursor-pointer select-none">
                            History · {history.length}
                          </summary>

                          {history.length === 0 ? (
                            <p className="mt-3 text-body text-muted">
                              Nothing submitted yet.
                            </p>
                          ) : (
                            <ul className="mt-3 space-y-3">
                              {history.map((submission) => {
                                const url = submission.photo_url
                                  ? photos.get(submission.photo_url)
                                  : undefined;
                                const docUrl = submission.doc_url
                                  ? (photos.get(submission.doc_url) ?? null)
                                  : undefined;
                                return (
                                  <li
                                    key={submission.id}
                                    className="panel-quiet"
                                  >
                                    <div className="flex items-baseline justify-between gap-3">
                                      <p className="label">
                                        Week of{" "}
                                        {formatWeekStart(submission.week_start)}
                                      </p>
                                      <p className="label">
                                        {formatTimestamp(submission.created_at)}
                                      </p>
                                    </div>
                                    {submission.doc_url ? (
                                      <div className="mt-3">
                                        <DocLink href={docUrl ?? null} />
                                      </div>
                                    ) : url ? (
                                      <PhotoView
                                        src={url}
                                        className="mt-3 aspect-[4/3] rounded-[8px]"
                                      />
                                    ) : null}
                                    <p className="mt-3 text-body leading-relaxed whitespace-pre-wrap">
                                      {submission.comment}
                                    </p>
                                    <Attribution
                                      author={submission.author}
                                      assistedBy={submission.assisted_by}
                                    />
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </details>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </section>

        {/* Last, and masked: the least-used control shouldn't sit in the most
            prominent spot, and a PIN on screen is a PIN over a shoulder. The
            form carries its own label, so no heading here. */}
        <section className="mt-8">
          <VenuePinForm venueId={venue.id} pin={venue.pin} />
        </section>

        {/* Last thing on the page, behind the disclosure. The warning states
            itself now, so it no longer needs a one-word heading to carry the
            weight. */}
        <section className="mt-10">
          <WipeVenue
            venueId={venue.id}
            venueCode={venue.code}
            itemCount={activeItems.length}
            photoCount={submissions.filter((s) => !s.photo_purged_at).length}
          />
        </section>
      </details>
    </main>
  );
}
