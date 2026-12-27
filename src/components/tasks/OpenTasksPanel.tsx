import Link from "@/components/Link";

import { T } from "@/components/Lang";
import type { OpenTaskLine } from "@/lib/followups";
import { dueLabel } from "@/lib/walkthroughs";

const SHOWN = 5;

/**
 * A venue's open CH tasks, listed, on the screens its managers open every
 * shift: what, who, when, late in the warning colour. Nothing to tap to find
 * out what is owed. Quiet one-line link when the board is clear.
 */
export function OpenTasksPanel({
  tasks,
  className = "",
}: {
  tasks: OpenTaskLine[];
  className?: string;
}) {
  const overdue = tasks.filter((t) => t.daysLate > 0).length;

  if (tasks.length === 0) {
    return (
      <Link
        href="/tasks"
        className={`ring-divider hover:bg-inset flex min-h-14 items-center justify-between gap-3 rounded-[6px] px-5 py-4 text-title tracking-[0.02em] ring-1 ring-inset ${className}`}
      >
        <span>
          <T en="CH Tasks" es="Tareas CH" />
          <span className="label ml-2">
            <T en="nothing open" es="nada pendiente" />
          </span>
        </span>
        <span aria-hidden>→</span>
      </Link>
    );
  }

  return (
    <section
      className={`rounded-[6px] p-4 ring-1 ring-inset ${
        overdue > 0 ? "ring-warn/60" : "ring-divider"
      } ${className}`}
    >
      <Link
        href="/tasks"
        className="flex min-h-11 items-center justify-between gap-3"
      >
        <span className="text-title tracking-[0.02em]">
          <T en="CH Tasks" es="Tareas CH" />
          <span className="label ml-2 tabular-nums">
            {tasks.length} <T en="open" es="abiertas" />
            {overdue > 0 ? (
              <span className="text-warn">
                {" · "}
                {overdue} <T en="overdue" es="vencidas" />
              </span>
            ) : null}
          </span>
        </span>
        <span aria-hidden>→</span>
      </Link>
      <ul className="border-divider mt-2 divide-y divide-[var(--divider)] border-0 border-t">
        {tasks.slice(0, SHOWN).map((t) => (
          <li key={t.id}>
            <Link href="/tasks" className="block py-3">
              <p className="text-body break-words">{t.title}</p>
              <p className="label mt-1">
                <span className="text-ink">{t.assignee}</span>
                {" · "}
                {t.daysLate > 0 ? (
                  <span className="text-warn">
                    <T en="due" es="vence" /> {dueLabel(t.due)} · {t.daysLate}{" "}
                    {t.daysLate === 1 ? (
                      <T en="day late" es="día tarde" />
                    ) : (
                      <T en="days late" es="días tarde" />
                    )}
                  </span>
                ) : (
                  <>
                    <T en="due" es="vence" /> {dueLabel(t.due)}
                  </>
                )}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      {tasks.length > SHOWN ? (
        <Link href="/tasks" className="btn-ghost mt-2 min-h-11 w-full">
          <T en={`See all ${tasks.length}`} es={`Ver las ${tasks.length}`} />
        </Link>
      ) : null}
    </section>
  );
}
