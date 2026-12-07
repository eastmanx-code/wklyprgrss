import { matchSlug, type House, type Phase } from "@/lib/checklists";
import { closeVenueId } from "@/lib/close-venue";
import { readListNight, stampOf } from "@/lib/list-night";
import { getMaintenance } from "@/lib/maintenance";
import { getSession } from "@/lib/session";
import { db } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * Whether an open list has changed since the screen last drew it.
 *
 *   GET /api/list-state?slug=foh-server-close  ->  { stamp, held }
 *
 * An open list used to ask for the whole page again every fifteen seconds to
 * find out what the other devices had done. Nearly every time the answer was
 * "nothing", and it cost a full render to say so: about a second of server
 * time, the photo links signed again, the page sent again. On 2026-12-05 that
 * was 12,231 of the site's requests, and the next day the host paused the
 * site for the month's allowance.
 *
 * This reads the same rows and answers with sixteen characters. The screen
 * compares them with the stamp its page was drawn from and asks for the page
 * only when they differ, which is the only time a fresh page shows anything.
 *
 * `held` is the maintenance switch, read alongside for free, so a crew on a
 * list hears about a hold from this ask rather than five minutes later.
 *
 * Scoped exactly as the page is: the session's own venue, and a slug that
 * matches one of its lists. Anything else is a 401 or a 404 and the screen
 * hands the question back to the page, which knows where to send people.
 */
export async function GET(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };

  const slug = new URL(request.url).searchParams.get("slug") ?? "";
  const session = await getSession();
  if (!session) return Response.json({ error: "signed out" }, { status: 401, headers });

  const venue = await closeVenueId(session);
  if (!venue || !slug)
    return Response.json({ error: "not found" }, { status: 404, headers });

  const [{ data: listRows }, hold] = await Promise.all([
    db()
      .from("close_checklists")
      .select("id, house, role, phase, room, carry_initials, solo_signoff")
      .eq("venue_id", venue)
      .eq("active", true),
    getMaintenance(),
  ]);

  const list = matchSlug(
    (listRows ?? []) as {
      id: string;
      house: House;
      role: string;
      phase: Phase;
      room: string | null;
      carry_initials: boolean;
      solo_signoff: boolean;
    }[],
    slug,
  );
  if (!list)
    return Response.json({ error: "not found" }, { status: 404, headers });

  const stamp = stampOf(list, await readListNight(list.id));
  return Response.json({ stamp, held: hold.locked }, { headers });
}
