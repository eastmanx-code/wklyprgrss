import Link from "@/components/Link";

import { HandymanRow, TaskRow } from "./HandymanRow";
import { HandymanTop, type Filter, type Filters } from "./HandymanTop";
import type { HandymanItem, TaskItem, VenueOption, Viewer } from "./types";

export type { Filters };

/**
 * HANDYMAN, phone first. A compact top, then the list: BEAST PRIORITY and
 * urgent pinned, what got done today, CH Tasks for Ruben, then each location
 * A to Z under a sticky name. Below the list, for a CH leader, the jobs that
 * are not handyman work, and what got fixed lately.
 */
export function HandymanView({
  viewer,
  openCount,
  urgentCount,
  pinned,
  doneToday,
  tasks,
  groups,
  notHandyman,
  notHandymanUrgent,
  done,
  locationOptions,
  filterCounts,
  venues,
  filters,
  signOut,
  canBeast = false,
}: {
  viewer: Viewer;
  openCount: number;
  urgentCount: number;
  pinned: HandymanItem[];
  doneToday: HandymanItem[];
  tasks: TaskItem[];
  groups: { code: string; name: string | null; items: HandymanItem[] }[];
  notHandyman: HandymanItem[];
  notHandymanUrgent: number;
  done: HandymanItem[];
  locationOptions: { id: string; code: string; count: number }[];
  filterCounts: Record<Filter, number>;
  venues: VenueOption[];
  filters: Filters;
  signOut?: React.ReactNode;
  canBeast?: boolean;
}) {
  const shown =
    pinned.length +
    tasks.length +
    notHandyman.length +
    groups.reduce((n, g) => n + g.items.length, 0);
  const row = (item: HandymanItem) => (
    <HandymanRow
      key={item.id}
      item={item}
      viewer={viewer}
      venues={venues}
      canBeast={canBeast}
    />
  );

  return (
    <main className="hm mx-auto max-w-2xl">
      <HandymanTop
        viewer={viewer}
        openCount={openCount}
        urgentCount={urgentCount}
        venues={venues}
        locationOptions={locationOptions}
        filterCounts={filterCounts}
        filters={filters}
        signOut={signOut}
      />

      {notHandymanUrgent > 0 ? (
        <a
          href="#not-handyman"
          className="label text-warn mb-6 block hover:underline"
        >
          {notHandymanUrgent} urgent {notHandymanUrgent === 1 ? "job" : "jobs"}{" "}
          not handyman work · needs someone else ↓
        </a>
      ) : null}

      {pinned.length > 0 ? (
        <section className="panel ring-warn mb-6 px-4 py-1 ring-1">
          <h2 className="label text-warn pt-3">
            BEAST PRIORITY and urgent · {pinned.length}
          </h2>
          <ul>{pinned.map(row)}</ul>
        </section>
      ) : null}

      {doneToday.length > 0 ? (
        <details className="panel mb-6 px-4 py-1">
          <summary className="label hover:text-ink cursor-pointer py-3.5">
            Done today · {doneToday.length}
          </summary>
          <ul>
            {doneToday.map((item) => (
              <HandymanRow key={item.id} item={item} viewer={viewer} />
            ))}
          </ul>
        </details>
      ) : null}

      {tasks.length > 0 ? (
        <section className="panel mb-6 px-4 pt-0 pb-1">
          <h2 className="bg-surface sticky top-0 z-10 flex items-baseline justify-between gap-3 pt-4 pb-3 text-[22px] leading-tight font-bold text-ink">
            <span>CH Tasks for Ruben</span>
            <span className="label">{tasks.length}</span>
          </h2>
          <ul className="border-divider border-0 border-t">
            {tasks.map((t) => (
              <TaskRow key={t.id} task={t} viewer={viewer} canBeast={canBeast} />
            ))}
          </ul>
        </section>
      ) : null}

      {groups.map((g) => (
        <section key={g.code} className="panel mb-6 px-4 pt-0 pb-1">
          {/* Each venue in its own card. Its full name, big, sticks to the
              top while its jobs scroll under it. */}
          <h2 className="bg-surface sticky top-0 z-10 flex items-baseline justify-between gap-3 pt-4 pb-3 text-[22px] leading-tight font-bold text-ink">
            <span className="hm-caps min-w-0 truncate">
              {g.code}
              {g.name && g.name !== g.code ? (
                <span className="text-muted font-semibold"> · {g.name}</span>
              ) : null}
            </span>
            <span className="label shrink-0">{g.items.length}</span>
          </h2>
          <ul className="border-divider border-0 border-t">
            {g.items.map(row)}
          </ul>
        </section>
      ))}

      {shown === 0 ? (
        <p className="note text-muted my-6">
          {filters.v || filters.f ? (
            <>
              Nothing here.{" "}
              <Link href="/handyman" className="underline">
                Show everything
              </Link>
            </>
          ) : (
            "Nothing open. Tap + Add for anything that needs fixing."
          )}
        </p>
      ) : null}

      {notHandyman.length > 0 ? (
        <details
          id="not-handyman"
          className="panel mb-6 px-4 py-1"
          open={filters.f === "urgent"}
        >
          <summary className="label text-warn cursor-pointer py-3.5">
            Not handyman work · {notHandyman.length} · needs someone else
          </summary>
          <ul>{notHandyman.map(row)}</ul>
        </details>
      ) : null}

      {done.length > 0 ? (
        <details className="panel mb-6 px-4 py-1">
          <summary className="label hover:text-ink cursor-pointer py-3.5">
            Fixed in the last 30 days · {done.length}
          </summary>
          <ul>
            {done.map((item) => (
              <HandymanRow key={item.id} item={item} viewer={viewer} />
            ))}
          </ul>
        </details>
      ) : null}
    </main>
  );
}
