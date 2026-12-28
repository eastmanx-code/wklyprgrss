import Link from "@/components/Link";

import { Card } from "@/components/Card";
import { BackLink } from "@/components/ui";
import { PRIORITIES, PRIORITY_LABEL, type Priority, type VenueTally } from "@/lib/handyman-math";

import { HandymanAdd } from "./HandymanAdd";
import { HandymanCard } from "./HandymanCard";
import type { HandymanItem, VenueOption, Viewer } from "./types";

export type Filters = { v?: string; p?: Priority; late?: boolean };

/** The page's own address with one filter changed. */
function hrefWith(base: Filters, change: Partial<Filters>): string {
  const next = { ...base, ...change };
  const q = new URLSearchParams();
  if (next.v) q.set("v", next.v);
  if (next.p) q.set("p", next.p);
  if (next.late) q.set("late", "1");
  const s = q.toString();
  return s ? `/handyman?${s}` : "/handyman";
}

/**
 * HANDYMAN, drawn from plain props so it renders the same from the database
 * (app/handyman/page.tsx) or from sample data when checking the layout.
 *
 * Top to bottom: the count, anything escalated, the add form, where things
 * stand by location (Ruben and CH leaders), the filters, the list worked from
 * the top, and what got fixed lately.
 */
export function HandymanView({
  viewer,
  scopeLabel,
  openCount,
  overdueCount,
  escalated,
  list,
  done,
  tallies,
  priorityCounts,
  overdueInScope,
  venues,
  defaultVenueId,
  filters,
  signOut,
}: {
  viewer: Viewer;
  scopeLabel: string;
  openCount: number;
  overdueCount: number;
  escalated: HandymanItem[];
  list: HandymanItem[];
  done: HandymanItem[];
  tallies: VenueTally[];
  priorityCounts: Record<Priority, number>;
  overdueInScope: number;
  venues: VenueOption[];
  defaultVenueId: string;
  filters: Filters;
  signOut?: React.ReactNode;
}) {
  const everyVenue = viewer !== "staff";
  const filtered = Boolean(filters.v || filters.p || filters.late);
  const chip = (on: boolean) =>
    `inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-body ring-1 ring-inset whitespace-nowrap ${
      on ? "bg-ink text-paper ring-ink" : "ring-card-border hover:ring-muted"
    }`;

  return (
    <main className="tasks-page mx-auto max-w-5xl">
      {/* Left-aligned, both of them: the menu disc sits at the top right on
          a phone and would cover anything put there. */}
      <div className="flex min-h-11 flex-wrap items-center gap-x-4">
        {viewer === "handyman" ? (
          <span className="label">Ruben&apos;s list</span>
        ) : (
          <BackLink href="/home">Home</BackLink>
        )}
        {signOut}
      </div>

      <header className="mt-4 mb-6">
        <p className="label">Handyman · {scopeLabel}</p>
        <h1 className="text-metric mt-2 tracking-normal">
          {openCount} open
          {overdueCount > 0 ? (
            <span className="text-warn"> · {overdueCount} overdue</span>
          ) : null}
        </h1>
        <p className="note text-muted mt-3 leading-relaxed">
          {viewer === "handyman"
            ? "Work from the top. Tap a photo to see it big. Mark each one done, with a photo of it fixed when you can."
            : viewer === "staff"
              ? "Anything that needs fixing here goes on this list. Ruben works it from the top."
              : "Every location. Escalate to put one at the top of Ruben's list."}
        </p>
      </header>

      {escalated.length > 0 ? (
        <section className="mb-8">
          <h2 className="card-title text-warn mb-3">
            Escalated · {escalated.length}
          </h2>
          <ul className="space-y-3">
            {escalated.map((item) => (
              <HandymanCard
                key={item.id}
                item={item}
                viewer={viewer}
                showVenue={everyVenue}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {viewer === "staff" ? (
        <Card className="mb-8" title="Add something to fix" compact>
          <HandymanAdd
            viewer={viewer}
            venues={venues}
            defaultVenueId={defaultVenueId}
          />
        </Card>
      ) : (
        <details className="panel mb-8">
          <summary className="card-title cursor-pointer">
            + Add something to fix
          </summary>
          <hr className="border-divider my-4 border-0 border-t" />
          <HandymanAdd
            viewer={viewer}
            venues={venues}
            defaultVenueId={defaultVenueId}
          />
        </details>
      )}

      {everyVenue && tallies.length > 0 ? (
        <section className="mb-6">
          <p className="label mb-2">By location · most overdue first</p>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {tallies.map((t) => {
              const on = filters.v === t.venueId;
              return (
                <li key={t.venueId}>
                  <Link
                    href={hrefWith(filters, { v: on ? undefined : t.venueId })}
                    title={`${t.code} · ${t.open} open · ${t.overdue} late`}
                    className={`block min-h-11 rounded-[6px] px-3 py-2.5 ring-1 ring-inset ${
                      on ? "bg-ink text-paper ring-ink" : "bg-inset ring-transparent hover:ring-muted/40"
                    }`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-title tracking-normal">{t.code}</span>
                      <span className="text-title tabular-nums tracking-normal">
                        {t.open}
                      </span>
                    </span>
                    <span
                      className={`label block ${
                        t.overdue > 0 && !on ? "text-warn" : "text-current"
                      }`}
                    >
                      {t.overdue > 0 ? `${t.overdue} late` : "on time"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Filters only once there is something to filter. */}
      {openCount === 0 ? null : (
      <nav aria-label="Filter" className="mb-4 flex flex-wrap gap-2">
        <Link
          href={hrefWith(filters, { late: !filters.late })}
          className={chip(Boolean(filters.late))}
        >
          Overdue
          <span className="tabular-nums opacity-70">{overdueInScope}</span>
        </Link>
        {PRIORITIES.map((p) =>
          priorityCounts[p] > 0 || filters.p === p ? (
            <Link
              key={p}
              href={hrefWith(filters, { p: filters.p === p ? undefined : p })}
              className={chip(filters.p === p)}
            >
              {PRIORITY_LABEL[p].en}
              <span className="tabular-nums opacity-70">
                {priorityCounts[p]}
              </span>
            </Link>
          ) : null,
        )}
        {filtered ? (
          <Link href="/handyman" className="label hover:text-ink self-center px-2">
            Show all ×
          </Link>
        ) : null}
      </nav>
      )}

      <section>
        <h2 className="card-title mb-3">
          {filtered ? "Showing" : "Open"} · {list.length}
        </h2>
        {list.length === 0 ? (
          <p className="note text-muted">
            {filtered ? "Nothing matches." : "Nothing open. Add anything that needs fixing above."}
          </p>
        ) : (
          <ul className="space-y-3">
            {list.map((item) => (
              <HandymanCard
                key={item.id}
                item={item}
                viewer={viewer}
                showVenue={everyVenue}
              />
            ))}
          </ul>
        )}
      </section>

      {done.length > 0 ? (
        <details className="mt-8">
          <summary className="card-title cursor-pointer">
            Fixed in the last 30 days · {done.length}
          </summary>
          <ul className="mt-3 space-y-3">
            {done.map((item) => (
              <HandymanCard
                key={item.id}
                item={item}
                viewer={viewer}
                showVenue={everyVenue}
              />
            ))}
          </ul>
        </details>
      ) : null}
    </main>
  );
}
