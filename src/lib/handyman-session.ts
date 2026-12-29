import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";

import { ADMIN_PINS, SUPABASE_SERVICE_ROLE_KEY } from "./env";
import { getSession, pinMatches, venueOfSession } from "./session";
import { db } from "./supabase";

/**
 * Ruben's door, kept apart from the main session on purpose.
 *
 * The main session has three roles and every screen in the app reasons about
 * them. A fourth role there would have to be taught to every one of those
 * screens, and the one it was missed on would let the handyman PIN read a
 * venue's checklists or mint PINs. So the handyman PIN opens one thing, its own
 * cookie, read only by the HANDYMAN section. Signed with a key of its own so a
 * handyman cookie can never be passed off as a session cookie or the other way
 * round.
 */

const COOKIE_NAME = "ww_handyman";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

type Payload = { r: "h"; n: string; e: number };

function signingKey(): Buffer {
  return crypto
    .createHash("sha256")
    .update(`${SUPABASE_SERVICE_ROLE_KEY()}::ww-handyman-v1`)
    .digest();
}

function sign(payload: Payload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = crypto
    .createHmac("sha256", signingKey())
    .update(body)
    .digest("base64url");
  return `${body}.${mac}`;
}

function verify(token: string): Payload | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", signingKey()).update(body).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(mac, "base64url");
  } catch {
    return null;
  }
  if (
    provided.length !== expected.length ||
    !crypto.timingSafeEqual(provided, expected)
  ) {
    return null;
  }
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (p?.r !== "h" || typeof p.n !== "string" || typeof p.e !== "number") {
      return null;
    }
    if (Date.now() > p.e) return null;
    return p as Payload;
  } catch {
    return null;
  }
}

/** The handyman signed in on this phone, by name, or null. */
export async function getHandyman(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  return verify(token)?.n ?? null;
}

export async function startHandymanSession(name: string) {
  (await cookies()).set(COOKIE_NAME, sign({ r: "h", n: name, e: Date.now() + TTL_MS }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(TTL_MS / 1000),
  });
}

export async function endHandymanSession() {
  (await cookies()).delete(COOKIE_NAME);
}

export type HandymanViewer =
  | { viewer: "admin"; venueId: null; name: null }
  | { viewer: "handyman"; venueId: null; name: string }
  | { viewer: "staff"; venueId: string; name: null };

/**
 * Who is on the HANDYMAN screen. A CH leader sees every venue and can
 * escalate. The handyman sees every venue and closes items out. A venue's
 * staff, on the crew or manager PIN, see and add for their own venue only.
 */
export async function handymanViewer(): Promise<HandymanViewer | null> {
  const session = await getSession();
  if (session?.role === "admin") return { viewer: "admin", venueId: null, name: null };
  const handyman = await getHandyman();
  if (handyman) return { viewer: "handyman", venueId: null, name: handyman };
  const venueId = venueOfSession(session);
  if (venueId) return { viewer: "staff", venueId, name: null };
  return null;
}

/*
 * BEAST PRIORITY: B's alone.
 *
 * A CH leader's session does not say which leader it is, and teaching it to
 * would touch every screen that reads it. So the right rides on a cookie of
 * its own, set only when B's PIN is the one typed at a door, and it counts
 * only alongside a CH leader session.
 */
const BEAST_COOKIE = "ww_beast";
// As long as the longest CH leader session (24h, lib/session.ts), so B's
// rights never lapse while he is still signed in.
const BEAST_TTL_MS = 24 * 60 * 60 * 1000;

function beastMac(expires: number): string {
  return crypto
    .createHmac("sha256", signingKey())
    .update(`beast:${expires}`)
    .digest("base64url");
}

/** Is this B's PIN: the env master key, or the code marked can_escalate. */
export async function isBeastPin(pin: string): Promise<boolean> {
  if (!pin.trim()) return false;
  const { data } = await db()
    .from("admin_pins")
    .select("pin")
    .is("venue_id", null)
    .eq("can_escalate", true);
  const pins = [
    ...ADMIN_PINS(),
    ...((data ?? []) as { pin: string }[]).map((r) => r.pin),
  ];
  return pins.reduce((hit, p) => pinMatches(pin, p) || hit, false);
}

/** Called by a door after B's PIN opened a CH leader session. */
export async function grantBeast() {
  const expires = Date.now() + BEAST_TTL_MS;
  (await cookies()).set(BEAST_COOKIE, `${expires}.${beastMac(expires)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(BEAST_TTL_MS / 1000),
  });
}

export async function endBeast() {
  (await cookies()).delete(BEAST_COOKIE);
}

/** May this person set BEAST PRIORITY: B's cookie, on a CH leader session. */
export async function mayBeast(): Promise<boolean> {
  const session = await getSession();
  if (session?.role !== "admin") return false;
  const token = (await cookies()).get(BEAST_COOKIE)?.value ?? "";
  const [raw, mac] = token.split(".");
  const expires = Number(raw);
  if (!mac || !Number.isFinite(expires) || Date.now() > expires) return false;
  const want = Buffer.from(beastMac(expires));
  const got = Buffer.from(mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
