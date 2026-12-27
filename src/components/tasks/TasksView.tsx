import Link from "@/components/Link";

import { Card } from "@/components/Card";
import { Dial } from "@/components/Dial";
import { TaskCard, type TaskCardData } from "@/components/tasks/TaskCard";
import { TaskComposer } from "@/components/tasks/TaskComposer";
import { BackLink } from "@/components/ui";
import type { Summary, Tally } from "@/lib/followups-math";

export type CardWithNames = { task: TaskCardData; assignees: string[] };

/**
 * The CH Tasks screen, drawn from plain props so it renders the same from the
 * database (app/tasks/page.tsx) or from sample data when checking the layout.
 *
 * Top to bottom: the count, the add form for a CH leader (first, so on a
 * phone it is on the first screen and not under a screen of numbers), the
 * tracker across the full width once there is anything to track (dial, the
 * four numbers, then who is behind by location and by assignee), then the open
 * list and the done log.
 */
export function TasksView({
  isLeader,
  scopeLabel,
  summary,
  onTime,
  venues,
  assigneesByVenue,
  today,
  defaultVenueId,
  openCards,
  doneCards,
  filterLabel,
  venueFilter,
  assigneeFilter,
}: {
  isLeader: boolean;
  scopeLabel: string;
  summary: Summary;
  onTime: string;
  venues: { id: string; code: string; name: string | null }[];
  assigneesByVenue: Record<string, string[]>;
  today: string;
  defaultVenueId: string;
  openCards: CardWithNames[];
  doneCards: CardWithNames[];
  filterLabel: string;
  venueFilter?: string;
  assigneeFilter?: string;
}) {
  return (
    // tasks-page lifts the small labels a size and a shade on this screen.
    <main className="tasks-page mx-auto max-w-5xl">
      <BackLink href="/home">Home</BackLink>

      <header className="mt-4 mb-6">
        <p className="label">
          CH Tasks
          {` · ${scopeLabel}`}
        </p>
        <h1 className="text-metric mt-2 tracking-normal">
          {summary.open} open
          {summary.overdue > 0 ? (
            <span className="text-warn"> · {summary.overdue} overdue</span>
          ) : null}
        </h1>
        {/* Only once there is something to count; empty, the tracker below
            already says 0 of 0, and saying it twice was noise. */}
        {summary.total > 0 ? (
          <p className="note text-muted mt-3 leading-relaxed">
            <span className="whitespace-nowrap">
              {summary.done} of {summary.total} done in the last 60 days
            </span>{" "}
            ·{" "}
            <span className="whitespace-nowrap">
              {summary.dueToday} due today
            </span>
          </p>
        ) : null}
      </header>

      {isLeader ? (
        <Card className="mb-6" title="Add a task" compact>
          <TaskComposer
            venues={venues}
            assigneesByVenue={assigneesByVenue}
            today={today}
            defaultVenueId={defaultVenueId}
          />
        </Card>
      ) : null}

      {/* Nothing to track yet: no box of zeros. A manager, who has no add
          form, gets one plain line instead of an empty page. */}
      {summary.total === 0 ? (
        isLeader ? null : (
          <p className="note text-muted">No CH tasks for this venue yet.</p>
        )
      ) : (
        <Card title="Tracking" hint="last 60 days · overdue highlighted">
          <>
            <div className="grid gap-x-8 gap-y-6 sm:grid-cols-[160px_minmax(0,1fr)] sm:items-center">
              <div className="mx-auto w-full max-w-[160px] sm:mx-0">
                <Dial
                  percent={summary.percent}
                  tone={summary.overdue > 0 ? "var(--warn)" : "var(--ink)"}
                  caption={`${summary.done} of ${summary.total} done`}
                  size={160}
                />
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
                <Stat label="Open" value={summary.open} />
                <Stat
                  label="Overdue"
                  value={summary.overdue}
                  accent={summary.overdue > 0}
                />
                <Stat label="Due today" value={summary.dueToday} />
                <Stat
                  label="On time"
                  value={onTime}
                  sub={
                    summary.doneTimed > 0
                      ? `${summary.doneOnTime} of ${summary.doneTimed} done`
                      : "nothing done yet"
                  }
                />
              </div>
            </div>

            <hr className="border-divider my-5 border-0 border-t" />
            <div className={`grid gap-6 ${isLeader ? "lg:grid-cols-2" : ""}`}>
              {isLeader ? (
                <div>
                  <p className="label mb-2">By location · worst first</p>
                  <TallyBars
                    empty="No tasks at any location yet."
                    tallies={summary.byVenue}
                    hrefFor={(t) => `/tasks?v=${t.key}`}
                    activeKey={venueFilter}
                  />
                </div>
              ) : null}
              <div>
                <p className="label mb-2">By assignee · worst first</p>
                <TallyBars
                  empty="No one assigned yet."
                  tallies={summary.byAssignee}
                  hrefFor={(t) => `/tasks?a=${encodeURIComponent(t.key)}`}
                  activeKey={assigneeFilter}
                />
              </div>
            </div>
          </>
        </Card>
      )}

      {/* The list only once there is something on it. Empty, the tracker
          above already says so. */}
      {summary.total === 0 ? null : (
        <section className="mt-8">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="card-title">
              Open{filterLabel ? ` · ${filterLabel}` : ""} · {openCards.length}
            </h2>
            {filterLabel ? (
              <Link href="/tasks" className="label hover:text-ink">
                Show all ×
              </Link>
            ) : null}
          </div>
          {openCards.length === 0 ? (
            <p className="note text-muted">Nothing open here.</p>
          ) : (
            <ul className="space-y-3">
              {openCards.map(({ task, assignees }) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  isLeader={isLeader}
                  canAct
                  assignees={assignees}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      {doneCards.length > 0 ? (
        <details className="mt-8">
          <summary className="card-title cursor-pointer">
            Done recently · {doneCards.length}
          </summary>
          <ul className="mt-3 space-y-3">
            {doneCards.map(({ task, assignees }) => (
              <TaskCard
                key={task.id}
                task={task}
                isLeader={isLeader}
                canAct
                assignees={assignees}
              />
            ))}
          </ul>
        </details>
      ) : null}
    </main>
  );
}

function Stat({
  label,
  value,
  sub,
  accent = false,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="label">{label}</p>
      <p
        className={`text-metric mt-1 leading-[1.2] tracking-normal tabular-nums ${
          accent ? "text-warn" : "text-ink"
        }`}
      >
        {value}
      </p>
      {sub ? <p className="label mt-1 leading-snug">{sub}</p> : null}
    </div>
  );
}

/**
 * One bar per location or assignee, worst first: done in ink, overdue in the
 * warning colour, still open but on time in a light ink, so who is behind is
 * the longest red at the top. Each row filters the list below.
 */
function TallyBars({
  tallies,
  hrefFor,
  activeKey,
  empty,
}: {
  tallies: Tally[];
  empty: string;
  hrefFor: (t: Tally) => string;
  activeKey?: string;
}) {
  if (tallies.length === 0) {
    return <p className="note text-muted">{empty}</p>;
  }
  return (
    <ul className="space-y-2">
      {tallies.map((t) => {
        const onTime = t.open - t.overdue;
        const parts = [
          { label: "Done", value: t.done, fill: "var(--ink)", opacity: 1 },
          {
            label: "Overdue",
            value: t.overdue,
            fill: "var(--warn)",
            opacity: 1,
          },
          { label: "Open", value: onTime, fill: "var(--ink)", opacity: 0.2 },
        ].filter((p) => p.value > 0);
        const active = activeKey === t.key;
        return (
          <li key={t.key}>
            <Link
              href={active ? "/tasks" : hrefFor(t)}
              title={`${t.label} · ${t.done} done · ${t.overdue} overdue · ${onTime} open`}
              className={`block rounded-[6px] p-3 ring-1 ring-inset ${
                active ? "ring-ink" : "hover:ring-muted/30 ring-transparent"
              }`}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-title truncate tracking-normal">
                  {t.label}
                </span>
                <span className="label flex items-center gap-2 whitespace-nowrap">
                  {t.overdue > 0 ? (
                    <span className="text-warn">
                      {t.overdue} overdue · {t.worstDaysLate}d
                    </span>
                  ) : null}
                  <span className="tabular-nums">
                    {t.done}/{t.total}
                  </span>
                </span>
              </div>
              <div className="bg-paper mt-2 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full">
                {parts.map((p) => (
                  <div
                    key={p.label}
                    className="h-full min-w-[3px]"
                    style={{
                      flex: `${p.value} 1 0%`,
                      background: p.fill,
                      opacity: p.opacity,
                    }}
                  />
                ))}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
