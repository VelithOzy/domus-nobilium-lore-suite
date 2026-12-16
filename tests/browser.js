import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const pages = {},
  errors = [];
const context = await browser.newContext({
  viewport: { width: 1440, height: 940 },
});
await context.route("**/*", (route) => {
  const path = new URL(route.request().url()).pathname
    .replace("/modules/domus-nobilium-lore-suite/", "")
    .replace(/^\//, "");
  if (!path)
    return route.fulfill({
      contentType: "text/html",
      body: '<!DOCTYPE html><script type="module" src="/tests/foundry.js"></script>',
    });
  if (!/^(tests|scripts|assets|styles)\//.test(path)) return route.abort();
  return route.fulfill({ path });
});
const click = async (p, act, id) =>
  p
    .locator('[data-act="' + act + '"]' + (id ? '[data-id="' + id + '"]' : ""))
    .first()
    .click();
const fill = (p, name, value) => p.locator('[name="' + name + '"]').fill(value);
const submit = (p) => p.locator("#panel button[type=submit]").click();
const labels = async (p, selector, expected) =>
  assert.deepEqual(
    (await p.locator(selector + " button").allTextContents()).map((t) =>
      t.trim(),
    ),
    expected,
  );
try {
  for (const actor of ["gm", "trusted", "player", "away"]) {
    const p = (pages[actor] = await context.newPage());
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => {
      errors.push(e);
      console.error(e);
    });
    await p.exposeFunction("publish", (msg) =>
      Promise.all(
        Object.entries(pages)
          .filter(([id]) => id !== "away")
          .map(([, q]) =>
            q.evaluate(
              ([actor, msg]) => window.receive(actor, msg),
              [actor, msg],
            ),
          ),
      ),
    );
    await p.goto("https://journal.test/#" + actor);
    await p.waitForFunction(() => window.game?.ready);
    await p.keyboard.press("j");
    await p.locator("dialog").waitFor();
  }
  const { gm, trusted, player, away } = pages;
  assert.equal(await player.locator('[data-act="new"]').count(), 0);
  await gm.bringToFront();
  await click(gm, "starter");
  await player.locator("article").first().waitFor();
  assert.equal(await player.locator("article").count(), 9);
  await player.keyboard.press("j");
  await click(gm, "award");
  assert.ok(await gm.locator("#panel [type=submit]").isDisabled());
  await click(gm, "all");
  assert.equal(
    await gm.locator("#panel [type=submit]").innerText(),
    "Award (3)",
  );
  await gm.screenshot({ path: "dist/award.png" });
  await submit(gm);
  await player
    .locator(".alerts")
    .filter({ hasText: "Achievement unlocked" })
    .first()
    .waitFor();
  const snapshot = await gm.evaluate(() => game.settings.get("", "journal"));
  await away.evaluate((value) => window.receive("gm", { value }), snapshot);
  await away
    .locator(".alerts")
    .filter({ hasText: "Achievement unlocked" })
    .first()
    .waitFor();
  await away.evaluate((value) => window.receive("gm", { value }), snapshot);
  assert.equal(await away.locator(".alerts > div").count(), 1);
  await player.keyboard.press("j");
  assert.equal(await player.locator(".won").count(), 1);
  await gm.evaluate(() =>
    window.receive("player", {
      doc: "player",
      changed: {
        flags: {
          "domus-nobilium-lore-suite": {
            request: JSON.stringify({
              token: "aaaaaaaabbbbbbbb",
              action: {
                op: "award",
                id: game.settings.get("", "journal").entries[1].id,
                players: ["player"],
              },
            }),
          },
        },
      },
    }),
  );
  await gm.evaluate(() => document.fonts.ready);
  assert.equal(await gm.locator(".won").count(), 1);
  fs.mkdirSync("dist", { recursive: true });
  await gm.locator(".alerts > div").waitFor({ state: "hidden" });
  await gm.mouse.move(1, 1);
  await gm.screenshot({ path: "dist/achievements.png" });
  await gm.setViewportSize({ width: 1280, height: 800 });
  await gm.screenshot({ path: "dist/laptop.png" });
  assert.ok(
    await gm
      .locator("article")
      .last()
      .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
  );
  await gm.setViewportSize({ width: 768, height: 1024 });
  await gm.screenshot({ path: "dist/tablet.png" });
  await gm.setViewportSize({ width: 1440, height: 940 });
  await trusted.bringToFront();
  await click(trusted, "new");
  await fill(trusted, "title", "Journey");
  await fill(trusted, "subtitle", "A new start.");
  await click(trusted, "image");
  await click(trusted, "browse");
  await trusted.locator("#browser button").first().click();
  await submit(trusted);
  await player.getByText("Journey", { exact: true }).waitFor();
  await player.bringToFront();
  await labels(player, "nav", ["Achievements", "Entities", "Lore"]);
  await click(player, "tab", "entities");
  await labels(player, ".switch", ["NPCs", "Factions", "Pantheons"]);
  await click(player, "new");
  await player.screenshot({ path: "dist/entity.png" });
  await fill(player, "title", "José");
  await player.keyboard.press("j");
  await player.locator("[name=relation]").selectOption("allied");
  await player.locator("[name=dead]").check();
  await submit(player);
  await player.getByText("Joséj").waitFor();
  await click(gm, "tab", "entities");
  assert.match(await gm.locator("#list").innerText(), /Dead/);
  await click(player, "bookmark");
  await click(player, "favorites");
  await player.locator("#search").fill("jose");
  assert.equal(await player.locator("article").count(), 1);
  await player.locator("#search").fill("nobody");
  await click(player, "reset");
  assert.equal(await player.locator("article").count(), 1);
  await click(player, "tab", "lore");
  await labels(player, ".switch", ["Theories", "Preludes"]);
  await click(player, "new");
  await fill(player, "title", "Omen");
  await fill(player, "body", "The bell rings twice.");
  await player.evaluate(() => setOnline(false));
  await submit(player);
  await player.locator("#panel [role=alert]").waitFor();
  assert.equal(
    await player.locator("[name=body]").inputValue(),
    "The bell rings twice.",
  );
  await player.evaluate(() => setOnline(true));
  await submit(player);
  await trusted.bringToFront();
  await click(trusted, "tab", "lore");
  await click(trusted, "vote");
  await click(trusted, "detail");
  await fill(trusted, "text", "I heard it too.");
  await submit(trusted);
  await player.bringToFront();
  await click(player, "detail");
  await player.getByText("I heard it too.").waitFor();
  await player.locator("#panel .head button").click();
  await click(player, "kind", "prelude");
  await click(player, "new");
  await fill(player, "title", "A memory");
  await fill(player, "body", "**Dawn**");
  await click(player, "insert");
  await player.locator("#picker .swatch").first().click();
  await click(player, "preview");
  await player.locator("#preview img").waitFor();
  await submit(player);
  await player.locator("article").waitFor();
  await click(player, "settings");
  await player.locator("#language").selectOption("pt-BR");
  await player.locator("#panel .head button").click();
  await player.getByText("Prelúdios", { exact: true }).waitFor();
  await labels(player, "nav", ["Conquistas", "Entidades", "História"]);
  await labels(player, ".switch", ["Teorias", "Prelúdios"]);
  await player.setViewportSize({ width: 390, height: 844 });
  await click(player, "tab", "achievements");
  assert.ok(
    await player
      .locator("#page")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await player.screenshot({ path: "dist/mobile.png" });
  assert.ok(
    await player
      .locator("article img")
      .first()
      .evaluate((img) => img.naturalWidth > 0),
  );
  await player.setViewportSize({ width: 320, height: 640 });
  await click(player, "tab", "entities");
  await labels(player, ".switch", ["PNJs", "Facções", "Panteões"]);
  await click(player, "kind", "pantheon");
  await click(player, "new");
  await fill(player, "title", "A".repeat(90));
  await submit(player);
  await player.locator("article").waitFor();
  for (const target of ["#page", "article", ".card"])
    assert.ok(
      await player
        .locator(target)
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      target,
    );
  await player.keyboard.press("Escape");
  await player.locator("dialog").waitFor({ state: "hidden" });
  await trusted.bringToFront();
  await trusted.keyboard.press("Escape");
  await click(trusted, "tab", "achievements");
  await click(trusted, "new");
  await trusted.evaluate(() => (game.user.can = () => false));
  await click(trusted, "image");
  assert.ok(await trusted.locator('[data-act="upload"]').isDisabled());
  assert.ok(await trusted.locator('[data-act="browse"]').isDisabled());
  await trusted.locator("#picker .swatch").first().click();
  await trusted.evaluate(() => (game.user.can = () => true));
  await click(trusted, "image");
  await trusted.locator("#file").setInputFiles("assets/relic-2.webp");
  await trusted.locator("#picker").waitFor({ state: "hidden" });
  assert.match(
    await trusted.locator("[name=image]").inputValue(),
    /storage\/\w+\.webp$/,
  );
  assert.deepEqual(errors, []);
  console.log("GM, trusted player, player and offline catch-up tests passed.");
} finally {
  await browser.close();
}
