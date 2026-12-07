import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";

import { ListBar, NightNav } from "@/components/checklists/Compliance";
import { Card } from "@/components/Card";
import { ReportCopy } from "@/components/ReportCopy";
import { BackLink } from "@/components/ui";
import { nightCompliance, type ListGroup } from "@/lib/compliance";
import { closeVenueId, venueNameOf } from "@/lib/close-venue";
import { currentNight, formatNightSpan, isNightOver } from "@/lib/night";
import { nightRecap } from "@/lib/night-recap";
import { getSession } from "@/lib/session";
import { db } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const NIGHT = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One venue's night, list by list, in plain words.
 *
 * It had a score bar, a panel explaining what pace means, a table of failures
 * by position, and a card per list stamped PASS or FAIL — four ways of saying
 * the same night, and a manager reading it at ten in the morning still had to
 * text to ask which two lists were missed. Now it is four piles in the order a
 * person asks about them: what nobody signed, what was signed with things
 * left, what is still going, what is done. Each row is a sentence with names
 * and times in it. No verdicts; verdicts are a thing the app decided, and the
 * report is for what happened.
 */
export default async function VenueCompliancePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ night?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/");

  const code = (await params).code.toUpperCase();
  const asked = (await searchParams).night;
  const night = asked && NIGHT.test(asked) ? asked : currentNight();

  // Anybody but an admin reads their own venue and no other, whatever they
  // type in the address bar. The group screen filters its list; this one has
  // to enforce it, because a URL is not a permission.
  if (session.role !== "admin") {
    const mine = await closeVenueId(session);
    const { data } = mine
      ? await db().from("venues").select("code").eq("id", mine).maybeSingle()
      : { data: null };
    if ((data as { code: string } | null)?.code !== code) notFound();
  }

  const venue = (await nightCompliance(night)).find((v) => v.code === code);
  if (!venue) notFound();

  const name = await venueNameOf(code);

  // Nothing recorded. Not fifteen fails: a night the venue was dark, or a
  // night before it had the app, and the page says which it is not
  // guessing at.
  if (!venue.ran) {
    return (
      <main className="close-flow mx-auto max-w-[960px] pb-4">
        <BackLink
          href={
            session.role === "admin"
              ? `/checklists/locations?night=${night}`
              : "/checklists"
          }
        >
          {session.role === "admin" ? "All locations" : "Checklists"}
        </BackLink>
        <header className="mt-4 mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <p className="label">
              {formatNightSpan(night)}
              {name === code ? "" : ` · ${code}`}
            </p>
            <h1 className="text-metric mt-2 leading-tight font-medium break-words">
              {name}
            </h1>
          </div>
          <NightNav night={night} base={`/checklists/compliance/${code}`} />
        </header>
        <Card title="Lists" hint="nothing recorded">
          <p className="note text-muted leading-relaxed">
            Nobody checked anything off or signed anything on this night. It
            does not count as a night the venue ran, so it is not scored.
          </p>
        </Card>
      </main>
    );
  }
  const pile = (group: ListGroup) =>
    venue.lists.filter((list) => list.group === group);
  const going = pile("going").filter((list) => !list.row.untouched);
  const notStarted = pile("going").filter((list) => list.row.untouched);
  // Not signed off first, then signed with something left: the worse fail
  // on top.
  const fails = venue.lists.filter((list) => list.state === "fail");

  // The morning email, already written. Admins only, and only once the night
  // has a verdict: it is the office that sends it, and a recap of a night
  // still being worked would name items somebody is about to check off.
  const recap =
    session.role === "admin" && isNightOver(night)
      ? nightRecap(
          night,
          venue.lists.map((list) => ({
            name: list.name,
            group: list.group,
            untouched: list.row.untouched,
            ticked: list.row.ticked,
            owed: list.row.items_on_list,
            checkedBy: list.row.checked_by,
            signedBy: list.row.certified_by,
            openTitles: list.row.open_titles,
            openReason: list.row.open_reason,
            closedAlone: list.row.closed_alone,
          })),
        )
      : null;

  return (
    <main className="close-flow mx-auto max-w-[960px] pb-4">
      <BackLink
        href={
          session.role === "admin"
            ? `/checklists/locations?night=${night}`
            : "/checklists"
        }
      >
        {session.role === "admin" ? "All locations" : "Checklists"}
      </BackLink>

      {/* The night, the venue, the score, and the way to the nights either
          side, all in the header. */}
      <header className="mt-4 mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <p className="label">
            {formatNightSpan(night)}
            {name === code ? "" : ` · ${code}`}
          </p>
          <h1 className="text-metric mt-2 leading-tight font-medium break-words">
            {name}
          </h1>
          {/* Yellow the moment anything is short, so the line reads as a
              verdict before the bars do. The counts that make the score
              sit beside it. */}
          <p
            className={`note mt-3 ${
              venue.notSigned + venue.notDone > 0 ? "text-warn" : "text-muted"
            }`}
          >
            <span className="text-title tabular-nums">
              {venue.done}/{venue.total}
            </span>
            {" lists checked off and signed off · "}
            {venue.notDone + venue.notSigned > 0
              ? `${venue.notDone + venue.notSigned} ${
                  venue.notDone + venue.notSigned === 1 ? "fail" : "fails"
                }`
              : "no fails"}
          </p>
        </div>
        <NightNav night={night} base={`/checklists/compliance/${code}`} />
      </header>

      {/* Straight to the night's photographs, all of them, each under its
          task. The one thing a manager asks for that used to mean opening
          every list in turn. */}
      <p className="mb-5">
        <Link
          href={`/checklists/compliance/${code}/photos?night=${night}`}
          className="btn btn-sm inline-flex items-center gap-2"
        >
          See all photos from this night
          <span aria-hidden>→</span>
        </Link>
      </p>

      {/* The same night as text, with every missed item named, for the
          email. Folded away: most visits are to read the page, not send it. */}
      {recap ? (
        <details className="group mb-5">
          <summary className="ring-card-border text-ink inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded px-4 text-label tracking-[0.08em] ring-1">
            <span>Email recap</span>
            <span
              className="text-muted transition-transform group-open:rotate-90"
              aria-hidden
            >
              ▸
            </span>
          </summary>
          <div className="mt-3">
            <ReportCopy
              text={recap}
              button="Copy the recap"
              hint="Paste into the venue's LAST NIGHTS CHECKLISTS email."
              tall={false}
            />
          </div>
        </details>
      ) : null}

      {/* One panel, every list a bar, fails first. The same bars the weekly
          board uses: name in the row, the verdict at the right, the facts in
          small type under. It was two solid yellow cards with a paragraph
          per list and a page of dead space under them. */}
      <Card
        title="Lists"
        hint={[
          fails.length > 0
            ? `${fails.length} ${fails.length === 1 ? "fail" : "fails"}`
            : "no fails",
          ...(going.length > 0 ? [`${going.length} in progress`] : []),
          ...(notStarted.length > 0
            ? [`${notStarted.length} not started`]
            : []),
          ...(pile("done").length > 0
            ? [`${pile("done").length} checked off and signed off`]
            : []),
        ].join(" · ")}
      >
        {fails.length > 0 ? (
          <>
            <ul className="space-y-3">
              {fails.map((list) => (
                <ListBar
                  key={list.row.checklist_id}
                  list={list}
                  code={code}
                  night={night}
                  full
                />
              ))}
            </ul>
          </>
        ) : null}

        {going.length > 0 ? (
          <>
            <p className="label mt-5">In progress · {going.length}</p>
            <ul className="mt-2 space-y-3">
              {going.map((list) => (
                <ListBar
                  key={list.row.checklist_id}
                  list={list}
                  code={code}
                  night={night}
                />
              ))}
            </ul>
          </>
        ) : null}

        {/* Untouched is not in progress. Thirteen lists reading "in
            progress" at half past five, every one of them "not started"
            underneath, was the page contradicting itself. */}
        {notStarted.length > 0 ? (
          <>
            <p className="label mt-5">Not started · {notStarted.length}</p>
            <ul className="mt-2 space-y-3">
              {notStarted.map((list) => (
                <ListBar
                  key={list.row.checklist_id}
                  list={list}
                  code={code}
                  night={night}
                />
              ))}
            </ul>
          </>
        ) : null}

        {pile("done").length > 0 ? (
          <details className="group mt-5">
            <summary className="ring-card-border text-ink inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded px-4 text-label tracking-[0.08em] ring-1">
              <span>Checked off and signed off · {pile("done").length}</span>
              <span
                className="text-muted transition-transform group-open:rotate-90"
                aria-hidden
              >
                ▸
              </span>
            </summary>
            <ul className="mt-2 space-y-3">
              {pile("done").map((list) => (
                <ListBar
                  key={list.row.checklist_id}
                  list={list}
                  code={code}
                  night={night}
                />
              ))}
            </ul>
          </details>
        ) : null}

        {pile("empty").length > 0 ? (
          <>
            <p className="label mt-5">
              Not owed tonight · {pile("empty").length}
            </p>
            <ul className="mt-2 space-y-3">
              {pile("empty").map((list) => (
                <ListBar
                  key={list.row.checklist_id}
                  list={list}
                  code={code}
                  night={night}
                />
              ))}
            </ul>
          </>
        ) : null}

        {/* The thirty-night view is the dash this came from. */}
        <p className="border-divider mt-4 border-t pt-4">
          <Link
            href={
              session.role === "admin"
                ? `/checklists/rollup?code=${code}`
                : "/checklists"
            }
            className="label hover:text-ink inline-flex min-h-11 items-center gap-2"
          >
            What keeps getting missed · last 30 nights
            <span aria-hidden>→</span>
          </Link>
        </p>
      </Card>
    </main>
  );
}
