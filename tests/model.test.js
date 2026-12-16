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
  mayCreate,
  mayEdit,
  mayFolder,
  relic,
  validImage,
  remoteImage,
  anyImage,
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
const authorOf = (kind) => (kind === "achievement" ? trusted : player);
const web = (name) => `https://images.example/${name}.png`;

// One valid editor submission per kind.
const samples = {
  achievement: {
    title: "First Blood",
    subtitle: "Win your first battle.",
    image: relic(0),
  },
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

  test("everything but achievements can be filed; lore has no picture", () => {
    assert.deepEqual(
      filed,
      kinds.filter((k) => k !== "achievement"),
    );
    for (const kind of kinds)
      assert.equal(pictured(kind), !sections.lore.includes(kind), kind);
  });
});

describe("permissions by role and kind", () => {
  test("mayCreate: players everything but achievements, trusted players and GMs everything", () => {
    for (const kind of kinds) {
      assert.equal(mayCreate(nobody, kind), false, kind);
      assert.equal(mayCreate(player, kind), kind !== "achievement", kind);
      for (const user of [trusted, assistant, gm])
        assert.equal(mayCreate(user, kind), true, kind);
    }
    assert.equal(mayCreate(undefined, "npc"), false);
    assert.equal(mayCreate(null, "npc"), false);
  });

  test("mayEdit: GMs, or the author while their role still allows the kind", () => {
    const trophy = { kind: "achievement", author: "trusted" };
    const npc = { kind: "npc", author: "player" };
    assert.equal(mayEdit(trusted, trophy), true);
    assert.equal(mayEdit({ ...trusted, role: 1 }, trophy), false); // demoted
    assert.equal(mayEdit(player, npc), true);
    assert.equal(mayEdit({ ...player, role: 0 }, npc), false);
    assert.equal(mayEdit(other, npc), false);
    assert.equal(mayEdit(trusted, npc), false);
    assert.equal(mayEdit(gm, trophy), true);
    assert.equal(mayEdit(assistant, npc), true);
  });

  test("mayFolder: GMs and the folder's author", () => {
    const folder = { kind: "npc", author: "player" };
    assert.equal(mayFolder(player, folder), true);
    assert.equal(mayFolder({ ...player, role: 0 }, folder), false);
    assert.equal(mayFolder(other, folder), false);
    assert.equal(mayFolder(trusted, folder), false);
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

    test(`${kind}: the author and GMs may edit and delete, nobody else`, () => {
      const author = authorOf(kind);
      const w = new World();
      const e = w.create(author, kind);
      for (const user of [nobody, other, trusted].filter((u) => u !== author)) {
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

      const theirs = w.create(author, kind);
      w.run(gm, { op: "delete", id: theirs.id, revision: 1 });
      assert.deepEqual(w.state.entries, []);
    });
  }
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
      image: relic(0),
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

  test("achievements need a picture, entities may go without, lore has none", () => {
    const w = new World();
    for (const image of ["", undefined, "trophy.txt"])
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
        !("image" in w.create(player, kind, { image: relic(1) })),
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

  test("only GMs hand an entry to another existing account", () => {
    const w = new World();
    const e = w.create(player, "prelude");
    assert.equal(w.edit(gm, e.id, { author: "other" }).author, "other");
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

describe("achievements", () => {
  const starters = (lang) =>
    templates(lang).map(([title, subtitle], i) => ({
      title,
      subtitle,
      image: relic(i),
    }));

  test("the GM adds the nine starter achievements once, in order, in either language", () => {
    for (const lang of ["en", "pt-BR"]) {
      const w = new World();
      const data = starters(lang);
      w.rejects(trusted, { op: "starter", data }, "forbidden");
      w.run(gm, { op: "starter", data });
      assert.deepEqual(
        w.state.entries.map((e) => e.title),
        data.map((d) => d.title),
      );
      for (const e of w.state.entries) {
        assert.equal(e.kind, "achievement");
        assert.equal(e.author, "gm");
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
        data: [...data.slice(1), { title: "No image", subtitle: "x" }],
      },
      "invalid",
    );
    w.create(trusted, "achievement");
    w.rejects(gm, { op: "starter", data }, "forbidden");
  });

  test("only GMs award and revoke; awarding twice changes nothing", () => {
    const w = new World();
    const a = w.create(trusted, "achievement");
    for (const user of [trusted, player])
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

  test("once awarded, only GMs may change or delete an achievement", () => {
    const w = new World();
    const a = w.create(trusted, "achievement");
    assert.equal(
      w.edit(trusted, a.id, { subtitle: "Before anyone has it" }).revision,
      2,
    );
    w.run(gm, { op: "award", id: a.id, players: ["player"] });
    w.rejects(trusted, w.editOf(a.id, { title: "Rewritten" }), "forbidden");
    w.rejects(trusted, { op: "delete", id: a.id, revision: 2 }, "forbidden");
    const edited = w.edit(gm, a.id, { title: "Rewritten" });
    assert.equal(edited.title, "Rewritten");
    assert.equal(edited.awards.length, 1);
    // Taking it back from everyone returns control to the author.
    w.run(gm, { op: "revoke", id: a.id, players: ["player"] });
    assert.equal(w.edit(trusted, a.id, { title: "Mine again" }).revision, 4);
    w.run(gm, { op: "award", id: a.id, players: ["other"] });
    w.run(gm, { op: "delete", id: a.id, revision: 4 });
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

  test("comment authors and GMs remove comments, nobody else", () => {
    const w = new World();
    const t = w.create(player, "theory");
    w.on(player, "comment", t.id, { text: "Mine" });
    w.on(other, "comment", t.id, { text: "Theirs" });
    const [mine, theirs] = w.get(t.id).comments.map((c) => c.id);
    const remove = (comment) => ({ op: "removeComment", id: t.id, comment });
    w.rejects(other, remove(mine), "forbidden");
    w.rejects(trusted, remove(mine), "forbidden");
    w.rejects(player, remove(theirs), "forbidden"); // owning the theory is not enough
    w.rejects(player, remove("ghost"), "forbidden");
    w.run(player, remove(mine));
    w.run(gm, remove(theirs));
    assert.deepEqual(w.get(t.id).comments, []);
  });

  test("only GMs give the verdict", () => {
    const w = new World();
    const t = w.create(player, "theory");
    for (const user of [player, trusted])
      w.rejects(
        user,
        { op: "status", id: t.id, status: "confirmed" },
        "forbidden",
      );
    for (const status of states)
      assert.equal(w.on(gm, "status", t.id, { status }).status, status);
    for (const status of ["maybe", "", undefined])
      w.rejects(gm, { op: "status", id: t.id, status }, "forbidden");
    assert.equal(
      w.on(assistant, "status", t.id, { status: "disproved" }).status,
      "disproved",
    );
    assert.equal(w.get(t.id).revision, 1);
  });

  test("only GMs give the hot-or-cold hint, and may clear it", () => {
    const w = new World();
    const t = w.create(player, "theory");
    assert.deepEqual(heats, ["hot", "warm", "cold"]);
    for (const user of [player, trusted])
      w.rejects(user, { op: "heat", id: t.id, heat: "hot" }, "forbidden");
    for (const heat of heats)
      assert.equal(w.on(gm, "heat", t.id, { heat }).heat, heat);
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

describe("folders", () => {
  test("anyone with an account creates folders for kinds they may create", () => {
    const w = new World();
    for (const kind of filed)
      assert.deepEqual(w.folder(player, kind, "Nobres"), {
        id: w.state.folders.at(-1).id,
        kind,
        name: "Nobres",
        author: "player",
        created: NOW,
      });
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
    w.rejects(trusted, rename(nobles.id, "Mine"), "forbidden");
    w.rejects(player, rename(nobles.id, ""), "invalid");
    w.rejects(player, rename("ghost", "X"), "missing");
    w.run(gm, rename(guards.id, "Guarda Real"));
    assert.deepEqual(
      w.state.folders.map((f) => f.name),
      ["nobres", "Guarda Real"],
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

describe("import", () => {
  const item = (kind, title, extra = {}) => ({
    kind,
    ...samples[kind],
    title,
    ...extra,
  });
  const request = (data, folders = []) => ({ op: "import", folders, data });

  test("pages merged into an entry count as imported on the next import", () => {
    const w = new World();
    w.run(
      gm,
      request([item("place", "Porto", { source: "J.Places.P", also: ["J.Maps.M"] })]),
    );
    assert.deepEqual(w.state.entries[0].also, ["J.Maps.M"]);
    w.run(gm, request([item("place", "Porto map", { source: "J.Maps.M" })]));
    assert.equal(w.state.entries.length, 1);
    w.rejects(gm, request([item("place", "X", { also: "J.Maps.M" })]), "invalid");
    w.rejects(gm, request([item("place", "X", { also: [7] })]), "invalid");
  });

  test("only GMs import", () => {
    const w = new World();
    for (const user of [trusted, player])
      w.rejects(user, request([item("npc", "A")]), "forbidden");
    w.run(assistant, request([item("npc", "A")]));
    assert.equal(w.state.entries[0].author, "assistant");
  });

  test("creates entries in the given order, above older ones, with sources and folders", () => {
    const w = new World();
    w.create(gm, "chronicle", { title: "Old" });
    w.run(
      gm,
      request(
        [
          item("npc", "Mira", {
            folder: "npc|nobres",
            source: "JournalEntry.J.JournalEntryPage.1",
            image: web("mira"),
            notes: `![Map](${web("map")})`,
          }),
          item("place", "Porto", {
            source: "JournalEntry.J.JournalEntryPage.2",
          }),
          item("chronicle", "Recap", { folder: "no such key" }),
        ],
        [{ key: "npc|nobres", kind: "npc", name: "Nobres" }],
      ),
    );
    const [mira, porto, recap] = w.state.entries;
    assert.deepEqual(
      w.state.entries.map((e) => e.title),
      ["Mira", "Porto", "Recap", "Old"],
    );
    assert.deepEqual(w.state.folders, [
      {
        id: mira.folder,
        kind: "npc",
        name: "Nobres",
        author: "gm",
        created: NOW,
      },
    ]);
    assert.equal(mira.source, "JournalEntry.J.JournalEntryPage.1");
    assert.equal(mira.image, web("mira"));
    assert.equal(porto.source, "JournalEntry.J.JournalEntryPage.2");
    assert.equal(porto.folder, "");
    assert.equal(recap.folder, "");
    assert.ok(!("source" in recap));
  });

  test("reuses folders with the same name, ignoring case, within each kind", () => {
    const w = new World();
    const nobles = w.folder(player, "npc", "Nobres");
    w.run(
      gm,
      request(
        [
          item("npc", "A", { folder: "a" }),
          item("faction", "B", { folder: "b" }),
          item("faction", "C", { folder: "c" }),
        ],
        [
          { key: "a", kind: "npc", name: "NOBRES" },
          { key: "b", kind: "faction", name: "Nobres" },
          { key: "c", kind: "faction", name: "nobres" },
        ],
      ),
    );
    assert.equal(w.state.folders.length, 2);
    const factions = w.state.folders[1];
    assert.deepEqual(w.state.folders[0], nobles); // kept as the player named it
    assert.deepEqual(
      [factions.kind, factions.name, factions.author],
      ["faction", "Nobres", "gm"],
    );
    const folderOf = (title) =>
      w.state.entries.find((e) => e.title === title).folder;
    assert.deepEqual(
      [folderOf("A"), folderOf("B"), folderOf("C")],
      [nobles.id, factions.id, factions.id],
    );
  });

  test("skips pages already imported, so repeating an import is safe", () => {
    const w = new World();
    const first = request([
      item("npc", "A", { source: "s1" }),
      item("npc", "B", { source: "s2" }),
    ]);
    w.run(gm, first);
    w.edit(gm, w.state.entries[0].id, { title: "A, edited" });
    w.run(gm, first);
    assert.deepEqual(
      w.state.entries.map((e) => e.title),
      ["A, edited", "B"],
    );
    w.run(gm, request([...first.data, item("npc", "C", { source: "s3" })]));
    assert.deepEqual(
      w.state.entries.map((e) => e.title),
      ["C", "A, edited", "B"],
    );
    assert.equal(w.state.entries[1].source, "s1"); // edits keep the source

    const twice = new World();
    twice.run(
      gm,
      request([
        item("npc", "X", { source: "dup" }),
        item("npc", "Y", { source: "dup" }),
      ]),
    );
    assert.equal(twice.state.entries.length, 1);
  });

  test("refuses malformed or oversized requests as a whole", () => {
    const w = new World();
    const ok = item("npc", "A");
    const folder = (key, kind, name) => ({ key, kind, name });
    for (const action of [
      request("nope"),
      { op: "import", data: [ok] },
      request(Array(501).fill(ok)),
      request(
        [ok],
        Array.from({ length: 201 }, (_, i) => folder("k" + i, "npc", "F" + i)),
      ),
      request([], [folder("k", "achievement", "Trophies")]),
      request([], [folder(1, "npc", "F")]),
      request([], [null]),
      request([], [folder("k", "npc", " ")]),
      request([], [folder("k", "npc", "x".repeat(limits.folder + 1))]),
      request([{ ...ok, source: "x".repeat(201) }]),
      request([{ ...ok, source: 42 }]),
      request([ok, { ...ok, title: "" }]),
      request([item("place", "P", { folder: "k" })], [folder("k", "npc", "F")]),
    ])
      w.rejects(gm, action, "invalid");
    w.rejects(gm, request([{ ...ok, kind: "dragon" }]), "forbidden");
  });

  test("accepts requests right at the limits", () => {
    const w = new World();
    w.run(
      gm,
      request(
        Array.from({ length: 500 }, (_, i) =>
          item("npc", "N" + i, { source: "s" + i }),
        ),
        Array.from({ length: 200 }, (_, i) => ({
          key: "k" + i,
          kind: "npc",
          name: "F" + i,
        })),
      ),
    );
    assert.equal(w.state.entries.length, 500);
    assert.equal(w.state.folders.length, 200);
    w.run(
      gm,
      request([item("npc", "Long source", { source: "x".repeat(200) })]),
    );
    assert.equal(w.state.entries[0].source.length, 200);
  });

  test(
    "refuses an empty item with an error code",
    () => {
      const w = new World();
      w.rejects(gm, request([null]), "invalid");
    },
  );
});

describe("images", () => {
  test("validImage accepts relative Foundry paths and nothing that escapes them", () => {
    for (const path of [
      relic(0),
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
    assert.equal(anyImage(relic(0)), true);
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
      if (kind === "achievement") continue; // players can't create those anyway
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
      [
        gm,
        {
          op: "import",
          folders: [{ key: "k", kind: "npc", name: "Nobres" }],
          data: [{ kind: "npc", ...samples.npc, folder: "k", source: "s" }],
        },
      ],
      [other, w.editOf(npc.id, { title: "Mine" }), "forbidden"],
      [gm, { op: "move", ids: [npc.id, "ghost"], folder: "" }, "missing"],
      [
        gm,
        { op: "import", folders: [], data: [{ kind: "npc", title: "" }] },
        "invalid",
      ],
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
