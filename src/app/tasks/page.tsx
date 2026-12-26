import Link from "@/components/Link";
import { redirect } from "next/navigation";

import { Card } from "@/components/Card";
import { Dial } from "@/components/Dial";
import { TaskCard, type TaskCardData } from "@/components/tasks/TaskCard";
import { TaskComposer } from "@/components/tasks/TaskComposer";
import { BackLink } from "@/components/ui";
import {
  assigneeBank,
  followupVenues,
  loadFollowups,
  namesFor,
  type Followup,
} from "@/lib/followups";
import {
  assigneeKey,
  daysLate,
  summarize,
  workOrder,
  type Tally,
} from "@/lib/followups-math";
import { getSession, mayManage, venueOfSession } from "@/lib/session";
import { dueLabel, todayPacific } from "@/lib/walkthroughs";

export const dynamic = "force-dynamic";

const DONE_SHOWN = 25;

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

function stamp(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/**
 * CH Tasks: follow-ups a CH leader assigns to a venue and a person, with a due
 * date, and the tracking that says what is behind and who is behind.
 *
 * A CH leader sees every venue, adds tasks at the top, and reads the dial and
 * the worst-first bars by location and by assignee. A venue's manager sees
 * their own venue's tasks and marks them done. The crew code does not reach it.
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string; a?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/");
  if (!mayManage(session)) redirect("/home");

  const isLeader = session.role === "admin";
  const ownVenue = venueOfSession(session);
  const { v: venueFilter, a: assigneeFilter } = await searchParams;

  const [venues, tasks, bank] = await Promise.all([
    followupVenues(),
    loadFollowups(ownVenue),
    isLeader ? assigneeBank() : Promise.resolve({ byVenue: {} }),
  ]);
  const codeOf = new Map(venues.map((v) => [v.id, v.code]));
  const today = todayPacific();

  const summary = summarize(tasks, today, (id) => codeOf.get(id) ?? "?");

  const matches = (t: Followup) =>
    (!venueFilter || t.venueId === venueFilter) &&
    (!assigneeFilter || assigneeKey(t.assignee) === assigneeFilter);
  const filtered = tasks.filter(matches);
  const openList = workOrder(filtered, today);
  const doneList = filtered
    .filter((t) => t.doneAt)
    .sort((a, b) => (b.doneAt as string).localeCompare(a.doneAt as string))
    .slice(0, DONE_SHOWN);

  const filterLabel = [
    venueFilter ? codeOf.get(venueFilter) : null,
    assigneeFilter
      ? summary.byAssignee.find((t) => t.key === assigneeFilter)?.label
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const card = (t: Followup): TaskCardData => ({
    id: t.id,
    venueCode: codeOf.get(t.venueId) ?? "?",
    title: t.title,
    detail: t.detail,
    assignee: t.assignee,
    due: t.due,
    dueLabel: dueLabel(t.due),
    daysLate: daysLate(t, today),
    dueToday: !t.doneAt && t.due === today,
    needsPhoto: t.needsPhoto,
    photoUrl: t.photoUrl,
    createdBy: t.createdBy,
    createdLabel: shortDate(t.createdAt),
    doneAt: t.doneAt,
    doneLabel: t.doneAt ? shortDate(t.doneAt) : null,
    doneBy: t.doneBy,
    doneNote: t.doneNote,
    donePhotoUrl: t.donePhotoUrl,
    ackBy: t.ackBy,
    ackLabel: t.ackAt ? shortDate(t.ackAt) : null,
    comments: t.comments.map((c) => ({
      id: c.id,
      body: c.body,
      author: c.author,
      when: stamp(c.createdAt),
    })),
  });

  const stoc = venues.find((v) => v.code === "STOC");
  const onTime =
    summary.doneTimed > 0
      ? `${Math.round((summary.doneOnTime / summary.doneTimed) * 100)}%`
      : "none yet";

  return (
    <main>
      <BackLink href="/home">Home</BackLink>

      <header className="mt-4 mb-6">
        <p className="label">
          CH Tasks
          {ownVenue ? ` · ${codeOf.get(ownVenue) ?? ""}` : " · every location"}
        </p>
        <h1 className="text-metric mt-2 tracking-normal">
          {summary.open} open
          {summary.overdue > 0 ? (
            <span className="text-warn"> · {summary.overdue} overdue</span>
          ) : null}
        </h1>
        <p className="note text-muted mt-3 leading-relaxed">
          {summary.done} of {summary.total} done in the last 60 days ·{" "}
          {summary.dueToday} due today
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        {isLeader ? (
          <section>
            <h2 className="card-title mb-3">Add a task</h2>
            <TaskComposer
              venues={venues}
              assigneesByVenue={bank.byVenue}
              today={today}
              defaultVenueId={stoc?.id ?? venues[0]?.id ?? ""}
            />
          </section>
        ) : null}

        <Card title="Tracking" hint="last 60 days · overdue in red">
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-[160px_minmax(0,1fr)] sm:items-center">
            <div className="mx-auto w-full max-w-[160px] sm:mx-0">
              <Dial
                percent={summary.percent}
                tone={summary.overdue > 0 ? "var(--warn)" : "var(--ink)"}
                caption={`${summary.done} of ${summary.total} done`}
                size={160}
              />
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-5">
              <Stat label="Open" value={summary.open} />
              <Stat
                label="Overdue"
                value={summary.overdue}
                accent={summary.overdue > 0}
              />
              <Stat label="Due today" value={summary.dueToday} />
              <Stat
                label="Done on time"
                value={onTime}
                sub={
                  summary.doneTimed > 0
                    ? `${summary.doneOnTime} of ${summary.doneTimed}`
                    : undefined
                }
              />
            </div>
          </div>
        </Card>
      </div>

      {summary.total > 0 ? (
        <div
          className={`mt-6 grid gap-6 ${
            isLeader ? "lg:grid-cols-2" : ""
          } lg:items-start`}
        >
          {isLeader ? (
            <Card title="By location" hint="worst first · tap to filter">
              <TallyBars
                tallies={summary.byVenue}
                hrefFor={(t) => `/tasks?v=${t.key}`}
                activeKey={venueFilter}
              />
            </Card>
          ) : null}
          <Card title="By assignee" hint="worst first · tap to filter">
            <TallyBars
              tallies={summary.byAssignee}
              hrefFor={(t) => `/tasks?a=${encodeURIComponent(t.key)}`}
              activeKey={assigneeFilter}
            />
          </Card>
        </div>
      ) : null}

      <section className="mt-8">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="card-title">
            Open{filterLabel ? ` · ${filterLabel}` : ""} · {openList.length}
          </h2>
          {filterLabel ? (
            <Link href="/tasks" className="label hover:text-ink">
              Show all ×
            </Link>
          ) : null}
        </div>
        {openList.length === 0 ? (
          <p className="note text-muted">
            {summary.total === 0
              ? isLeader
                ? "No tasks yet. Add the first one above."
                : "No tasks for this location yet."
              : "Nothing open here."}
          </p>
        ) : (
          <ul className="space-y-3">
            {openList.map((t) => (
              <TaskCard
                key={t.id}
                task={card(t)}
                isLeader={isLeader}
                canAct
                assignees={namesFor(bank, t.venueId)}
              />
            ))}
          </ul>
        )}
      </section>

      {doneList.length > 0 ? (
        <details className="mt-8">
          <summary className="card-title cursor-pointer">
            Done recently · {doneList.length}
          </summary>
          <ul className="mt-3 space-y-3">
            {doneList.map((t) => (
              <TaskCard
                key={t.id}
                task={card(t)}
                isLeader={isLeader}
                canAct
                assignees={namesFor(bank, t.venueId)}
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
}: {
  tallies: Tally[];
  hrefFor: (t: Tally) => string;
  activeKey?: string;
}) {
  return (
    <ul className="space-y-2">
      {tallies.map((t) => {
        const onTime = t.open - t.overdue;
        const parts = [
          { label: "Done", value: t.done, fill: "var(--ink)", opacity: 1 },
          { label: "Overdue", value: t.overdue, fill: "var(--warn)", opacity: 1 },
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
