import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * A link that does not fetch the page before anybody taps it.
 *
 * Next's own Link asks the server for every link on the screen as soon as it
 * scrolls into view, so the page it leads to is warm when it is tapped. Every
 * route here is rendered on request, which makes each of those a real trip to
 * the server. The clipboard shows twenty to sixty positions and the menu rides
 * on every screen, so one person opening one page was thirty requests nobody
 * had asked for, and most of the pages they warmed were never opened.
 *
 * On 2026-12-06 that, with two polling loops, spent the month's hosting
 * allowance in twenty days and the host paused the site on a Sunday afternoon
 * with every venue mid shift. A tap now costs one request, made when it
 * happens. Pass `prefetch` to opt a single link back in.
 */
export default function Link({
  prefetch = false,
  ...props
}: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
