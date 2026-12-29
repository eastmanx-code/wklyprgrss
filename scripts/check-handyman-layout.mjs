// HANDYMAN layout check. Run before showing anyone a HANDYMAN screen change:
//
//   npm run check-handyman-layout
//
// It starts the app locally on port 3999 (or uses one already running there),
// opens /dev/handyman-layout as Ruben (made-up jobs, no real data), and walks each state
// on a phone and a desktop: the list, an open job, a comment, Edit, Done and
// Add. In each it measures the rules set in the HANDYMAN block of globals.css:
//
//   fields and buttons 44px tall, text 16px in from the field's left edge,
//   label 8px above its field, fields 20px apart, every field inside its card's
//   edges, and controls side by side on one row the same height.
//
// It prints every miss, saves a screenshot of each state, and exits 1 if
// anything is off. Needs Playwright with Chromium (npx playwright install
// chromium). Pass --url to check another server, e.g. a branch running elsewhere.

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch {
  console.error(
    "Needs Playwright: npm i -D playwright && npx playwright install chromium",
  );
  process.exit(2);
}
const { chromium, devices } = playwright;

const argUrl = process.argv.find((a) => a.startsWith("--url="))?.slice(6);
const PORT = 3999;
const URL = argUrl ?? `http://localhost:${PORT}/dev/handyman-layout?as=handyman`;
const OUT = join(tmpdir(), "handyman-layout");
mkdirSync(OUT, { recursive: true });

async function up(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

// Placeholder settings: the fixture page reads no data, and nothing here is
// ever submitted. Real keys in .env.local are not needed and not used.
let server = null;
if (!argUrl && !(await up(URL))) {
  server = spawn("npx", ["next", "dev", "-p", String(PORT)], {
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:1",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "x",
      SUPABASE_SERVICE_ROLE_KEY: "x",
      ADMIN_PIN: "000000",
      DEADLINE_DAY: "4",
      DEADLINE_HOUR: "16",
      SCORES_API_TOKEN: "x",
    },
    stdio: "ignore",
    detached: true,
  });
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    ready = await up(URL);
  }
  if (!ready) {
    console.error(`The app did not come up on port ${PORT}.`);
    process.kill(-server.pid);
    process.exit(2);
  }
}

// Runs in the page. Returns every miss as one line of plain words.
function measure() {
  const bad = [];
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  };
  const name = (el) =>
    (
      el.getAttribute("aria-label") ||
      el.innerText ||
      el.placeholder ||
      el.tagName
    )
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 30);
  const h = (el) => Math.round(el.getBoundingClientRect().height);

  document
    .querySelectorAll("main input.field, main select.field")
    .forEach((el) => {
      if (!vis(el)) return;
      if (h(el) !== 44)
        bad.push(`field "${name(el)}" is ${h(el)}px tall, not 44`);
      const pad = getComputedStyle(el).paddingLeft;
      if (pad !== "16px")
        bad.push(`field "${name(el)}" text sits ${pad} in, not 16px`);
    });
  document.querySelectorAll("main textarea.field").forEach((el) => {
    if (!vis(el)) return;
    const pad = getComputedStyle(el).paddingLeft;
    if (pad !== "16px")
      bad.push(`text box "${name(el)}" text sits ${pad} in, not 16px`);
  });
  document
    .querySelectorAll("main .btn, main .btn-ghost, main button[aria-pressed]")
    .forEach((el) => {
      if (!vis(el)) return;
      if (h(el) !== 44)
        bad.push(`button "${name(el)}" is ${h(el)}px tall, not 44`);
    });
  document
    .querySelectorAll("main label.label[for], main legend.label")
    .forEach((l) => {
      if (!vis(l)) return;
      const f = l.htmlFor
        ? document.getElementById(l.htmlFor)
        : l.parentElement.querySelector("button, input, select");
      if (!f || !vis(f)) return;
      const gap = Math.round(
        f.getBoundingClientRect().top - l.getBoundingClientRect().bottom,
      );
      if (gap !== 8)
        bad.push(`label "${name(l)}" sits ${gap}px above its field, not 8`);
    });
  document.querySelectorAll("main .space-y-5 > div").forEach((g) => {
    const prev = g.previousElementSibling;
    if (!prev || !vis(g) || !vis(prev)) return;
    const gap = Math.round(
      g.getBoundingClientRect().top - prev.getBoundingClientRect().bottom,
    );
    if (gap !== 20)
      bad.push(`${gap}px between fields before "${name(g)}", not 20`);
  });
  document.querySelectorAll("main section.panel").forEach((card) => {
    const head = card.querySelector("h2");
    if (!head) return;
    const L = Math.round(head.getBoundingClientRect().left);
    const R = Math.round(head.getBoundingClientRect().right);
    card
      .querySelectorAll("input.field, select.field, textarea.field")
      .forEach((f) => {
        if (!vis(f)) return;
        const r = f.getBoundingClientRect();
        const alone = !f.closest(".grid");
        if (
          (alone && Math.round(r.left) !== L) ||
          r.left < L - 1 ||
          r.right > R + 1
        ) {
          bad.push(`field "${name(f)}" is off the card's edge`);
        }
      });
  });
  document.querySelectorAll("main .grid, main .flex").forEach((row) => {
    const kids = [...row.children].filter(
      (c) => vis(c) && c.matches(".btn, .btn-ghost, select, input"),
    );
    const hs = new Set(kids.map(h));
    if (hs.size > 1)
      bad.push(`controls side by side at mixed heights ${[...hs].join("/")}px`);
  });
  return [...new Set(bad)];
}

let total = 0;
const browser = await chromium.launch();
try {
  for (const [device, opts] of [
    ["phone", { ...devices["iPhone 14"] }],
    ["desktop", { viewport: { width: 1280, height: 1000 } }],
  ]) {
    const ctx = await browser.newContext({ ...opts, colorScheme: "dark" });
    const p = await ctx.newPage();
    const job = () => p.locator("main section li");
    const states = [
      ["list", async () => {}],
      [
        "open job",
        async () => job().first().locator("button[aria-expanded]").click(),
      ],
      [
        "comment",
        async () => p.locator("main textarea").first().fill("Test comment"),
      ],
      [
        "edit",
        async () => p.locator('main button:has-text("Edit")').first().click(),
      ],
      [
        "done",
        async () => job().nth(1).locator('button:has-text("Done")').click(),
      ],
      [
        "add",
        async () => p.locator('main button:has-text("Add")').first().click(),
      ],
    ];
    await p.goto(URL, { waitUntil: "networkidle" });
    for (const [state, open] of states) {
      try {
        await open();
      } catch (e) {
        total += 1;
        console.log(
          `${device} ${state}: could not open (${e.message.split("\n")[0]})`,
        );
        continue;
      }
      await p.waitForTimeout(250);
      const bad = await p.evaluate(measure);
      total += bad.length;
      console.log(
        `${device} ${state}: ${bad.length ? bad.join(" | ") : "clean"}`,
      );
      await p.screenshot({
        path: join(OUT, `${device}-${state.replace(/\s+/g, "-")}.png`),
        fullPage: true,
      });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  if (server) process.kill(-server.pid);
}

console.log(`Screenshots: ${OUT}`);
console.log(total ? `${total} problems` : "All clean");
process.exit(total ? 1 : 0);
