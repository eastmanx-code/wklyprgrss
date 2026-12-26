import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { MissedList } from "@/components/checklists/MissedList";
import { Sparkline } from "@/components/checklists/Sparkline";
import { T } from "@/components/Lang";
import { PHASE_ES, phaseName } from "@/lib/checklists";
import { BackLink } from "@/components/ui";
import { formatNight } from "@/lib/night";
import { venueRollup } from "@/lib/rollup";
import { openFollowupCounts } from "@/lib/followups";
import { todayPacific } from "@/lib/walkthroughs";
import { closeVenueId, closeVenueName } from "@/lib/close-venue";
import { getSession, mayManage } from "@/lib/session";

export const dynamic = "force-dynamic";

function rateOf(done: number, of: number): number {
  return of === 0 ? 0 : Math.round((done / of) * 100);
}

/**
 * The store lens: one venue's compliance, kept to three things.
 *
 * How the month is going, the way in to do tonight's work, and what keeps
 * getting missed. Nothing else. The page a leader opens to answer "are we ok"
 * answers it in the first line, without scrolling past four other panels.
 * Crew, leaders and the store's own manager all see the same thing.
 */
export default async function ChecklistsPage() {
  const session = await getSession();
  if (!session) redirect("/");

  const venue = await closeVenueId(session);
  if (!venue) {
    if (session.role === "admin") redirect("/checklists/locations");
    redirect("/");
  }

  // The report is not in this list on purpose. See the Suspense below.
  const [name, ch] = await Promise.all([
    closeVenueName(venue),
    // CH Tasks are the MOD's, so this is for managers only. It rides at the very
    // top of the screen because an owner's walk-around flag has to be the first
    // thing seen, not a tap down inside the checklists.
    mayManage(session)
      ? openFollowupCounts(venue, todayPacific())
      : Promise.resolve({ open: 0, overdue: 0 }),
  ]);
  const chOpen = ch.open;

  const backHref = session.role === "admin" ? "/checklists/locations" : "/home";
  const backLabel =
    session.role === "admin" ? (
      <T en="All locations" es="Todas las ubicaciones" />
    ) : (
      <T en="Home" es="Inicio" />
    );

  const DoButton = (
    <Link
      href="/checklists/do"
      className="bg-warn text-on-warn hover:bg-warn/90 flex min-h-14 items-center justify-between gap-3 rounded-[6px] px-5 py-4 text-title tracking-[0.02em]"
    >
      <T en="Do the checklists" es="Hacer las listas" />
      <span aria-hidden>→</span>
    </Link>
  );

  // The owner's walk-around list, pinned above everything for a manager. Lit on
  // the warn accent when something is open so it cannot be walked past, quiet
  // when the board is clear. The crew on the venue code never see it.
  const ChBanner = mayManage(session) ? (
    <Link
      href="/tasks"
      className={`mt-4 flex min-h-14 items-center justify-between gap-3 rounded-[6px] px-5 py-4 text-title tracking-[0.02em] ${
        chOpen > 0
          ? "bg-warn text-on-warn hover:bg-warn/90"
          : "ring-divider ring-1 ring-inset hover:bg-inset"
      }`}
    >
      <span>
        <T en="CH Tasks" es="Tareas CH" />
        {chOpen > 0 ? (
          <span className="label ml-2 tabular-nums">
            {chOpen} <T en="open" es="abiertas" />
            {ch.overdue > 0 ? (
              <>
                {" · "}
                {ch.overdue} <T en="overdue" es="vencidas" />
              </>
            ) : null}
          </span>
        ) : null}
      </span>
      <span aria-hidden>→</span>
    </Link>
  ) : null;

  // The way in comes first and waits on nothing. The thirty-night report
  // streams in under it when it is ready.
  //
  // It used to be the other way round: the whole page, button included, waited
  // for the report. On a slow night that was a blank wait with no sign the tap
  // had landed, so people tapped again, and every tap started another report.
  // On 2026-11-16 fourteen taps in ten seconds took the database away from
  // every venue for six minutes. Tonight's work never depends on last month's
  // arithmetic.
  return (
    <main className="close-flow mx-auto max-w-2xl pb-6">
      <BackLink href={backHref}>{backLabel}</BackLink>

      {/* CH Tasks on top of everything for a manager, then the one job: do the
          list or see who didn't. */}
      {ChBanner}
      <div className="mt-4">{DoButton}</div>

      <Suspense fallback={<ReportNote name={name} state="loading" />}>
        <Report venue={venue} name={name} />
      </Suspense>
    </main>
  );
}

/** One quiet panel where the report goes while it loads, or when it cannot. */
function ReportNote({
  name,
  state,
}: {
  name: string | null;
  state: "loading" | "down";
}) {
  return (
    <section className="panel mt-4">
      <p className="label">
        {name ? `${name} · ` : ""}
        <T en="last 30 nights" es="últimas 30 noches" />
      </p>
      <p className="note text-muted mt-3 leading-relaxed">
        {state === "loading" ? (
          <T en="Loading the report." es="Cargando el informe." />
        ) : (
          <T
            en="The report did not load. Your lists are not affected. Use the button above."
            es="El informe no cargó. Tus listas no se ven afectadas. Usa el botón de arriba."
          />
        )}
      </p>
    </section>
  );
}

/**
 * The thirty-night report, on its own. A failure here is one line in a panel,
 * not a broken page: the button above it has already been sent.
 */
async function Report({ venue, name }: { venue: string; name: string | null }) {
  let report: Awaited<ReturnType<typeof venueRollup>>;
  try {
    report = await venueRollup(venue);
  } catch (error) {
    console.error("store report failed", error);
    return <ReportNote name={name} state="down" />;
  }

  // Nothing signed off yet. One honest line, not a page of confident zeroes.
  if (!report) {
    return (
      <section className="panel mt-4">
        <p className="label">{name}</p>
        <h1 className="text-metric mt-2 font-medium">
          <T en="Nothing recorded yet" es="Todavía nada registrado" />
        </h1>
        <p className="note text-muted mt-3 leading-relaxed">
          <T
            en="The report starts the night somebody signs a list."
            es="El informe empieza la noche que alguien firma una lista."
          />
        </p>
      </section>
    );
  }

  const { nights, series, latest, missed, done, of } = report;
  const pct = rateOf(done, of);
  const fail = pct < 60;
  const neutral = pct >= 60 && pct < 80;
  const trend = series.map((s) => ({ percent: rateOf(s.done, s.of) }));

  // A real repeat offender, not everything missed twice. Over thirty nights
  // almost every item slips at least twice, so "missed >= 2" floods the list
  // and buries the chronic ones under one bad night listed item by item. The
  // bar is both: missed at least three times AND on at least a quarter of the
  // nights it was owed, so a thing owed thirty nights and missed four (one bad
  // stretch) drops out while a thing missed eight of thirty, or every night it
  // was owed, stays. Ranked by how often it slips, worst rate first.
  const tooNew = nights < 5;
  const MIN_MISSES = 3;
  const MIN_RATE = 0.25;
  const repeated = tooNew
    ? []
    : missed
        .filter((m) => m.of > 0 && m.open >= MIN_MISSES && m.open / m.of >= MIN_RATE)
        .sort((a, b) => b.open / b.of - a.open / a.of || b.open - a.open);
  // Last night, split by how bad the miss was, in the same three piles and the
  // same words as the night page and the morning email: never opened, where
  // nobody ticked a box; never signed, where the list was worked and nobody put
  // a name to it; and signed with items left. They are not the same failure
  // and should not read the same. The first two were one pile here, so a hot
  // line with seventeen of thirty four boxes ticked read "nobody did these".
  const neverOpened = latest?.neverOpened ?? [];
  const neverSigned = latest?.neverSigned ?? [];
  const itemsLeft = latest?.notDone ?? [];
  const latestShort =
    neverOpened.length + neverSigned.length + itemsLeft.length;

  return (
    <>
      {/* The standing: the number a leader opens with, the count under it, and
          the month as one line. */}
      <section className="panel mt-4">
        <p className="label">
          {name ? `${name} · ` : ""}
          <T
            en={`last 30 nights · ${nights} recorded`}
            es={`últimas 30 noches · ${nights} registradas`}
          />
        </p>
        <h1
          className={`mt-2 text-[44px] font-bold leading-none tabular-nums ${fail ? "text-warn" : ""}`}
        >
          {pct}%{" "}
          <span className="text-muted text-title">
            <T en="signed off" es="firmadas" />
          </span>
        </h1>
        <p className="label mt-1 tabular-nums">
          {done} <T en="of" es="de" /> {of}{" "}
          <T
            en="lists checked off and signed off"
            es="listas marcadas y firmadas"
          />
        </p>

        {/* The run as one line, no axes: the shape of the month next to the
            number, climbing, flat, or sliding. Warn when the store is failing. */}
        {trend.length >= 2 ? (
          <div
            className={`mt-4 ${fail ? "text-warn" : neutral ? "text-warn/60" : "text-ink/70"}`}
          >
            <Sparkline
              points={trend}
              width={640}
              height={56}
              className="h-14 w-full"
            />
          </div>
        ) : null}
      </section>

      {/* Last night, ranked by how bad the miss was. Never opened, where
          nobody did it, rides the warn accent up top. Never signed comes next
          with how far the list got, because somebody did work it. Signed with
          items left sits under a rule, dimmer and named, because those lists
          got a signature. Three counts first, so the shape of the night reads
          before the detail. */}
      {latest ? (
        <section className="panel mt-4">
          {latestShort === 0 ? (
            <p className="note text-muted">
              <T
                en={`No fails last night · ${formatNight(latest.night)}`}
                es={`Sin fallas anoche · ${formatNight(latest.night)}`}
              />
            </p>
          ) : (
            <>
              <p className="label">
                <T
                  en={`last night · ${formatNight(latest.night)}`}
                  es={`anoche · ${formatNight(latest.night)}`}
                />
              </p>

              {/* Two across on a phone with the third underneath: three
                  across left "pendientes" wider than its tile. */}
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="border-warn/50 bg-warn/5 min-w-0 rounded-[6px] border p-4">
                  <div className="text-warn text-[44px] font-bold leading-none tabular-nums">
                    {neverOpened.length}
                  </div>
                  <p className="label text-muted mt-2">
                    <T en="never opened" es="nunca se abrió" />
                  </p>
                </div>
                <div className="border-warn/50 min-w-0 rounded-[6px] border p-4">
                  <div className="text-[44px] font-bold leading-none tabular-nums">
                    {neverSigned.length}
                  </div>
                  <p className="label text-muted mt-2">
                    <T en="never signed" es="nunca se firmó" />
                  </p>
                </div>
                <div className="border-divider col-span-2 min-w-0 rounded-[6px] border p-4 sm:col-span-1">
                  <div className="text-[44px] font-bold leading-none tabular-nums">
                    {itemsLeft.length}
                  </div>
                  <p className="label text-muted mt-2">
                    <T en="signed with items left" es="firmada con pendientes" />
                  </p>
                </div>
              </div>

              {neverOpened.length > 0 ? (
                <div className="mt-6">
                  <p className="card-title text-warn">
                    <T en="never opened" es="nunca se abrió" />
                    <span className="text-muted">
                      {" · "}
                      <T en="nobody did these" es="nadie las hizo" />
                    </span>
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {neverOpened.map((l, i) => {
                      const ph = l.phase as "open" | "mid" | "close";
                      return (
                        <li
                          key={`u-${l.role}-${l.room ?? ""}-${l.phase}-${i}`}
                          className="label border-warn/50 text-ink border-l-2 pl-3 leading-relaxed"
                        >
                          <T
                            en={[l.role, l.room, phaseName(ph)]
                              .filter(Boolean)
                              .join(" · ")}
                            es={[l.role, l.room, PHASE_ES[ph]]
                              .filter(Boolean)
                              .join(" · ")}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {neverSigned.length > 0 ? (
                <div className="mt-6">
                  <p className="card-title text-warn">
                    <T en="never signed" es="nunca se firmó" />
                    <span className="text-muted">
                      {" · "}
                      <T
                        en="worked, nobody signed"
                        es="se trabajó, nadie firmó"
                      />
                    </span>
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {neverSigned.map((l, i) => {
                      const ph = l.phase as "open" | "mid" | "close";
                      return (
                        <li
                          key={`w-${l.role}-${l.room ?? ""}-${l.phase}-${i}`}
                          className="label border-warn/50 text-ink flex flex-wrap items-baseline gap-x-2 border-l-2 pl-3 leading-relaxed"
                        >
                          <span>
                            <T
                              en={[l.role, l.room, phaseName(ph)]
                                .filter(Boolean)
                                .join(" · ")}
                              es={[l.role, l.room, PHASE_ES[ph]]
                                .filter(Boolean)
                                .join(" · ")}
                            />
                          </span>
                          <span className="text-muted tabular-nums">
                            <T
                              en={`${l.ticked ?? 0} of ${l.owed ?? 0} checked off`}
                              es={`${l.ticked ?? 0} de ${l.owed ?? 0} marcadas`}
                            />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {itemsLeft.length > 0 ? (
                <div className="border-divider mt-6 border-t pt-5">
                  <p className="text-ink/70 text-body tracking-[0.08em]">
                    <T en="signed with items left" es="firmada con pendientes" />
                    <span className="text-muted">
                      {" · "}
                      <T en="done, left a box open" es="hecha, quedó una casilla" />
                    </span>
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {itemsLeft.map((l, i) => {
                      const ph = l.phase as "open" | "mid" | "close";
                      return (
                        <li
                          key={`s-${l.role}-${l.room ?? ""}-${l.phase}-${i}`}
                          className="label text-muted flex flex-wrap items-baseline gap-x-2 pl-3 leading-relaxed"
                        >
                          <span>
                            <T
                              en={[l.role, l.room, phaseName(ph)]
                                .filter(Boolean)
                                .join(" · ")}
                              es={[l.role, l.room, PHASE_ES[ph]]
                                .filter(Boolean)
                                .join(" · ")}
                            />
                          </span>
                          {l.by ? (
                            <span>
                              <T en="by" es="por" />{" "}
                              <span className="text-ink/70">{l.by}</span>
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* What keeps getting missed: the chronic ones, worst rate first, in the
          words the crew reads. Capped, with the rest as a count. On its own
          panel. */}
      <section className="panel mt-4">
        <p className="card-title">
          <T en="What keeps getting missed" es="Lo que se sigue faltando" />
        </p>
        <div className="mt-3">
          {tooNew ? (
            <p className="note text-muted">
              <T
                en={`Only ${nights} ${nights === 1 ? "night" : "nights"} recorded. Too new to call a pattern yet.`}
                es={`Apenas ${nights} ${nights === 1 ? "noche" : "noches"} registradas. Muy pronto para ver un patrón.`}
              />
            </p>
          ) : repeated.length > 0 ? (
            <>
              <MissedList rows={repeated.slice(0, 6)} />
              {repeated.length > 6 ? (
                <p className="label text-muted mt-4">
                  <T
                    en={`+ ${repeated.length - 6} more that keep slipping`}
                    es={`+ ${repeated.length - 6} más que se siguen faltando`}
                  />
                </p>
              ) : null}
            </>
          ) : (
            <p className="note text-muted">
              <T
                en={`Nothing keeps slipping over the last ${nights} nights. The odd miss, but no pattern.`}
                es={`Nada se sigue faltando en las últimas ${nights} noches. Alguna falla suelta, pero sin patrón.`}
              />
            </p>
          )}
        </div>
      </section>
    </>
  );
}
