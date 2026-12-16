// End-to-end UI test against the fake Foundry in tests/foundry.js.
// Four clients share one world: the GM, a trusted player (Mira), a player (Aldric) and
// "away" (Elowen), who never receives live updates and is used for the offline cases.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";

const ID = "domus-nobilium-lore-suite";
const FIXTURES = "tests/fixtures/export";
const PICTURE = "assets/dusk.webp";
const STORED = new RegExp("^modules/" + ID + "/storage/\\w+\\.webp$");
const RAIL = {
  en: [
    "Achievements",
    "NPCs",
    "Factions",
    "Pantheons",
    "Places",
    "Theories",
    "Preludes",
    "Chronicles",
  ],
  pt: [
    "Conquistas",
    "PNJs",
    "Facções",
    "Panteões",
    "Locais",
    "Teorias",
    "Prelúdios",
    "Crônicas",
  ],
};
const MSG = {
  remote:
    "Only the GM and trusted players can add web images. Upload the image or use a Foundry path.",
  offline: "No GM is connected. You can read, but changes can't be saved.",
  retry: "Your draft is still here. Try again when a GM reconnects.",
  nothing: "Nothing new to import with these choices.",
  uploadFailed:
    "The picture was not saved: Foundry's file storage did not accept the upload. The browser console (F12) shows why.",
};

fs.mkdirSync("dist", { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
// The hosted variant's storage serves every picture from a CDN host.
const CDN_HOST = "media.hosted.test";
async function serve(ctx) {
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
    // Imported and uploaded pictures don't exist here: they fail like a missing file would.
    if (!/^(tests|scripts|assets|styles)\//.test(path) || !fs.existsSync(path))
      return route.abort();
    return route.fulfill({ path });
  });
}
const viewport = { width: 1440, height: 940 };
const context = await browser.newContext({ viewport });
await serve(context);

// ---------- helpers ----------
const pages = {},
  errors = [],
  logged = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Retries a block of assertions until it passes, for state that arrives through the GM.
async function eventually(check, timeout = 9000) {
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
const clean = (s) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
const texts = async (loc) => (await loc.allTextContents()).map(clean);
const expectText = (loc, expected) =>
  eventually(async () =>
    assert.equal(clean(await loc.textContent()), expected),
  );
const expectContains = (loc, expected) =>
  eventually(async () =>
    assert.ok(
      clean(await loc.textContent()).includes(expected),
      `"${clean(await loc.textContent())}" lacks "${expected}"`,
    ),
  );
const expectTexts = (loc, expected) =>
  eventually(async () => assert.deepEqual(await texts(loc), expected));
const expectCount = (loc, n) =>
  eventually(async () => assert.equal(await loc.count(), n));
const expectAttr = (loc, name, value) =>
  eventually(async () => assert.equal(await loc.getAttribute(name), value));
const step = (name) => console.log("ok - " + name);

const act = (p, name, id) =>
  p.locator(
    `[data-act="${name}"]` + (id === undefined ? "" : `[data-id="${id}"]`),
  );
const exact = (text) =>
  new RegExp("^" + text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$");
const titled = (p, selector, title) =>
  p
    .locator(selector)
    .filter({ has: p.locator("h2", { hasText: exact(title) }) });
const medal = (p, title) => titled(p, ".medal", title);
const card = (p, title) => titled(p, "#list article", title);
const listTitles = (p) => texts(p.locator("#list article h2"));
const heading = (p) => p.locator("main header h1");
const sheetTitle = (p) => p.locator("#panel .sheet-head h2");
const isFocused = (loc) =>
  loc.evaluate((el) => el.getRootNode().activeElement === el);
// Upload requests the client's FilePicker received (see tests/foundry.js).
const uploadsOf = (p) =>
  p.evaluate(() => window.files.calls.filter((c) => c.startsWith("upload ")).length);

async function go(p, kind) {
  await p.locator(`.rail nav [data-act="kind"][data-id="${kind}"]`).click();
  await p
    .locator(`.rail nav .kind[data-id="${kind}"][aria-current="page"]`)
    .waitFor();
}
async function openPanel(p, button) {
  await button.click();
  await p.locator("#panel .sheet").waitFor();
}
async function closePanel(p) {
  await p.keyboard.press("Escape");
  await p.locator("#panel").waitFor({ state: "hidden" });
}
const open = (p, title) => openPanel(p, card(p, title).locator(".hit"));
async function newEntry(p, title, values = {}) {
  await openPanel(p, p.locator('.toolbar [data-act="new"]'));
  await p.locator('#panel [name="title"]').fill(title);
  for (const [name, value] of Object.entries(values))
    await p.locator(`#panel [name="${name}"]`).fill(value);
}
async function save(p) {
  await p.locator("#panel form button[type=submit]").click();
  await p.locator("#panel").waitFor({ state: "hidden" });
}

// Styled menus: a trigger button, a listbox of options and a hidden input with the value.
const menuOf = (p, input) => p.locator(".menu", { has: p.locator(input) });
async function choose(menu, value) {
  await menu.locator(".menu-button").click();
  await menu.locator(".menu-list").waitFor();
  await menu.locator(`[role=option][data-value="${value}"]`).click();
  await menu.locator(".menu-list").waitFor({ state: "hidden" });
}
async function chooseByKeys(p, menu, keys) {
  await menu.locator(".menu-button").focus();
  await p.keyboard.press("ArrowDown");
  await menu.locator(".menu-list").waitFor();
  for (const key of keys) await p.keyboard.press(key);
  await p.keyboard.press("Enter");
  await menu.locator(".menu-list").waitFor({ state: "hidden" });
}

// The world as the GM holds it.
const world = (set = pages) => set.gm.evaluate(() => window.snapshot());
async function stored(kind, title, set = pages) {
  const key = kind === "achievement" ? "journal" : "entries-" + kind;
  return (await world(set))[key]?.entries?.find((e) => e.title === title);
}
const folders = async () => (await world()).folders?.folders ?? [];

async function noOverflow(p, label) {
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
async function screenshot(p, name) {
  await p.mouse.move(1, 1);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: "dist/" + name });
}

// ---------- sections ----------
async function shell() {
  const { gm, trusted, player } = pages;
  for (const p of [gm, trusted, player]) {
    assert.deepEqual(await texts(p.locator(".rail nav .kind > span")), RAIL.en);
    assert.deepEqual(await texts(p.locator(".rail nav > .group")), [
      "Entities",
      "Lore",
    ]);
  }
  await player.bringToFront();
  for (const [kind, title, eyebrow] of [
    ["npc", "NPCs", "Entities"],
    ["faction", "Factions", "Entities"],
    ["pantheon", "Pantheons", "Entities"],
    ["place", "Places", "Entities"],
    ["theory", "Theories", "Lore"],
    ["prelude", "Preludes", "Lore"],
    ["chronicle", "Chronicles", "Lore"],
    ["achievement", "Achievements", ""],
  ]) {
    await go(player, kind);
    await expectText(heading(player), title);
    assert.equal(
      clean(
        await player
          .locator("main .eyebrow")
          .textContent()
          .catch(() => ""),
      ),
      eyebrow,
    );
    assert.equal(await player.locator(".rail nav .kind.selected").count(), 1);
  }
  // Players can't create achievements; trusted players can. Only the GM imports.
  assert.equal(await act(player, "new").count(), 0);
  await expectText(
    trusted.locator('.toolbar [data-act="new"]'),
    "New achievement",
  );
  await go(player, "npc");
  await expectText(player.locator('.toolbar [data-act="new"]'), "New NPC");
  await go(player, "achievement");
  assert.equal(await gm.locator('.top-actions [data-act="import"]').count(), 1);
  for (const p of [trusted, player])
    assert.equal(await act(p, "import").count(), 0);
  await openPanel(player, act(player, "settings"));
  await expectText(sheetTitle(player), "Settings");
  assert.equal(await act(player, "import").count(), 0);
  assert.equal(await act(player, "export").count(), 0);
  await closePanel(player);
  await noOverflow(player, "1440 empty");
  step("shell: rail, kinds, permissions");
}

async function achievements() {
  const { gm, trusted, player } = pages;
  await gm.bringToFront();
  await expectText(act(gm, "starter"), "Add 9 starter achievements");
  await act(gm, "starter").click();
  for (const p of [gm, trusted, player])
    await expectCount(p.locator(".medal"), 9);
  await expectText(
    gm.locator(".rail nav .kind[data-id=achievement] small"),
    "0/9",
  );

  // The GM grants by clicking a player's portrait on the medal.
  const face = medal(gm, "Dragonheart").locator(
    'button.face[data-user="player"]',
  );
  await expectAttr(face, "aria-pressed", "false");
  assert.match(
    await face.getAttribute("aria-label"),
    /^Aldric: not yet — click to grant$/,
  );
  await face.click();
  await expectAttr(face, "aria-pressed", "true");
  await expectCount(player.locator(".medal.won"), 1);
  await medal(player, "Dragonheart")
    .locator('.face.on[aria-label^="Aldric: unlocked"]')
    .waitFor();
  const toast = player.locator("dialog .alerts > div", {
    hasText: "Achievement unlocked",
  });
  await toast.waitFor();
  await expectContains(toast, "Dragonheart");
  await medal(trusted, "Dragonheart")
    .locator('.face.on[aria-label^="Aldric: unlocked"]')
    .waitFor();
  assert.equal(
    await trusted.locator(".medal.won").count(),
    0,
    "Mira doesn't hold it",
  );
  assert.equal(
    await trusted.locator(".alerts > div").count(),
    0,
    "no toast for Mira",
  );
  for (const p of [gm, trusted, player])
    await expectText(medal(p, "Dragonheart").locator(".tally"), "1/3");

  // Faces are plain pictures for everyone but the GM, and clicking them does nothing.
  for (const p of [trusted, player]) {
    assert.equal(await p.locator(".medal button.face").count(), 0);
    assert.equal(await act(p, "toggle").count(), 0);
  }
  await medal(trusted, "First Blood")
    .locator('.face[aria-label^="Aldric"]')
    .click();
  assert.ok(await trusted.locator("#panel").isHidden());
  assert.equal((await stored("achievement", "First Blood")).awards.length, 0);

  // Progress by player and in the index.
  await expectText(
    player.locator('.roster .who[data-id="player"] small'),
    "1 / 9",
  );
  await expectText(gm.locator('.roster .who[data-id="party"] small'), "1 / 9");
  await expectText(gm.locator('.roster .who[data-id="player"] small'), "1 / 9");
  await expectText(
    gm.locator('.roster .who[data-id="trusted"] small'),
    "0 / 9",
  );
  await expectText(
    gm.locator(".rail nav .kind[data-id=achievement] small"),
    "1/9",
  );
  await expectText(
    player.locator(".rail nav .kind[data-id=achievement] small"),
    "1/9",
  );
  await expectText(
    trusted.locator(".rail nav .kind[data-id=achievement] small"),
    "0/9",
  );
  await gm.locator('.roster .who[data-id="trusted"]').click();
  await expectAttr(
    gm.locator('.roster .who[data-id="trusted"]'),
    "aria-pressed",
    "true",
  );
  await expectCount(gm.locator(".medal.won"), 0);
  await gm.locator('.roster .who[data-id="party"]').click();
  await expectCount(gm.locator(".medal.won"), 1);

  // Filters.
  await player.bringToFront();
  for (const [filter, n] of [
    ["earned", 1],
    ["locked", 8],
    ["all", 9],
  ]) {
    await act(player, "filter", filter).click();
    await expectAttr(act(player, "filter", filter), "aria-pressed", "true");
    await expectCount(player.locator(".medal"), n);
  }
  await act(player, "filter", "earned").click();
  await expectTexts(player.locator("#list .medal h2"), ["Dragonheart"]);
  await act(player, "filter", "all").click();

  // Clicking again takes it back.
  await gm.bringToFront();
  await face.click();
  await expectAttr(face, "aria-pressed", "false");
  await expectCount(player.locator(".medal.won"), 0);
  await medal(player, "Dragonheart")
    .locator('.face[aria-label^="Aldric: not yet"]')
    .waitFor();
  await expectText(
    player.locator('.roster .who[data-id="player"] small'),
    "0 / 9",
  );
  await expectText(
    gm.locator(".rail nav .kind[data-id=achievement] small"),
    "0/9",
  );
  // Granted again, plus one for Mira.
  await face.click();
  await expectAttr(face, "aria-pressed", "true");
  const mira = medal(gm, "First Blood").locator(
    'button.face[data-user="trusted"]',
  );
  await mira.click();
  await expectAttr(mira, "aria-pressed", "true");
  await trusted
    .locator("dialog .alerts > div", { hasText: "First Blood" })
    .waitFor();
  await expectCount(player.locator(".medal.won"), 1);
  await expectText(gm.locator('.roster .who[data-id="party"] small'), "2 / 9");

  // "/" jumps to search.
  await act(gm, "favorites").focus();
  await gm.keyboard.press("/");
  assert.ok(await isFocused(gm.locator("#search")), "/ focuses search");
  await gm.keyboard.type("dragon");
  await expectTexts(gm.locator("#list .medal h2"), ["Dragonheart"]);
  await gm.locator("#search").fill("");
  await expectCount(gm.locator(".medal"), 9);
  await screenshot(gm, "ui-achievements.png");
  step("achievements: grant, revoke, roster, filters, search");
}

async function importJournals() {
  const { gm, trusted, player } = pages;
  await gm.bringToFront();
  await openPanel(gm, gm.locator('.top-actions [data-act="import"]'));
  await expectText(sheetTitle(gm), "Import journals");
  await gm.locator("#panel .dropzone").waitFor();
  await expectText(act(gm, "pickDir"), "Choose exported folder");
  await gm.locator("#importDir").setInputFiles(FIXTURES);
  await gm.locator("form.plan").waitFor();
  await expectContains(
    gm.locator("form.plan .found"),
    "Journals: 6 · Pages: 8",
  );
  await expectText(
    gm.locator("#panel .warn"),
    "Files left out because they aren't Foundry journal exports: 1",
  );
  assert.deepEqual(await texts(gm.locator("form.plan tr.path th")), [
    "Histórias dos Jogadores",
    "Mundo e Lore",
    "Pessoas e Facções",
  ]);
  const plan = () =>
    gm
      .locator("form.plan tbody tr:not(.path)")
      .evaluateAll((rows) =>
        Object.fromEntries(
          rows.map((r) => [
            r.querySelector("td b").textContent,
            r.querySelector('input[name^="target:"]').value,
          ]),
        ),
      );
  assert.deepEqual(await plan(), {
    "Prelúdio dos Jogadores": "prelude",
    Teorias: "theory",
    Locations: "place",
    Maps: "place",
    NPCs: "npc",
    Organizations: "faction",
  });
  const row = (name) =>
    gm
      .locator("form.plan tbody tr")
      .filter({ has: gm.locator("td > b", { hasText: exact(name) }) });
  assert.equal(
    await row("NPCs")
      .locator('[role=option][data-value="skip"]')
      .getAttribute("data-label"),
    "Don't import",
  );
  // The page players can't see stays out unless asked for.
  await expectText(row("NPCs").locator("td small"), "Hidden from players: 1");
  await expectText(row("NPCs").locator("td.num"), "1");
  const summary = gm.locator("#importSummary");
  await expectText(
    summary,
    "Will create up to 1 Preludes, 1 Theories, 3 Places, 1 NPCs, 1 Factions",
  );
  await gm.locator("#hidden").check();
  await expectText(row("NPCs").locator("td.num"), "2");
  assert.equal(await row("NPCs").locator("td small").count(), 0);
  await expectText(
    summary,
    "Will create up to 1 Preludes, 1 Theories, 3 Places, 2 NPCs, 1 Factions",
  );
  await gm.locator("#hidden").uncheck();
  await expectText(
    summary,
    "Will create up to 1 Preludes, 1 Theories, 3 Places, 1 NPCs, 1 Factions",
  );

  // Row menus: skip by click, Escape closes only the menu, restore by keyboard.
  const theories = row("Teorias").locator(".menu");
  await choose(theories, "skip");
  await eventually(async () =>
    assert.match(await row("Teorias").getAttribute("class"), /\boff\b/),
  );
  assert.ok(
    await row("Teorias").locator('input[name^="folder:"]').isDisabled(),
  );
  await expectText(
    summary,
    "Will create up to 1 Preludes, 3 Places, 1 NPCs, 1 Factions",
  );
  await theories.locator(".menu-button").click();
  await theories.locator(".menu-list").waitFor();
  await gm.keyboard.press("Escape");
  await theories.locator(".menu-list").waitFor({ state: "hidden" });
  assert.ok(
    await gm.locator("form.plan").isVisible(),
    "Escape keeps the import open",
  );
  assert.ok(
    await isFocused(theories.locator(".menu-button")),
    "focus returns to the trigger",
  );
  // skip → npc → faction → pantheon → place → theory
  await chooseByKeys(gm, theories, [
    "ArrowDown",
    "ArrowDown",
    "ArrowDown",
    "ArrowDown",
    "ArrowDown",
  ]);
  assert.equal((await plan()).Teorias, "theory");
  await expectText(
    summary,
    "Will create up to 1 Preludes, 1 Theories, 3 Places, 1 NPCs, 1 Factions",
  );
  await screenshot(gm, "ui-import.png");

  await gm.locator("form.plan button[type=submit]").click();
  await gm.locator("#panel .import.done").waitFor();
  await expectText(
    gm.locator("#panel .import.done .lede"),
    "Import finished. Entries created: 6.",
  );
  const tally = await gm
    .locator("#panel .tally-list li")
    .evaluateAll((items) =>
      Object.fromEntries(
        items.map((li) => [
          li.querySelector("button").textContent.trim(),
          li.querySelector("b").textContent,
        ]),
      ),
    );
  assert.deepEqual(tally, {
    Preludes: "1",
    Theories: "1",
    Places: "2",
    NPCs: "1",
    Factions: "1",
  });
  const notes = await texts(gm.locator("#panel .import.done ul.notes li"));
  assert.ok(
    notes.includes("Hidden from players, left out: 1"),
    notes.join(" | "),
  );
  assert.ok(
    notes.includes("Images with addresses that can't be shown here: 1"),
    notes.join(" | "),
  );
  await act(gm, "goto", "npc").click();
  await gm.locator("#panel").waitFor({ state: "hidden" });
  await expectText(heading(gm), "NPCs");
  await expectTexts(gm.locator("#list article h2"), ["Yara Venn"]);

  // The NPC: dead marker, Simple Quest facts, secrets stripped, links followed.
  await player.bringToFront();
  await go(player, "npc");
  await eventually(async () =>
    assert.match(
      await card(player, "Yara Venn").getAttribute("class"),
      /\bdead\b/,
    ),
  );
  await card(player, "Yara Venn").locator(".died").waitFor();
  await open(player, "Yara Venn");
  const facts = await player
    .locator("#panel dl.facts > div")
    .evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((r) => [
          r.querySelector("dt").textContent,
          r.querySelector("dd").textContent,
        ]),
      ),
    );
  assert.deepEqual(facts, {
    "Role or occupation": "Capitã do porto",
    Affiliation: "Ordem da Brasa",
  });
  await expectText(player.locator("#panel .tag.dead"), "Dead");
  const prose = clean(await player.locator("#panel .prose").textContent());
  assert.ok(prose.includes("Comandou o porto por vinte anos."), prose);
  assert.ok(prose.includes("Idade: 41"), prose);
  assert.ok(!prose.includes("GM only"), "secret section stripped");
  await player
    .locator("#panel .prose button.link", { hasText: "Ordem da Brasa" })
    .click();
  await expectText(sheetTitle(player), "Ordem da Brasa");
  await expectContains(player.locator("#panel dl.facts"), "Ancião Tor");
  await player.locator('#panel [aria-label="Back to Yara Venn"]').click();
  await expectText(sheetTitle(player), "Yara Venn");
  await closePanel(player);

  // A map with a place's name joins that place.
  await go(player, "place");
  await expectTexts(player.locator("#list article h2"), [
    "Continente",
    "Porto Cinza",
  ]);
  await open(player, "Porto Cinza");
  await expectContains(player.locator("#panel dl.facts"), "Costa Cinza");
  const sections = await texts(player.locator("#panel .prose h3"));
  assert.deepEqual(sections, ["Na campanha", "Points of interest"]);
  const points = await texts(player.locator("#panel .prose li"));
  assert.ok(points.includes("Farol — Aceso toda noite."), points.join(" | "));
  assert.ok(
    !points.some((p) => p.includes("Esconderijo")),
    "hidden marker left out",
  );
  assert.equal(
    (await stored("place", "Porto Cinza")).image,
    "worlds/test/maps/porto-cinza.webp",
  );
  await closePanel(player);
  await go(player, "achievement");

  // Importing the same folder again adds nothing.
  await gm.bringToFront();
  await openPanel(gm, gm.locator('.top-actions [data-act="import"]'));
  await gm.locator("#importDir").setInputFiles(FIXTURES);
  await gm.locator("form.plan").waitFor();
  await expectText(
    row("NPCs").locator("td small").first(),
    "Already imported: 1",
  );
  await expectText(
    row("Locations").locator("td small").first(),
    "Already imported: 1",
  );
  // The map page merged into "Porto Cinza" counts as imported too, so nothing is new.
  await expectText(row("Maps").locator("td small").first(), "Already imported: 2");
  await expectText(summary, "Pick where at least one journal goes.");
  await gm.locator("form.plan button[type=submit]").click();
  await expectText(gm.locator("#panel [role=alert]"), MSG.nothing);
  assert.equal(await gm.locator("#panel .import.done").count(), 0);
  // This world's journals.
  await act(gm, "pickWorld").click();
  await expectContains(gm.locator("form.plan .found"), "This world");
  assert.deepEqual(await plan(), { História: "chronicle" });
  await expectTexts(gm.locator("form.plan tr.path th"), ["Diário / Mundo"]);
  await closePanel(gm);
  for (const p of [trusted, player])
    assert.equal(await act(p, "import").count(), 0);
  step(
    "import: plan, hidden pages, result, conversions, re-import, world journals",
  );
}

async function foldersAndMenus() {
  const { gm, player } = pages;
  const tree = gm.locator(".rail nav .tree");
  const folderRow = (name) =>
    tree
      .locator('[data-act="folder"]')
      .filter({ has: gm.locator("span", { hasText: exact(name) }) });
  await gm.bringToFront();
  await go(gm, "npc");
  await expectAttr(tree, "aria-label", "NPCs folders");
  assert.equal(await tree.locator('[data-act="folder"]').count(), 0);

  await openPanel(gm, tree.locator('[data-act="newFolder"]'));
  await expectText(sheetTitle(gm), "New folder · NPCs");
  await gm.locator('#panel [name="name"]').fill("Allies");
  await save(gm);
  await folderRow("Allies").waitFor();
  const allies = (await folders()).find((f) => f.name === "Allies");
  assert.equal(allies.kind, "npc");
  await expectText(
    tree.locator('[data-act="folder"][data-id="none"]'),
    "No folder1",
  );
  // Folders belong to their kind.
  await go(gm, "faction");
  await expectAttr(tree, "aria-label", "Factions folders");
  assert.equal(await tree.locator('[data-act="folder"]').count(), 0);
  await go(gm, "prelude");
  await expectTexts(tree.locator('[data-act="folder"] > span'), [
    "Prelúdio dos Jogadores",
    "No folder",
  ]);
  await go(gm, "npc");

  // Drag a card onto the folder.
  const yara = (await stored("npc", "Yara Venn")).id;
  await gm
    .locator(`[data-drag="${yara}"]`)
    .dragTo(tree.locator(`[data-drop="${allies.id}"]`));
  await eventually(async () =>
    assert.equal((await stored("npc", "Yara Venn")).folder, allies.id),
  );
  await expectText(folderRow("Allies").locator("small"), "1");
  await folderRow("Allies").click();
  await expectText(heading(gm), "Allies");
  await expectText(gm.locator("main .eyebrow"), "Entities / NPCs");
  await gm.locator('.rail nav .kind.parent[data-id="npc"]').waitFor();
  await expectTexts(gm.locator("#list article h2"), ["Yara Venn"]);
  await tree.locator('[data-act="folder"][data-id="none"]').click();
  await expectText(gm.locator("#list .empty h2"), "This folder is empty");

  // A new entry starts in the selected folder. Form menus: attitude and folder.
  await folderRow("Allies").click();
  await newEntry(gm, "Brother Anselm", { occupation: "Abbot" });
  const relation = gm.locator("#panel .pick-relation .menu");
  const folder = gm.locator("#panel .pick-folder .menu");
  assert.equal(await folder.locator("input").inputValue(), allies.id);
  await relation.locator(".menu-button").click();
  await relation.locator(".menu-list").waitFor();
  await gm.keyboard.press("Escape");
  await relation.locator(".menu-list").waitFor({ state: "hidden" });
  assert.ok(
    await gm.locator("#panel form.editor").isVisible(),
    "Escape keeps the form open",
  );
  await choose(relation, "enemy");
  await expectText(relation.locator(".menu-value"), "Enemy");
  await choose(folder, "");
  await expectText(folder.locator(".menu-value"), "No folder");
  await save(gm);
  let anselm = await stored("npc", "Brother Anselm");
  assert.equal(anselm.relation, "enemy");
  assert.equal(anselm.folder, "");
  assert.equal(anselm.occupation, "Abbot");

  // Move from the entry page; then the GM hands it to a player through the author menu.
  await go(gm, "npc");
  await open(gm, "Brother Anselm");
  await choose(menuOf(gm, "#move"), allies.id);
  await eventually(async () =>
    assert.equal((await stored("npc", "Brother Anselm")).folder, allies.id),
  );
  await expectText(menuOf(gm, "#move").locator(".menu-value"), "Allies");
  await expectText(folderRow("Allies").locator("small"), "2");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  await choose(gm.locator("#panel .pick-author .menu"), "player");
  await save(gm);
  anselm = await stored("npc", "Brother Anselm");
  assert.equal(anselm.author, "player");
  assert.equal(anselm.folder, allies.id, "editing keeps the folder");

  // A player's form has no author menu; attitude chosen by keyboard.
  await player.bringToFront();
  await go(player, "npc");
  await newEntry(player, "Zora");
  assert.equal(await player.locator("#panel .pick-author").count(), 0);
  await chooseByKeys(player, player.locator("#panel .pick-relation .menu"), [
    "ArrowUp",
  ]);
  await expectText(
    player.locator("#panel .pick-relation .menu-value"),
    "Allied",
  );
  await save(player);
  assert.equal((await stored("npc", "Zora")).relation, "allied");
  await open(player, "Brother Anselm");
  await player.locator('#panel [data-act="edit"]').waitFor();
  await closePanel(player);
  await open(player, "Yara Venn");
  assert.equal(await player.locator('#panel [data-act="edit"]').count(), 0);
  await closePanel(player);

  // Toolbar filter and sort menus.
  await gm.bringToFront();
  await go(gm, "npc");
  await expectTexts(gm.locator("#list article h2"), [
    "Brother Anselm",
    "Yara Venn",
    "Zora",
  ]);
  const filter = menuOf(gm, "#filter");
  await choose(filter, "dead");
  await expectTexts(gm.locator("#list article h2"), ["Yara Venn"]);
  await expectText(filter.locator(".menu-value"), "Dead");
  assert.ok(
    await isFocused(filter.locator(".menu-button")),
    "focus stays on the filter",
  );
  // dead → enemy
  await chooseByKeys(gm, filter, ["ArrowUp"]);
  await expectTexts(gm.locator("#list article h2"), ["Brother Anselm"]);
  await choose(filter, "all");
  const sort = menuOf(gm, "#sort");
  await expectText(sort.locator(".menu-value"), "A–Z");
  await choose(sort, "recent");
  await expectTexts(gm.locator("#list article h2"), [
    "Zora",
    "Brother Anselm",
    "Yara Venn",
  ]);
  await sort.locator(".menu-button").click();
  await gm.keyboard.press("Escape");
  await sort.locator(".menu-list").waitFor({ state: "hidden" });
  assert.ok(
    await gm.locator("dialog").isVisible(),
    "Escape on a menu keeps the journal open",
  );
  await choose(sort, "title");
  await screenshot(gm, "ui-folders.png");

  // Rename and delete.
  await folderRow("Allies").click();
  await openPanel(gm, act(gm, "renameFolder", allies.id));
  await expectText(sheetTitle(gm), "Rename folder");
  assert.equal(await gm.locator('#panel [name="name"]').inputValue(), "Allies");
  await gm.locator('#panel [name="name"]').fill("Friends");
  await save(gm);
  await folderRow("Friends").waitFor();
  assert.equal(await folderRow("Allies").count(), 0);
  await folderRow("Friends").click();
  await expectText(heading(gm), "Friends");
  await expectText(
    tree.locator('[data-act="folder"][data-id="none"] small'),
    "1",
  );
  await act(gm, "removeFolder", allies.id).click();
  await expectText(heading(gm), "NPCs");
  await expectCount(tree.locator('[data-act="folder"]'), 0);
  for (const title of ["Yara Venn", "Brother Anselm"])
    assert.equal(
      (await stored("npc", title)).folder,
      "",
      title + " is unfiled",
    );
  assert.ok(!(await folders()).some((f) => f.kind === "npc"));
  step(
    "folders and menus: tree, drag, move, author, filter, sort, rename, delete",
  );
}

async function theories() {
  const { gm, trusted, player } = pages;
  const T = "The bell tolls twice";
  await trusted.bringToFront();
  await go(trusted, "theory");
  await newEntry(trusted, T, {
    body: "Someone rings the abbey bell at midnight.",
  });
  await save(trusted);
  await player.bringToFront();
  await go(player, "theory");
  const vote = (p) => card(p, T).locator('[data-act="vote"]');
  await vote(player).waitFor();
  await vote(player).click();
  await expectAttr(vote(player), "aria-pressed", "true");
  await expectText(vote(player).locator("b"), "1");
  await expectText(vote(trusted).locator("b"), "1");
  await expectAttr(vote(trusted), "aria-pressed", "false");
  await vote(trusted).click();
  await expectText(vote(player).locator("b"), "2");
  // Most votes first.
  await expectTexts(player.locator("#list article h2"), [T, "O farol mente"]);

  // Comments: everyone may delete their own, the GM may delete any.
  await open(player, T);
  await player.locator("#comment").fill("I heard it too.");
  await player.locator("#panel form.reply button[type=submit]").click();
  const comment = (p, text) => p.locator("#panel .comment", { hasText: text });
  await comment(player, "I heard it too.").waitFor();
  assert.equal(await player.locator("#comment").inputValue(), "");
  await comment(player, "I heard it too.")
    .locator('[data-act="removeComment"]')
    .waitFor();
  await open(trusted, T);
  await comment(trusted, "I heard it too.").waitFor();
  assert.equal(
    await comment(trusted, "I heard it too.")
      .locator('[data-act="removeComment"]')
      .count(),
    0,
  );
  await trusted.locator("#comment").fill("Twice, at midnight.");
  await trusted.locator("#panel form.reply button[type=submit]").click();
  await comment(trusted, "Twice, at midnight.")
    .locator('[data-act="removeComment"]')
    .waitFor();
  await gm.bringToFront();
  await go(gm, "theory");
  await open(gm, T);
  await expectCount(gm.locator('#panel [data-act="removeComment"]'), 2);
  await player.bringToFront();
  await comment(player, "Twice, at midnight.").waitFor();
  await comment(player, "I heard it too.")
    .locator('[data-act="removeComment"]')
    .click();
  await expectCount(player.locator("#panel .comment"), 1);
  await expectCount(comment(trusted, "I heard it too."), 0);
  await expectText(trusted.locator("#panel .discussion h3 .count"), "1");

  // The GM's call: verdict and hot or cold.
  assert.equal(await player.locator("#panel .judge").count(), 0);
  assert.equal(
    (await act(player, "verdict").count()) +
      (await act(player, "heat").count()),
    0,
  );
  await gm.bringToFront();
  await gm.locator("#panel .judge").waitFor();
  await expectAttr(act(gm, "verdict", "open"), "aria-pressed", "true");
  await expectAttr(act(gm, "heat", ""), "aria-pressed", "true");
  await act(gm, "verdict", "confirmed").click();
  await expectAttr(act(gm, "verdict", "confirmed"), "aria-pressed", "true");
  await act(gm, "heat", "hot").click();
  await expectAttr(act(gm, "heat", "hot"), "aria-pressed", "true");
  await expectAttr(act(gm, "heat", ""), "aria-pressed", "false");
  await player.bringToFront();
  const note = player.locator("#panel .heat-note.hot");
  await note.waitFor();
  await expectText(note.locator("b"), "Hot");
  await expectText(note.locator("span"), "You're onto something.");
  await expectText(player.locator("#panel .tag.confirmed"), "Confirmed");
  assert.equal(await player.locator("#panel .judge").count(), 0);
  await screenshot(player, "ui-theory.png");
  await closePanel(player);
  await expectText(card(player, T).locator(".tag.heat.hot"), "Hot");
  await expectText(card(player, T).locator(".tag.confirmed"), "Confirmed");
  await closePanel(trusted);
  await closePanel(gm);

  // Filter by heat: click for Hot, keyboard (End) for Cold.
  const filter = menuOf(player, "#filter");
  await choose(filter, "hot");
  await expectTexts(player.locator("#list article h2"), [T]);
  await chooseByKeys(player, filter, ["End"]);
  assert.equal(await player.locator("#filter").inputValue(), "cold");
  await expectText(player.locator("#list .empty h2"), "No matches");
  await act(player, "reset").click();
  await expectCount(player.locator("#list article"), 2);
  await choose(menuOf(player, "#sort"), "title");
  await expectTexts(player.locator("#list article h2"), ["O farol mente", T]);
  step("theories: votes, comments, verdict, heat, filters");
}

async function lore() {
  const { player } = pages;
  await player.bringToFront();
  await go(player, "prelude");
  const yara = (await stored("npc", "Yara Venn")).id;
  await newEntry(player, "Arrival");
  const area = player.locator("#panel [data-rich]");
  await area.fill(`At the harbour\nThe bells\nDawn\nMet [Yara](@${yara}).`);
  const select = (from, to) =>
    area.evaluate((el, [a, b]) => el.setSelectionRange(a, b), [from, to]);
  await select(0, 0);
  await act(player, "heading").click();
  let value = await area.inputValue();
  const bells = value.indexOf("The bells");
  await select(bells, bells);
  await act(player, "list").click();
  value = await area.inputValue();
  const dawn = value.indexOf("Dawn");
  await select(dawn, dawn + 4);
  await act(player, "bold").click();
  assert.equal(
    await area.inputValue(),
    `## At the harbour\n• The bells\n**Dawn**\nMet [Yara](@${yara}).`,
  );
  await act(player, "preview").click();
  const preview = player.locator("#panel #preview");
  await preview.waitFor();
  await expectText(preview.locator("h3"), "At the harbour");
  await expectText(preview.locator("ul li"), "The bells");
  await expectText(preview.locator("strong"), "Dawn");
  await expectText(preview.locator("button.link"), "Yara");
  assert.ok(
    await act(player, "bold").isDisabled(),
    "tools pause while previewing",
  );
  await expectText(act(player, "preview"), "Write");
  await act(player, "preview").click();
  await area.waitFor();
  await save(player);

  // Links between entries, and back.
  await open(player, "Arrival");
  await player
    .locator("#panel .prose button.link", { hasText: "Yara" })
    .click();
  await expectText(sheetTitle(player), "Yara Venn");
  await player.locator('#panel [aria-label="Back to Arrival"]').click();
  await expectText(sheetTitle(player), "Arrival");
  await closePanel(player);
  // The imported prelude's @UUID link points at the imported NPC too.
  await open(player, "Areias");
  await player
    .locator("#panel .prose button.link", { hasText: "Yara" })
    .click();
  await expectText(sheetTitle(player), "Yara Venn");
  // Escape also steps back along the trail before closing.
  await player.keyboard.press("Escape");
  await expectText(sheetTitle(player), "Areias");
  await closePanel(player);
  step("lore: prelude toolbar, preview, links");
}

async function images() {
  const { gm, trusted, player } = pages;
  // A player without the upload permission.
  await player.bringToFront();
  await go(player, "npc");
  await player.evaluate(
    () => (game.user.can = (perm) => perm !== "FILES_UPLOAD"),
  );
  await newEntry(player, "Wren");
  await player.locator('#panel [data-act="image"]').click();
  await player.locator("#picker .sheet").waitFor();
  assert.ok(await player.locator('#picker [data-act="upload"]').isDisabled());
  assert.ok(await player.locator('#picker [data-act="browse"]').isEnabled());
  await expectContains(
    player.locator("#picker .sheet-body > small"),
    "Ask your GM to enable file uploads.",
  );
  await expectText(
    player.locator("#picker form.path label"),
    "Image path in Foundry",
  );
  // Players can't add web images.
  await player
    .locator('#picker [name="path"]')
    .fill("https://images.example.test/wren.webp");
  await player.locator("#picker form.path button[type=submit]").click();
  await expectText(player.locator("#picker [role=alert]"), MSG.remote);
  assert.equal(await player.locator('#panel [name="image"]').inputValue(), "");
  await player.keyboard.press("Escape");
  await player.locator("#picker").waitFor({ state: "hidden" });
  await closePanel(player);
  await player.evaluate(() => (game.user.can = () => true));

  // A trusted player without any file permission; then with a web image.
  await trusted.bringToFront();
  await go(trusted, "npc");
  await trusted.evaluate(() => (game.user.can = () => false));
  await newEntry(trusted, "Ilse");
  await trusted.locator('#panel [data-act="image"]').click();
  assert.ok(await trusted.locator('#picker [data-act="upload"]').isDisabled());
  assert.ok(await trusted.locator('#picker [data-act="browse"]').isDisabled());
  await expectContains(
    trusted.locator("#picker .sheet-body > small"),
    "Ask your GM to enable file browsing.",
  );
  await trusted.keyboard.press("Escape");
  await trusted.locator("#picker").waitFor({ state: "hidden" });
  await trusted.evaluate(() => (game.user.can = () => true));
  await trusted.locator('#panel [data-act="image"]').click();
  await expectText(
    trusted.locator("#picker form.path label"),
    "Image path in Foundry or web address (https)",
  );
  const web = "https://images.example.test/ilse.webp";
  await trusted.locator('#picker [name="path"]').fill(web);
  await trusted.locator("#picker form.path button[type=submit]").click();
  await trusted.locator("#picker").waitFor({ state: "hidden" });
  assert.equal(
    await trusted.locator('#panel [name="image"]').inputValue(),
    web,
  );
  await save(trusted);
  assert.equal((await stored("npc", "Ilse")).image, web);

  // The GM uploads a portrait: it is cropped to the card's shape first.
  await gm.bringToFront();
  const uploads = () => uploadsOf(gm);
  await go(gm, "npc");
  await newEntry(gm, "Lady Corvina");
  await gm.locator('#panel [data-act="image"]').click();
  await gm.locator("#picker .sheet").waitFor();
  await gm
    .locator('#picker [name="path"]')
    .fill("https://images.example.test/corvina.webp");
  await gm.locator("#picker form.path button[type=submit]").click();
  await gm.locator("#picker").waitFor({ state: "hidden" });
  assert.equal(
    await gm.locator('#panel [name="image"]').inputValue(),
    "https://images.example.test/corvina.webp",
  );
  await gm.locator('#panel [data-act="image"]').click();
  await gm.locator("#file").setInputFiles(PICTURE);
  await gm.locator("#cropper .crop-sheet").waitFor();
  assert.ok(
    await gm.locator("#picker").isVisible(),
    "the cropper opens over the picker",
  );
  assert.equal(await uploads(), 0, "nothing uploads before confirming");
  await eventually(async () => {
    const box = await gm.locator("#cropper .crop-window").boundingBox();
    assert.ok(
      box.width > 0 && Math.abs(box.width / box.height - 3 / 4) < 0.01,
      `NPC crop is 3:4, got ${box.width}x${box.height}`,
    );
  });
  await gm.locator('#cropper [data-crop="apply"]').click();
  await gm.locator("#cropper").waitFor({ state: "hidden" });
  await gm.locator("#picker").waitFor({ state: "hidden" });
  const path = await gm.locator('#panel [name="image"]').inputValue();
  assert.match(path, STORED);
  assert.equal(await uploads(), 1);
  await gm.locator("#panel .crop-open").waitFor();
  // Cancelling a crop uploads nothing and keeps the picture.
  await gm.locator('#panel [data-act="image"]').click();
  await gm.locator("#file").setInputFiles(PICTURE);
  await gm.locator("#cropper .crop-sheet").waitFor();
  await gm.locator('#cropper .crop-actions [data-crop="cancel"]').click();
  await gm.locator("#cropper").waitFor({ state: "hidden" });
  assert.ok(
    await gm.locator("#picker .sheet").isVisible(),
    "cancel returns to the picker",
  );
  assert.equal(await uploads(), 1);
  await gm.keyboard.press("Escape");
  await gm.locator("#picker").waitFor({ state: "hidden" });
  assert.equal(await gm.locator('#panel [name="image"]').inputValue(), path);
  await save(gm);
  assert.equal((await stored("npc", "Lady Corvina")).image, path);
  // A place crops wide.
  await go(gm, "place");
  await newEntry(gm, "The Drowned Abbey");
  await gm.locator('#panel [data-act="image"]').click();
  await gm.locator("#file").setInputFiles(PICTURE);
  await eventually(async () => {
    const box = await gm.locator("#cropper .crop-window").boundingBox();
    assert.ok(
      box.width > 0 && Math.abs(box.width / box.height - 16 / 10) < 0.01,
      `place crop is 16:10, got ${box.width}x${box.height}`,
    );
  });
  await gm.locator('#cropper .crop-actions [data-crop="cancel"]').click();
  await gm.keyboard.press("Escape");
  await gm.locator("#picker").waitFor({ state: "hidden" });
  await closePanel(gm);
  assert.equal(await uploads(), 1);
  step("images: permissions, web images, upload with crop, cancel");
}

async function offline() {
  const { gm, player, away } = pages;
  // "away" receives nothing live; it catches up from a world snapshot.
  await away.bringToFront();
  await away.evaluate((w) => window.receive("gm", { world: w }), await world());
  await expectCount(away.locator(".medal"), 9);
  await go(away, "theory");
  await expectCount(away.locator("#list article"), 2);
  assert.equal(await away.locator("main .notice").count(), 0);
  await away.evaluate(() => setOnline(false));
  await expectText(away.locator("main .notice"), MSG.offline);
  await newEntry(away, "Lights under the water", {
    body: "The drowned abbey still rings.",
  });
  await away.locator("#panel form button[type=submit]").click();
  await expectText(
    away.locator("#panel [role=alert]"),
    MSG.offline + " " + MSG.retry,
  );
  assert.equal(
    await away.locator('#panel [name="title"]').inputValue(),
    "Lights under the water",
  );
  assert.equal(
    await away.locator('#panel [name="body"]').inputValue(),
    "The drowned abbey still rings.",
  );
  await closePanel(away);

  // A player whose GM drops mid-edit keeps the draft and saves once the GM is back.
  await player.bringToFront();
  await go(player, "chronicle");
  await newEntry(player, "Session one", {
    body: "We reached Porto Cinza by boat.",
  });
  await player.evaluate(() => setOnline(false));
  await player.locator("#panel form button[type=submit]").click();
  await expectText(
    player.locator("#panel [role=alert]"),
    MSG.offline + " " + MSG.retry,
  );
  assert.equal(
    await player.locator('#panel [name="body"]').inputValue(),
    "We reached Porto Cinza by boat.",
  );
  await player.evaluate(() => setOnline(true));
  await save(player);
  await card(player, "Session one").waitFor();
  assert.equal((await stored("chronicle", "Session one")).author, "player");
  await go(gm, "chronicle");
  await card(gm, "Session one").waitFor();
  step("offline: notice, draft kept, retry after reconnect");
}

async function layout() {
  const { gm, player } = pages;
  await gm.bringToFront();
  for (const kind of [
    "achievement",
    "npc",
    "place",
    "theory",
    "prelude",
    "chronicle",
  ]) {
    await go(gm, kind);
    await noOverflow(gm, "1440 " + kind);
  }
  // Portuguese from the settings menu.
  await player.bringToFront();
  await openPanel(player, act(player, "settings"));
  await choose(menuOf(player, "#language"), "pt-BR");
  await expectText(sheetTitle(player), "Configurações");
  await closePanel(player);
  await expectTexts(player.locator(".rail nav .kind > span"), RAIL.pt);
  assert.deepEqual(await texts(player.locator(".rail nav > .group")), [
    "Entidades",
    "História",
  ]);
  await go(player, "npc");
  await expectText(heading(player), "PNJs");
  await expectText(player.locator('.toolbar [data-act="new"]'), "Novo PNJ");
  await go(player, "theory");
  await expectText(heading(player), "Teorias");
  await expectText(
    card(player, "The bell tolls twice").locator(".tag.heat.hot"),
    "Quente",
  );
  // Phone width.
  await player.setViewportSize({ width: 390, height: 844 });
  for (const kind of [
    "achievement",
    "npc",
    "place",
    "theory",
    "prelude",
    "chronicle",
  ]) {
    await go(player, kind);
    await noOverflow(player, "390 " + kind);
  }
  await go(player, "prelude");
  assert.ok(
    await player.locator(".rail > .tree.strip").isVisible(),
    "folders become a strip",
  );
  assert.ok(await player.locator(".rail nav .tree").isHidden());
  await go(player, "achievement");
  await expectTexts(player.locator(".rail nav .kind > span"), RAIL.pt);
  await screenshot(player, "ui-mobile.png");
  await player.setViewportSize({ width: 1440, height: 940 });
  step("layout: no overflow at 1440 and 390, Portuguese labels");
}

// Uploading, choosing a Foundry file and portraits, on plain Foundry and on a host that keeps
// files in its own storage (see "?hosted" in tests/foundry.js).
async function storage(set, onHost) {
  const { gm, player } = set;
  const label = onHost ? "hosted" : "plain";
  const dusk = "modules/" + ID + "/assets/dusk.webp";
  const UPLOADED = onHost
    ? new RegExp(`^https://media\\.hosted\\.test/modules%2F${ID}%2Fstorage/\\w+\\?v=1$`)
    : STORED;
  const LIBRARY = onHost ? "https://media.hosted.test/library/banner?sig=9" : dusk;
  const dialogOpen = (p) =>
    p.evaluate((id) => document.getElementById(id).shadowRoot.querySelector("dialog").open, ID);
  const loaded = (img) => img.evaluate((el) => el.complete && el.naturalWidth > 0);

  // Portraits: the character's picture (a CDN address on the host), else its token image when
  // the portrait is Foundry's default, else initials when the file is missing.
  await gm.bringToFront();
  await go(gm, "achievement");
  const portrait = (name) => gm.locator(`.roster .face[aria-label="${name}"] img`);
  await eventually(async () => {
    assert.equal(await portrait("Aldric").getAttribute("src"), "/" + dusk);
    assert.ok(await loaded(portrait("Aldric")), "the token image shows");
  });
  if (onHost)
    await eventually(async () => {
      assert.equal(
        await portrait("Mira").getAttribute("src"),
        "https://media.hosted.test/portraits/mira?sig=1",
      );
      assert.ok(await loaded(portrait("Mira")), "the CDN portrait shows");
    });
  await expectCount(portrait("Elowen"), 0);
  await expectText(gm.locator('.roster .face[aria-label="Elowen"] .monogram'), "E");

  // A player uploads without cropping. On the host, the address comes from storage the GM
  // hasn't seen yet: the GM finds that file in the host's listing and accepts it.
  await player.bringToFront();
  await go(player, "npc");
  await newEntry(player, `Wren (${label})`);
  await player.locator('#panel [data-act="image"]').click();
  await player.locator("#file").setInputFiles(PICTURE);
  await player.locator("#cropper .crop-sheet").waitFor();
  await player.locator('#cropper [data-crop="skip"]').click();
  await player.locator("#cropper").waitFor({ state: "hidden" });
  const fromPlayer = await player.locator('#panel [name="image"]').inputValue();
  assert.match(fromPlayer, UPLOADED);
  await save(player);
  assert.equal((await stored("npc", `Wren (${label})`, set)).image, fromPlayer);
  if (onHost)
    assert.deepEqual((await world(set)).hosts.hosts, ["https://media.hosted.test"]);
  // A web address typed by a player must still be the world's own storage.
  await newEntry(player, `Wren's map (${label})`);
  await player.locator('#panel [data-act="image"]').click();
  await player.locator('#picker [name="path"]').fill("https://images.example.test/x.webp");
  await player.locator("#picker form.path button[type=submit]").click();
  await player.locator("#picker [role=alert]").waitFor();
  await player.locator('#picker [name="path"]').fill(LIBRARY);
  await player.locator("#picker form.path button[type=submit]").click();
  await player.locator("#picker").waitFor({ state: "hidden" });
  assert.equal(await player.locator('#panel [name="image"]').inputValue(), LIBRARY);
  await save(player);
  assert.equal((await stored("npc", `Wren's map (${label})`, set)).image, LIBRARY);

  // The GM picks an existing file in Foundry's own file browser. The journal steps aside and
  // comes back with the unsaved form as it was.
  await gm.bringToFront();
  await go(gm, "npc");
  await newEntry(gm, `Corvin (${label})`, { occupation: "Herald" });
  await gm.locator('#panel [data-act="image"]').click();
  await gm.locator('#picker [data-act="browse"]').click();
  await gm.locator("#file-picker").waitFor();
  assert.equal(await dialogOpen(gm), false, "the journal steps aside");
  await gm.locator("#file-picker .close").click();
  await gm.locator("#file-picker").waitFor({ state: "detached" });
  await eventually(async () => assert.equal(await dialogOpen(gm), true));
  await gm.locator("#picker .sheet").waitFor();
  assert.equal(await gm.locator('#panel [name="image"]').inputValue(), "");
  await gm.locator('#picker [data-act="browse"]').click();
  await gm.locator(`#file-picker [data-path="${LIBRARY}"]`).click();
  await eventually(async () => assert.equal(await dialogOpen(gm), true));
  await gm.locator("#picker").waitFor({ state: "hidden" });
  assert.equal(await gm.locator('#panel [name="image"]').inputValue(), LIBRARY);
  assert.equal(await gm.locator('#panel [name="title"]').inputValue(), `Corvin (${label})`);
  assert.equal(await gm.locator('#panel [name="occupation"]').inputValue(), "Herald");
  await save(gm);
  assert.equal((await stored("npc", `Corvin (${label})`, set)).image, LIBRARY);
  await expectCount(card(gm, `Corvin (${label})`).locator(".frame img"), 1);
  assert.ok(await loaded(card(gm, `Corvin (${label})`).locator(".frame img")));

  // When the storage refuses, the user sees what failed and why; the console has the details.
  await newEntry(gm, `Seraphine (${label})`);
  await gm.evaluate(() => (window.files.refuse = "Storage quota exceeded"));
  const before = logged.length;
  await gm.locator('#panel [data-act="image"]').click();
  await gm.locator("#file").setInputFiles(PICTURE);
  await gm.locator("#cropper .crop-sheet").waitFor();
  await gm.locator('#cropper [data-crop="skip"]').click();
  await expectText(
    gm.locator("#cropper [role=alert]"),
    MSG.uploadFailed + " (Storage quota exceeded)",
  );
  assert.ok(
    logged.slice(before).some((m) => m.startsWith(`gm: ${ID} | upload failed`)),
    "the failure is logged with the module's name",
  );
  // Then it works: crop and use.
  await gm.evaluate(() => delete window.files.refuse);
  await gm.locator('#cropper [data-crop="apply"]').click();
  await gm.locator("#cropper").waitFor({ state: "hidden" });
  const fromGM = await gm.locator('#panel [name="image"]').inputValue();
  assert.match(fromGM, UPLOADED);
  await save(gm);
  assert.equal((await stored("npc", `Seraphine (${label})`, set)).image, fromGM);
  // The host's own FilePicker class did the work; Foundry's base class was never asked.
  for (const p of [gm, player]) {
    const calls = await p.evaluate(() => window.files.calls);
    assert.ok(!calls.some((c) => c.startsWith("base-class")), calls.join("\n"));
  }
  step(`storage (${label}): portraits, upload, crop, Foundry files, failures`);
}

// ---------- run ----------
async function boot(set, ctx, actors, query = "") {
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
try {
  await boot(pages, context, ["gm", "trusted", "player", "away"]);
  await shell();
  await achievements();
  await importJournals();
  await foldersAndMenus();
  await theories();
  await lore();
  await images();
  await storage(pages, false);
  await offline();
  await layout();
  // The same journal on a host that keeps files in its own storage.
  const hosted = {};
  const hostedContext = await browser.newContext({ viewport });
  await serve(hostedContext);
  await boot(hosted, hostedContext, ["gm", "player"], "?hosted");
  await storage(hosted, true);
  assert.deepEqual(errors, []);
  console.log(
    "UI tests passed for the GM, a trusted player, a player and an offline client.",
  );
} finally {
  await browser.close();
}
