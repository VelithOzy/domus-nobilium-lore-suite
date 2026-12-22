// Quests in the journal and the tracker on the game screen.
import assert from "node:assert/strict";
import {
  ID, browser, context, pages, errors, act, boot, card, choose, clean, closePanel, eventually,
  expectAttr, expectCount, expectContains, expectText, expectTexts, go, heading, listTitles, menuOf,
  newEntry, noOverflow, open, openPanel, pause, save, screenshot, sheetTitle, step, stored, texts,
} from "./harness.js";

const tab = (p, status) => p.locator(`.tabs [data-id="${status}"]`);
const counts = async (p) => (await texts(p.locator(".tabs small"))).map((n) => Number(n || 0));
const objective = (p, text) => p.locator("#panel .objective", { hasText: text });
const states = async (title) => (await stored("quest", title)).objectives.map((o) => [o.text, o.state]);
const toast = (p, text) => p.locator("dialog .alerts > div", { hasText: text });
async function write(p, title, values, steps) {
  await newEntry(p, title, values);
  for (const text of steps) {
    await p.locator('#panel [name="objective"]').last().fill(text);
    await p.keyboard.press("Enter");
  }
}

async function quests() {
  const { gm, trusted, player } = pages;
  await trusted.bringToFront();
  for (const p of [gm, trusted, player]) await go(p, "quest");
  await expectText(heading(player), "Quests");
  await expectText(trusted.locator("#list .empty h2"), "Nothing here yet");
  // Players read; only journal managers write.
  assert.equal(await act(player, "new").count(), 0);
  assert.equal(await act(player, "newFolder").count(), 0);

  // Enter adds the next objective; the empty one left at the end isn't saved.
  await write(trusted, "The broken seal", { giver: "Ysolde", reward: "300 gold", notes: "Find who broke it." },
    ["Reach the bridge", "Find the letter", "Ask around"]);
  assert.equal(await trusted.locator('#panel [name="objective"]').count(), 4);
  await trusted.locator("#panel .step").nth(1).locator('[data-act="stepUp"]').click();
  assert.equal(
    await trusted.locator("#panel .step").first().locator("input").evaluate((el) => el === el.getRootNode().activeElement),
    true,
    "moved to the top, the objective keeps the keyboard",
  );
  await trusted.locator("#panel .step").nth(2).locator('[data-act="stepOut"]').click();
  await save(trusted);
  assert.deepEqual(await states("The broken seal"), [["Find the letter", "open"], ["Reach the bridge", "open"]]);
  assert.equal((await stored("quest", "The broken seal")).status, "active");
  for (const p of [gm, player]) await expectText(toast(p, "The broken seal").first(), "New questThe broken seal");
  assert.equal(await toast(trusted, "The broken seal").count(), 0, "no news for whoever wrote it");

  // A player sees everything and can change nothing but their own pins.
  await player.bringToFront();
  await open(player, "The broken seal");
  await expectTexts(player.locator("#panel .facts dt"), ["Given by", "Reward"]);
  await expectCount(player.locator("#panel .objective"), 2);
  for (const control of ["objective", "questStatus", "primary", "edit", "delete"])
    assert.equal(await player.locator(`#panel [data-act="${control}"]`).count(), 0, control);
  await expectCount(player.locator('#panel [data-act="pin"]'), 1);

  // One click ticks; a double click goes on to failed. Others see it live, on the open page.
  await trusted.bringToFront();
  await open(trusted, "The broken seal");
  await objective(trusted, "Find the letter").click();
  await objective(trusted, "Reach the bridge").dblclick();
  await eventually(async () =>
    assert.deepEqual(await states("The broken seal"), [["Find the letter", "done"], ["Reach the bridge", "failed"]]));
  await expectCount(player.locator("#panel .objective.done"), 1);
  await expectCount(player.locator("#panel .objective.failed"), 1);
  await expectText(player.locator("#panel .objectives-head .count"), "1/2");
  await objective(trusted, "Reach the bridge").click();
  await eventually(async () => assert.equal((await states("The broken seal"))[1][1], "open"));

  // A tick made while the GM's editor is open survives the GM saving it.
  await gm.bringToFront();
  await open(gm, "The broken seal");
  await openPanel(gm, gm.locator('#panel [data-act="edit"]'));
  assert.equal(await gm.locator("#panel .pick-questStatus").count(), 0, "status is changed on the page");
  await gm.locator('#panel [name="objective"]').first().fill("Find the burnt letter");
  await objective(trusted, "Reach the bridge").click();
  await eventually(async () => assert.equal((await states("The broken seal"))[1][1], "done"));
  await save(gm);
  assert.deepEqual(await states("The broken seal"), [["Find the burnt letter", "done"], ["Reach the bridge", "done"]]);

  // The main quest is one, and only while in progress.
  const primary = trusted.locator('#panel [data-act="primary"]');
  await primary.click();
  await expectAttr(primary, "aria-pressed", "true");
  await expectCount(card(player, "The broken seal").locator(".tag.main"), 1);
  await closePanel(player);

  // Finishing it moves it to its tab and tells the others.
  await trusted.locator('#panel [data-act="questStatus"][data-id="completed"]').click();
  await expectText(toast(player, "Quest completed").first(), "Quest completedThe broken seal");
  assert.equal(await toast(trusted, "Quest completed").count(), 0);
  assert.equal((await stored("quest", "The broken seal")).primary, false);
  await expectCount(primary, 0);
  await closePanel(trusted);
  await expectText(trusted.locator("#list .empty h2"), "No quest in progress");
  await eventually(async () => assert.deepEqual(await counts(player), [0, 0, 1, 0]));

  // Status on creation, folders, and tab counts that follow the search.
  await openPanel(trusted, act(trusted, "newFolder").first());
  await trusted.locator('#panel [name="name"]').fill("Porto");
  await save(trusted);
  await newEntry(trusted, "Debt in Porto", { giver: "Tor" });
  await choose(trusted.locator("#panel .pick-questStatus .menu"), "available");
  await choose(trusted.locator("#panel .pick-author .menu"), "gm");
  await save(trusted);
  await expectText(toast(gm, "Debt in Porto").first(), "New questDebt in Porto");
  await pause(200);
  assert.equal(await toast(trusted, "Debt in Porto").count(), 0, "no news for whoever wrote it, author or not");
  assert.equal((await stored("quest", "Debt in Porto")).status, "available");
  await write(trusted, "Night watch", {}, ["Light the beacon"]);
  await save(trusted);
  await eventually(async () => assert.deepEqual(await counts(trusted), [1, 1, 1, 0]));
  await trusted.locator("#search").fill("seal");
  await eventually(async () => assert.deepEqual(await counts(trusted), [0, 0, 1, 0]));
  await expectText(trusted.locator("#list .empty p"), "The other tabs hold the rest.");
  await tab(trusted, "completed").click();
  assert.deepEqual(await listTitles(trusted), ["The broken seal"]);
  await trusted.locator("#search").fill("burnt");
  await expectCount(trusted.locator("#list article"), 1);
  await go(trusted, "npc");
  await go(trusted, "quest");
  await expectAttr(tab(trusted, "active"), "aria-pressed", "true");
  step("quests: write, tick, main quest, tabs, news, permissions");
}

async function tracker() {
  const { gm, trusted, player } = pages;
  const box = (p) => p.locator("#tracker");
  const rows = (p) => texts(p.locator("#tracker .tracked .name"));
  // Nothing pinned and no main quest: nothing on screen.
  for (const p of [gm, trusted, player]) assert.ok(await box(p).isHidden());
  await trusted.bringToFront();
  await write(trusted, "The drowned abbey", {}, ["Hire a boat", "Dive"]);
  await save(trusted);

  // Each person pins their own, from the list or the page.
  await player.bringToFront();
  await card(player, "Night watch").locator('[data-act="pin"]').click();
  await expectAttr(card(player, "Night watch").locator('[data-act="pin"]'), "aria-pressed", "true");
  await player.keyboard.press("Escape");
  await player.locator("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await rows(player), ["Night watch"]);
  assert.ok(await box(trusted).isHidden(), "someone else's pin");

  // The main quest comes first, for everyone.
  await trusted.bringToFront();
  await open(trusted, "The drowned abbey");
  await trusted.locator('#panel [data-act="primary"]').click();
  await eventually(async () => assert.deepEqual(await rows(player), ["The drowned abbey", "Night watch"]));
  await expectTexts(player.locator("#tracker .objective"), ["Hire a boat: open", "Dive: open"]);
  assert.equal(await player.locator('#tracker [data-act="objective"]').count(), 0, "players only read");

  // Until it is dragged it stays beside Foundry's sidebar, open or closed.
  const beside = () =>
    box(player).evaluate((el) => document.getElementById("sidebar").getBoundingClientRect().left - el.getBoundingClientRect().right);
  await player.evaluate(() => {
    const el = document.createElement("div");
    el.id = "sidebar";
    el.style = "position:fixed;right:0;top:0;bottom:0;width:48px";
    document.body.append(el);
    window.dispatchEvent(new Event("resize"));
  });
  assert.equal(await beside(), 16);
  await player.evaluate(() => (document.getElementById("sidebar").style.width = "348px"));
  await eventually(async () => assert.equal(await beside(), 16));
  await player.evaluate(() => document.getElementById("sidebar").remove());

  // Managers tick right there, and everyone's tracker follows.
  await closePanel(trusted);
  await trusted.keyboard.press("Escape");
  await trusted.locator("dialog").waitFor({ state: "hidden" });
  await trusted.locator("#tracker .objective", { hasText: "Hire a boat" }).click();
  await expectTexts(player.locator("#tracker .objective"), ["Hire a boat: done", "Dive: open"]);
  await expectText(player.locator("#tracker .tracked small").first(), "1/2");
  assert.equal(
    await trusted.evaluate((id) => document.getElementById(id).shadowRoot.activeElement, ID),
    null,
    "a mouse click leaves no focus, so Space still pauses the game",
  );
  await screenshot(trusted, "ui-tracker.png");

  // Quests open and close on their own, and so does the whole panel.
  await player.bringToFront();
  const night = player.locator("#tracker .tracked").nth(1);
  assert.equal(await night.locator(".objective").count(), 0);
  await night.locator('[data-act="expand"]').click();
  await expectTexts(night.locator(".objective"), ["Light the beacon: open"]);
  await player.locator('#tracker [data-act="fold"]').click();
  await expectCount(player.locator("#tracker .tracked"), 0);
  await player.locator('#tracker [data-act="fold"]').click();
  await expectCount(player.locator("#tracker .tracked"), 2);

  // It follows the drag, remembers the place and never leaves a smaller window.
  const head = await player.locator("#tracker header").boundingBox();
  await player.mouse.move(head.x + 40, head.y + 12);
  await player.mouse.down();
  await player.mouse.move(1000, 500, { steps: 5 });
  await player.mouse.move(5000, 5000, { steps: 2 });
  await player.mouse.up();
  const inside = async () => {
    const [b, [w, h]] = [await box(player).boundingBox(), await player.evaluate(() => [innerWidth, innerHeight])];
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= w && b.y + b.height <= h, JSON.stringify(b));
    return b;
  };
  assert.ok((await inside()).x > 1000);
  await player.setViewportSize({ width: 390, height: 600 });
  await eventually(inside);
  await player.setViewportSize({ width: 1440, height: 940 });
  await eventually(async () => assert.ok((await inside()).x > 1000, "back where it was left"));

  // The title opens the quest in the journal, on its own tab.
  await player.locator("#tracker .name", { hasText: "Night watch" }).click();
  await expectText(sheetTitle(player), "Night watch");
  await closePanel(player);
  await expectAttr(tab(player, "active"), "aria-pressed", "true");

  // Finished and deleted quests leave.
  await gm.bringToFront();
  await go(gm, "quest");
  await open(gm, "The drowned abbey");
  await gm.locator('#panel [data-act="questStatus"][data-id="failed"]').click();
  await expectText(toast(player, "Quest failed").first(), "Quest failedThe drowned abbey");
  await eventually(async () => assert.deepEqual(await rows(player), ["Night watch"]));
  await closePanel(gm);
  await open(gm, "Night watch");
  await gm.locator('#panel [data-act="delete"]').click();
  await eventually(async () => assert.ok(await box(player).evaluate((el) => el.hidden)));

  // Anyone can turn it off.
  await tab(gm, "available").click();
  await card(gm, "Debt in Porto").locator('[data-act="pin"]').click();
  const hidden = () => box(gm).evaluate((el) => el.hidden);
  await eventually(async () => assert.equal(await hidden(), false));
  await openPanel(gm, act(gm, "settings"));
  await choose(menuOf(gm, "#questTracker"), "off");
  await eventually(async () => assert.equal(await hidden(), true));
  await choose(menuOf(gm, "#questTracker"), "on");
  await eventually(async () => assert.equal(await hidden(), false));
  await closePanel(gm);
  step("tracker: main quest, pins, ticks, folding, dragging, opening, leaving, off");
}

async function phone() {
  const { trusted: p } = pages;
  await p.bringToFront();
  await p.keyboard.press("j");
  await p.locator("dialog").waitFor();
  await openPanel(p, act(p, "settings"));
  await choose(menuOf(p, "#language"), "pt-BR");
  await closePanel(p);
  await go(p, "quest");
  await noOverflow(p, "1440 quests");
  await p.setViewportSize({ width: 390, height: 844 });
  await noOverflow(p, "390 quests");
  // Even with a dozen quests in each, all four tabs fit.
  assert.ok(
    await p.locator(".tabs").evaluate((el) => {
      const counts = [...el.querySelectorAll("small")];
      const was = counts.map((c) => c.textContent);
      counts.forEach((c) => (c.textContent = "12"));
      const fits = el.scrollWidth <= el.clientWidth;
      counts.forEach((c, i) => (c.textContent = was[i]));
      return fits;
    }),
    "the four tabs fit on a phone",
  );
  for (const status of ["active", "available", "completed", "failed"]) {
    await tab(p, status).click();
    const r = await tab(p, status).boundingBox();
    assert.ok(r.x >= 0 && r.x + r.width <= 390, status + " tab is in view");
  }
  await expectTexts(p.locator(".tabs button > span"), ["Em andamento", "Disponíveis", "Concluídas", "Falhas"]);
  await expectContains(p.locator("#list article h2").first(), "The drowned abbey");
  await p.setViewportSize({ width: 1440, height: 940 });
  step("phone and Portuguese");
}

try {
  await boot(pages, context, ["gm", "trusted", "player"]);
  await quests();
  await tracker();
  await phone();
  assert.deepEqual(errors, []);
  console.log("Quests work for the GM, a trusted player and a player.");
} finally {
  await browser.close();
}
