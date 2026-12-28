import type { Priority } from "@/lib/handyman-math";

/** Who is looking: a CH leader, the venue's own staff, or Ruben. */
export type Viewer = "admin" | "staff" | "handyman";

export type Trade = "handyman" | "plumbing" | "electrical" | "refrigeration" | "cleaning";

export type HistoryKind =
  | "added"
  | "done"
  | "reopened"
  | "escalated"
  | "bumped"
  | "removed"
  | "answered"
  | "retagged"
  | "edited";

export type HandymanItem = {
  id: string;
  venueId: string;
  venueCode: string;
  title: string;
  detail: string | null;
  priority: Priority;
  due: string;
  dueLabel: string;
  daysLate: number;
  /** Due within three days and not late yet: the due date shows on the line. */
  dueSoon: boolean;
  photoUrls: string[];
  requestedBy: string | null;
  /** The day it came onto HANDYMAN. The due date counts from here. */
  createdLabel: string;
  /** When the problem was first raised anywhere, shown on its own. */
  firstFlaggedLabel: string | null;
  /** app: staff added it. whatsapp: Cal picked it up from the chat. email: from an open list B sent Ruben. walk: a walkthrough item. */
  source: "app" | "whatsapp" | "email" | "walk";
  /** A walkthrough item too: one sign-off closes both. */
  walkLinked: boolean;
  trade: Trade;
  question: string | null;
  answer: string | null;
  answeredBy: string | null;
  /** Where exactly at the venue, when someone said. */
  locationDetail: string | null;
  /** Who is on it, for work that is not Ruben's. */
  assignee: string | null;
  escalated: boolean;
  escalationNote: string | null;
  escalatedBy: string | null;
  bumpCount: number;
  doneAt: string | null;
  doneLabel: string | null;
  doneBy: string | null;
  doneNote: string | null;
  donePhotoUrl: string | null;
  /** Everything anyone did to it, oldest first. */
  history: {
    kind: HistoryKind;
    actor: string;
    when: string;
    note: string | null;
    photoUrl: string | null;
  }[];
};

/** A CH Task assigned to Ruben, shown on HANDYMAN too. */
export type TaskItem = {
  id: string;
  venueCode: string;
  title: string;
  detail: string | null;
  dueLabel: string;
  daysLate: number;
  needsPhoto: boolean;
};

export type VenueOption = { id: string; code: string; name: string | null };
