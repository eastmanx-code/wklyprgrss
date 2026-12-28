import Link from "@/components/Link";

import { SectionNav } from "./SectionNav";
import { ThemeToggle } from "./ThemeToggle";
import { EditThisList, HelpLink } from "@/components/checklists/EditThisList";
import { LangSwitch, T } from "@/components/Lang";
import { SignOut } from "@/components/SignOut";
import { getSession, mayManage, venueOfSession } from "@/lib/session";
import { venueHasWalkthrough } from "@/lib/walkthroughs";
import { currentWeekStart, deadlineFor } from "@/lib/week";

/**
 * Persistent corner controls: where you are in the week, how to get back, help,
 * a way out, and the theme. Reachable from every screen, so no page is a dead
 * end — which was the state of the board and item pages before.
 *
 * Collapsed to a single chip, because six controls in a row had grown wide
 * enough to be the widest thing on the screen and to sit over the content on a
 * tablet. It opens on hover where there is a pointer and on a tap where there
 * isn't: a <details> gives the tap for free, and the hover is one CSS rule on
 * top. No client component, so it stays on the server like the rest of the bar.
 */
export async function CornerMenu() {
  const session = await getSession();
  const deadlineMs = deadlineFor(currentWeekStart()).getTime();

  // Home is the same door for both roles: the screen that asks which section
  // you are here for. The sections themselves are in SectionNav.
  const isAdmin = session?.role === "admin";
  const canEdit = mayManage(session);
  // Walkthroughs are the crew's to work, not just a manager's, so the link
  // shows for anyone on a venue that has one. Editing a list stays with
  // managers, which is why that door keeps its own flag below.
  const canWalkthroughs = session
    ? isAdmin || (await venueHasWalkthrough(venueOfSession(session)))
    : false;
  const home = session ? "/home" : null;

  return (
    /* Sized to its content now rather than pinned across the phone, so the
       collapsed state is genuinely small. */
    /* On a phone the disc sits at the top right of the page and scrolls away
       with it, because pinned to the bottom corner it sat on top of form
       fields and buttons. From tablet width up it stays pinned bottom right,
       where there is room beside the content. */
    <nav className="absolute top-3 right-4 z-50 sm:fixed sm:top-auto sm:bottom-4">
      <details className="ww-menu">
        {/* A filled disc, the word running around its rim. The accent is the
            button, not the lettering on it — a yellow word on a dark chip was
            the quietest thing in the corner. */}
        {/* Two lines rather than a word bent round the rim: at a size you can
            read on a phone, curved type needed a disc half again as big. The
            accent is the button itself, not the lettering on it. */}
        <summary className="bg-warn text-on-warn grid size-12 shrink-0 place-items-center sm:size-16 rounded-full leading-none shadow-[0_0_0_4px_var(--color-paper)]">
          <span className="text-center text-[11px] leading-none font-medium tracking-[0.08em] whitespace-nowrap">
            Menu
          </span>
          <span className="sr-only">Menu</span>
        </summary>

        {/* In flow beside the button, not laid over it. Absolute, it covered the
            only control that could close it again — which is why the menu
            opened and then never shut. */}
        <div className="border-card-border bg-surface/90 ww-menu-items rounded-[8px] border backdrop-blur-md">
          {/* Group one: where to go. Home, then the sections, with only the
              controls of the one you are standing in. The weekly deadline used
              to sit on every screen, which is the site telling a closer at one
              in the morning about Thursday at four; it stays inside the week. */}
          {home ? (
            <Link href={home} className="btn-ghost">
              <T en="Home" es="Inicio" />
            </Link>
          ) : null}

          {session ? (
            <SectionNav
              isAdmin={isAdmin}
              canWalkthroughs={canWalkthroughs}
              canTasks={canEdit}
              canHandyman
              deadlineMs={deadlineMs}
            />
          ) : null}

          {/* Group two: settings. Edit this list where you are on one, help,
              language, theme. Edit is managers only, like the link at the foot
              of a list: the crew holding the venue code off the QR by the rack
              were being offered a door that refuses them. */}
          {session ? <span className="bg-card-border h-6 w-px" aria-hidden /> : null}

          {canEdit ? <EditThisList /> : null}

          <HelpLink />

          {/* Language and theme on one row: the language pair fills it and the
              theme sits as a square at the end, rather than the toggle alone on
              an empty line below. */}
          <div className="ww-menu-row">
            <LangSwitch />
            <ThemeToggle />
          </div>

          {/* Group three: the way out, at the foot where a reader expects it. */}
          {session ? (
            <>
              <span className="bg-card-border h-6 w-px" aria-hidden />
              <SignOut className="btn-ghost">
                <T en="Sign out" es="Cerrar sesión" />
              </SignOut>
            </>
          ) : null}
        </div>
      </details>
    </nav>
  );
}
