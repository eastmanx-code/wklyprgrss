"use client";

import { useState } from "react";

import { HandymanAdd } from "./HandymanAdd";
import type { VenueOption, Viewer } from "./types";

/**
 * The add form behind one button, so the list is the first thing on the
 * screen. Open from the start for venue staff, whose reason to be here is
 * usually adding. Held to a reading width on a desktop: a one-line box
 * stretched across 1700px reads as broken.
 */
export function HandymanAddPanel({
  viewer,
  venues,
  defaultVenueId,
  startOpen,
}: {
  viewer: Viewer;
  venues: VenueOption[];
  defaultVenueId: string;
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);

  if (!open) {
    return (
      <div className="mb-8">
        <button
          type="button"
          className="btn w-full sm:w-auto"
          onClick={() => setOpen(true)}
        >
          + Add something to fix
        </button>
      </div>
    );
  }

  return (
    <section className="panel mb-8 max-w-2xl">
      <div className="flex items-center justify-between gap-3">
        <h2 className="card-title">Add something to fix</h2>
        <button
          type="button"
          className="btn-ghost min-h-11"
          onClick={() => setOpen(false)}
        >
          Close
        </button>
      </div>
      <hr className="border-divider my-4 border-0 border-t" />
      <HandymanAdd
        viewer={viewer}
        venues={venues}
        defaultVenueId={defaultVenueId}
      />
    </section>
  );
}
