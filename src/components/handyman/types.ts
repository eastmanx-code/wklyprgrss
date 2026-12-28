import type { Priority } from "@/lib/handyman-math";

/** Who is looking: a CH leader, the venue's own staff, or Ruben. */
export type Viewer = "admin" | "staff" | "handyman";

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
  photoUrls: string[];
  requestedBy: string | null;
  createdLabel: string;
  /** app: staff added it. whatsapp: Cal picked it up from the chat. email: from an open list B sent Ruben. */
  source: "app" | "whatsapp" | "email" | "walk";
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
    kind: "added" | "done" | "reopened" | "escalated" | "bumped" | "removed";
    actor: string;
    when: string;
    note: string | null;
    photoUrl: string | null;
  }[];
};

export type VenueOption = { id: string; code: string; name: string | null };
