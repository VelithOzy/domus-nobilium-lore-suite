// What must hold still while others use the journal: menus, focus, scroll, pictures, drafts.
import assert from "node:assert/strict";
import {
  ID, PICTURE, browser, context, pages, errors, act, boot, card, choose, closePanel, eventually,
  expectAttr, expectCount, expectText, go, isFocused, listTitles, menuOf, noOverflow, open, step,
} from "./harness.js";

const art = "modules/" + ID + "/" + PICTURE;
const base = (kind, i, more) => ({
  id: kind + i, kind, author: "gm", created: 1000 + i, revision: 1, folder: "", ...more,
});
const folder = (i) => ({ id: "f" + i, kind: "npc", name: "Folder " + String(i).padStart(2, "0"), author: "gm", created: 1 });
async function seed() {
  await pages.gm.evaluate(([w]) => window.publish({ world: w }), [{
    folders: { folders: Array.from({ length: 40 }, (_, i) => folder(i)) },
    "entries-npc": {
      entries: Array.from({ length: 60 }, (_, i) =>
        base("npc", i, { title: "Portrait " + String(i).padStart(2, "0"), relation: "neutral", notes: "", image: art + "?n=" + i })),
    },
    "entries-pantheon": { entries: [base("pantheon", 0, { title: "Velaria", folder: "p", image: art + "?god" })] },
    "entries-theory": {
      entries: [0, 1].map((i) =>
        base("theory", i, { title: "Theory " + i, body: "See [the other](@theory" + (1 - i) + ").\n" + "Line.\n\n".repeat(60), votes: [], comments: [], status: "open", heat: "" })),
    },
  }]);
  await pages.gm.evaluate(() => {
    const { folders } = window.snapshot().folders;
    return window.publish({ key: "folders", value: { folders: [...folders, { id: "p", kind: "pantheon", name: "Old Gods", author: "gm", created: 1 }] } });
  });
}
// Someone else changes a theory: vote or comment, straight on the shared world.
const elsewhere = (id = "theory0", change = { votes: ["away"] }) =>
  pages.gm.evaluate(([id, change]) => {
    const { entries } = structuredClone(window.snapshot()["entries-theory"]);
    Object.assign(entries.find((e) => e.id === id), change);
    return window.publish({ key: "entries-theory", value: { entries } });
  }, [id, change]);
// The journal redraws shortly after a change arrives.
const settled = (p) => p.evaluate(() => new Promise((r) => setTimeout(r, 120)));

async function page() {
  const { trusted: p, gm } = pages;
  await p.bringToFront();
  await go(p, "npc");
  await expectCount(p.locator("#list article"), 60);
  const first = card(p, "Portrait 00").locator(".cover img");
  await eventually(async () => assert.ok(await first.evaluate((el) => el.complete && el.naturalWidth > 0)));
  await first.evaluate((el) => (el.closest("article").mark = "same node"));
  const same = () => p.locator("#list article").first().evaluate((el) => el.mark);
  const loaded = () => first.evaluate((el) => el.complete && el.naturalWidth > 0);

  // An open menu stays open, and the cards behind it are the very same.
  const sort = menuOf(p, "#sort");
  await sort.locator(".menu-button").click();
  await elsewhere();
  await settled(p);
  assert.ok(await sort.locator(".menu-list").isVisible(), "the sort menu stays open");
  assert.equal(await same(), "same node");
  assert.ok(await loaded(), "the cover never went away");

  // Letters jump to an option and never reach Foundry's own shortcuts.
  await p.evaluate(() => {
    window.reached = [];
    window.addEventListener("keydown", (e) => window.reached.push(e.key));
  });
  await p.keyboard.press("m");
  assert.ok(await isFocused(sort.locator("[role=option][data-value=manual]")), "m finds Manual order");
  await p.keyboard.press("j");
  assert.ok(await p.locator("dialog").isVisible(), "J in a menu doesn't close the journal");
  assert.deepEqual(await p.evaluate(() => window.reached), []);
  await p.keyboard.press("Escape");
  await sort.locator(".menu-list").waitFor({ state: "hidden" });

  // The search caret, and a filtered card's picture.
  const search = p.locator("#search");
  await search.fill("portrait 0");
  await expectCount(p.locator("#list article"), 10);
  assert.equal(await same(), "same node");
  assert.ok(await loaded(), "filtering keeps loaded covers");
  await search.evaluate((el) => el.setSelectionRange(2, 2));
  await elsewhere("theory0", { votes: [] });
  await settled(p);
  assert.ok(await isFocused(search));
  assert.equal(await search.evaluate((el) => el.selectionStart), 2, "the caret stays");
  await search.fill("");
  await expectCount(p.locator("#list article"), 60);

  // Keyboard focus stays on a control that redraws.
  await act(p, "favorites").focus();
  await p.keyboard.press("Enter");
  await expectAttr(act(p, "favorites"), "aria-pressed", "true");
  assert.ok(await isFocused(act(p, "favorites")), "Bookmarks keeps the focus");
  await p.keyboard.press("Enter");
  await expectCount(p.locator("#list article"), 60);

  // The index keeps its place: on a change elsewhere, and when a folder far down is chosen.
  const rail = p.locator(".rail");
  const top = () => rail.evaluate((el) => el.scrollTop);
  await rail.evaluate((el) => (el.scrollTop = 700));
  await elsewhere();
  await settled(p);
  assert.equal(await top(), 700);
  await rail.locator('nav [data-act="folder"][data-id="f30"]').click();
  await expectText(p.locator("main h1"), "Folder 30");
  assert.equal(await top(), 700);
  await go(p, "npc");

  await go(p, "pantheon");
  assert.match(
    await p.locator(".pantheon-head h2").first().evaluate((el) => getComputedStyle(el).font),
    /^600 19px.*dn-literata/,
  );
  // Another god in the same pantheon changes its count, not the covers in it.
  const god = card(p, "Velaria").locator(".cover img");
  await eventually(async () => assert.ok(await god.evaluate((el) => el.complete && el.naturalWidth > 0)));
  await god.evaluate((el) => (el.mark = "same picture"));
  await gm.evaluate(() => {
    const { entries } = structuredClone(window.snapshot()["entries-pantheon"]);
    return window.publish({ key: "entries-pantheon", value: { entries: [...entries, { ...entries[0], id: "pantheon1", title: "Aurel" }] } });
  });
  await expectText(p.locator(".pantheon-head small").first(), "2");
  assert.equal(await god.evaluate((el) => el.mark), "same picture");
  assert.deepEqual(await listTitles(p), ["Aurel", "Velaria"]);
  step("page: menus, covers, caret, focus and index hold still");
}

async function entry() {
  const { trusted: p, gm } = pages;
  await go(p, "theory");
  // A card that only changes place keeps the focus.
  await elsewhere("theory1", { votes: ["away"] });
  await elsewhere("theory0", { votes: ["away", "player"] });
  await expectText(card(p, "Theory 0").locator(".vote b"), "2");
  await settled(p);
  await card(p, "Theory 1").locator(".hit").focus();
  await elsewhere("theory0", { votes: [] });
  await eventually(async () => assert.deepEqual(await listTitles(p), ["Theory 1", "Theory 0"]));
  assert.ok(await isFocused(card(p, "Theory 1").locator(".hit")), "the moved card keeps the focus");
  await elsewhere("theory0", { votes: ["away"] });
  await open(p, "Theory 0");
  // The folder menu of an open entry outlives someone else's comment, and then catches up.
  const move = menuOf(p, "#move");
  await move.locator(".menu-button").scrollIntoViewIfNeeded();
  await settled(p);
  await move.locator(".menu-button").click();
  await elsewhere("theory0", { comments: [{ id: "c1", author: "player", at: 1, text: "I saw him." }] });
  await settled(p);
  assert.ok(await move.locator(".menu-list").isVisible(), "the folder menu stays open");
  await p.keyboard.press("Escape");
  await expectText(p.locator("#panel .comment p"), "I saw him.");

  // Focus stays on the same control; the draft keeps its text and caret.
  const edit = p.locator('#panel [data-act="edit"]');
  await edit.focus();
  await elsewhere("theory0", { votes: ["away", "player"] });
  await expectText(p.locator("#panel .vote b"), "2");
  assert.ok(await isFocused(edit), "Edit keeps the focus");
  const draft = p.locator("#comment");
  await draft.fill("Not so fast");
  await draft.evaluate((el) => el.setSelectionRange(4, 4));
  const scroll = await p.locator(".sheet-body").evaluate((el) => el.scrollTop);
  await elsewhere("theory0", { votes: ["away"] });
  await expectText(p.locator("#panel .vote b"), "1");
  assert.equal(await draft.inputValue(), "Not so fast");
  assert.ok(await isFocused(draft));
  assert.equal(await draft.evaluate((el) => el.selectionStart), 4);
  assert.equal(await p.locator(".sheet-body").evaluate((el) => el.scrollTop), scroll);
  await draft.fill("");

  // A link opens the other entry at its top, not where this one was scrolled to.
  await p.locator(".sheet-body").evaluate((el) => (el.scrollTop = 500));
  await p.locator("#panel .prose .link").evaluate((el) => el.click());
  await expectText(p.locator("#panel .sheet-head h2"), "Theory 1");
  assert.equal(await p.locator(".sheet-body").evaluate((el) => el.scrollTop), 0);
  await p.keyboard.press("Escape");
  await expectText(p.locator("#panel .sheet-head h2"), "Theory 0");
  await closePanel(p);

  // Choosing while the page is behind still saves the choice.
  await go(p, "npc");
  await open(p, "Portrait 00");
  await menuOf(p, "#move").locator(".menu-button").click();
  await gm.evaluate(() => {
    const { entries } = structuredClone(window.snapshot()["entries-npc"]);
    entries[0].notes = "Changed meanwhile.";
    return window.publish({ key: "entries-npc", value: { entries } });
  });
  await settled(p);
  await menuOf(p, "#move").locator('[role=option][data-value="f3"]').click();
  await expectText(menuOf(p, "#move").locator(".menu-value"), "Folder 03");
  await expectText(p.locator("#panel .prose"), "Changed meanwhile.");
  await closePanel(p);
  step("entry: menus, focus, drafts and scroll hold still");
}

async function phone() {
  const { trusted: p } = pages;
  await p.setViewportSize({ width: 390, height: 844 });
  const inside = (sel) =>
    p.locator(sel).last().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth;
    });
  for (const kind of ["chronicle", "theory", "achievement", "place"]) {
    await go(p, kind);
    assert.ok(await inside(".rail nav > .kind[aria-current]"), kind + " is in view in the index");
  }
  await go(p, "npc");
  await p.locator('.tree.strip [data-id="f20"]').click();
  await expectText(p.locator("main h1"), "Folder 20");
  assert.ok(await inside(".tree.strip [aria-current]"), "the folder is in view in the strip");
  // The index is scrolled sideways here; a new count in it leaves an open menu alone.
  await go(p, "theory");
  const sort = menuOf(p, "#sort");
  await settled(p);
  await sort.locator(".menu-button").click();
  await pages.gm.evaluate((entry) => window.publish({ key: "entries-faction", value: { entries: [entry] } }), base("faction", 0, { title: "House Montfort", notes: "" }));
  await expectText(p.locator('.rail nav [data-id="faction"] small'), "1");
  await settled(p);
  assert.ok(await sort.locator(".menu-list").isVisible(), "the sort menu stays open on a phone");
  await p.keyboard.press("Escape");
  await noOverflow(p, "390");
  await p.setViewportSize({ width: 1440, height: 940 });
  step("phone: the selected kind and folder are in view");
}

try {
  await boot(pages, context, ["gm", "trusted"]);
  await seed();
  await page();
  await entry();
  await phone();
  assert.deepEqual(errors, []);
  console.log("The journal holds still.");
} finally {
  await browser.close();
}
