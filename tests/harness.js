// Shared by the UI suites: Chrome, the fake Foundry in tests/foundry.js and its clients.
// Four clients share one world: the GM, a trusted player (Mira), a player (Aldric) and
// "away" (Elowen), who never receives live updates and is used for the offline cases.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";

export const ID = "domus-nobilium-lore-suite";
export const PICTURE = "assets/dusk.webp";
export const STORED = new RegExp("^modules/" + ID + "/storage/\\w+\\.webp$");
fs.mkdirSync("dist", { recursive: true });
export const browser = await chromium.launch({ channel: "chrome", headless: true });
// The hosted variant's storage serves every picture from a CDN host.
export const CDN_HOST = "media.hosted.test";
export async function serve(ctx) {
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.host === CDN_HOST)
      return route.fulfill({ path: PICTURE, contentType: "image/webp" });
    if (url.host !== "journal.test") return route.abort();
    const path = decodeURIComponent(url.pathname)
      .replace("/modules/" + ID + "/", "")
      .replace(/^\//, "");
    if (!path)
      return route.fulfill({
        contentType: "text/html",
        body: '<!DOCTYPE html><script type="module" src="/tests/foundry.js"></script>',
      });
    // Uploaded pictures don't exist here: they fail like a missing file would.
    if (!/^(tests|scripts|assets|styles)\//.test(path) || !fs.existsSync(path))
      return route.abort();
    return route.fulfill({ path });
  });
}
export const viewport = { width: 1440, height: 940 };
export const context = await browser.newContext({ viewport });
await serve(context);

// ---------- helpers ----------
export const pages = {},
  errors = [],
  logged = [];
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Retries a block of assertions until it passes, for state that arrives through the GM.
export async function eventually(check, timeout = 9000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() > end) throw err;
      await pause(40);
    }
  }
}
export const clean = (s) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
export const texts = async (loc) => (await loc.allTextContents()).map(clean);
export const expectText = (loc, expected) =>
  eventually(async () =>
    assert.equal(clean(await loc.textContent()), expected),
  );
export const expectContains = (loc, expected) =>
  eventually(async () =>
    assert.ok(
      clean(await loc.textContent()).includes(expected),
      `"${clean(await loc.textContent())}" lacks "${expected}"`,
    ),
  );
export const expectTexts = (loc, expected) =>
  eventually(async () => assert.deepEqual(await texts(loc), expected));
export const expectCount = (loc, n) =>
  eventually(async () => assert.equal(await loc.count(), n));
export const expectAttr = (loc, name, value) =>
  eventually(async () => assert.equal(await loc.getAttribute(name), value));
export const step = (name) => console.log("ok - " + name);

export const act = (p, name, id) =>
  p.locator(
    `[data-act="${name}"]` + (id === undefined ? "" : `[data-id="${id}"]`),
  );
export const exact = (text) =>
  new RegExp("^" + text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$");
export const titled = (p, selector, title) =>
  p
    .locator(selector)
    .filter({ has: p.locator("h2", { hasText: exact(title) }) });
export const medal = (p, title) => titled(p, ".medal", title);
export const card = (p, title) => titled(p, "#list article", title);
export const listTitles = (p) => texts(p.locator("#list article h2"));
export const heading = (p) => p.locator("main header h1");
export const sheetTitle = (p) => p.locator("#panel .sheet-head h2");
export const isFocused = (loc) =>
  loc.evaluate((el) => el.getRootNode().activeElement === el);
// Upload requests the client's FilePicker received (see tests/foundry.js).
export const uploadsOf = (p) =>
  p.evaluate(() => window.files.calls.filter((c) => c.startsWith("upload ")).length);

export async function go(p, kind) {
  await p.locator(`.rail nav [data-act="kind"][data-id="${kind}"]`).click();
  await p
    .locator(`.rail nav .kind[data-id="${kind}"][aria-current="page"]`)
    .waitFor();
}
export async function openPanel(p, button) {
  await button.click();
  await p.locator("#panel .sheet").waitFor();
}
export async function closePanel(p) {
  await p.keyboard.press("Escape");
  await p.locator("#panel").waitFor({ state: "hidden" });
}
export const open = (p, title) => openPanel(p, card(p, title).locator(".hit"));
export async function newEntry(p, title, values = {}) {
  await openPanel(p, p.locator('.toolbar [data-act="new"]'));
  await p.locator('#panel [name="title"]').fill(title);
  for (const [name, value] of Object.entries(values))
    await p.locator(`#panel [name="${name}"]`).fill(value);
}
export async function save(p) {
  await p.locator("#panel form button[type=submit]").click();
  await p.locator("#panel").waitFor({ state: "hidden" });
}

// Styled menus: a trigger button, a listbox of options and a hidden input with the value.
export const menuOf = (p, input) => p.locator(".menu", { has: p.locator(input) });
export async function choose(menu, value) {
  await menu.locator(".menu-button").click();
  await menu.locator(".menu-list").waitFor();
  await menu.locator(`[role=option][data-value="${value}"]`).click();
  await menu.locator(".menu-list").waitFor({ state: "hidden" });
}
export async function chooseByKeys(p, menu, keys) {
  await menu.locator(".menu-button").focus();
  await p.keyboard.press("ArrowDown");
  await menu.locator(".menu-list").waitFor();
  for (const key of keys) await p.keyboard.press(key);
  await p.keyboard.press("Enter");
  await menu.locator(".menu-list").waitFor({ state: "hidden" });
}

// The world as the GM holds it.
export const world = (set = pages) => set.gm.evaluate(() => window.snapshot());
export async function stored(kind, title, set = pages) {
  const key = kind === "achievement" ? "journal" : "entries-" + kind;
  return (await world(set))[key]?.entries?.find((e) => e.title === title);
}
export const folders = async () => (await world()).folders?.folders ?? [];

export async function noOverflow(p, label) {
  for (const sel of ["#page", ".shell", "main", ".toolbar", "#list"]) {
    const [scroll, client] = await p
      .locator(sel)
      .first()
      .evaluate((el) => [el.scrollWidth, el.clientWidth]);
    assert.ok(
      scroll <= client,
      `${label}: ${sel} overflows (${scroll} > ${client})`,
    );
  }
}
export async function screenshot(p, name) {
  await p.mouse.move(1, 1);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: "dist/" + name });
}

export async function boot(set, ctx, actors, query = "") {
  for (const actor of actors) {
    const p = (set[actor] = await ctx.newPage());
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => {
      errors.push(actor + ": " + e.message);
      console.error(actor, e);
    });
    // Deletes and discards ask with window.confirm.
    p.on("dialog", (d) => d.accept());
    p.on("console", (m) => {
      if (m.type() === "error") logged.push(actor + ": " + m.text());
    });
    await p.exposeFunction("publish", (msg) =>
      Promise.all(
        Object.entries(set)
          .filter(([id]) => id !== "away")
          .map(([, q]) =>
            q.evaluate(([a, m]) => window.receive(a, m), [actor, msg]),
          ),
      ),
    );
    await p.goto("https://journal.test/" + query + "#" + actor);
    await p.waitForFunction(() => window.game?.ready);
    await p.keyboard.press("j");
    await p.locator("dialog").waitFor();
  }
}
