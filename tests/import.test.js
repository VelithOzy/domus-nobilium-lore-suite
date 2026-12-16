// The DOM-free parts of the Foundry journal importer (scripts/import.js).
// markup() and text pages need DOMParser, so only image pages reach build() here.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  targets,
  guess,
  defaultFolder,
  journal,
  visible,
  source,
  survey,
  chunks,
  readFiles,
  dropped,
  build,
} from "../scripts/import.js";
import { change, filed, limits } from "../scripts/model.js";

// A Foundry journal as "Export Data" writes it.
const exported = (id, name, pages, level = 2) => ({
  _id: id,
  name,
  ownership: { default: level },
  pages,
  _stats: { exportSource: { uuid: "JournalEntry." + id } },
});
const imagePage = (id, name, extra = {}) => ({
  _id: id,
  name,
  type: "image",
  sort: 0,
  ownership: { default: -1 },
  src: `worlds/test/${id}.webp`,
  image: { caption: "" },
  ...extra,
});
const textPage = (id, name, extra = {}) => ({
  _id: id,
  name,
  type: "text",
  sort: 0,
  ownership: { default: -1 },
  text: { content: "<p>Text</p>" },
  ...extra,
});
const hidden = { ownership: { default: 0 } };
// Stands in for a browser File.
const file = (content, size = content.length) => ({
  size,
  text: async () => content,
});

describe("choosing where journals go", () => {
  test("targets are 'skip' and every kind that can be filed", () => {
    assert.deepEqual(targets, ["skip", ...filed]);
    assert.ok(!targets.includes("achievement"));
  });

  test("guess reads Portuguese and English journal names", () => {
    const cases = {
      skip: ["Quem é Quem", "Índice", "Index", "Who's Who", "Whos Who"],
      npc: [
        "NPCs",
        "PNJs",
        "Personagens",
        "Characters",
        "Pessoas e Facções",
        "People",
      ],
      faction: [
        "Organizações",
        "Facções",
        "Factions",
        "Guilda dos Ladrões",
        "Ordens",
      ],
      pantheon: [
        "Panteão",
        "Panteões",
        "Deuses",
        "Gods",
        "Religião",
        "Divindades",
      ],
      place: [
        "Locais",
        "Lugares",
        "Cidades",
        "Regiões",
        "Mapas",
        "Maps",
        "Locations",
        "Places",
      ],
      theory: ["Teorias", "Theories", "Teoria do Duque"],
      prelude: [
        "Prelúdios",
        "Preludes",
        "Histórias dos Jogadores",
        "Backgrounds",
        "Contos",
      ],
      chronicle: ["Sessão 12", "Mundo e Lore", "Diário", "", null],
    };
    for (const [kind, names] of Object.entries(cases))
      for (const name of names) assert.equal(guess(name), kind, String(name));
  });

  test("defaultFolder drops generic names and keeps the rest, tidied and limited", () => {
    for (const name of [
      "NPCs",
      "PNJ",
      "Organizações",
      "Facções",
      "Factions",
      "Teorias",
      "Theory",
      "Locais",
      "Lugares",
      "Mapas",
      "Maps",
      "Panteões",
      "Pantheon",
      "Places",
      "Prelúdios",
      "Preludes",
      "Locations",
      " npcs ",
    ])
      assert.equal(defaultFolder(name), "", name);
    assert.equal(defaultFolder("Pessoas e Facções"), "Pessoas e Facções");
    assert.equal(defaultFolder("  Casa   Velith  "), "Casa Velith");
    assert.equal(defaultFolder("x".repeat(100)), "x".repeat(limits.folder));
  });
});

describe("reading journals", () => {
  test("journal() keys exports by their Foundry id and falls back to name and path", () => {
    const data = exported("J1", "  Mapas   do Mundo ", []);
    assert.deepEqual(journal(data, ["Mundo"]), {
      key: "JournalEntry.J1",
      uuid: "JournalEntry.J1",
      name: "Mapas do Mundo",
      path: ["Mundo"],
      data,
    });
    // Live world documents have an _id but no export stats.
    assert.equal(
      journal({ _id: "J2", name: "X", pages: [] }).uuid,
      "JournalEntry.J2",
    );
    // Without any id, nothing can be deduplicated later.
    const loose = journal({ name: "", pages: [] }, ["a", "b"]);
    assert.deepEqual([loose.uuid, loose.key, loose.name], ["", "|a/b", "—"]);
  });

  test("pages are visible from Observer up and inherit the journal's level", () => {
    const at = (level) => journal(exported("J", "J", [], level));
    assert.equal(visible({ ownership: { default: -1 } }, at(2)), true);
    assert.equal(visible({}, at(3)), true);
    assert.equal(visible({ ownership: { default: -1 } }, at(1)), false); // limited
    assert.equal(visible({ ownership: { default: 0 } }, at(3)), false); // page hidden
    assert.equal(visible({ ownership: { default: 2 } }, at(0)), true); // page shared
    assert.equal(visible({ ownership: { default: "2" } }, at(0)), false);
    assert.equal(visible({}, journal({ name: "J", pages: [] })), false);
  });

  test("source() names a page only when both ids are known", () => {
    const j = journal(exported("J", "J", []));
    assert.equal(
      source(j, { _id: "P1" }),
      "JournalEntry.J.JournalEntryPage.P1",
    );
    assert.equal(source(j, {}), "");
    assert.equal(source(journal({ name: "J", pages: [] }), { _id: "P1" }), "");
  });

  test("survey counts what an import would create", () => {
    const j = journal(
      exported("J", "Lore", [
        textPage("A", "Shown"),
        imagePage("B", "Secret map", hidden),
        textPage("C", "Done"),
        { _id: "D", name: "Video", type: "video", ownership: { default: -1 } },
        { _id: "E", type: "text" }, // no name: not a page
      ]),
    );
    const done = new Set([source(j, { _id: "C" })]);
    assert.deepEqual(survey(j, done, false), {
      total: 4,
      hidden: 1,
      already: 1,
      count: 1,
    });
    assert.deepEqual(survey(j, done, true), {
      total: 4,
      hidden: 1,
      already: 1,
      count: 2,
    });
    assert.deepEqual(survey(j, new Set(), false), {
      total: 4,
      hidden: 1,
      already: 0,
      count: 2,
    });
  });

  test("readFiles keeps Foundry journal exports and reports the rest", async () => {
    const lore = exported("L", "Lore", []);
    const people = exported("P", "People", []);
    const { journals, problems } = await readFiles([
      {
        file: file(JSON.stringify(lore)),
        path: "Export/Diário/Mundo/lore.json",
      },
      {
        file: file(JSON.stringify(people)),
        path: "Export/Diário/Pessoas/people.JSON",
      },
      { file: file("{ not json"), path: "Export/Diário/broken.json" },
      {
        file: file('{"hello":"not a journal"}'),
        path: "Export/Diário/notes.json",
      },
      {
        file: file(JSON.stringify(lore), 26 * 1024 * 1024),
        path: "Export/Diário/huge.json",
      },
      { file: file("ignored"), path: "Export/Diário/readme.txt" },
    ]);
    assert.deepEqual(problems, [
      "Export/Diário/broken.json",
      "Export/Diário/notes.json",
      "Export/Diário/huge.json",
    ]);
    // The folders every file shares are dropped from the paths.
    assert.deepEqual(
      journals.map((j) => [j.name, j.uuid, j.path]),
      [
        ["Lore", "JournalEntry.L", ["Mundo"]],
        ["People", "JournalEntry.P", ["Pessoas"]],
      ],
    );
    const single = await readFiles([
      { file: file(JSON.stringify(lore)), path: "Export/lore.json" },
    ]);
    assert.deepEqual(single.journals[0].path, []);
  });

  test(
    "readFiles drops only the leading folders all files share",
    async () => {
      const { journals } = await readFiles([
        {
          file: file(JSON.stringify(exported("A", "A", []))),
          path: "Export/Lore/Notes/a.json",
        },
        {
          file: file(JSON.stringify(exported("B", "B", []))),
          path: "Export/People/Notes/b.json",
        },
      ]);
      assert.deepEqual(
        journals.map((j) => j.path),
        [
          ["Lore", "Notes"],
          ["People", "Notes"],
        ],
      );
    },
  );

  test("dropped walks dropped folders, reading every batch of entries", async () => {
    const fileEntry = (name) => ({
      isFile: true,
      name,
      file: (ok) => ok({ name }),
    });
    const folderEntry = (name, ...batches) => ({
      isDirectory: true,
      name,
      createReader: () => {
        const queue = [...batches, []];
        return { readEntries: (ok) => ok(queue.shift()) };
      },
    });
    const tree = folderEntry(
      "Export",
      [fileEntry("a.json"), folderEntry("Mundo", [fileEntry("b.json")])],
      [fileEntry("c.json")],
    );
    const out = await dropped({
      items: [{ webkitGetAsEntry: () => tree }],
      files: [],
    });
    assert.deepEqual(
      out.map((x) => x.path),
      ["Export/a.json", "Export/Mundo/b.json", "Export/c.json"],
    );
    assert.deepEqual(out[0].file, { name: "a.json" });
    // Without entries, the plain file list is used.
    const loose = { name: "lore.json" };
    assert.deepEqual(await dropped({ items: [{}], files: [loose] }), [
      { file: loose, path: "lore.json" },
    ]);
  });
});

describe("building the import request", () => {
  test("image pages become entries; build explains what it left out", () => {
    const maps = journal(
      exported("Maps", "Mapas", [
        imagePage("Bay", "Porto Cinza", {
          image: { caption: "A baía" },
          flags: {
            "simple-quest": {
              markers: {
                a: {
                  title: "Farol",
                  description: "Aceso toda noite.",
                  hidden: false,
                },
                b: {
                  title: "Esconderijo",
                  description: "Só o mestre sabe.",
                  hidden: true,
                },
                c: { title: "Docas", description: "" },
              },
            },
          },
        }),
        imagePage("Secret", "Covil", hidden),
        imagePage("Done", "Continente"),
        imagePage("Bad", "Quebrado", { src: "../outside.webp" }),
        {
          _id: "Pdf",
          name: "Manual",
          type: "pdf",
          sort: 5,
          ownership: { default: -1 },
        },
        textPage("Notes", "Notas do mestre", hidden), // left out before any HTML is read
      ]),
    );
    const { folders, data, notes } = build(
      [{ journal: maps, kind: "place", folder: "Mundo" }],
      new Set([source(maps, { _id: "Done" })]),
      { markers: "Pontos de interesse" },
    );
    assert.deepEqual(folders, [
      { key: "place|mundo", kind: "place", name: "Mundo" },
    ]);
    assert.deepEqual(data, [
      {
        kind: "place",
        title: "Porto Cinza",
        image: "worlds/test/Bay.webp",
        region: "",
        notes:
          "A baía\n\n## Pontos de interesse\n• **Farol** — Aceso toda noite.\n• **Docas**",
        source: "JournalEntry.Maps.JournalEntryPage.Bay",
        folder: "place|mundo",
      },
    ]);
    assert.deepEqual(notes, {
      truncated: 0,
      dropped: ["../outside.webp"],
      skipped: 2,
      hidden: 2,
      already: 1,
    });
  });

  test("hidden pages on request, NPC death marks, lore pictures and long titles", () => {
    const people = journal(
      exported("Npcs", "NPCs", [
        imagePage("Wolf", "Velho Lobo (morto)", hidden),
        imagePage("Skull", "💀 Mira"),
        imagePage("Long", "x".repeat(limits.title + 10)),
      ]),
    );
    const story = journal(
      exported("Lore", "Crônicas", [
        imagePage("Bay", "A baía", { image: { caption: "Ao [norte]" } }),
      ]),
    );
    const { folders, data, notes } = build(
      [
        { journal: people, kind: "npc", folder: "" },
        { journal: story, kind: "chronicle", folder: "Viagem" },
        { journal: story, kind: "skip", folder: "Ignored" },
      ],
      new Set(),
      { hidden: true },
    );
    assert.deepEqual(
      data.map((x) => x.title),
      ["Velho Lobo", "Mira", "x".repeat(limits.title - 1) + "…", "A baía"],
    );
    assert.deepEqual(
      data.slice(0, 3).map((x) => [x.relation, x.dead, x.folder]),
      [
        ["neutral", true, ""],
        ["neutral", true, ""],
        ["neutral", false, ""],
      ],
    );
    assert.deepEqual(data[3], {
      kind: "chronicle",
      title: "A baía",
      body: "![Ao norte](worlds/test/Bay.webp)",
      source: "JournalEntry.Lore.JournalEntryPage.Bay",
      folder: "chronicle|viagem",
    });
    assert.deepEqual(folders, [
      { key: "chronicle|viagem", kind: "chronicle", name: "Viagem" },
    ]);
    assert.deepEqual(notes, {
      truncated: 1,
      dropped: [],
      skipped: 0,
      hidden: 0,
      already: 0,
    });
    assert.ok(data.every((x) => !("mapOf" in x)));
  });

  test("folder names that differ only by case or accents are one folder per kind", () => {
    const empty = (id) => journal(exported(id, id, []));
    const { folders, data } = build(
      [
        { journal: empty("A"), kind: "npc", folder: "Nobres" },
        { journal: empty("B"), kind: "npc", folder: "nóbres" },
        { journal: empty("C"), kind: "faction", folder: "Nobres" },
        { journal: empty("D"), kind: "npc", folder: "y".repeat(80) },
      ],
      new Set(),
    );
    assert.deepEqual(folders, [
      { key: "npc|nobres", kind: "npc", name: "Nobres" },
      { key: "faction|nobres", kind: "faction", name: "Nobres" },
      {
        key: "npc|" + "y".repeat(80),
        kind: "npc",
        name: "y".repeat(limits.folder),
      },
    ]);
    assert.deepEqual(data, []);
  });

  test("chunks splits a large import into requests that each carry their folders", () => {
    const folders = [
      { key: "npc|a", kind: "npc", name: "A" },
      { key: "place|b", kind: "place", name: "B" },
      { key: "npc|unused", kind: "npc", name: "Unused" },
    ];
    const data = Array.from({ length: 10 }, (_, i) => ({
      kind: i < 5 ? "npc" : "place",
      title: "T" + i,
      notes: "x".repeat(100),
      folder: i < 5 ? "npc|a" : "place|b",
    }));
    const size = 3 * JSON.stringify(data[9]).length;
    const length = (items) =>
      items.reduce((n, x) => n + JSON.stringify(x).length, 0);
    const parts = chunks({ folders, data }, size);
    assert.ok(parts.length > 1);
    assert.deepEqual(
      parts.flatMap((p) => p.data),
      data,
    ); // nothing lost, order kept
    parts.forEach((part, i) => {
      assert.equal(part.op, "import");
      assert.ok(length(part.data) <= size);
      // Each request is as full as it can be.
      if (i < parts.length - 1)
        assert.ok(length(part.data) + length([parts[i + 1].data[0]]) > size);
      assert.deepEqual(
        part.folders,
        folders.filter((f) => part.data.some((x) => x.folder === f.key)),
      );
    });
    // An item larger than the limit travels alone.
    const big = {
      kind: "chronicle",
      title: "Big",
      body: "x".repeat(500),
      folder: "",
    };
    assert.deepEqual(
      chunks({ folders: [], data: [data[0], big, data[1]] }, 200).map(
        (p) => p.data.length,
      ),
      [1, 1, 1],
    );
    assert.equal(chunks({ folders, data }).length, 1);
    assert.deepEqual(chunks({ folders, data: [] }), []);
  });
});

describe("from Foundry pages to journal entries", () => {
  test("a built import reaches the model in chunks and can be repeated safely", () => {
    const gm = { id: "gm", role: 4, isGM: true };
    const maps = journal(
      exported("Maps", "Mapas", [
        imagePage("Bay", "Porto Cinza"),
        imagePage("World", "Continente", {
          src: "https://images.example/world.webp",
        }),
      ]),
    );
    const people = journal(
      exported("Npcs", "NPCs", [imagePage("Mira", "Mira (morta)")]),
    );
    const rows = [
      { journal: maps, kind: guess(maps.name), folder: "Mundo" },
      {
        journal: people,
        kind: guess(people.name),
        folder: defaultFolder(people.name),
      },
    ];
    let n = 0;
    let state = { entries: [], folders: [] };
    const send = (request) => {
      const parts = chunks(request, 200);
      for (const action of parts)
        state = change(state, action, gm, [gm], () => "id" + ++n, 1);
      return parts.length;
    };

    assert.ok(send(build(rows, new Set())) > 1);
    const byTitle = Object.fromEntries(state.entries.map((e) => [e.title, e]));
    assert.deepEqual(Object.keys(byTitle).sort(), [
      "Continente",
      "Mira",
      "Porto Cinza",
    ]);
    // Both map chunks named "Mundo": the second one reused the folder.
    assert.equal(state.folders.length, 1);
    const [mundo] = state.folders;
    assert.deepEqual(
      [mundo.kind, mundo.name, mundo.author],
      ["place", "Mundo", "gm"],
    );
    assert.equal(byTitle["Porto Cinza"].folder, mundo.id);
    assert.equal(byTitle.Continente.folder, mundo.id);
    assert.equal(byTitle.Continente.image, "https://images.example/world.webp");
    assert.deepEqual(
      [
        byTitle.Mira.kind,
        byTitle.Mira.dead,
        byTitle.Mira.folder,
        byTitle.Mira.source,
      ],
      ["npc", true, "", "JournalEntry.Npcs.JournalEntryPage.Mira"],
    );

    // The importer knows what is already there...
    const again = build(rows, new Set(state.entries.map((e) => e.source)));
    assert.deepEqual([again.data, again.notes.already], [[], 3]);
    assert.deepEqual(chunks(again), []);
    // ...and the model skips it anyway when a request is sent twice.
    const before = state;
    send(build(rows, new Set()));
    assert.deepEqual(state, before);
  });
});
