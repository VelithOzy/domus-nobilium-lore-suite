// Rules the elected GM applies to every journal change (scripts/model.js), plus the pure
// text helpers the journal renders with (scripts/render.js) and its translations (scripts/text.js).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  change,
  kinds,
  fields,
  sections,
  filed,
  pictured,
  limits,
  relations,
  states,
  heats,
  managed,
  questStates,
  stepStates,
  mayCreate,
  mayEdit,
  mayAuthor,
  mayFolder,
  oldRelic,
  validImage,
  remoteImage,
  anyImage,
  carry,
  safeImage,
  webImage,
  originOf,
} from "../scripts/model.js";
import {
  prose,
  picture,
  escape,
  initials,
  plain,
  firstImage,
  minutes,
  plural,
  seal,
  form as editor,
  domainsOf,
} from "../scripts/render.js";
import { translate, templates } from "../scripts/text.js";

const NOW = 1_700_000_000_000;

// Accounts as Foundry reports them: role 1 player, 2 trusted, 3 assistant GM, 4 GM.
const gm = { id: "gm", role: 4, isGM: true };
const assistant = { id: "assistant", role: 3, isGM: true };
const trusted = { id: "trusted", role: 2, isGM: false };
const player = { id: "player", role: 1, isGM: false };
const other = { id: "other", role: 1, isGM: false };
const nobody = { id: "nobody", role: 0, isGM: false };
const users = [gm, assistant, trusted, player, other, nobody];

// The least trusted account that may create each kind.
const authorOf = (kind) => (managed.includes(kind) ? trusted : player);
const web = (name) => `https://images.example/${name}.png`;
// A bundled icon that earlier versions stored on achievements. The file no longer exists.
const relic = (i) => "modules/domus-nobilium-lore-suite/assets/relic-" + i + ".webp";
const medalArt = "worlds/test/first-blood.webp";

// One valid editor submission per kind.
const samples = {
  achievement: {
    title: "First Blood",
    subtitle: "Win your first battle.",
    image: medalArt,
  },
  quest: { title: "The broken seal", giver: "Ysolde" },
  npc: { title: "Mira Velith", relation: "neutral" },
  faction: { title: "House Velith" },
  pantheon: { title: "The Old Gods" },
  place: { title: "Porto Cinza" },
  theory: { title: "The duke lies", body: "He was at the docks that night." },
  prelude: { title: "Before the storm", body: "A childhood by the sea." },
  chronicle: { title: "Session 1", body: "We met in a tavern." },
};

// What the editor sends back for an existing entry (the folder has its own control).
const form = (e) => ({
  title: e.title,
  ...Object.fromEntries(fields[e.kind].map((f) => [f, e[f]])),
  ...(e.kind === "npc" ? { relation: e.relation, dead: e.dead } : {}),
  ...(pictured(e.kind) ? { image: e.image } : {}),
});

// A small world that applies actions the way the elected GM does and keeps each result.
class World {
  state = { entries: [], folders: [] };
  // The world's own storage origins, as the GM passes them.
  hosts = [];
  #n = 0;
  run(user, action, now = NOW) {
    this.state = change(
      this.state,
      action,
      user,
      users,
      () => "id" + ++this.#n,
      now,
      this.hosts,
    );
    return this.state;
  }
  // The action must be refused with `code` and leave the state exactly as it was.
  rejects(user, action, code) {
    const before = structuredClone(this.state);
    assert.throws(() => this.run(user, action), {
      name: "Error",
      message: code,
    });
    assert.deepEqual(this.state, before);
  }
  get(id) {
    return this.state.entries.find((e) => e.id === id);
  }
  create(user, kind, data = {}) {
    this.run(user, { op: "create", kind, data: { ...samples[kind], ...data } });
    return this.state.entries[0];
  }
  folder(user, kind, name) {
    this.run(user, { op: "folder", kind, name });
    return this.state.folders.at(-1);
  }
  editOf(id, data = {}) {
    const e = this.get(id);
    return {
      op: "edit",
      id,
      revision: e.revision,
      data: { ...form(e), ...data },
    };
  }
  edit(user, id, data) {
    this.run(user, this.editOf(id, data));
    return this.get(id);
  }
  // Runs an entry action (vote, award, heat...) and returns the entry afterwards.
  on(user, op, id, extra = {}) {
    this.run(user, { op, id, ...extra });
    return this.get(id);
  }
}

describe("vocabulary", () => {
  test("samples cover every kind", () => {
    assert.deepEqual(Object.keys(samples).sort(), [...kinds].sort());
  });

  test("every kind has fields and sits in exactly one section", () => {
    for (const kind of kinds) {
      assert.ok(Array.isArray(fields[kind]), kind);
      assert.equal(
        Object.values(sections).filter((list) => list.includes(kind)).length,
        1,
        kind,
      );
    }
  });

  test("everything but achievements can be filed; quests and lore have no picture", () => {
    assert.deepEqual(
      filed,
      kinds.filter((k) => k !== "achievement"),
    );
    for (const kind of kinds)
      assert.equal(pictured(kind), kind !== "quest" && !sections.lore.includes(kind), kind);
  });
});

describe("permissions by role and kind", () => {
  test("mayCreate: players everything but achievements and quests, trusted players and GMs everything", () => {
    assert.deepEqual(managed, ["achievement", "quest"]);
    for (const kind of kinds) {
      assert.equal(mayCreate(nobody, kind), false, kind);
      assert.equal(mayCreate(player, kind), !managed.includes(kind), kind);
      for (const user of [trusted, assistant, gm])
        assert.equal(mayCreate(user, kind), true, kind);
    }
    assert.equal(mayCreate(undefined, "npc"), false);
    assert.equal(mayCreate(null, "npc"), false);
  });

  test("mayEdit: journal managers, or the author while their role still allows the kind", () => {
    const trophy = { kind: "achievement", author: "trusted" };
    const npc = { kind: "npc", author: "player" };
    assert.equal(mayEdit(trusted, trophy), true);
    assert.equal(mayEdit({ ...trusted, role: 1 }, trophy), false); // demoted
    assert.equal(mayEdit(player, npc), true);
    assert.equal(mayEdit({ ...player, role: 0 }, npc), false);
    assert.equal(mayEdit(other, npc), false);
    assert.equal(mayEdit(trusted, npc), true);
    assert.equal(mayEdit(gm, trophy), true);
    assert.equal(mayEdit(assistant, npc), true);
  });

  test("mayFolder: journal managers and the folder's author", () => {
    const folder = { kind: "npc", author: "player" };
    assert.equal(mayFolder(player, folder), true);
    assert.equal(mayFolder({ ...player, role: 0 }, folder), false);
    assert.equal(mayFolder(other, folder), false);
    // Made while they were trusted with quests.
    assert.equal(mayFolder(player, { ...folder, kind: "quest" }), false);
    assert.equal(mayFolder(trusted, folder), true);
    assert.equal(mayFolder(assistant, folder), true);
    assert.equal(mayFolder(gm, folder), true);
  });

  for (const kind of kinds) {
    test(`${kind}: who may create`, () => {
      for (const user of [nobody, player, trusted, assistant, gm]) {
        const w = new World();
        if (mayCreate(user, kind))
          assert.equal(w.create(user, kind).author, user.id);
        else
          w.rejects(
            user,
            { op: "create", kind, data: samples[kind] },
            "forbidden",
          );
      }
    });

    test(`${kind}: authors and journal managers may edit and delete`, () => {
      const author = authorOf(kind);
      const w = new World();
      const e = w.create(author, kind);
      for (const user of [nobody, other]) {
        w.rejects(user, w.editOf(e.id, { title: "Hijacked" }), "forbidden");
        w.rejects(user, { op: "delete", id: e.id, revision: 1 }, "forbidden");
      }
      assert.equal(
        w.edit(author, e.id, { title: "By the author" }).revision,
        2,
      );
      assert.equal(
        w.edit(assistant, e.id, { title: "By an assistant" }).revision,
        3,
      );
      assert.equal(w.edit(gm, e.id, { title: "By the GM" }).revision, 4);
      assert.equal(w.get(e.id).author, author.id);
      w.run(author, { op: "delete", id: e.id, revision: 4 });
      assert.equal(w.get(e.id), undefined);

      const theirs = w.create(gm, kind);
      const edited = w.edit(trusted, theirs.id, { title: "Updated by a trusted player" });
      assert.equal(edited.title, "Updated by a trusted player");
      assert.equal(edited.author, gm.id);
      w.run(trusted, { op: "delete", id: theirs.id, revision: edited.revision });
      assert.deepEqual(w.state.entries, []);
    });
  }
});

describe("shared order", () => {
  for (const kind of kinds) test(kind + ": managers move cards in both directions", () => {
    const w = new World();
    const a = w.create(gm, kind, { title: "A" });
    const b = w.create(gm, kind, { title: "B" });
    const c = w.create(gm, kind, { title: "C" });
    const move = { op: "reorder", id: a.id, target: c.id, sort: "title" };
    w.rejects(player, move, "forbidden");
    w.run(trusted, move);
    assert.deepEqual(w.state.entries, [b, c, a]);
    w.run(gm, { op: "reorder", id: a.id, target: b.id });
    assert.deepEqual(w.state.entries, [a, b, c]);
  });

  test("missing, cross-kind and cross-pantheon targets are refused", () => {
    const w = new World();
    const folder = w.folder(gm, "pantheon", "Olympus");
    const a = w.create(player, "pantheon", { folder: folder.id });
    const b = w.create(gm, "pantheon");
    const c = w.create(gm, "npc");
    const move = { op: "reorder", id: a.id };
    w.rejects(player, { ...move, target: b.id }, "forbidden");
    w.rejects(gm, { ...move, target: "gone" }, "missing");
    for (const target of [a.id, b.id, c.id])
      w.rejects(trusted, { ...move, target }, "invalid");
  });
});

test("cover thumbnails follow the original and obey the same storage rules", () => {
  const w = new World();
  const thumbnail = "worlds/demo/small.webp";
  const a = w.create(player, "npc", { image: medalArt, thumbnail });
  assert.equal(w.edit(player, a.id, { title: "New" }).thumbnail, thumbnail);
  w.rejects(player, w.editOf(a.id, { thumbnail: web("other") }), "remote");
  w.rejects(gm, w.editOf(a.id, { thumbnail: "javascript:bad" }), "invalid");
  assert.equal(w.edit(player, a.id, { image: "another.jpg" }).thumbnail, undefined);
});

describe("every change", () => {
  test("needs an account with a role and a well-formed action", () => {
    const w = new World();
    const create = { op: "create", kind: "npc", data: samples.npc };
    for (const user of [nobody, undefined, null, { id: "ghost" }])
      w.rejects(user, create, "forbidden");
    for (const action of [null, undefined, "create", 42])
      w.rejects(player, action, "invalid");
    w.rejects(
      player,
      { op: "create", kind: "dragon", data: samples.npc },
      "forbidden",
    );
    w.rejects(player, { op: "create", kind: "npc" }, "invalid");
    w.rejects(player, { op: "create", kind: "npc", data: "Mira" }, "invalid");
    w.rejects(player, { op: "explode" }, "missing");
    w.rejects(
      player,
      { op: "explode", id: w.create(player, "npc").id },
      "invalid",
    );
  });

  test("works on states saved before folders existed and stamps the current time by default", () => {
    const create = { op: "create", kind: "npc", data: samples.npc };
    const next = change({ entries: [] }, create, player, users, () => "a");
    assert.deepEqual(next.folders, []);
    assert.ok(Math.abs(next.entries[0].created - Date.now()) < 60_000);
    const folder = { op: "folder", kind: "npc", name: "Nobres" };
    assert.equal(
      change({}, folder, player, users, () => "f", NOW).folders.length,
      1,
    );
  });
});

describe("creating entries", () => {
  test("identity, time and authorship come from the server", () => {
    const w = new World();
    assert.deepEqual(w.create(trusted, "achievement"), {
      id: "id1",
      kind: "achievement",
      author: "trusted",
      created: NOW,
      revision: 1,
      title: "First Blood",
      subtitle: "Win your first battle.",
      image: medalArt,
      folder: "",
      awards: [],
    });
    assert.deepEqual(w.create(player, "npc"), {
      id: "id2",
      kind: "npc",
      author: "player",
      created: NOW,
      revision: 1,
      title: "Mira Velith",
      occupation: "",
      affiliation: "",
      location: "",
      motive: "",
      notes: "",
      relation: "neutral",
      dead: false,
      image: "",
      folder: "",
    });
    assert.deepEqual(w.create(player, "theory"), {
      id: "id3",
      kind: "theory",
      author: "player",
      created: NOW,
      revision: 1,
      title: "The duke lies",
      body: "He was at the docks that night.",
      folder: "",
      votes: [],
      comments: [],
      status: "open",
      heat: "",
    });
    for (const kind of [
      "faction",
      "pantheon",
      "place",
      "prelude",
      "chronicle",
    ]) {
      const e = w.create(player, kind);
      const expected = [
        "id",
        "kind",
        "author",
        "created",
        "revision",
        "title",
        "folder",
      ];
      expected.push(...fields[kind], ...(pictured(kind) ? ["image"] : []));
      assert.deepEqual(Object.keys(e).sort(), expected.sort(), kind);
      for (const field of fields[kind]) assert.equal(typeof e[field], "string");
    }
    // Newest first.
    assert.deepEqual(
      w.state.entries.map((e) => e.kind),
      [
        "chronicle",
        "prelude",
        "place",
        "pantheon",
        "faction",
        "theory",
        "npc",
        "achievement",
      ],
    );
  });

  test("texts are trimmed, omitted fields are empty and other keys are ignored", () => {
    const w = new World();
    const npc = w.create(player, "npc", {
      title: "  Mira  ",
      occupation: " Spy ",
      relation: "enemy",
      dead: true,
      id: "forged",
      kind: "achievement",
      author: "gm",
      created: 1,
      revision: 9,
      awards: [{ user: "player" }],
      source: "JournalEntry.x",
      secret: "<script>",
    });
    assert.deepEqual(npc, {
      id: "id1",
      kind: "npc",
      author: "player",
      created: NOW,
      revision: 1,
      title: "Mira",
      occupation: "Spy",
      affiliation: "",
      location: "",
      motive: "",
      notes: "",
      relation: "enemy",
      dead: true,
      image: "",
      folder: "",
    });
    const theory = w.create(player, "theory", {
      votes: ["player", "other"],
      comments: [{ text: "fake" }],
      status: "confirmed",
      heat: "hot",
    });
    assert.deepEqual(
      [theory.votes, theory.comments, theory.status, theory.heat],
      [[], [], "open", ""],
    );
  });

  test("NPCs need a known attitude, and only a real true marks them dead", () => {
    const w = new World();
    for (const relation of relations)
      assert.equal(w.create(player, "npc", { relation }).relation, relation);
    w.rejects(
      player,
      { op: "create", kind: "npc", data: { title: "X" } },
      "invalid",
    );
    w.rejects(
      player,
      { op: "create", kind: "npc", data: { title: "X", relation: "friendly" } },
      "invalid",
    );
    assert.equal(w.create(player, "npc", { dead: "yes" }).dead, false);
    assert.equal(w.create(player, "npc", { dead: 1 }).dead, false);
  });

  test("achievements and entities may go without a picture, lore has none", () => {
    const w = new World();
    for (const image of ["", undefined, null])
      assert.equal(w.create(trusted, "achievement", { image }).image, "");
    for (const image of ["trophy.txt", "../escape.png", 7])
      w.rejects(
        trusted,
        {
          op: "create",
          kind: "achievement",
          data: { ...samples.achievement, image },
        },
        "invalid",
      );
    for (const kind of sections.entities) {
      assert.equal(w.create(player, kind).image, "");
      assert.equal(w.create(player, kind, { image: null }).image, "");
      assert.equal(
        w.create(player, kind, { image: "icons/svg/eye.svg" }).image,
        "icons/svg/eye.svg",
      );
      for (const image of ["notes.txt", "../escape.png", 7])
        w.rejects(
          player,
          { op: "create", kind, data: { ...samples[kind], image } },
          "invalid",
        );
    }
    for (const kind of sections.lore)
      assert.ok(
        !("image" in w.create(player, kind, { image: "icons/svg/eye.svg" })),
        kind,
      );
  });

  test("titles and required texts cannot be blank or of the wrong type", () => {
    const w = new World();
    for (const kind of kinds)
      for (const title of ["", "   ", 42, null, undefined])
        w.rejects(
          authorOf(kind),
          { op: "create", kind, data: { ...samples[kind], title } },
          "invalid",
        );
    w.rejects(
      trusted,
      {
        op: "create",
        kind: "achievement",
        data: { ...samples.achievement, subtitle: " " },
      },
      "invalid",
    );
    for (const kind of sections.lore)
      w.rejects(
        player,
        { op: "create", kind, data: { ...samples[kind], body: " \n " } },
        "invalid",
      );
    w.rejects(
      player,
      {
        op: "create",
        kind: "faction",
        data: { ...samples.faction, leader: 7 },
      },
      "invalid",
    );
    w.rejects(
      player,
      { op: "create", kind: "npc", data: { ...samples.npc, notes: ["x"] } },
      "invalid",
    );
  });

  test("every text has a length limit", () => {
    const bounds = [
      ["npc", "title", limits.title],
      ["achievement", "subtitle", limits.subtitle],
      ["npc", "notes", limits.notes],
      ["place", "notes", limits.notes],
      ["theory", "body", limits.body],
      ["chronicle", "body", limits.body],
      ["npc", "occupation", limits.field],
      ["faction", "leader", limits.field],
      ["pantheon", "rites", limits.field],
      ["place", "region", limits.field],
    ];
    const w = new World();
    for (const [kind, field, limit] of bounds) {
      const at = w.create(gm, kind, { [field]: "x".repeat(limit) });
      assert.equal(at[field].length, limit, `${kind}.${field}`);
      w.rejects(
        gm,
        {
          op: "create",
          kind,
          data: { ...samples[kind], [field]: "x".repeat(limit + 1) },
        },
        "invalid",
      );
    }
  });

  test("entries may be filed on creation, into a folder of their own kind", () => {
    const w = new World();
    const nobles = w.folder(other, "npc", "Nobres");
    // Any folder of the kind will do, not only one's own.
    assert.equal(
      w.create(player, "npc", { folder: nobles.id }).folder,
      nobles.id,
    );
    for (const [kind, folder] of [
      ["faction", nobles.id],
      ["npc", "ghost"],
      ["npc", 5],
    ])
      w.rejects(
        player,
        { op: "create", kind, data: { ...samples[kind], folder } },
        "invalid",
      );
    w.rejects(
      trusted,
      {
        op: "create",
        kind: "achievement",
        data: { ...samples.achievement, folder: nobles.id },
      },
      "invalid",
    );
  });
});

describe("editing and deleting", () => {
  test("an edit replaces the texts and bumps the revision", () => {
    const w = new World();
    const e = w.create(player, "npc", { occupation: "Spy", notes: "Old" });
    const edited = w.edit(player, e.id, {
      title: " Mira the Bold ",
      notes: "New",
      occupation: undefined,
      dead: true,
    });
    assert.deepEqual(edited, {
      ...e,
      title: "Mira the Bold",
      notes: "New",
      occupation: "",
      dead: true,
      revision: 2,
    });
  });

  test("edits and deletes need the current revision", () => {
    const w = new World();
    const e = w.create(player, "chronicle");
    const first = w.editOf(e.id, { title: "First" });
    w.run(player, first);
    w.rejects(player, first, "stale");
    w.rejects(player, { ...w.editOf(e.id), revision: "2" }, "stale");
    w.rejects(player, { op: "delete", id: e.id, revision: 1 }, "stale");
    w.rejects(player, { op: "delete", id: e.id }, "stale");
    w.run(player, { op: "delete", id: e.id, revision: 2 });
    assert.deepEqual(w.state.entries, []);
  });

  test("edits cannot touch server-owned keys", () => {
    const w = new World();
    const t = w.create(player, "theory");
    w.run(other, { op: "vote", id: t.id });
    const before = w.get(t.id);
    const edited = w.edit(player, t.id, {
      id: "forged",
      kind: "npc",
      author: "gm",
      created: 1,
      revision: 50,
      votes: [],
      comments: [{ text: "fake" }],
      status: "confirmed",
      heat: "hot",
      source: "JournalEntry.x",
    });
    assert.deepEqual(edited, { ...before, revision: 2 });
  });

  test("a missing entry or malformed data is refused", () => {
    const w = new World();
    w.rejects(
      player,
      { op: "edit", id: "ghost", revision: 1, data: samples.npc },
      "missing",
    );
    w.rejects(player, { op: "delete", id: "ghost", revision: 1 }, "missing");
    const e = w.create(player, "npc");
    w.rejects(player, { op: "edit", id: e.id, revision: 1 }, "invalid");
    w.rejects(
      player,
      { op: "edit", id: e.id, revision: 1, data: "Mira" },
      "invalid",
    );
    w.rejects(player, w.editOf(e.id, { relation: "friendly" }), "invalid");
  });

  test("edits may refile the entry; leaving the folder out keeps it", () => {
    const w = new World();
    const north = w.folder(player, "place", "Norte");
    const south = w.folder(other, "place", "Sul");
    const e = w.create(player, "place", { folder: north.id });
    assert.equal(w.edit(player, e.id, { title: "Renamed" }).folder, north.id);
    assert.equal(w.edit(player, e.id, { folder: south.id }).folder, south.id);
    assert.equal(w.edit(player, e.id, { folder: "" }).folder, "");
    const nobles = w.folder(player, "npc", "Nobres");
    w.rejects(player, w.editOf(e.id, { folder: nobles.id }), "invalid");
    w.rejects(player, w.editOf(e.id, { folder: "ghost" }), "invalid");
  });

  test("journal managers hand an entry to another existing account", () => {
    const w = new World();
    const e = w.create(player, "prelude");
    assert.equal(w.edit(trusted, e.id, { author: "other" }).author, "other");
    assert.equal(
      w.edit(assistant, e.id, { author: "trusted" }).author,
      "trusted",
    );
    assert.equal(w.edit(gm, e.id, { author: "gm" }).author, "gm");
    assert.equal(w.get(e.id).revision, 4);
    w.rejects(gm, w.editOf(e.id, { author: "ghost" }), "invalid");
    w.rejects(gm, w.editOf(e.id, { author: "nobody" }), "invalid");

    const mine = w.create(player, "prelude");
    assert.equal(w.edit(player, mine.id, { author: "other" }).author, "player");
    assert.equal(w.edit(gm, mine.id, { author: "" }).author, "player");
    // The new author may edit it; the old one no longer may.
    w.edit(gm, mine.id, { author: "other" });
    w.rejects(player, w.editOf(mine.id, { title: "Back" }), "forbidden");
    assert.equal(
      w.edit(other, mine.id, { title: "Mine now" }).title,
      "Mine now",
    );
  });

  test("GMs may write a new entry in another account's name", () => {
    const w = new World();
    // The GM is the author unless they choose someone else.
    assert.equal(w.create(gm, "prelude").author, "gm");
    assert.equal(w.create(gm, "prelude", { author: "gm" }).author, "gm");
    assert.equal(w.create(gm, "prelude", { author: "" }).author, "gm");
    assert.equal(w.create(gm, "prelude", { author: "player" }).author, "player");
    assert.equal(w.create(assistant, "npc", { author: "other" }).author, "other");
    for (const kind of kinds) {
      const author = authorOf(kind);
      const e = w.create(gm, kind, { author: author.id });
      assert.equal(e.author, author.id, kind);
      assert.equal(e.revision, 1, kind);
      // The chosen author may change it at once, like one they wrote themselves.
      assert.equal(w.edit(author, e.id, { title: "Theirs" }).title, "Theirs", kind);
    }
    const before = w.state.entries.length;
    for (const author of ["ghost", "nobody", 42, {}])
      w.rejects(
        gm,
        { op: "create", kind: "prelude", data: { ...samples.prelude, author } },
        "invalid",
      );
    assert.equal(w.state.entries.length, before);
  });

  test("a player's choice of author is ignored", () => {
    const w = new World();
    assert.equal(w.create(player, "prelude", { author: "other" }).author, "player");
    assert.equal(w.create(player, "prelude", { author: "gm" }).author, "player");
    assert.equal(w.create(trusted, "achievement", { author: "gm" }).author, "gm");
  });

  test("the author is always someone the entry's kind lets write", () => {
    for (const kind of kinds)
      for (const user of users)
        assert.equal(mayAuthor(user, kind), mayCreate(user, kind), kind + " " + user.id);
    assert.equal(mayAuthor(undefined, "npc"), false);
    // A player may not create achievements, so they may not be handed one either.
    const w = new World();
    w.rejects(
      gm,
      { op: "create", kind: "achievement", data: { ...samples.achievement, author: "player" } },
      "invalid",
    );
    const trophy = w.create(gm, "achievement", { author: "trusted" });
    w.rejects(gm, w.editOf(trophy.id, { author: "player" }), "invalid");
    assert.equal(w.get(trophy.id).author, "trusted");
  });

  test("deleting removes only that entry", () => {
    const w = new World();
    const keep = w.create(player, "npc");
    const gone = w.create(player, "npc", { title: "Gone" });
    w.run(player, { op: "delete", id: gone.id, revision: 1 });
    assert.deepEqual(
      w.state.entries.map((e) => e.id),
      [keep.id],
    );
  });
});

describe("who may change a prelude", () => {
  // Every way to change an entry: edit, delete and refile.
  const changes = (w, id, folder) => [
    w.editOf(id, { title: "Changed" }),
    { op: "move", ids: [id], folder },
    { op: "delete", id, revision: w.get(id).revision },
  ];
  const refused = (w, user, id, folder) => {
    for (const action of changes(w, id, folder)) w.rejects(user, action, "forbidden");
  };
  // Changes it every way, ending with a delete, and puts an identical one back.
  const allowed = (w, user, id, folder) => {
    const e = w.edit(user, id, { title: "Changed by " + user.id });
    assert.equal(e.title, "Changed by " + user.id);
    w.run(user, { op: "move", ids: [id], folder });
    assert.equal(w.get(id).folder, folder);
    w.run(user, { op: "delete", id, revision: w.get(id).revision });
    assert.equal(w.get(id), undefined);
  };

  test("the author changes their own; other players are refused", () => {
    const w = new World();
    const shelf = w.folder(player, "prelude", "Childhood");
    const e = w.create(player, "prelude");
    for (const user of [other, nobody]) refused(w, user, e.id, shelf.id);
    allowed(w, player, e.id, shelf.id);
  });

  test("journal managers change anyone's", () => {
    for (const user of [gm, assistant, trusted]) {
      const w = new World();
      const shelf = w.folder(gm, "prelude", "Childhood");
      allowed(w, user, w.create(player, "prelude").id, shelf.id);
    }
  });

  test("reassigning the author moves the right to edit at once", () => {
    const w = new World();
    const shelf = w.folder(gm, "prelude", "Childhood");
    const e = w.create(player, "prelude");
    w.edit(gm, e.id, { author: "other" });
    assert.equal(mayEdit(player, w.get(e.id)), false);
    assert.equal(mayEdit(other, w.get(e.id)), true);
    refused(w, player, e.id, shelf.id);
    // Back to the first author: the second one loses it in turn.
    w.edit(gm, e.id, { author: "player" });
    refused(w, other, e.id, shelf.id);
    w.edit(gm, e.id, { author: "other" });
    allowed(w, other, e.id, shelf.id);
  });

  test("a prelude written by the GM, or whose author is gone, can be edited by journal managers", () => {
    const w = new World();
    const shelf = w.folder(gm, "prelude", "Childhood");
    const mine = w.create(gm, "prelude");
    for (const user of [player, other]) refused(w, user, mine.id, shelf.id);
    allowed(w, assistant, mine.id, shelf.id);

    // An account deleted from the world.
    const orphan = { ...w.create(player, "prelude"), author: "ghost" };
    w.state = { ...w.state, entries: [orphan] };
    for (const user of [player, other]) refused(w, user, orphan.id, shelf.id);
    assert.equal(mayEdit(gm, orphan), true);
    // The GM may still hand it to someone, who may then edit it.
    w.edit(gm, orphan.id, { author: "other" });
    allowed(w, other, orphan.id, shelf.id);
  });
});

describe("achievements", () => {
  const starters = (lang) =>
    templates(lang).map(([title, subtitle]) => ({ title, subtitle }));

  test("journal managers add the nine starters once, in order, in either language", () => {
    for (const [lang, manager] of [["en", gm], ["pt-BR", trusted]]) {
      const w = new World();
      const data = starters(lang);
      w.rejects(player, { op: "starter", data }, "forbidden");
      w.run(manager, { op: "starter", data });
      assert.deepEqual(
        w.state.entries.map((e) => e.title),
        data.map((d) => d.title),
      );
      for (const e of w.state.entries) {
        assert.equal(e.kind, "achievement");
        assert.equal(e.author, manager.id);
        assert.equal(e.image, "");
        assert.deepEqual(e.awards, []);
      }
      w.rejects(gm, { op: "starter", data }, "forbidden");
    }
  });

  test("the starter set needs exactly nine valid achievements and none already there", () => {
    const w = new World();
    const data = starters("en");
    w.rejects(gm, { op: "starter", data: data.slice(1) }, "invalid");
    w.rejects(gm, { op: "starter", data: "nine" }, "invalid");
    w.rejects(
      gm,
      {
        op: "starter",
        data: [...data.slice(1), { title: "No subtitle", subtitle: " " }],
      },
      "invalid",
    );
    w.create(trusted, "achievement");
    w.rejects(gm, { op: "starter", data }, "forbidden");
  });

  test("a bundled icon from an earlier version is dropped, never stored again", () => {
    for (const i of [0, 4, 8]) assert.equal(oldRelic(relic(i)), true);
    for (const path of [
      "",
      undefined,
      medalArt,
      "modules/domus-nobilium-lore-suite/assets/dusk.webp",
      "modules/other-module/assets/relic-0.webp",
      "worlds/test/relic-0.webp",
      relic(1) + "?v=2",
    ])
      assert.equal(oldRelic(path), false, String(path));
    const w = new World();
    assert.equal(w.create(trusted, "achievement", { image: relic(2) }).image, "");
    // A world saved by an earlier version still holds the path until the entry is saved.
    const old = w.create(trusted, "achievement");
    old.image = relic(3);
    assert.equal(w.edit(trusted, old.id, { subtitle: "Edited." }).image, "");
    const kept = w.create(trusted, "achievement");
    assert.equal(w.edit(trusted, kept.id, { subtitle: "Edited." }).image, medalArt);
  });

  test("journal managers award and revoke; awarding twice changes nothing", () => {
    const w = new World();
    const a = w.create(trusted, "achievement");
    for (const user of [player, other])
      for (const op of ["award", "revoke"])
        w.rejects(user, { op, id: a.id, players: ["player"] }, "forbidden");

    const won = w.on(gm, "award", a.id, {
      players: ["player", "trusted", "player"],
    });
    assert.deepEqual(won.awards, [
      { user: "player", at: NOW, by: "gm" },
      { user: "trusted", at: NOW, by: "gm" },
    ]);
    w.run(gm, { op: "award", id: a.id, players: ["player"] }, NOW + 1);
    assert.deepEqual(w.get(a.id).awards, won.awards);
    assert.equal(
      w.on(assistant, "award", a.id, { players: ["other"] }).awards.at(-1).by,
      "assistant",
    );

    const revoke = (players) =>
      w.on(gm, "revoke", a.id, { players }).awards.map((x) => x.user);
    assert.deepEqual(revoke(["player", "other"]), ["trusted"]);
    assert.deepEqual(revoke(["player"]), ["trusted"]); // already gone: harmless
    assert.equal(w.get(a.id).revision, 1);
  });

  test("award lists must name existing player accounts", () => {
    const w = new World();
    const a = w.create(trusted, "achievement");
    for (const players of [
      [],
      "player",
      undefined,
      ["gm"],
      ["assistant"],
      ["nobody"],
      ["ghost"],
      ["player", "ghost"],
      Array(users.length + 1).fill("player"),
    ])
      w.rejects(gm, { op: "award", id: a.id, players }, "invalid");
    w.rejects(gm, { op: "revoke", id: a.id, players: ["ghost"] }, "invalid");
    // An award held by an account that was later deleted can still be revoked.
    const stale = structuredClone(w.state);
    stale.entries.find((x) => x.id === a.id).awards.push({ user: "gone", at: 1, by: "gm" });
    const cleared = change(stale, { op: "revoke", id: a.id, players: ["gone"] }, gm, users, () => "x", 2);
    assert.ok(!cleared.entries.find((x) => x.id === a.id).awards.some((x) => x.user === "gone"));
    w.rejects(
      gm,
      { op: "award", id: w.create(player, "npc").id, players: ["player"] },
      "forbidden",
    );
    w.rejects(gm, { op: "award", id: "ghost", players: ["player"] }, "missing");
  });

  test("once awarded, journal managers can still change or delete an achievement", () => {
    const w = new World();
    const a = w.create(trusted, "achievement");
    assert.equal(
      w.edit(trusted, a.id, { subtitle: "Before anyone has it" }).revision,
      2,
    );
    w.run(gm, { op: "award", id: a.id, players: ["player"] });
    w.rejects(player, w.editOf(a.id, { title: "Rewritten" }), "forbidden");
    w.rejects(player, { op: "delete", id: a.id, revision: 2 }, "forbidden");
    const edited = w.edit(trusted, a.id, { title: "Rewritten" });
    assert.equal(edited.title, "Rewritten");
    assert.equal(edited.awards.length, 1);
    w.run(gm, { op: "revoke", id: a.id, players: ["player"] });
    assert.equal(w.edit(trusted, a.id, { title: "Mine again" }).revision, 4);
    w.run(gm, { op: "award", id: a.id, players: ["other"] });
    w.run(trusted, { op: "delete", id: a.id, revision: 4 });
    assert.equal(w.get(a.id), undefined);
  });
});

describe("theories", () => {
  test("each account has one vote, toggled on and off", () => {
    const w = new World();
    const t = w.create(player, "theory");
    assert.deepEqual(w.on(trusted, "vote", t.id).votes, ["trusted"]);
    // Identity comes from Foundry, never from the request.
    assert.deepEqual(w.on(player, "vote", t.id, { user: "other" }).votes, [
      "trusted",
      "player",
    ]);
    assert.deepEqual(w.on(gm, "vote", t.id).votes, ["trusted", "player", "gm"]);
    assert.deepEqual(w.on(trusted, "vote", t.id).votes, ["player", "gm"]);
    assert.equal(w.get(t.id).revision, 1);
  });

  test("comments are trimmed, limited and signed by the server", () => {
    const w = new World();
    const t = w.create(player, "theory");
    const signed = w.on(trusted, "comment", t.id, {
      text: "  A clue!  ",
      author: "gm",
      at: 1,
    });
    assert.deepEqual(signed.comments, [
      { id: "id2", author: "trusted", at: NOW, text: "A clue!" },
    ]);
    w.on(other, "comment", t.id, { text: "x".repeat(2000) });
    assert.deepEqual(
      w.get(t.id).comments.map((c) => c.author),
      ["trusted", "other"],
    );
    for (const text of ["", "   ", "x".repeat(2001), 42, undefined])
      w.rejects(player, { op: "comment", id: t.id, text }, "invalid");
  });

  test("comment authors and journal managers remove comments", () => {
    const w = new World();
    const t = w.create(player, "theory");
    w.on(player, "comment", t.id, { text: "Mine" });
    w.on(other, "comment", t.id, { text: "Theirs" });
    const [mine, theirs] = w.get(t.id).comments.map((c) => c.id);
    const remove = (comment) => ({ op: "removeComment", id: t.id, comment });
    w.rejects(other, remove(mine), "forbidden");
    w.rejects(player, remove(theirs), "forbidden"); // owning the theory is not enough
    w.rejects(player, remove("ghost"), "forbidden");
    w.run(player, remove(mine));
    w.run(trusted, remove(theirs));
    assert.deepEqual(w.get(t.id).comments, []);
  });

  test("journal managers give the verdict", () => {
    const w = new World();
    const t = w.create(player, "theory");
    for (const user of [player, other])
      w.rejects(
        user,
        { op: "status", id: t.id, status: "confirmed" },
        "forbidden",
      );
    for (const status of states)
      assert.equal(w.on(trusted, "status", t.id, { status }).status, status);
    for (const status of ["maybe", "", undefined])
      w.rejects(gm, { op: "status", id: t.id, status }, "forbidden");
    assert.equal(
      w.on(assistant, "status", t.id, { status: "disproved" }).status,
      "disproved",
    );
    assert.equal(w.get(t.id).revision, 1);
  });

  test("journal managers give the hot-or-cold hint, and may clear it", () => {
    const w = new World();
    const t = w.create(player, "theory");
    assert.deepEqual(heats, ["hot", "warm", "cold", "brainrot"]);
    for (const user of [player, other])
      w.rejects(user, { op: "heat", id: t.id, heat: "hot" }, "forbidden");
    for (const heat of heats)
      assert.equal(w.on(trusted, "heat", t.id, { heat }).heat, heat);
    assert.equal(w.on(gm, "heat", t.id, { heat: "" }).heat, "");
    for (const heat of ["boiling", "HOT", undefined, null, 1])
      w.rejects(gm, { op: "heat", id: t.id, heat }, "forbidden");
    assert.equal(w.on(assistant, "heat", t.id, { heat: "cold" }).heat, "cold");
    // The hint doesn't make open editors stale, and edits keep it.
    assert.equal(w.get(t.id).revision, 1);
    assert.equal(w.edit(player, t.id, { body: "New evidence." }).heat, "cold");
  });

  test("theory actions only apply to theories", () => {
    const w = new World();
    const npc = w.create(player, "npc");
    for (const [op, extra] of [
      ["vote", {}],
      ["comment", { text: "Hi" }],
      ["removeComment", { comment: "x" }],
      ["status", { status: "open" }],
      ["heat", { heat: "hot" }],
    ])
      w.rejects(gm, { op, id: npc.id, ...extra }, "invalid");
    w.rejects(
      gm,
      { op: "explode", id: w.create(player, "theory").id },
      "invalid",
    );
  });
});

describe("quests", () => {
  const steps = (e) => e.objectives.map((o) => [o.id, o.text, o.state]);

  test("a quest starts in progress, with its objectives open and nothing forged", () => {
    const w = new World();
    assert.deepEqual(w.create(trusted, "quest", {
      reward: " 300 gold ",
      objectives: [{ text: " Find the letter ", state: "done", id: "forged" }, { text: "Reach the bridge" }],
      primary: true,
      votes: ["gm"],
    }), {
      id: "id1",
      kind: "quest",
      author: "trusted",
      created: NOW,
      revision: 1,
      title: "The broken seal",
      giver: "Ysolde",
      reward: "300 gold",
      notes: "",
      folder: "",
      status: "active",
      primary: false,
      objectives: [
        { id: "id2", text: "Find the letter", state: "open" },
        { id: "id3", text: "Reach the bridge", state: "open" },
      ],
    });
    for (const status of questStates)
      assert.equal(w.create(gm, "quest", { status }).status, status);
    w.rejects(gm, { op: "create", kind: "quest", data: { ...samples.quest, status: "lost" } }, "invalid");
  });

  test("trusted players do everything the GM does; players nothing", () => {
    for (const manager of [trusted, assistant, gm]) {
      const w = new World();
      const e = w.create(gm, "quest", { objectives: [{ text: "Find the letter" }] });
      const step = e.objectives[0].id;
      const actions = [
        { op: "objective", id: e.id, objective: step, state: "done" },
        { op: "primary", id: e.id, primary: true },
        { op: "questStatus", id: e.id, status: "completed" },
      ];
      for (const action of actions)
        for (const user of [nobody, player]) w.rejects(user, action, "forbidden");
      for (const action of actions) w.run(manager, action);
      assert.equal(w.get(e.id).objectives[0].state, "done");
      assert.equal(w.get(e.id).status, "completed");
    }
  });

  test("objectives take any known state and none of it counts as an edit", () => {
    const w = new World();
    const e = w.create(gm, "quest", { objectives: [{ text: "A" }, { text: "B" }] });
    const [a, b] = e.objectives.map((o) => o.id);
    for (const state of stepStates) {
      const now = w.on(trusted, "objective", e.id, { objective: b, state });
      assert.deepEqual(steps(now), [[a, "A", "open"], [b, "B", state]]);
      assert.equal(now.revision, 1);
    }
    w.rejects(gm, { op: "objective", id: e.id, objective: a, state: "maybe" }, "invalid");
    w.rejects(gm, { op: "objective", id: e.id, objective: "ghost", state: "done" }, "missing");
  });

  test("editing renames, reorders, adds and removes objectives and keeps their state", () => {
    const w = new World();
    const e = w.create(gm, "quest", { objectives: [{ text: "A" }, { text: "B" }, { text: "C" }] });
    const [a, b, c] = e.objectives.map((o) => o.id);
    // The editor opens here; someone ticks B before it is saved.
    const save = w.editOf(e.id, {
      objectives: [{ id: c, text: "C" }, { id: b, text: "B, renamed" }, { text: "D" }],
    });
    w.run(trusted, { op: "objective", id: e.id, objective: b, state: "failed" });
    w.run(gm, save);
    const now = w.get(e.id);
    assert.deepEqual(steps(now), [
      [c, "C", "open"],
      [b, "B, renamed", "failed"],
      [now.objectives[2].id, "D", "open"],
    ]);
    assert.ok(![a, b, c].includes(now.objectives[2].id));
    // An edit that says nothing about them leaves them alone, like the quest's status.
    w.run(gm, { op: "questStatus", id: e.id, status: "available" });
    const kept = w.edit(gm, e.id, { title: "Renamed", status: "failed" });
    assert.deepEqual(steps(kept), steps(now));
    assert.equal(kept.status, "available");
  });

  test("objectives are limited in number and length, named, and listed once", () => {
    const w = new World();
    const make = (objectives) => ({ op: "create", kind: "quest", data: { ...samples.quest, objectives } });
    const many = (n) => Array.from({ length: n }, (_, i) => ({ text: "Step " + i }));
    assert.equal(w.create(gm, "quest", { objectives: many(limits.objectives) }).objectives.length, 50);
    w.create(gm, "quest", { objectives: [{ text: "x".repeat(limits.objective) }] });
    for (const bad of [
      many(limits.objectives + 1),
      [{ text: "x".repeat(limits.objective + 1) }],
      [{ text: "  " }],
      [{}],
      [null],
      "Find the letter",
    ])
      w.rejects(gm, make(bad), "invalid");
    const e = w.create(gm, "quest", { objectives: [{ text: "A" }] });
    const twice = { ...e.objectives[0] };
    w.rejects(gm, w.editOf(e.id, { objectives: [twice, twice] }), "invalid");
  });

  test("the group has one main quest, and only while it is in progress", () => {
    const w = new World();
    const a = w.create(gm, "quest"), b = w.create(gm, "quest"), later = w.create(gm, "quest", { status: "available" });
    const main = () => w.state.entries.filter((e) => e.primary).map((e) => e.id);
    w.on(trusted, "primary", a.id, { primary: true });
    assert.deepEqual(main(), [a.id]);
    w.on(gm, "primary", b.id, { primary: true });
    assert.deepEqual(main(), [b.id]);
    w.rejects(gm, { op: "primary", id: later.id, primary: true }, "invalid");
    for (const status of ["available", "completed", "failed"]) {
      w.on(gm, "primary", b.id, { primary: true });
      w.on(gm, "questStatus", b.id, { status });
      assert.deepEqual(main(), [], status);
      w.on(gm, "questStatus", b.id, { status: "active" });
    }
    w.on(gm, "primary", b.id, { primary: true });
    // Taking the mark off another quest leaves the main one alone.
    w.on(gm, "primary", a.id, { primary: false });
    assert.deepEqual(main(), [b.id]);
    w.on(gm, "primary", b.id, { primary: false });
    assert.deepEqual(main(), []);
    w.rejects(gm, { op: "questStatus", id: a.id, status: "open" }, "invalid");
  });

  test("quest actions only apply to quests, and theory actions never do", () => {
    const w = new World();
    const npc = w.create(gm, "npc"), quest = w.create(gm, "quest");
    for (const action of [
      { op: "questStatus", status: "active" },
      { op: "primary", primary: true },
      { op: "objective", objective: "x", state: "done" },
    ])
      w.rejects(gm, { ...action, id: npc.id }, "invalid");
    w.rejects(gm, { op: "status", id: quest.id, status: "open" }, "invalid");
    w.rejects(gm, { op: "vote", id: quest.id }, "invalid");
  });
});

describe("gods and entities", () => {
  // A pantheon entry as it was saved before each entry became one god or entity.
  const legacy = (extra = {}) => ({
    id: "old",
    kind: "pantheon",
    author: "player",
    created: NOW,
    revision: 1,
    title: "The Old Gods",
    deities: "Velaria, Orn",
    domains: "Storms",
    symbols: "",
    rites: "",
    temples: "",
    notes: "They were here first.",
    image: "",
    folder: "",
    ...extra,
  });
  const world = (...entries) => {
    const w = new World();
    w.state = { entries, folders: [] };
    return w;
  };

  test("one entry is one god or entity, with an epithet and no deities list", () => {
    assert.deepEqual(fields.pantheon, [
      "epithet",
      "domains",
      "symbols",
      "rites",
      "temples",
      "notes",
    ]);
    const w = new World();
    const e = w.create(player, "pantheon", {
      title: "Velaria",
      epithet: " Mother of Storms ",
      domains: "Storms, Sea",
      deities: "ignored",
    });
    assert.equal(e.epithet, "Mother of Storms");
    assert.equal(e.domains, "Storms, Sea");
    assert.ok(!("deities" in e));
    w.rejects(
      gm,
      {
        op: "create",
        kind: "pantheon",
        data: { ...samples.pantheon, epithet: "x".repeat(limits.field + 1) },
      },
      "invalid",
    );
  });

  test("carry puts old deities text at the top of the notes, under a heading, once", () => {
    assert.equal(
      carry(legacy(), "Deities"),
      "## Deities\nVelaria, Orn\n\nThey were here first.",
    );
    assert.equal(carry(legacy({ notes: "" }), "Divindades"), "## Divindades\nVelaria, Orn");
    // Nothing to carry, or already carried.
    for (const e of [
      legacy({ deities: "" }),
      legacy({ deities: "  " }),
      legacy({ deities: undefined }),
      legacy({ notes: "Gods: Velaria, Orn." }),
    ])
      assert.equal(carry(e, "Deities"), e.notes);
    assert.equal(carry(undefined, "Deities"), "");
    const once = carry(legacy(), "Deities");
    assert.equal(carry(legacy({ notes: once }), "Deities"), once);
  });

  test("old deities text is never dropped: it leaves the entry only once the notes hold it", () => {
    const w = world(legacy());
    // An edit that leaves the notes as they were keeps the old text on the entry.
    let e = w.edit(player, "old", { epithet: "The first" });
    assert.equal(e.deities, "Velaria, Orn");
    assert.equal(e.notes, "They were here first.");
    assert.equal(e.epithet, "The first");
    // The editor sends the notes with the old text carried in; then it is removed.
    e = w.edit(player, "old", { notes: carry(e, "Deities") });
    assert.ok(!("deities" in e));
    assert.equal(e.notes, "## Deities\nVelaria, Orn\n\nThey were here first.");
    // Editing again carries nothing more.
    e = w.edit(player, "old", { notes: carry(e, "Deities") });
    assert.equal(e.notes.match(/Velaria, Orn/g).length, 1);
    assert.equal(e.revision, 4);
    // An empty old field simply goes away on the next edit.
    const blank = world(legacy({ deities: "" })).edit(player, "old", {});
    assert.ok(!("deities" in blank));
  });

  test("domains read as a list of tags", () => {
    assert.deepEqual(domainsOf(" Storms, Sea ;Vengeance · Oaths,, "), [
      "Storms",
      "Sea",
      "Vengeance",
      "Oaths",
    ]);
    assert.deepEqual(domainsOf(""), []);
    assert.deepEqual(domainsOf(undefined), []);
  });

  test("labels: Gods & Entities sit in the Lore group, beside Stories", () => {
    for (const [lang, kind, lore, stories, one, folder] of [
      ["en", "Gods & Entities", "Lore", "Stories", "God or entity", "Pantheon"],
      ["pt-BR", "Deuses e Entidades", "Lore", "História", "Deus ou entidade", "Panteão"],
    ]) {
      assert.equal(translate(lang, plural("pantheon")), kind);
      assert.equal(translate(lang, "entities"), lore);
      assert.equal(translate(lang, "lore"), stories);
      assert.equal(translate(lang, "pantheon"), one);
      assert.equal(translate(lang, "folder:pantheon"), folder);
      for (const f of fields.pantheon) assert.ok(translate(lang, f), f);
    }
  });
});

describe("folders", () => {
  test("anyone with an account creates folders for kinds they may create", () => {
    const w = new World();
    for (const kind of filed)
      assert.deepEqual(w.folder(authorOf(kind), kind, "Nobres"), {
        id: w.state.folders.at(-1).id,
        kind,
        name: "Nobres",
        author: authorOf(kind).id,
        created: NOW,
      });
    w.rejects(player, { op: "folder", kind: "quest", name: "Mine" }, "forbidden");
    assert.equal(w.state.folders.length, filed.length); // the same name in each kind
    for (const user of [player, trusted, gm])
      w.rejects(
        user,
        { op: "folder", kind: "achievement", name: "Trophies" },
        "forbidden",
      );
    w.rejects(
      player,
      { op: "folder", kind: "dragon", name: "Lairs" },
      "forbidden",
    );
    w.rejects(nobody, { op: "folder", kind: "npc", name: "Mine" }, "forbidden");
  });

  test("names are trimmed, limited and unique per kind regardless of case", () => {
    const w = new World();
    assert.equal(w.folder(player, "npc", "  Nobres  ").name, "Nobres");
    w.rejects(trusted, { op: "folder", kind: "npc", name: "NOBRES" }, "exists");
    w.rejects(
      player,
      { op: "folder", kind: "npc", name: " nobres " },
      "exists",
    );
    for (const name of ["", "   ", undefined, 7, "x".repeat(limits.folder + 1)])
      w.rejects(player, { op: "folder", kind: "npc", name }, "invalid");
    assert.equal(
      w.folder(player, "npc", "x".repeat(limits.folder)).name.length,
      limits.folder,
    );
  });

  test("authors and GMs rename folders; names stay unique", () => {
    const w = new World();
    const nobles = w.folder(player, "npc", "Nobres");
    const guards = w.folder(trusted, "npc", "Guardas");
    const rename = (id, name) => ({ op: "renameFolder", id, name });
    w.run(player, rename(nobles.id, " nobres ")); // its own name in another case
    assert.deepEqual(w.state.folders[0], { ...nobles, name: "nobres" });
    w.rejects(player, rename(nobles.id, "GUARDAS"), "exists");
    w.rejects(other, rename(nobles.id, "Mine"), "forbidden");
    w.run(trusted, rename(nobles.id, "Nobility"));
    w.rejects(player, rename(nobles.id, ""), "invalid");
    w.rejects(player, rename("ghost", "X"), "missing");
    w.run(gm, rename(guards.id, "Guarda Real"));
    assert.deepEqual(
      w.state.folders.map((f) => f.name),
      ["Nobility", "Guarda Real"],
    );
  });

  test("removing a folder unfiles its entries, whoever wrote them", () => {
    const w = new World();
    const nobles = w.folder(player, "npc", "Nobres");
    const others = w.folder(player, "npc", "Outros");
    const mine = w.create(player, "npc", { folder: nobles.id });
    const theirs = w.create(other, "npc", { folder: nobles.id });
    const elsewhere = w.create(other, "npc", { folder: others.id });
    w.rejects(other, { op: "removeFolder", id: nobles.id }, "forbidden");
    w.run(player, { op: "removeFolder", id: nobles.id });
    assert.deepEqual(w.state.folders, [others]);
    assert.equal(w.get(mine.id).folder, "");
    assert.equal(w.get(theirs.id).folder, "");
    assert.equal(w.get(elsewhere.id).folder, others.id);
    assert.equal(w.get(theirs.id).revision, 1);
    w.rejects(player, { op: "removeFolder", id: nobles.id }, "missing");
    w.run(gm, { op: "removeFolder", id: others.id });
    assert.deepEqual(w.state.folders, []);
  });

  test("move files several entries at once, all or nothing, with per-entry edit rights", () => {
    const w = new World();
    const nobles = w.folder(player, "npc", "Nobres");
    const a = w.create(player, "npc");
    const b = w.create(player, "npc", { title: "B" });
    const c = w.create(other, "npc", { title: "C" });
    const move = (ids, folder) => ({ op: "move", ids, folder });

    w.run(player, move([a.id, b.id], nobles.id));
    assert.deepEqual(
      [w.get(a.id).folder, w.get(b.id).folder],
      [nobles.id, nobles.id],
    );
    assert.equal(w.get(a.id).revision, 1); // open editors stay valid
    w.rejects(player, move([a.id, c.id], ""), "forbidden");
    w.run(gm, move([c.id], nobles.id));
    assert.equal(w.get(c.id).folder, nobles.id);
    w.run(player, move([a.id], ""));
    assert.equal(w.get(a.id).folder, "");
    w.run(player, move(Array(500).fill(b.id), ""));

    const place = w.create(player, "place");
    w.rejects(player, move([place.id], nobles.id), "invalid"); // folders belong to one kind
    w.rejects(player, move([a.id], "ghost"), "invalid");
    w.rejects(player, move([], nobles.id), "invalid");
    w.rejects(player, move(a.id, nobles.id), "invalid");
    w.rejects(player, move(Array(501).fill(a.id), nobles.id), "invalid");
    w.rejects(player, move(["ghost"], nobles.id), "missing");
  });
});

describe("entries brought in from Foundry pages", () => {
  // Older worlds hold entries that remember the Foundry pages they came from.
  test("edits keep the source and merged pages, and deletes still work", () => {
    const w = new World();
    const npc = w.create(gm, "npc", { title: "Mira" });
    const place = w.create(gm, "place", { title: "Porto" });
    Object.assign(w.get(npc.id), { source: "JournalEntry.J.JournalEntryPage.1" });
    Object.assign(w.get(place.id), {
      source: "JournalEntry.J.JournalEntryPage.2",
      also: ["JournalEntry.M.JournalEntryPage.3"],
    });
    const edited = w.edit(gm, place.id, { title: "Porto Velho" });
    assert.equal(edited.title, "Porto Velho");
    assert.equal(edited.source, "JournalEntry.J.JournalEntryPage.2");
    assert.deepEqual(edited.also, ["JournalEntry.M.JournalEntryPage.3"]);
    w.run(gm, { op: "delete", id: npc.id, revision: 1 });
    assert.deepEqual(
      w.state.entries.map((e) => e.title),
      ["Porto Velho"],
    );
  });
});

describe("images", () => {
  test("validImage accepts relative Foundry paths and nothing that escapes them", () => {
    for (const path of [
      "modules/domus-nobilium-lore-suite/assets/dusk.webp",
      "icons/svg/eye.svg",
      "worlds/test/An Album/óleo.webp",
      "a%20b.PNG",
      "user_data/it's (1).jpeg",
      "x.avif",
      "x.gif",
    ])
      assert.equal(validImage(path), true, path);
    for (const path of [
      web("x"),
      "//bad.example/x.jpg",
      "/root.png",
      "../evil.jpg",
      "icons/../../evil.png",
      "./x.png",
      "icons/./x.png",
      "icons/%2e%2e/x.svg",
      "a%2F..%2Fb.png",
      "javascript:evil.jpg",
      "a%3Ab.png",
      "x%252F.png",
      "x%00.png",
      "x%E0%A4%A.png",
      "abc.png?x",
      "abc.png#x",
      "a.html",
      "a.png.html",
      "C:\\x.png",
      "a\\b.png",
      "a\nb.png",
      "",
      "x".repeat(509) + ".png",
      null,
      42,
    ])
      assert.equal(validImage(path), false, String(path));
  });

  test("remoteImage accepts plain https image addresses only", () => {
    for (const url of [
      web("a"),
      "https://images.example/a.JPG",
      "https://images.example/a.jpeg?w=200&h=100",
      "https://images.example/a.webp#top",
      "https://images.example:8443/deep/path/a.avif",
      "HTTPS://IMAGES.EXAMPLE/A.GIF",
    ])
      assert.equal(remoteImage(url), true, url);
    for (const url of [
      "http://images.example/a.png",
      "https://user@images.example/a.png",
      "https://user:pw@images.example/a.png",
      "https://:pw@images.example/a.png",
      "https://images.example/a.svg",
      "https://images.example/a.php?x=.png",
      "https://images.example/a.png.html",
      "//images.example/a.png",
      "javascript:alert(1)//a.png",
      "data:image/png;base64,AAAA",
      "https://images.example/a b.png",
      'https://images.example/a.png"onerror="x',
      "https://images.example/a'.png",
      "https://images.example/<a>.png",
      "https://images.example/a\\.png",
      "https://images.example/" + "a".repeat(512) + ".png",
      "icons/a.png",
      "",
      null,
      42,
    ])
      assert.equal(remoteImage(url), false, String(url));
  });

  test("anyImage is either kind of image", () => {
    assert.equal(anyImage("icons/svg/eye.svg"), true);
    assert.equal(anyImage(web("a")), true);
    assert.equal(anyImage("http://images.example/a.png"), false);
    assert.equal(anyImage("../a.png"), false);
  });

  test("players cannot add web images; trusted players and GMs can", () => {
    for (const kind of kinds) {
      const rich = fields[kind].find((f) => f === "body" || f === "notes");
      const withWeb = {
        ...(pictured(kind) ? { image: web(kind) } : {}),
        ...(rich ? { [rich]: `Intro\n![Seen](${web("inline")})` } : {}),
      };
      for (const user of [trusted, assistant, gm]) {
        const e = new World().create(user, kind, withWeb);
        if (pictured(kind)) assert.equal(e.image, web(kind));
        if (rich) assert.match(e[rich], /images\.example\/inline/);
      }
      if (managed.includes(kind)) continue; // players can't create those anyway
      const w = new World();
      if (pictured(kind))
        w.rejects(
          player,
          { op: "create", kind, data: { ...samples[kind], image: web(kind) } },
          "remote",
        );
      w.rejects(
        player,
        {
          op: "create",
          kind,
          data: { ...samples[kind], [rich]: `![Seen](${web("inline")})` },
        },
        "remote",
      );
      // Foundry pictures and addresses written as text are fine.
      w.create(player, kind, {
        [rich]: `![Local](icons/svg/eye.svg)\nSee ${web("link")}`,
      });
    }
  });

  test("safeImage accepts what Foundry and its hosts hand back, and nothing unsafe", () => {
    for (const path of [
      relic(0),
      "worlds/test/Mira [1], token.png",
      "worlds/test/a.webp?1700000000",
      "worlds/test/100%25.png",
      "tokens/a b/c.JPG",
      "https://media.host.example/u/12/portrait?sig=a%2Fb&v=2",
      "https://bucket.s3.us-east-1.amazonaws.com/worlds/x/My%20Map.webp",
      "http://192.168.1.5:9000/bucket/a.png",
      "HTTPS://CDN.EXAMPLE/A",
      "https://cdn.example/" + "a".repeat(2000),
    ])
      assert.equal(safeImage(path), true, path);
    for (const path of [
      "",
      null,
      42,
      {},
      "notes.txt",
      "worlds/test/portrait",
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)//a.png",
      "data:image/png;base64,AAAA",
      "blob:https://journal.test/1",
      "file:///etc/passwd.png",
      "ftp://host/a.png",
      "//evil.example/a.png",
      "/root.png",
      " icons/a.png",
      "../a.png",
      "icons/../../a.png",
      "icons/%2e%2e/a.png",
      "icons/./a.png",
      "a\\b.png",
      "C:\\x.png",
      "a:b.png",
      "a%3Ab.png",
      "a%00.png",
      "a\nb.png",
      "a%0Ab.png",
      "a%E0%A4%A.png",
      'a.png"onerror="x',
      "a<b>.png",
      "a`b.png",
      "https://user:pw@cdn.example/a.png",
      "https://user@cdn.example/a.png",
      "https://cdn.example/a b.png",
      "https://cdn.example/a\tb.png",
      'https://cdn.example/a.png"onerror="alert(1)',
      "https://cdn.example/<svg>",
      "https:",
      "https://cdn.example/" + "a".repeat(2030),
    ])
      assert.equal(safeImage(path), false, String(path));
    assert.equal(webImage("worlds/a.png"), false);
    assert.equal(webImage("https://cdn.example/a?x=1"), true);
    assert.equal(webImage("javascript:alert(1)"), false);
    assert.equal(originOf("https://cdn.example:8443/a?x=1"), "https://cdn.example:8443");
    assert.equal(originOf("worlds/a.png"), "");
    assert.equal(originOf("javascript:alert(1)"), "");
  });

  test("pictures from a host's storage are saved, with or without an extension", () => {
    const cdn = "https://media.host.example/modules%2Fx%2Fstorage/abc?v=1";
    for (const user of [trusted, gm]) {
      const w = new World();
      assert.equal(w.create(user, "achievement", { image: cdn }).image, cdn);
      assert.equal(w.create(user, "npc", { image: "http://lan.example:9000/b/a.png" }).image, "http://lan.example:9000/b/a.png");
      assert.equal(w.create(user, "place", { image: "worlds/x/Map [2].webp" }).image, "worlds/x/Map [2].webp");
    }
    const w = new World();
    for (const image of ["javascript:alert(1)", "data:image/png;base64,AAAA", "//evil.example/a.png", "worlds/x"])
      w.rejects(gm, { op: "create", kind: "npc", data: { ...samples.npc, image } }, "invalid");
  });

  test("players add web images only from the world's own storage origins", () => {
    const own = "https://media.host.example/modules%2Fx%2Fstorage/abc?v=1";
    const w = new World();
    w.hosts = ["https://media.host.example"];
    const npc = w.create(player, "npc", { image: own, notes: `![Map](${own}&map)` });
    assert.equal(npc.image, own);
    const theory = w.create(player, "theory", { body: `![Clue](${own})` });
    assert.match(theory.body, /media\.host\.example/);
    // The same origin with another port or scheme is another origin.
    for (const image of [
      web("other"),
      "https://media.host.example:8443/a.png",
      "http://media.host.example/a.png",
      "https://evil.media.host.example/a.png",
    ]) {
      w.rejects(player, w.editOf(npc.id, { image }), "remote");
      w.rejects(player, w.editOf(npc.id, { notes: `![x](${image})` }), "remote");
    }
    // Without the GM vouching for the origin, the same address is refused.
    const strict = new World();
    strict.rejects(
      player,
      { op: "create", kind: "npc", data: { ...samples.npc, image: own } },
      "remote",
    );
  });

  test("players keep web images already on their entries but cannot add new ones", () => {
    const w = new World();
    const npc = w.create(gm, "npc", {
      image: web("portrait"),
      notes: `Intro\n![Map](${web("map")})`,
    });
    w.edit(gm, npc.id, { author: "player" });
    const kept = w.edit(player, npc.id, {
      title: "Kept",
      notes: `![Map](${web("map")})\n![Map again](${web("map")})\n![Local](icons/svg/eye.svg)`,
    });
    assert.equal(kept.image, web("portrait"));
    w.rejects(
      player,
      w.editOf(npc.id, {
        notes: `![Map](${web("map")})\n![New](${web("new")})`,
      }),
      "remote",
    );
    w.rejects(player, w.editOf(npc.id, { image: web("new") }), "remote");
    w.rejects(player, w.editOf(npc.id, { image: web("map") }), "remote"); // notes ≠ portrait
    // Once removed, a web image cannot come back.
    w.edit(player, npc.id, { image: "", notes: "" });
    w.rejects(player, w.editOf(npc.id, { image: web("portrait") }), "remote");
    w.rejects(
      player,
      w.editOf(npc.id, { notes: `![Map](${web("map")})` }),
      "remote",
    );

    // The same holds for the body of lore entries.
    const theory = w.create(trusted, "theory", {
      body: `![Clue](${web("clue")})`,
    });
    w.edit(gm, theory.id, { author: "player" });
    assert.equal(
      w.edit(player, theory.id, {
        body: `Still here:\n![Clue](${web("clue")})`,
      }).revision,
      3,
    );
    w.rejects(
      player,
      w.editOf(theory.id, { body: `![Other](${web("other")})` }),
      "remote",
    );
  });
});

describe("immutability", () => {
  const deepFreeze = (value) => {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(deepFreeze);
    }
    return value;
  };
  const anyFrozen = (value) =>
    value !== null &&
    typeof value === "object" &&
    (Object.isFrozen(value) || Object.values(value).some(anyFrozen));

  test("change never mutates its inputs and never hands their objects back", () => {
    const w = new World();
    const folder = w.folder(player, "npc", "Nobres");
    const npc = w.create(player, "npc", { folder: folder.id });
    const theory = w.create(player, "theory");
    w.run(trusted, { op: "comment", id: theory.id, text: "Hm." });
    const comment = w.get(theory.id).comments[0].id;
    const trophy = w.create(trusted, "achievement");
    const quest = w.create(trusted, "quest", { objectives: [{ text: "Find the letter" }] });
    const step = quest.objectives[0].id;
    // [user, action, refusal code if it must fail]
    const cases = [
      [
        player,
        {
          op: "create",
          kind: "npc",
          data: { ...samples.npc, folder: folder.id },
        },
      ],
      [player, { op: "folder", kind: "npc", name: "Guardas" }],
      [player, { op: "renameFolder", id: folder.id, name: "Nobreza" }],
      [player, { op: "removeFolder", id: folder.id }],
      [player, { op: "move", ids: [npc.id], folder: "" }],
      [player, w.editOf(npc.id, { title: "Renamed", folder: "" })],
      [player, { op: "delete", id: npc.id, revision: 1 }],
      [gm, { op: "award", id: trophy.id, players: ["player"] }],
      [gm, { op: "revoke", id: trophy.id, players: ["player"] }],
      [player, { op: "vote", id: theory.id }],
      [player, { op: "comment", id: theory.id, text: "Agreed." }],
      [gm, { op: "removeComment", id: theory.id, comment }],
      [gm, { op: "status", id: theory.id, status: "confirmed" }],
      [gm, { op: "heat", id: theory.id, heat: "hot" }],
      [trusted, { op: "primary", id: quest.id, primary: true }],
      [trusted, { op: "objective", id: quest.id, objective: step, state: "done" }],
      [trusted, { op: "questStatus", id: quest.id, status: "completed" }],
      [trusted, w.editOf(quest.id, { objectives: [{ id: step, text: "Burn the letter" }] })],
      [other, w.editOf(npc.id, { title: "Mine" }), "forbidden"],
      [gm, { op: "move", ids: [npc.id, "ghost"], folder: "" }, "missing"],
    ];
    const state = deepFreeze(w.state);
    const snapshot = structuredClone(state);
    for (const [user, action, refused] of cases) {
      deepFreeze(action);
      const attempt = () =>
        change(state, action, user, users, () => "new", NOW);
      if (refused) assert.throws(attempt, { name: "Error", message: refused });
      else assert.equal(anyFrozen(attempt()), false, action.op);
    }
    assert.deepEqual(state, snapshot);
  });
});

describe("prose markup", () => {
  const route = (path) => "/routed/" + path;
  const html = (text, resolve) => prose(text, route, resolve);

  test("paragraphs, headings, rules and empty lines", () => {
    assert.equal(
      html("Hello\n## Title\n---\n\nEnd"),
      "<p>Hello</p><h3>Title</h3><hr><p>End</p>",
    );
    // One blank line separates paragraphs; a longer run keeps one empty line.
    assert.equal(html("\nA\n\nB\n\n\n\nC\n\n"), "<p>A</p><p>B</p><p><br></p><p>C</p>");
    assert.equal(html("• a\n\n• b"), "<ul><li>a</li><li>b</li></ul>");
    assert.equal(html("  -----  "), "<hr>");
    assert.equal(html("--"), "<p>--</p>");
    assert.equal(html("##No space"), "<p>##No space</p>");
    assert.equal(html("### Deeper"), "<p>### Deeper</p>");
    assert.equal(html(""), "");
    assert.equal(html(null), "");
  });

  test("bold and italic", () => {
    assert.equal(
      html("**bold** and *italic* and **a** *b*"),
      "<p><strong>bold</strong> and <em>italic</em> and <strong>a</strong> <em>b</em></p>",
    );
    assert.equal(
      html("## A **bold** title"),
      "<h3>A <strong>bold</strong> title</h3>",
    );
  });

  test("bullet and numbered lists", () => {
    assert.equal(html("• one\n• two"), "<ul><li>one</li><li>two</li></ul>");
    assert.equal(html("1. one\n2. two"), "<ol><li>one</li><li>two</li></ol>");
    assert.equal(
      html("3. three\n4. four"),
      '<ol start="3"><li>three</li><li>four</li></ol>',
    );
    assert.equal(
      html("• a\n1. b\nafter"),
      "<ul><li>a</li></ul><ol><li>b</li></ol><p>after</p>",
    );
    assert.equal(html("• *x*"), "<ul><li><em>x</em></li></ul>");
    assert.equal(html("1000. too long"), "<p>1000. too long</p>");
    assert.equal(html("- dash"), "<p>- dash</p>");
  });

  test("figures: Foundry paths go through the route, web images are used as they are", () => {
    assert.match(
      html("![The bay](worlds/test/bay.webp)"),
      /^<figure><button type="button" class="zoom" data-act="zoom" data-id="worlds\/test\/bay\.webp" aria-label="The bay"><img [^>]*src="\/routed\/worlds\/test\/bay\.webp"[^>]*><\/button><figcaption>The bay<\/figcaption><\/figure>$/,
    );
    const remote = html(`![](${web("bay")})`);
    assert.ok(remote.includes(`src="${web("bay")}"`));
    assert.ok(remote.includes('referrerpolicy="no-referrer"'));
    assert.ok(!remote.includes("<figcaption>"));
    // A host's CDN address without an extension is used as it is, escaped.
    const cdn = html("![](https://media.host.example/a?x=1&v='2')");
    assert.ok(cdn.includes(`src="https://media.host.example/a?x=1&amp;v=&#39;2&#39;"`), cdn);
    assert.ok(cdn.includes('referrerpolicy="no-referrer"'));
    // Only a line that is exactly one valid image becomes a figure.
    for (const line of [
      "![x](javascript:alert(1))",
      "![x](../secret.png)",
      "![x](//evil.example/a.png)",
      "![x](data:image/png;base64,AAAA)",
      "text ![x](icons/a.png)",
      "![x](icons/a.png) text",
    ])
      assert.equal(html(line), `<p>${escape(line)}</p>`, line);
  });

  test("[label](@ref) links resolve to buttons; unknown references stay plain", () => {
    const asked = [];
    const resolve = (ref) => {
      asked.push(ref);
      return ref === "JournalEntry.abc" ? { act: "open", id: "entry-1" } : null;
    };
    assert.equal(
      html(
        "See [Mira](@JournalEntry.abc) and [Gone](@JournalEntry.zzz.JournalEntryPage.q1).",
        resolve,
      ),
      '<p>See <button type="button" class="link" data-act="open" data-id="entry-1">Mira</button> and <span class="ref">Gone</span>.</p>',
    );
    assert.deepEqual(asked, [
      "JournalEntry.abc",
      "JournalEntry.zzz.JournalEntryPage.q1",
    ]);
    assert.equal(
      html("[Mira](@JournalEntry.abc)"),
      '<p><span class="ref">Mira</span></p>',
    );
    assert.equal(
      html("• [Mira](@JournalEntry.abc)", resolve),
      '<ul><li><button type="button" class="link" data-act="open" data-id="entry-1">Mira</button></li></ul>',
    );
    // Ordinary links are not links here.
    assert.equal(
      html("[Site](https://example.com)"),
      "<p>[Site](https://example.com)</p>",
    );
  });

  test("user HTML is always escaped", () => {
    assert.equal(
      html("<script>alert(1)</script>"),
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>",
    );
    assert.equal(
      html("<SCRIPT>x</SCRIPT>"),
      "<p>&lt;SCRIPT&gt;x&lt;/SCRIPT&gt;</p>",
    );
    assert.equal(
      html("## <img src=x onerror=alert(1)>"),
      "<h3>&lt;img src=x onerror=alert(1)&gt;</h3>",
    );
    assert.equal(
      html("• <svg onload=alert(1)>"),
      "<ul><li>&lt;svg onload=alert(1)&gt;</li></ul>",
    );
    assert.equal(
      html("**<b>x</b>**"),
      "<p><strong>&lt;b&gt;x&lt;/b&gt;</strong></p>",
    );
    assert.equal(
      html(`"quoted" & 'single'`),
      "<p>&quot;quoted&quot; &amp; &#39;single&#39;</p>",
    );

    // Captions and paths cannot break out of attributes.
    const figure = html(`![x" onmouseover="alert(1)](icons/it's.png)`);
    assert.ok(
      figure.includes('aria-label="x&quot; onmouseover=&quot;alert(1)"'),
    );
    assert.ok(
      figure.includes(
        "<figcaption>x&quot; onmouseover=&quot;alert(1)</figcaption>",
      ),
    );
    assert.ok(figure.includes('src="/routed/icons/it&#39;s.png"'));
    assert.ok(figure.includes('data-id="icons/it&#39;s.png"'));
    assert.ok(!figure.includes('onmouseover="'));
    assert.ok(
      !html(`![x](https://evil.example/a.png"onerror="alert(1))`).includes(
        "<img",
      ),
    );

    // Link labels and resolved ids are escaped too.
    assert.equal(
      html("[<img src=x onerror=alert(1)>](@JournalEntry.abc)", () => ({
        act: "open",
        id: '"><script>',
      })),
      '<p><button type="button" class="link" data-act="open" data-id="&quot;&gt;&lt;script&gt;">&lt;img src=x onerror=alert(1)&gt;</button></p>',
    );
  });
});

describe("render helpers", () => {
  test("pictures: host addresses as they are, Foundry's own routes never", () => {
    const route = (p) => "/routed/" + p;
    const cdn = "https://media.host.example/u/1/portrait?sig=1";
    assert.match(picture(cdn, route), /^<img [^>]*src="https:\/\/media\.host\.example\/u\/1\/portrait\?sig=1"/);
    assert.match(picture("worlds/x/Mira [1].webp", route), /src="\/routed\/worlds\/x\/Mira \[1\]\.webp"/);
    assert.equal(picture("javascript:alert(1)", route), "");
    globalThis.location = { origin: "https://vtt.example" };
    try {
      assert.equal(picture("https://vtt.example/logout", route), "");
      assert.equal(picture("https://vtt.example/join?x=1.png", route), "");
      assert.match(picture("https://vtt.example/worlds/a.webp?v=2", route), /^<img /);
      assert.match(picture(cdn, route), /^<img /);
    } finally {
      delete globalThis.location;
    }
  });
  test("escape covers the five HTML-significant characters", () => {
    assert.equal(
      escape(`<a href="x" title='y'>&</a>`),
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
    assert.equal(escape("&amp;"), "&amp;amp;");
    assert.equal(escape(null), "");
    assert.equal(escape(undefined), "");
    assert.equal(escape(0), "0");
  });

  test("initials take up to two capitalised words, ignoring asides", () => {
    assert.equal(initials("Mira Velith"), "MV");
    assert.equal(initials("Lady Ada Lovelace"), "LA");
    assert.equal(initials("Ser Ödo (the Bold) Brann"), "SÖ");
    assert.equal(initials("Ádamo Ñuñez"), "ÁÑ");
    assert.equal(initials("O'Brien"), "OB");
    assert.equal(initials("Jean-Luc Picard"), "JL");
    assert.equal(initials("the nameless one"), "T");
    assert.equal(initials("  ash  "), "A");
    assert.equal(initials("42"), "4");
    assert.equal(initials(undefined), "?");
  });

  test("plain text, first image and reading time", () => {
    assert.equal(
      plain(
        "## Title\n• one\n2. two\n![x](icons/a.png)\n---\n**bold** *it* [Mira](@JournalEntry.a)",
      ),
      "Title one two bold it Mira",
    );
    assert.equal(
      firstImage(
        "text\n![a](../bad.png)\n![b](icons/b.webp)\n![c](icons/c.webp)",
      ),
      "icons/b.webp",
    );
    assert.equal(firstImage(`![w](${web("w")})`), web("w"));
    assert.equal(firstImage("no images"), "");
    assert.equal(minutes(""), 1);
    assert.equal(minutes("word ".repeat(400)), 2);
  });

  test("achievements show their picture in a seal, or the trophy without one", () => {
    const route = (path) => "/routed/" + path;
    const art = seal(medalArt, route, "big");
    assert.match(art, /^<span class="seal big"><img [^>]*src="\/routed\/worlds\/test\/first-blood\.webp"[^>]*><\/span>$/);
    for (const path of ["", undefined, relic(0), "../escape.png"]) {
      const empty = seal(path, route);
      assert.ok(empty.startsWith('<span class="seal ">'), String(path));
      assert.ok(!empty.includes("<img"), String(path));
      assert.ok(empty.includes("<svg"), String(path));
    }
    // Bundled icons from earlier versions are never requested.
    assert.equal(picture(relic(5), route), "");
    assert.match(picture(medalArt, route), /^<img /);
  });

  test("the achievement editor treats a bundled icon as no picture", () => {
    const route = (path) => "/routed/" + path;
    const t = (key) => key;
    const old = { kind: "achievement", title: "Old", subtitle: "x", image: relic(1) };
    const html = editor("achievement", old, t, route);
    assert.ok(html.includes('<input name="image" type="hidden" value="">'));
    assert.ok(!html.includes("relic"));
    assert.ok(html.includes('data-act="noImage"'));
    const fresh = editor("achievement", undefined, t, route);
    assert.ok(fresh.includes('<input name="image" type="hidden" value="">'));
    assert.ok(!fresh.includes("<img"));
    const kept = editor("achievement", { ...old, image: medalArt }, t, route);
    assert.ok(kept.includes(`value="${medalArt}"`));
    assert.ok(kept.includes('src="/routed/' + medalArt + '"'));
  });
});

describe("translations", () => {
  const langs = ["en", "pt-BR"];
  const source = readFileSync(
    new URL("../scripts/text.js", import.meta.url),
    "utf8",
  );
  // text.js keeps its tables private, so read them from the source.
  const table = (name) => {
    const found = source.match(
      new RegExp(`^const ${name} = ([\\[{][\\s\\S]*?^[\\]}]);`, "m"),
    );
    assert.ok(found, `${name} not found in text.js`);
    return {
      code: found[1],
      value: JSON.parse(JSON.stringify(vm.runInNewContext(`(${found[1]})`))),
    };
  };
  const labels = table("labels");
  const starters = table("starters").value;

  test("every label has exactly an English and a Portuguese text", () => {
    assert.ok(Object.keys(labels.value).length > 100);
    for (const [key, value] of Object.entries(labels.value)) {
      assert.ok(Array.isArray(value) && value.length === 2, key);
      for (const text of value)
        assert.ok(typeof text === "string" && text.trim(), key);
    }
  });

  test("no label is defined twice", () => {
    const keys = [...labels.code.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
    const twice = keys.filter((key, i) => keys.indexOf(key) !== i);
    assert.deepEqual(twice, []);
  });

  test("both languages use the same placeholders", () => {
    const holes = (text) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [key, [en, pt]] of Object.entries(labels.value))
      assert.deepEqual(holes(pt), holes(en), key);
  });

  test("translate picks Portuguese for any pt locale and English otherwise", () => {
    assert.equal(translate("en", "npc"), "NPC");
    assert.equal(translate("pt-BR", "npc"), "PNJ");
    assert.equal(translate("pt", "npc"), "PNJ");
    assert.equal(translate("pt-PT", "npc"), "PNJ");
    assert.equal(translate("fr", "npc"), "NPC");
    assert.equal(translate("en", "no-such-label"), undefined);
    for (const [key, [en, pt]] of Object.entries(labels.value)) {
      assert.equal(translate("en", key), en);
      assert.equal(translate("pt-BR", key), pt);
    }
  });

  test("starter templates come in both languages and fit the model's limits", () => {
    assert.equal(starters.length, 9);
    for (const row of starters) {
      assert.equal(row.length, 4);
      for (const text of row)
        assert.ok(typeof text === "string" && text.trim());
    }
    assert.deepEqual(
      templates("en"),
      starters.map((row) => row.slice(0, 2)),
    );
    assert.deepEqual(
      templates("pt-BR"),
      starters.map((row) => row.slice(2)),
    );
    for (const lang of langs)
      for (const [title, subtitle] of templates(lang)) {
        assert.ok(title.length <= limits.title, title);
        assert.ok(subtitle.length <= limits.subtitle, subtitle);
      }
  });

  test("the model's vocabulary is translated", () => {
    const keys = [
      ...kinds,
      ...kinds.map(plural),
      ...kinds.map((k) => "new" + k),
      ...kinds.map((k) => "about" + k),
      ...filed.map((k) => "first" + k),
      ...Object.keys(sections),
      ...Object.values(fields).flat(),
      ...relations,
      ...states,
      ...heats,
      ...questStates.map((s) => "quest" + s),
      ...stepStates.map((s) => "step" + s),
      "title",
      "name",
      "image",
      "folder",
      "unfiled",
    ];
    for (const lang of langs)
      for (const key of keys)
        assert.ok(translate(lang, key), `${lang}: ${key}`);
  });

  test("every error the model can raise has a message", () => {
    const model = readFileSync(
      new URL("../scripts/model.js", import.meta.url),
      "utf8",
    );
    const codes = new Set(
      [...model.matchAll(/(?:requireThat\([^;]*?,\s*|Error\()"([a-z]+)"/g)].map(
        (m) => m[1],
      ),
    );
    for (const code of [
      "forbidden",
      "invalid",
      "missing",
      "stale",
      "exists",
      "remote",
    ])
      assert.ok(codes.has(code), `${code} not found in model.js`);
    for (const lang of langs)
      for (const code of [...codes, "failed", "offline", "timeout"])
        assert.ok(translate(lang, code), `${lang}: ${code}`);
  });
});
