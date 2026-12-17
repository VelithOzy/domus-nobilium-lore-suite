// End-to-end UI test against the fake Foundry in tests/foundry.js.
// Four clients share one world: the GM, a trusted player (Mira), a player (Aldric) and
// "away" (Elowen), who never receives live updates and is used for the offline cases.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { change } from "../scripts/model.js";

const ID = "domus-nobilium-lore-suite";
const PICTURE = "assets/dusk.webp";
const STORED = new RegExp("^modules/" + ID + "/storage/\\w+\\.webp$");
const RAIL = {
  en: [
    "Achievements",
    "NPCs",
    "Factions",
    "Gods & Entities",
    "Places",
    "Theories",
    "Preludes",
    "Chronicles",
  ],
  pt: [
    "Conquistas",
    "PNJs",
    "Facções",
    "Deuses e Entidades",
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
    // Uploaded pictures don't exist here: they fail like a missing file would.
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
      "Lore",
      "Stories",
    ]);
  }
  await player.bringToFront();
  for (const [kind, title, eyebrow] of [
    ["npc", "NPCs", "Lore"],
    ["faction", "Factions", "Lore"],
    ["pantheon", "Gods & Entities", "Lore"],
    ["place", "Places", "Lore"],
    ["theory", "Theories", "Stories"],
    ["prelude", "Preludes", "Stories"],
    ["chronicle", "Chronicles", "Stories"],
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
  // Players can't create achievements; trusted players can.
  assert.equal(await act(player, "new").count(), 0);
  await expectText(
    trusted.locator('.toolbar [data-act="new"]'),
    "New achievement",
  );
  await go(player, "npc");
  await expectText(player.locator('.toolbar [data-act="new"]'), "New NPC");
  await go(player, "achievement");
  await openPanel(player, act(player, "settings"));
  await expectText(sheetTitle(player), "Settings");
  assert.equal(await act(player, "export").count(), 0);
  await closePanel(player);
  await noOverflow(player, "1440 empty");
  await trusted.bringToFront();
  await expectCount(act(trusted, "starter"), 1);
  await openPanel(trusted, act(trusted, "settings"));
  const download = trusted.waitForEvent("download");
  await act(trusted, "export").click();
  const backup = await download;
  assert.equal(backup.suggestedFilename(), ID + ".json");
  assert.deepEqual(JSON.parse(fs.readFileSync(await backup.path(), "utf8")), {
    entries: [], folders: [],
  });
  await closePanel(trusted);
  step("shell: rail, kinds, permissions");
}

async function achievements() {
  const { gm, trusted, player } = pages;
  await gm.bringToFront();
  await expectText(act(gm, "starter"), "Add 9 starter achievements");
  assert.equal(await gm.locator("#list .empty img").count(), 0);
  await act(gm, "starter").click();
  for (const p of [gm, trusted, player])
    await expectCount(p.locator(".medal"), 9);
  // The starter set has no pictures: every seal shows the trophy.
  await expectCount(gm.locator(".medal .seal > svg"), 9);
  assert.equal(await gm.locator(".medal .seal img").count(), 0);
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

  // Trusted players can grant and revoke on another author's medal.
  assert.equal(await act(player, "toggle").count(), 0);
  assert.equal(await medal(player, "First Blood").getAttribute("draggable"), null);
  await trusted.bringToFront();
  const button = medal(trusted, "First Blood").locator('button.face[data-user="player"]');
  await button.click();
  await eventually(async () =>
    assert.equal((await stored("achievement", "First Blood")).awards[0]?.by, "trusted"),
  );
  await openPanel(trusted, medal(trusted, "First Blood").locator(".hit"));
  await expectCount(trusted.locator('#panel [data-act="edit"]'), 1);
  await trusted.locator('#panel button.face[data-user="player"]').click();
  await eventually(async () =>
    assert.equal((await stored("achievement", "First Blood")).awards.length, 0),
  );
  await closePanel(trusted);
  const titles = await texts(trusted.locator(".medal h2"));
  await medal(trusted, titles[0]).dragTo(medal(trusted, titles[1]));
  await expectTexts(player.locator(".medal h2"), [titles[1], titles[0], ...titles.slice(2)]);
  await gm.bringToFront();
  await medal(gm, titles[0]).dragTo(medal(gm, titles[1]));
  await expectTexts(trusted.locator(".medal h2"), titles);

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
  await seals();
  await screenshot(gm, "ui-achievements.png");
  step("achievements: grant, revoke, roster, filters, search");
}

// Achievement pictures sit in a square frame; without one, or with a bundled icon of an
// earlier version or a missing file, the frame shows the trophy.
async function seals() {
  const { gm } = pages;
  const relic = "modules/" + ID + "/assets/relic-3.webp";
  const art = "modules/" + ID + "/" + PICTURE;
  const asked = [];
  const listen = (request) => asked.push(request.url());
  context.on("request", listen);
  await gm.evaluate(
    async ([id, images]) => {
      const journal = structuredClone(game.settings.get(id, "journal"));
      for (const e of journal.entries)
        if (e.title in images) e.image = images[e.title];
      await game.settings.set(id, "journal", journal);
    },
    [
      ID,
      {
        "First Blood": relic,
        Dragonheart: art,
        "Kingmaker": "worlds/test/missing.webp",
      },
    ],
  );
  const picture = medal(gm, "Dragonheart").locator(".seal img");
  await picture.waitFor();
  await eventually(async () => {
    const box = await medal(gm, "Dragonheart").locator(".seal").boundingBox();
    const img = await picture.boundingBox();
    assert.ok(Math.abs(box.width - box.height) < 0.5, "the seal is square");
    assert.ok(box.width - img.width <= 2.5, "the picture fills the seal");
    assert.ok(await picture.evaluate((el) => el.complete && el.naturalWidth > 0));
  });
  for (const title of ["First Blood", "Kingmaker"])
    await eventually(async () => {
      assert.equal(await medal(gm, title).locator(".seal img").count(), 0, title);
      assert.equal(await medal(gm, title).locator(".seal > svg").count(), 1, title);
    });
  const radius = await medal(gm, "Dragonheart")
    .locator(".seal")
    .evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  assert.ok(radius <= 6, `the seal has square corners, got ${radius}px`);
  context.off("request", listen);
  assert.ok(!asked.some((url) => url.includes("relic")), "bundled icons are never requested");
  // The editor shows no picture for the bundled icon, and saving drops it.
  await openPanel(gm, medal(gm, "First Blood").locator(".hit"));
  await gm.locator('#panel [data-act="edit"]').click();
  await gm.locator('#panel [name="image"]').waitFor({ state: "attached" });
  assert.equal(await gm.locator('#panel [name="image"]').inputValue(), "");
  await gm.locator("#panel #current .seal > svg").waitFor();
  await save(gm);
  await eventually(async () =>
    assert.equal((await stored("achievement", "First Blood")).image, ""),
  );
}

// Older worlds hold entries made from Foundry journal pages. They carry the page they came
// from (`source`) and pages merged into them (`also`), and links may point at those pages.
const page = (journal, id) => `JournalEntry.${journal}.JournalEntryPage.${id}`;
const LEGACY = {
  yara: page("NpcJournal00001", "YaraVenn00000001"),
  ordem: page("OrgJournal00001", "OrdemBrasa000001"),
  porto: page("PlaceJournal0001", "PortoCinza000001"),
  portoMap: page("MapJournal000001", "PortoCinzaMap001"),
  continente: page("MapJournal000001", "WorldMap00000001"),
  teorias: page("TheoryJournal001", "Theory0000000001"),
  areias: page("PreludeJournal01", "Prelude000000001"),
};
async function legacyEntries() {
  const { gm, trusted, player } = pages;
  // Built with the model, then given their Foundry pages, as an import used to leave them.
  const admin = { id: "gm", role: 4, isGM: true };
  let n = 0,
    state = { entries: [], folders: await folders() };
  const run = (action) =>
    (state = change(
      state,
      action,
      admin,
      [admin],
      () => "Legacy" + String(++n).padStart(10, "0"),
      Date.now() - 86400000,
    ));
  run({ op: "folder", kind: "prelude", name: "Prelúdio dos Jogadores" });
  const preludes = state.folders.at(-1).id;
  const seed = [
    [
      "npc",
      {
        title: "Yara Venn",
        relation: "neutral",
        dead: true,
        occupation: "Capitã do porto",
        affiliation: "Ordem da Brasa",
        notes: "Serve a [Ordem da Brasa](@JournalEntry.OrgJournal00001).",
      },
      { source: LEGACY.yara },
    ],
    [
      "faction",
      { title: "Ordem da Brasa", leader: "Ancião Tor" },
      { source: LEGACY.ordem },
    ],
    [
      "place",
      { title: "Porto Cinza", region: "Costa Cinza" },
      { source: LEGACY.porto, also: [LEGACY.portoMap] },
    ],
    ["place", { title: "Continente" }, { source: LEGACY.continente }],
    [
      "theory",
      { title: "O farol mente", body: "Ninguém acende o farol." },
      { source: LEGACY.teorias },
    ],
    [
      "prelude",
      {
        title: "Areias",
        folder: preludes,
        body: `Partiu de [Porto Cinza](@${LEGACY.portoMap}) com [Yara](@${LEGACY.yara}).`,
      },
      { source: LEGACY.areias },
    ],
  ];
  for (const [kind, data, from] of seed) {
    run({ op: "create", kind, data });
    Object.assign(state.entries[0], from);
  }
  const seeded = { folders: { folders: state.folders } };
  for (const e of state.entries)
    (seeded["entries-" + e.kind] ??= { entries: [] }).entries.push(e);
  await gm.evaluate((w) => window.publish({ world: w }), seeded);

  // Links resolve by the page, by a merged page and by the journal that holds the page.
  await player.bringToFront();
  await go(player, "prelude");
  await open(player, "Areias");
  await player
    .locator("#panel .prose button.link", { hasText: "Porto Cinza" })
    .click();
  await expectText(sheetTitle(player), "Porto Cinza");
  await expectContains(player.locator("#panel dl.facts"), "Costa Cinza");
  await player.locator('#panel [aria-label="Back to Areias"]').click();
  await player
    .locator("#panel .prose button.link", { hasText: "Yara" })
    .click();
  await expectText(sheetTitle(player), "Yara Venn");
  await expectText(player.locator("#panel .tag.dead"), "Dead");
  await player
    .locator("#panel .prose button.link", { hasText: "Ordem da Brasa" })
    .click();
  await expectText(sheetTitle(player), "Ordem da Brasa");
  await expectContains(player.locator("#panel dl.facts"), "Ancião Tor");
  for (const title of ["Yara Venn", "Areias"]) {
    await player.keyboard.press("Escape");
    await expectText(sheetTitle(player), title);
  }
  await closePanel(player);
  await go(player, "achievement");

  // Editing keeps the pages an entry came from; deleting works as for any entry.
  await gm.bringToFront();
  await go(gm, "place");
  await expectTexts(gm.locator("#list article h2"), [
    "Continente",
    "Porto Cinza",
  ]);
  await open(gm, "Porto Cinza");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  await gm.locator('#panel [name="region"]').fill("Costa Cinzenta");
  await save(gm);
  await eventually(async () => {
    const porto = await stored("place", "Porto Cinza");
    assert.equal(porto.region, "Costa Cinzenta");
    assert.equal(porto.source, LEGACY.porto);
    assert.deepEqual(porto.also, [LEGACY.portoMap]);
  });
  const continente = (await stored("place", "Continente")).id;
  await open(gm, "Continente");
  await act(gm, "delete", continente).click();
  await eventually(async () =>
    assert.equal(await stored("place", "Continente"), undefined),
  );
  await gm.locator("#panel").waitFor({ state: "hidden" });
  await expectTexts(gm.locator("#list article h2"), ["Porto Cinza"]);
  await go(gm, "achievement");
  for (const p of [gm, trusted, player])
    assert.equal(await p.locator('[data-act="import"]').count(), 0);
  step("legacy entries: links by Foundry page, edit keeps the source, delete");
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
  await expectText(gm.locator("main .eyebrow"), "Lore / NPCs");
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

async function gods() {
  const { gm, player } = pages;
  const tree = gm.locator(".rail nav .tree");
  const heads = (p) => p.locator("#list .pantheon-head h2");
  await gm.bringToFront();
  await go(gm, "pantheon");
  await expectText(heading(gm), "Gods & Entities");
  await expectText(gm.locator("main .eyebrow"), "Lore");
  await expectText(
    gm.locator("main .lede"),
    "One god, spirit or other power per entry. Group them in pantheons.",
  );
  await expectText(gm.locator("#list .empty h2"), "Nothing here yet");
  await expectText(
    gm.locator("#list .empty p"),
    "Record a god, spirit or other power of your world.",
  );
  await expectText(gm.locator('.toolbar [data-act="new"]'), "New god or entity");

  // Here a folder is a pantheon.
  await expectAttr(tree, "aria-label", "Pantheons");
  await expectText(tree.locator('[data-act="newFolder"]'), "New pantheon");
  for (const name of ["Os Deuses Antigos", "Corte Infernal"]) {
    await openPanel(gm, tree.locator('[data-act="newFolder"]'));
    await expectText(sheetTitle(gm), "New pantheon");
    await expectText(gm.locator("#panel label.field"), "Pantheon name");
    await gm.locator('#panel [name="name"]').fill(name);
    await save(gm);
  }
  const ids = Object.fromEntries(
    (await folders()).filter((f) => f.kind === "pantheon").map((f) => [f.name, f.id]),
  );
  await expectTexts(tree.locator('[data-act="folder"] > span'), [
    "Corte Infernal",
    "Os Deuses Antigos",
    "No pantheon",
  ]);

  // A new god starts in the selected pantheon; its form names the pantheon after the epithet.
  await tree.locator(`[data-act="folder"][data-id="${ids["Os Deuses Antigos"]}"]`).click();
  await expectText(gm.locator("#list .empty h2"), "This pantheon is empty");
  await newEntry(gm, "Velaria", {
    epithet: "Mother of Storms",
    domains: "Storms, Sea, Vengeance",
    symbols: "A broken anchor",
    rites: "Salt before every voyage",
    temples: "The lighthouse",
    notes: "Daughter of the first lightning.",
  });
  assert.deepEqual(
    await gm
      .locator("#panel .fields [name]")
      .evaluateAll((all) => all.map((n) => n.name)),
    ["title", "epithet", "folder", "domains", "symbols", "rites", "temples", "author"],
  );
  await expectText(gm.locator("#panel .pick-folder > span"), "Pantheon");
  await expectAttr(
    gm.locator('#panel [name="epithet"]'),
    "placeholder",
    "A short title, such as Mother of Storms",
  );
  const pick = gm.locator("#panel .pick-folder .menu");
  assert.equal(await pick.locator("input").inputValue(), ids["Os Deuses Antigos"]);
  await save(gm);
  assert.equal((await stored("pantheon", "Velaria")).folder, ids["Os Deuses Antigos"]);
  await newEntry(gm, "Mammon", { epithet: "Prince of Greed", domains: "Gold" });
  await choose(gm.locator("#panel .pick-folder .menu"), ids["Corte Infernal"]);
  await save(gm);
  await newEntry(gm, "Spirit of the Grove");
  await choose(gm.locator("#panel .pick-folder .menu"), "");
  await expectText(gm.locator("#panel .pick-folder .menu-value"), "No pantheon");
  await save(gm);
  await expectTexts(gm.locator("#list article h2"), ["Velaria"]);
  assert.equal(await gm.locator("#list .pantheon-group").count(), 0);

  // The whole kind groups gods under their pantheons, those in none last.
  await go(gm, "pantheon");
  await gm.locator('.rail nav .kind.selected[data-id="pantheon"]').waitFor();
  await expectTexts(heads(gm), ["Corte Infernal", "Os Deuses Antigos", "No pantheon"]);
  await expectTexts(gm.locator("#list article h2"), [
    "Mammon",
    "Velaria",
    "Spirit of the Grove",
  ]);
  await expectText(card(gm, "Velaria").locator(".epithet"), "Mother of Storms");
  await expectTexts(card(gm, "Velaria").locator(".domains > span"), [
    "Storms",
    "Sea",
    "Vengeance",
  ]);
  assert.equal(await card(gm, "Spirit of the Grove").locator(".epithet").count(), 0);
  // Search and sort keep the grouping; empty pantheons drop out.
  await gm.locator("#search").fill("vengeance");
  await expectTexts(heads(gm), ["Os Deuses Antigos"]);
  await expectTexts(gm.locator("#list article h2"), ["Velaria"]);
  await gm.locator("#search").fill("nobody at all");
  await expectText(gm.locator("#list .empty h2"), "No matches");
  await gm.locator("#search").fill("");
  await choose(menuOf(gm, "#sort"), "recent");
  await expectTexts(heads(gm), ["Corte Infernal", "Os Deuses Antigos", "No pantheon"]);
  await choose(menuOf(gm, "#sort"), "title");
  await noOverflow(gm, "1440 pantheon");

  // The entry page: epithet under the name, domains as tags, the rest as facts.
  await open(gm, "Velaria");
  await expectText(gm.locator("#panel .sheet-head h2"), "Velaria");
  await expectText(gm.locator("#panel .sheet-head .epithet"), "Mother of Storms");
  await expectTexts(gm.locator("#panel .divine .tag"), ["Storms", "Sea", "Vengeance"]);
  await expectTexts(gm.locator("#panel .facts dt"), [
    "Symbols",
    "Tenets and rites",
    "Holy sites",
  ]);
  // Who may move it reads the pantheon in the menu; others in the header.
  await expectText(gm.locator("#panel .move > span"), "Pantheon");
  await expectText(menuOf(gm, "#move").locator(".menu-value"), "Os Deuses Antigos");
  assert.equal(await gm.locator("#panel .divine .of").count(), 0);
  await expectContains(gm.locator("#panel .prose"), "Daughter of the first lightning.");
  await screenshot(gm, "ui-gods.png");
  await closePanel(gm);
  await player.bringToFront();
  await go(player, "pantheon");
  await open(player, "Velaria");
  await expectText(player.locator("#panel .divine .of b"), "Os Deuses Antigos");
  assert.equal(await player.locator("#panel .move").count(), 0);
  await closePanel(player);

  // An entry from before keeps its deities in view until an edit carries them into the notes.
  await gm.bringToFront();
  await gm.evaluate(
    async ([ID]) => {
      const { entries } = game.settings.get(ID, "entries-pantheon");
      await game.settings.set(ID, "entries-pantheon", {
        entries: [
          ...entries,
          {
            id: "legacyPantheon01",
            kind: "pantheon",
            author: "gm",
            created: 1,
            revision: 1,
            title: "The Old Faith",
            deities: "Velaria, Orn",
            domains: "",
            symbols: "",
            rites: "",
            temples: "",
            notes: "Older than the kingdom.",
            image: "",
            folder: "",
          },
        ],
      });
    },
    [ID],
  );
  await open(gm, "The Old Faith");
  await expectTexts(gm.locator("#panel .facts dt"), ["Deities"]);
  await expectText(gm.locator("#panel .facts dd"), "Velaria, Orn");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  await expectText(
    gm.locator("#panel .notice.moved"),
    "The old “Deities” text is now at the top of the notes. Save to keep it there.",
  );
  assert.equal(
    await gm.locator('#panel [name="notes"]').inputValue(),
    "## Deities\nVelaria, Orn\n\nOlder than the kingdom.",
  );
  await save(gm);
  const faith = await stored("pantheon", "The Old Faith");
  assert.ok(!("deities" in faith));
  assert.equal(faith.notes, "## Deities\nVelaria, Orn\n\nOlder than the kingdom.");
  await open(gm, "The Old Faith");
  assert.equal(await gm.locator("#panel .facts").count(), 0);
  await expectContains(gm.locator("#panel .prose h3"), "Deities");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  assert.equal(await gm.locator("#panel .notice.moved").count(), 0);
  await closePanel(gm);
  step("gods and entities: pantheons, grouping, entry page, old deities kept");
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
    1,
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

  // Trusted players can set Brainrot, immediately after Cold.
  await trusted.bringToFront();
  await expectTexts(trusted.locator('#panel [data-act="heat"] span').last(), ["Brainrot"]);
  await trusted.locator('[data-act="heat"][data-id="cold"] + [data-id="brainrot"]').click();
  await expectText(player.locator("#panel .heat-note.brainrot b"), "Brainrot");
  await expectText(card(player, T).locator(".tag.heat.brainrot"), "Brainrot");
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
  await expectAttr(act(gm, "heat", "brainrot"), "aria-pressed", "true");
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

  // Filter by heat: click for Hot, keyboard (End) for Brainrot.
  const filter = menuOf(player, "#filter");
  await choose(filter, "hot");
  await expectTexts(player.locator("#list article h2"), [T]);
  await chooseByKeys(player, filter, ["End"]);
  assert.equal(await player.locator("#filter").inputValue(), "brainrot");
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
  // A link to the Foundry page an entry came from opens that entry.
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

// Preludes: the author and journal managers change them; everyone else reads them and is told who may.
async function authorship() {
  const { gm, trusted, player } = pages;
  const controls = (p) =>
    p.locator('#panel [data-act="edit"], #panel [data-act="delete"], #panel #move');
  const note = (p) => p.locator("#panel .locked");
  const authorMenu = (p) => p.locator("#panel .pick-author .menu");
  async function mayChange(p, title) {
    await open(p, title);
    await expectCount(controls(p), 3);
    assert.equal(await note(p).count(), 0);
    await closePanel(p);
    assert.equal(await card(p, title).getAttribute("draggable"), "true");
  }
  async function readOnly(p, title, text) {
    await open(p, title);
    await expectText(note(p), text);
    await expectCount(controls(p), 0);
    await closePanel(p);
    assert.equal(await card(p, title).getAttribute("draggable"), null);
  }

  // A player writes one: they and a trusted player can both change it.
  await player.bringToFront();
  await go(player, "prelude");
  await newEntry(player, "Letters home", { body: "Dear mother, the sea is grey." });
  assert.equal(await player.locator("#panel .pick-author").count(), 0);
  await save(player);
  assert.equal((await stored("prelude", "Letters home")).author, "player");
  await mayChange(player, "Letters home");
  await trusted.bringToFront();
  await go(trusted, "prelude");
  await card(trusted, "Letters home").waitFor();
  await mayChange(trusted, "Letters home");

  // The GM may change anyone's and hands it to Mira; the page the player has open follows.
  await player.bringToFront();
  await open(player, "Letters home");
  await gm.bringToFront();
  await go(gm, "prelude");
  await mayChange(gm, "Letters home");
  await open(gm, "Letters home");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  await expectText(authorMenu(gm).locator(".menu-value"), "Aldric");
  await expectText(
    gm.locator("#panel .pick-author .hint"),
    "The author, trusted players and GMs can edit this entry.",
  );
  // Only accounts that may write preludes are offered.
  await expectTexts(authorMenu(gm).locator("[role=option]"), [
    "Game Master",
    "Mira",
    "Aldric",
    "Elowen",
  ]);
  await choose(authorMenu(gm), "trusted");
  await save(gm);
  assert.equal((await stored("prelude", "Letters home")).author, "trusted");
  await expectText(note(player), "Read-only · Mira, trusted players and GMs can edit");
  await expectCount(controls(player), 0);
  await closePanel(player);
  await readOnly(player, "Letters home", "Read-only · Mira, trusted players and GMs can edit");
  await trusted.bringToFront();
  await mayChange(trusted, "Letters home");
  await open(trusted, "Letters home");
  await openPanel(trusted, trusted.locator('#panel [data-act="edit"]'));
  assert.equal(await trusted.locator("#panel .pick-author").count(), 1);
  await trusted.locator('#panel [name="title"]').fill("Letters from Mira");
  await save(trusted);
  await card(gm, "Letters from Mira").waitFor();

  // A new prelude is the GM's unless they choose an author.
  await gm.bringToFront();
  await newEntry(gm, "Court of Ash", { body: "The throne was cold." });
  await expectText(authorMenu(gm).locator(".menu-value"), "Game Master");
  await save(gm);
  assert.equal((await stored("prelude", "Court of Ash")).author, "gm");
  await newEntry(gm, "The smith's son", { body: "Iron and ash." });
  await choose(authorMenu(gm), "player");
  await save(gm);
  assert.equal((await stored("prelude", "The smith's son")).author, "player");
  await player.bringToFront();
  await card(player, "Court of Ash").waitFor();
  await readOnly(player, "Court of Ash", "Read-only · trusted players and GMs can edit");
  await mayChange(player, "The smith's son");
  await trusted.bringToFront();
  await card(trusted, "The smith's son").waitFor();
  await mayChange(trusted, "The smith's son");

  // Managers can retain or replace a former author.
  await gm.evaluate(async (id) => {
    const key = "entries-prelude";
    const entries = window.snapshot()[key].entries.map((e) =>
      e.title === "The smith's son" ? { ...e, author: "ghost" } : e,
    );
    await game.settings.set(id, key, { entries });
  }, ID);
  await mayChange(trusted, "The smith's son");
  await gm.bringToFront();
  await open(gm, "The smith's son");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  await expectText(authorMenu(gm).locator(".menu-value"), "Former player");
  await save(gm);
  assert.equal((await stored("prelude", "The smith's son")).author, "ghost");
  await open(gm, "The smith's son");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  await choose(authorMenu(gm), "player");
  await save(gm);
  assert.equal((await stored("prelude", "The smith's son")).author, "player");
  await player.bringToFront();
  await mayChange(player, "The smith's son");
  step("authorship: preludes are changed by their author and journal managers, read by everyone");
}

async function images() {
  const { gm, trusted, player } = pages;
  // A player without the upload permission.
  await player.bringToFront();
  await go(player, "npc");
  await player.evaluate(
    () => (game.user.files = (perm) => perm !== "FILES_UPLOAD"),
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
  await player.evaluate(() => (game.user.files = () => true));

  // A trusted player without any file permission; then with a web image.
  await trusted.bringToFront();
  await go(trusted, "npc");
  await trusted.evaluate(() => (game.user.files = () => false));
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
  await trusted.evaluate(() => (game.user.files = () => true));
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
  // A source larger than the card gets a separate WebP thumbnail.
  const portrait = await gm.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    return canvas.toDataURL().split(",")[1];
  });
  await gm.locator("#file").setInputFiles({
    name: "portrait.png", mimeType: "image/png", buffer: Buffer.from(portrait, "base64"),
  });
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
  assert.equal(await uploads(), 2);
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
  assert.equal(await uploads(), 2);
  await gm.keyboard.press("Escape");
  await gm.locator("#picker").waitFor({ state: "hidden" });
  assert.equal(await gm.locator('#panel [name="image"]').inputValue(), path);
  await save(gm);
  const corvina = await stored("npc", "Lady Corvina");
  assert.equal(corvina.image, path);
  assert.match(corvina.thumbnail, STORED);
  assert.notEqual(corvina.thumbnail, path);
  assert.deepEqual(await gm.evaluate(async () => {
    const img = await createImageBitmap(window.uploaded);
    return [window.uploaded.type, img.width, img.height];
  }), ["image/webp", 288, 384]);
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
  assert.equal(await uploads(), 2);
  // An achievement crops to a square, previewed in its square seal.
  await go(gm, "achievement");
  await newEntry(gm, "Stormcaller", { subtitle: "Survive the tempest." });
  await gm.locator('#panel [data-act="image"]').click();
  await gm.locator("#file").setInputFiles(PICTURE);
  await eventually(async () => {
    const box = await gm.locator("#cropper .crop-window").boundingBox();
    assert.ok(
      box.width > 0 && Math.abs(box.width - box.height) < 0.5,
      `achievement crop is 1:1, got ${box.width}x${box.height}`,
    );
  });
  for (const sel of ["#cropper .crop-window", "#cropper .crop-previews .seal"]) {
    const radius = await gm
      .locator(sel)
      .evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
    assert.ok(radius <= 6, `${sel} is square, got ${radius}px`);
  }
  await gm.locator('#cropper [data-crop="apply"]').click();
  await gm.locator("#cropper").waitFor({ state: "hidden" });
  assert.match(await gm.locator('#panel [name="image"]').inputValue(), STORED);
  // A full square: the corners are kept, not cleared to a circle.
  const [w, h, corner] = await gm.evaluate(async () => {
    const bitmap = await createImageBitmap(window.uploaded);
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    return [bitmap.width, bitmap.height, ctx.getImageData(0, 0, 1, 1).data[3]];
  });
  assert.equal(w, 160, "the WebP seal thumbnail is small");
  assert.equal(w, h, "the stored achievement picture is square");
  assert.equal(corner, 255, "the corner is opaque");
  await gm.locator("#panel #current .seal").waitFor();
  await gm.locator("#panel .crop-open").waitFor();
  await closePanel(gm);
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

  // The GM's client granted Trusted Players the setting permission; Mira saves with no GM.
  const { trusted } = pages;
  assert.deepEqual((await world()).permissions.SETTINGS_MODIFY, [2, 3, 4]);
  await trusted.bringToFront();
  await trusted.evaluate((w) => window.receive("gm", { world: w }), await world());
  await trusted.evaluate(() => setOnline(false));
  await go(trusted, "chronicle");
  assert.equal(await trusted.locator("main .notice").count(), 0);
  await newEntry(trusted, "Without the GM", { body: "Mira keeps the record." });
  await save(trusted);
  await card(gm, "Without the GM").waitFor();
  assert.equal((await stored("chronicle", "Without the GM")).author, "trusted");
  await trusted.evaluate(() => setOnline(true));
  step("offline: notice, draft kept, retry after reconnect, trusted saves alone");
}

// Reading font and text size are per user and only change the long reading text.
async function readingPrefs() {
  const { trusted, gm } = pages;
  await trusted.bringToFront();
  await go(trusted, "theory");
  const host = (p) =>
    p.evaluate((id) => ({ ...document.getElementById(id).dataset }), ID);
  const looks = (p, sel) =>
    p
      .locator(sel)
      .first()
      .evaluate((el) => {
        const css = getComputedStyle(el);
        return [css.fontFamily.split(",")[0], css.fontSize];
      });
  assert.deepEqual(await host(trusted), {
    readingFont: "serif",
    textSize: "normal",
  });
  await open(trusted, "The bell tolls twice");
  assert.deepEqual(await looks(trusted, "#panel .prose"), [
    "dn-literata",
    "18px",
  ]);
  assert.equal(
    (await looks(trusted, "#panel .sheet-head h2"))[0],
    "dn-literata",
  );
  await closePanel(trusted);

  await openPanel(trusted, act(trusted, "settings"));
  const font = menuOf(trusted, "#readingFont"),
    size = menuOf(trusted, "#textSize");
  await expectText(font.locator(".menu-value"), "Serif (Literata)");
  await expectText(size.locator(".menu-value"), "Normal");
  await font.locator(".menu-button").click();
  assert.deepEqual(await texts(font.locator("[role=option]")), [
    "Serif (Literata)",
    "Sans-serif (Source Sans 3)",
  ]);
  await font.locator(".menu-button").click();
  await choose(font, "sans");
  await chooseByKeys(trusted, size, ["End"]);
  await eventually(async () =>
    assert.deepEqual(await host(trusted), {
      readingFont: "sans",
      textSize: "xlarge",
    }),
  );
  await closePanel(trusted);
  await open(trusted, "The bell tolls twice");
  assert.deepEqual(await looks(trusted, "#panel .prose"), [
    "dn-source-sans-3",
    "22px",
  ]);
  // Titles and the interface keep their faces.
  assert.equal(
    (await looks(trusted, "#panel .sheet-head h2"))[0],
    "dn-literata",
  );
  assert.deepEqual(await looks(trusted, "#panel .byline"), [
    "dn-source-sans-3",
    "14px",
  ]);
  await closePanel(trusted);
  // Kept on reopening, and nobody else's journal changes.
  await openPanel(trusted, act(trusted, "settings"));
  await expectText(
    trusted.locator("#panel .menu:has(#textSize) .menu-value"),
    "Extra large",
  );
  await choose(menuOf(trusted, "#textSize"), "large");
  await expectAttr(trusted.locator("#" + ID), "data-text-size", "large");
  await closePanel(trusted);
  assert.deepEqual(await host(gm), {
    readingFont: "serif",
    textSize: "normal",
  });
  // Back to the defaults for the rest of the run.
  await openPanel(trusted, act(trusted, "settings"));
  await choose(menuOf(trusted, "#readingFont"), "serif");
  await choose(menuOf(trusted, "#textSize"), "normal");
  await closePanel(trusted);
  assert.deepEqual(await host(trusted), {
    readingFont: "serif",
    textSize: "normal",
  });
  step("reading: font and text size per user");
}

async function layout() {
  const { gm, player } = pages;
  await gm.bringToFront();
  for (const kind of [
    "achievement",
    "npc",
    "pantheon",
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
    "Lore",
    "História",
  ]);
  await go(player, "pantheon");
  await expectText(heading(player), "Deuses e Entidades");
  await expectText(
    player.locator('.toolbar [data-act="new"]'),
    "Novo deus ou entidade",
  );
  await expectAttr(player.locator(".rail nav .tree"), "aria-label", "Panteões");
  await expectTexts(player.locator("#list .pantheon-head h2"), [
    "Corte Infernal",
    "Os Deuses Antigos",
    "Sem panteão",
  ]);
  await open(player, "Velaria");
  await expectTexts(player.locator("#panel .facts dt"), [
    "Símbolos",
    "Preceitos e ritos",
    "Locais sagrados",
  ]);
  await expectText(player.locator("#panel .divine .of span"), "Panteão");
  await closePanel(player);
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
    "pantheon",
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
  assert.match((await stored("npc", `Wren (${label})`, set)).thumbnail, UPLOADED);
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
  await eventually(async () => assert.ok(await loaded(card(gm, `Corvin (${label})`).locator(".frame img"))));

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

async function largeGallery() {
  const { gm, trusted, player } = pages;
  const art = "modules/" + ID + "/" + PICTURE;
  const entries = Array.from({ length: 180 }, (_, i) => ({
    id: "art" + i, title: "Portrait " + i, kind: "npc", author: "gm",
    relation: "neutral", revision: 1, created: 100 + i, image: art + "?original=" + i,
    ...(i === 0 ? { thumbnail: art + "?small" } : {}),
    ...(i === 1 ? { thumbnail: "worlds/test/missing.webp" } : {}),
  }));
  const requested = new Set();
  trusted.on("request", (request) => requested.add(request.url().split("?").at(-1)));
  await gm.evaluate(([id, entries]) => game.settings.set(id, "entries-npc", { entries }), [ID, entries]);
  await trusted.bringToFront();
  await go(trusted, "npc");
  await expectCount(trusted.locator("#list article"), entries.length);
  const cover = (i) => card(trusted, entries[i].title).locator(".cover img");
  await expectAttr(cover(0), "src", "/" + art + "?small");
  await expectAttr(cover(1), "src", "/" + art + "?original=1");
  await eventually(async () => {
    const [src, width, height] = await cover(2).evaluate((el) => [el.src, el.naturalWidth, el.naturalHeight]);
    assert.match(src, /^blob:/);
    assert.equal(Math.max(width, height), 384);
  });
  assert.ok(!requested.has("original=0"), "a saved thumbnail avoids fetching its original");
  assert.ok(!requested.has("original=179"), "off-screen originals stay unloaded");
  await open(trusted, "Portrait 0");
  await expectAttr(trusted.locator("#panel .portrait img"), "src", "/" + art + "?original=0");
  await closePanel(trusted);
  await card(trusted, "Portrait 2").dragTo(card(trusted, "Portrait 0"));
  await expectText(menuOf(trusted, "#sort").locator(".menu-value"), "Manual order");
  await expectText(trusted.locator("#list article h2").first(), "Portrait 2");
  await choose(menuOf(trusted, "#sort"), "title");
  await expectText(trusted.locator("#list article h2").first(), "Portrait 0");
  await choose(menuOf(trusted, "#sort"), "manual");
  await expectText(trusted.locator("#list article h2").first(), "Portrait 2");
  await player.bringToFront();
  await go(player, "npc");
  await expectText(player.locator("#list article h2").first(), "Portrait 2");
  await expectText(menuOf(player, "#sort").locator(".menu-value"), "Ordem manual");
  step("180 portraits: lazy WebP thumbnails, fallback, originals and shared manual order");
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
  await legacyEntries();
  await foldersAndMenus();
  await gods();
  await theories();
  await lore();
  await authorship();
  await images();
  await storage(pages, false);
  await offline();
  await readingPrefs();
  await layout();
  await largeGallery();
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
