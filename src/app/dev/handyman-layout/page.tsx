import { notFound } from "next/navigation";

import type { HandymanItem } from "@/components/handyman/types";
import { HandymanView } from "@/components/handyman/HandymanView";
import type { Priority } from "@/lib/handyman-math";

/*
 * HANDYMAN with made-up jobs, for the layout check (npm run check-handyman-layout).
 * Local dev only: on the live site this page is a 404, and it touches no data.
 */
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

let n = 0;
function item(
  code: string,
  title: string,
  priority: Priority,
  extra: Partial<HandymanItem> = {},
): HandymanItem {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    venueId: `v-${code}`,
    venueCode: code,
    title,
    detail: null,
    priority,
    ageDays: 110,
    photoUrls: [],
    requestedBy: "Open list",
    createdLabel: "Dec 28",
    firstFlaggedLabel: "Sep 9",
    source: "email",
    walkLinked: false,
    trade: "handyman",
    question: null,
    answer: null,
    answeredBy: null,
    locationDetail: null,
    assignee: null,
    escalated: false,
    escalationNote: null,
    escalatedBy: null,
    bumpCount: 0,
    doneAt: null,
    doneLabel: null,
    doneBy: null,
    doneNote: null,
    donePhotoUrl: null,
    history: [],
    ...extra,
  };
}

// Built once, at load: fixed jobs with fixed ids.
const groups = [
  {
    code: "BABY",
    name: "Baby Grand",
    items: [
      item("BABY", "Patch hole in wall by ice machine", "normal", {
        detail: "Seneca back walkway.",
        question: "Is this the same hole as last month?",
      }),
      item("BABY", "Fix door jamb from kitchen to storage", "normal"),
    ],
  },
  {
    code: "BORN",
    name: "Born & Raised",
    items: [
      item("BORN", "Install mirror", "normal", {
        firstFlaggedLabel: "Jun 9",
        ageDays: 202,
      }),
      item("BORN", "Chain CO2 tank behind bar", "high", {
        firstFlaggedLabel: "Oct 16",
        ageDays: 73,
      }),
      item("BORN", "Fix leaking sink", "normal", {
        firstFlaggedLabel: "Dec 26",
        ageDays: 2,
      }),
    ],
  },
];
const doneToday = [
  item("UBNP", "Fix fourth shade that barely opens", "normal", {
    doneAt: "2026-12-28T20:00:00Z",
    doneLabel: "Dec 28",
    doneBy: "Ruben Martinez",
  }),
];
const notHandyman = [
  item("HOOD", "Replace Neighborhood gas line chewed by rodent", "urgent", {
    trade: "plumbing",
  }),
];

/** ?as=handyman shows Ruben's view; the default is B's (flag, one-tap Done). */
export default async function HandymanLayoutFixture({
  searchParams,
}: {
  searchParams: Promise<{ as?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const ruben = (await searchParams).as === "handyman";
  return (
    <HandymanView
      viewer={ruben ? "handyman" : "admin"}
      openCount={74}
      urgentCount={0}
      pinned={[]}
      doneToday={doneToday}
      tasks={[]}
      groups={groups}
      notHandyman={notHandyman}
      notHandymanUrgent={1}
      done={[]}
      locationOptions={[]}
      filterCounts={{ urgent: 0, beast: 0 }}
      venues={[
        { id: "v-BABY", code: "BABY", name: "Baby Grand" },
        { id: "v-BORN", code: "BORN", name: "Born & Raised" },
      ]}
      filters={{}}
      canBeast={!ruben}
    />
  );
}
