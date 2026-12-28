"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import Link from "@/components/Link";

import { HandymanAdd } from "./HandymanAdd";
import type { VenueOption, Viewer } from "./types";

export type Filter = "urgent" | "beast" | "answer";

export type Filters = { v?: string; f?: Filter };

export function hrefWith(base: Filters, change: Partial<Filters>): string {
  const next = { ...base, ...change };
  const q = new URLSearchParams();
  if (next.v) q.set("v", next.v);
  if (next.f) q.set("f", next.f);
  const s = q.toString();
  return s ? `/handyman?${s}` : "/handyman";
}

/**
 * The top of HANDYMAN, laid out the way phone to-do apps do it: one title
 * row with the one action on the right, one row of two filters, and the list
 * straight after. The add form opens in place under the title.
 */
export function HandymanTop({
  viewer,
  openCount,
  urgentCount,
  venues,
  locationOptions,
  filterCounts,
  filters,
  signOut,
}: {
  viewer: Viewer;
  openCount: number;
  urgentCount: number;
  venues: VenueOption[];
  locationOptions: { id: string; code: string; count: number }[];
  filterCounts: Record<Filter, number>;
  filters: Filters;
  signOut?: React.ReactNode;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const go = (change: Partial<Filters>) => router.push(hrefWith(filters, change));

  return (
    <div className="mb-6">
      {/* Left-aligned: the menu disc sits at the top right on a phone. */}
      <div className="flex min-h-11 items-center gap-x-4 pr-16 sm:pr-0">
        {viewer === "handyman" ? (
          <span className="label">Ruben&apos;s list</span>
        ) : (
          <Link href="/home" className="label hover:text-ink">
            ← Home
          </Link>
        )}
        {signOut}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-tight font-semibold tracking-normal">
            Handyman
          </h1>
          <p className="label mt-1">
            {openCount} open
            {urgentCount > 0 ? (
              <span className="text-warn"> · {urgentCount} urgent</span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          aria-expanded={adding}
          className={`min-h-11 shrink-0 ${adding ? "btn-ghost" : "btn"}`}
          style={{ padding: "0 16px" }}
          onClick={() => setAdding(!adding)}
        >
          {adding ? "Close" : "+ Add"}
        </button>
      </div>

      {adding ? (
        <section className="panel mt-4">
          <h2 className="card-title">Add a job</h2>
          <hr className="border-divider my-4 border-0 border-t" />
          <HandymanAdd viewer={viewer} venues={venues} defaultVenueId="" />
        </section>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <select
          aria-label="Location"
          className="field min-h-11 min-w-0"
          value={filters.v ?? ""}
          onChange={(e) => go({ v: e.target.value || undefined })}
        >
          <option value="">All venues</option>
          {locationOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.code} · {o.count}
            </option>
          ))}
        </select>
        <select
          aria-label="Show"
          className="field min-h-11 min-w-0"
          value={filters.f ?? ""}
          onChange={(e) => go({ f: (e.target.value || undefined) as Filter | undefined })}
        >
          <option value="">All jobs</option>
          <option value="urgent">Urgent · {filterCounts.urgent}</option>
          <option value="beast">BEAST PRIORITY · {filterCounts.beast}</option>
          <option value="answer">Needs answer · {filterCounts.answer}</option>
        </select>
      </div>
    </div>
  );
}
