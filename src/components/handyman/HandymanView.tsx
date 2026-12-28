import Link from "@/components/Link";

import { BackLink } from "@/components/ui";

import { HandymanAddPanel } from "./HandymanAddPanel";
import { HandymanRow, TaskRow } from "./HandymanRow";
import { LocationFilter } from "./LocationFilter";
import type { HandymanItem, TaskItem, VenueOption, Viewer } from "./types";

export type Filters = { v?: string; u?: boolean };

function hrefWith(base: Filters, change: Partial<Filters>): string {
  const next = { ...base, ...change };
  const q = new URLSearchParams();
  if (next.v) q.set("v", next.v);
  if (next.u) q.set("u", "1");
  const s = q.toString();
  return s ? `/handyman?${s}` : "/handyman";
}

/**
 * HANDYMAN, phone first. The first job is on the first screen: one line of
 * header, one row of controls, then the list. Every job is one line,
 * VENUE > TASK, with its urgency and Done; a tap opens the rest.
 *
 * Top to bottom: BEAST PRIORITY and urgent pinned, CH Tasks for Ruben, then
 * every location A to Z. Below the list, for a CH leader, the jobs
 * that are not handyman work, and what got fixed lately.
 */
export function HandymanView({
  viewer,
  openCount,
  urgentCount,
  pinned,
  tasks,
  groups,
  notHandyman,
  done,
  locationOptions,
  venues,
  filters,
  signOut,
  canBeast = false,
}: {
  viewer: Viewer;
  openCount: number;
  urgentCount: number;
  pinned: HandymanItem[];
  tasks: TaskItem[];
  groups: { code: string; name: string | null; items: HandymanItem[] }[];
  notHandyman: HandymanItem[];
  done: HandymanItem[];
  locationOptions: { id: string; code: string; count: number }[];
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
  return (
    <main className="mx-auto max-w-2xl">
      {/* Left-aligned: the menu disc sits at the top right on a phone. */}
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 pr-16 sm:pr-0">
        {viewer === "handyman" ? (
          <span className="label">Ruben&apos;s list</span>
        ) : (
          <BackLink href="/home">Home</BackLink>
        )}
        {signOut}
      </div>

      <header className="mt-2 mb-3 flex items-baseline justify-between gap-3">
        <h1 className="text-title tracking-normal">
          Handyman · {openCount} open
          {urgentCount > 0 ? (
            <span className="text-warn"> · {urgentCount} urgent</span>
          ) : null}
        </h1>
      </header>

      <div className="mb-3 flex gap-2">
        <LocationFilter
          options={locationOptions}
          value={filters.v ?? ""}
          urgentOnly={Boolean(filters.u)}
          total={openCount}
        />
        <Link
          href={hrefWith(filters, { u: !filters.u })}
          aria-pressed={Boolean(filters.u)}
          className={`inline-flex min-h-12 shrink-0 items-center rounded-[6px] px-4 text-body ring-1 ring-inset whitespace-nowrap ${
            filters.u ? "bg-warn text-on-warn ring-warn" : "ring-card-border hover:ring-muted"
          }`}
        >
          Urgent only
        </Link>
      </div>

      <HandymanAddPanel
        viewer={viewer}
        venues={venues}
        defaultVenueId=""
        startOpen={false}
      />

      {pinned.length > 0 ? (
        <section className="panel ring-warn mb-4 px-4 py-1 ring-1">
          <h2 className="label text-warn pt-3">
            BEAST PRIORITY and urgent · {pinned.length}
          </h2>
          <ul>
            {pinned.map((item) => (
              <HandymanRow
                key={item.id}
                item={item}
                viewer={viewer}
                canBeast={canBeast}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {notHandyman.length > 0 ? (
        <details className="panel mb-4 px-4 py-1" open={Boolean(filters.u)}>
          <summary className="label text-warn min-h-11 cursor-pointer py-3">
            Not handyman work · {notHandyman.length} · needs someone else
            {notHandyman.some((i) => i.priority === "urgent")
              ? ` · ${notHandyman.filter((i) => i.priority === "urgent").length} urgent`
              : ""}
          </summary>
          <ul>
            {notHandyman.map((item) => (
              <HandymanRow
                key={item.id}
                item={item}
                viewer={viewer}
                canBeast={canBeast}
              />
            ))}
          </ul>
        </details>
      ) : null}

      {tasks.length > 0 ? (
        <section className="panel mb-4 px-4 py-1">
          <h2 className="label pt-3">CH Tasks for Ruben · {tasks.length}</h2>
          <ul>
            {tasks.map((t) => (
              <TaskRow key={t.id} task={t} viewer={viewer} />
            ))}
          </ul>
        </section>
      ) : null}

      {groups.map((g) => (
        <section key={g.code} className="panel mb-4 px-4 py-1">
          <h2 className="label pt-3">
            <span className="text-ink">{g.code}</span>
            {g.name && g.name !== g.code ? ` · ${g.name}` : ""} · {g.items.length}
          </h2>
          <ul>
            {g.items.map((item) => (
              <HandymanRow
                key={item.id}
                item={item}
                viewer={viewer}
                canBeast={canBeast}
              />
            ))}
          </ul>
        </section>
      ))}

      {shown === 0 ? (
        <p className="note text-muted my-6">
          {filters.v || filters.u ? (
            <>
              Nothing here.{" "}
              <Link href="/handyman" className="underline">
                Show everything
              </Link>
            </>
          ) : (
            "Nothing open. Add anything that needs fixing above."
          )}
        </p>
      ) : null}

      {done.length > 0 ? (
        <details className="panel mb-4 px-4 py-1">
          <summary className="label min-h-11 cursor-pointer py-3">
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
