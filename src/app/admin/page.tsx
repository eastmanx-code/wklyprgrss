import Link from "@/components/Link";
import { redirect } from "next/navigation";

import { CompanyHero } from "@/components/CompanyHero";
import { NarrativeStrip } from "@/components/NarrativeStrip";
import { VenueRows } from "@/components/VenueRows";
import { CarryAll } from "@/components/admin/CarryAll";
import { openCountsByVenue } from "@/lib/ch-tasks";
import { notAdminGoesTo } from "@/lib/app";
import { getSession } from "@/lib/session";
import { carriedByHouse, getDashboard, gradersByHouse } from "@/lib/status";
import { HOUSES } from "@/lib/types";
import {
  deadlineFor,
  formatDeadline,
  formatWeekStart,
  isDeadlinePassed,
  mostRecentCompletedWeek,
} from "@/lib/week";

export const dynamic = "force-dynamic";

/**
 * The same week the board shows, with the same dashboard — the only thing
 * admin adds is where a venue row leads: the screen with approve and send-back
 * on it, rather than the read-only one.
 */
export default async function AdminDashboardPage() {
  const session = await getSession();
  if (session?.role !== "admin") redirect(notAdminGoesTo(Boolean(session)));

  const { weekStart, rows, byHouse } = await getDashboard();

  // Open CH Tasks across every venue, so a walk-around flag waiting on a MOD
  // rides at the very top of the dashboard instead of behind a tab.
  const chOpen = [...(await openCountsByVenue()).values()].reduce(
    (a, b) => a + b,
    0,
  );

  // The finished week, and whether it has been closed for everyone. Grading is
  // the thing every venue is waiting on before it can reset.
  const gradedWeek = mostRecentCompletedWeek();
  // The set, not just the total: the rows show the grade venue by venue, and
  // counting the live ones here keeps "N of 21" honest when a graded venue is
  // later stood down.
  const gradedIds = await gradersByHouse(gradedWeek);
  // Closed out means closed out in every house that counts. Counted off either
  // grade alone, "21 of 21" would have appeared with half the walks unread.
  // Before the due time the board reads as filing, not scoring.
  const deadlinePassed = isDeadlinePassed(weekStart);
  const deadlineLabel = formatDeadline(weekStart);

  // For the "grader out" case: how many of each house are already held, and how
  // many owe it, so one move can carry the rest.
  const carriedMap = await carriedByHouse(weekStart);
  const carryCounts = HOUSES.map((house) => ({
    house,
    total: rows.filter((r) => r.scored.some((h) => h.house === house)).length,
    carried: carriedMap.get(house)?.size ?? 0,
  }));
  const filed = byHouse.reduce((n, h) => n + h.itemsDone, 0);
  const signed = byHouse.reduce((n, h) => n + h.itemsApproved, 0);
  const target = byHouse.reduce((n, h) => n + h.itemsTarget, 0);

  return (
    <main>
      {chOpen > 0 ? (
        <Link
          href="/admin/tasks"
          className="bg-warn text-on-warn hover:bg-warn/90 mb-5 flex min-h-14 items-center justify-between gap-3 rounded-[6px] px-5 py-4 text-title tracking-[0.02em]"
        >
          <span>
            CH Tasks
            <span className="label ml-2 tabular-nums">{chOpen} open</span>
          </span>
          <span aria-hidden>→</span>
        </Link>
      ) : null}

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="label">
            Everyone&apos;s progress · week of {formatWeekStart(weekStart)}
          </p>
          <h1 className="text-metric mt-2 tracking-normal">
            {deadlinePassed
              ? `${signed} of ${target} signed off`
              : `${filed} of ${target} filed`}
          </h1>
        </div>
        {/* Wraps under the title on a narrow phone. Held on one line beside
            the heading these two buttons ran 27px past a 320px screen and put
            the whole page into a sideways scroll — for two links that are
            perfectly happy on their own row. */}
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/report" className="btn-ghost">
            Report
          </Link>
          <Link href="/admin/tasks" className="btn-ghost">
            CH Tasks
          </Link>
          <Link href="/admin/codes" className="btn-ghost">
            Codes
          </Link>
        </div>
      </header>

      <NarrativeStrip
        deadlineMs={deadlineFor(weekStart).getTime()}
        deadlineLabel={formatDeadline(weekStart)}
        byHouse={byHouse}
        activeVenues={rows.length}
      />

      <div className="grid grid-cols-12 gap-4">
        <CompanyHero
          byHouse={byHouse}
          deadlinePassed={deadlinePassed}
          deadlineLabel={deadlineLabel}
        />

        {deadlinePassed ? (
          <CarryAll
            weekStart={weekStart}
            weekLabel={formatWeekStart(weekStart)}
            houses={carryCounts}
          />
        ) : null}

        <VenueRows
          rows={rows}
          hrefPrefix="/admin/venue/"
          gradedByHouse={gradedIds}
          audience="admin"
          deadlinePassed={deadlinePassed}
          deadlineLabel={deadlineLabel}
        />
      </div>
    </main>
  );
}
