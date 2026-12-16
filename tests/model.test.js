import test from "node:test";
import assert from "node:assert/strict";
import { change, relic, validImage, fields } from "../scripts/model.js";
import { prose } from "../scripts/render.js";
import { templates, translate } from "../scripts/text.js";

const gm = { id: "gm", role: 4, isGM: true },
  trusted = { id: "t", role: 2 },
  player = { id: "p", role: 1 };
let n = 0;
const apply = (entries, user, op, args = {}) =>
  change(
    entries,
    { op, id: entries[0]?.id, ...args },
    user,
    [gm, trusted, player],
    () => String(++n),
    100,
  );
const data = {
  title: "T",
  subtitle: "S",
  image: relic(0),
  relation: "allied",
  dead: true,
  body: "test",
};
const create = (user, kind) => apply([], user, "create", { kind, data });
test("trusted creation, GM-only grants, no duplicate unlocks or post-award rewrites", () => {
  assert.throws(() => create(player, "achievement"), /forbidden/);
  const a = create(trusted, "achievement");
  for (const u of [trusted, player])
    assert.throws(
      () => apply(a, u, "award", { players: ["p"], isGM: true }),
      /forbidden/,
    );
  const won = apply(a, gm, "award", { players: ["p", "t", "p"] });
  assert.deepEqual(apply(won, gm, "award", { players: ["p"] }), won);
  assert.equal(won[0].awards.length, 2);
  assert.throws(
    () => apply(won, trusted, "edit", { revision: 1, data }),
    /forbidden/,
  );
  assert.throws(
    () => apply(won, trusted, "delete", { revision: 1 }),
    /forbidden/,
  );
  assert.throws(() => apply(won, gm, "award", { players: ["gm"] }), /invalid/);
  assert.equal(a[0].awards.length, 0);
});
test("all entity types, independent relations and guarded edits", () => {
  for (const kind of ["npc", "pantheon", "faction", "theory", "prelude"]) {
    const a = create(player, kind);
    const b = apply(a, player, "edit", {
      revision: 1,
      data: { ...data, title: "New", author: "gm" },
    });
    assert.equal(b[0].author, "p");
    assert.throws(
      () => apply(b, player, "edit", { revision: 1, data }),
      /stale/,
    );
    assert.throws(
      () => apply(b, trusted, "delete", { revision: 2 }),
      /forbidden/,
    );
    assert.equal(apply(b, gm, "delete", { revision: 2 }).length, 0);
    if (kind === "npc") {
      assert.equal(b[0].relation, "allied");
      assert.equal(b[0].dead, true);
    }
  }
});
test("one vote per account, discussion authorship and GM moderation", () => {
  const a = create(player, "theory");
  const b = apply(a, trusted, "vote");
  assert.deepEqual(apply(b, trusted, "vote"), a);
  const c = apply(b, trusted, "comment", { text: " A clue! ", author: "p" });
  assert.equal(c[0].comments[0].author, "t");
  const comment = c[0].comments[0].id;
  assert.throws(
    () => apply(c, player, "removeComment", { comment }),
    /forbidden/,
  );
  assert.deepEqual(apply(c, gm, "removeComment", { comment }), b);
  assert.throws(
    () => apply(b, player, "status", { status: "confirmed" }),
    /forbidden/,
  );
  assert.equal(
    apply(b, gm, "status", { status: "disproved" })[0].status,
    "disproved",
  );
});
test("images stay local and prose escapes HTML", () => {
  for (const path of [
    "https://bad.com/x.jpg",
    "//bad.com/x.jpg",
    "../evil.jpg",
    "icons/%2e%2e/x.svg",
    "javascript:evil.jpg",
    "x%252F.png",
    "x%00.png",
    "abc.png?x",
    "a.html",
  ])
    assert.equal(validImage(path), false, path);
  assert.ok(validImage("icons/An Album/óleo.webp"));
  const html = prose(
    "<script>alert(0)</script>\n![<x>](icons/eye.svg)\n![](//evil.test/a.png)\n**bold**",
    (x) => x,
  );
  assert.ok(html.includes("<p>&lt;script&gt;alert(0)&lt;/script&gt;</p>"));
  assert.ok(html.includes("<figcaption>&lt;x&gt;</figcaption>"));
  assert.ok(html.includes("<p>![](//evil.test/a.png)</p>"));
  assert.equal(
    prose("<SCRIPT>untrusted</SCRIPT>", (x) => x),
    "<p>&lt;SCRIPT&gt;untrusted&lt;/SCRIPT&gt;</p>",
  );
  assert.match(html, /<strong>bold<\/strong>/);
  assert.equal(html.match(/<img/g).length, 1);
});
test("localized templates and form labels", () => {
  for (const lang of ["en", "pt-BR"]) {
    const data = templates(lang).map(([title, subtitle], i) => ({
      title,
      subtitle,
      image: relic(i),
    }));
    assert.equal(apply([], gm, "starter", { data }).length, 9);
    for (const key of Object.values(fields).flat())
      assert.ok(translate(lang, key));
  }
});
