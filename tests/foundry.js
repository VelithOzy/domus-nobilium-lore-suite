// Small Foundry API test double. Document sender IDs are assigned by the harness.
const ID = "domus-nobilium-lore-suite";
const handlers = {},
  settings = {},
  world = {};
const add = (key, fn) => (handlers[key] ??= []).push(fn);
const call = (key, ...args) => (handlers[key] ?? []).forEach((fn) => fn(...args));
window.Hooks = { on: add, once: add };
window.CONST = { KEYBINDING_PRECEDENCE: { PRIORITY: 0 } };
const actor = location.hash.slice(1);
const art = (i) => "modules/" + ID + "/assets/relic-" + i + ".webp";
const users = [
  ["gm", "Game Master", 4, null, "#c0392b"],
  ["trusted", "Mira", 2, art(4), "#2e86c1"],
  ["player", "Aldric", 1, null, "#27ae60"],
  // Missing file: the portrait falls back to initials.
  ["away", "Elowen", 1, "worlds/test/elowen.webp", "#8e44ad"],
].map(([id, name, role, img, css]) => ({
  id,
  name,
  role,
  isGM: role === 4,
  active: id !== "away",
  character: img ? { img } : null,
  avatar: "icons/svg/mystery-man.svg",
  color: { css },
  can: () => true,
  setFlag: (ns, k, v) =>
    publish({ doc: id, changed: { flags: { [ns]: { [k]: v } } } }),
}));
const route = (path) => "/" + path;
const page = (id, name, html, extra = {}) => ({
  _id: id,
  name,
  type: "text",
  sort: 0,
  ownership: { default: -1 },
  text: { content: html },
  ...extra,
});
const journals = [
  {
    _id: "WorldLore0000001",
    name: "História",
    folder: "f1",
    ownership: { default: 2 },
    pages: [
      page(
        "Calamity00000001",
        "A Calamidade",
        "<h2>Antes</h2><p>Os deuses lutaram.</p><ul><li><p>Vasselheim resistiu</p></li></ul>",
      ),
    ],
  },
];
window.foundry = {
  utils: {
    getRoute: route,
    randomID: () => crypto.randomUUID().replaceAll("-", "").slice(0, 16),
  },
  applications: {
    apps: {
      FilePicker: {
        browse: async () => ({ dirs: [], files: ["icons/star.svg"] }),
        uploadPersistent: async (id, path, file) => ({
          path: "modules/" + id + "/storage/" + file.name,
        }),
      },
    },
  },
};
window.game = {
  world: { id: "world" },
  modules: new Map([[ID, {}]]),
  i18n: { lang: "en" },
  user: users.find((u) => u.id === actor),
  users: {
    contents: users,
    activeGM: users[0],
    get: (id) => users.find((u) => u.id === id),
  },
  journal: {
    contents: journals.map((data) => ({
      uuid: "JournalEntry." + data._id,
      name: data.name,
      folder: { name: "Mundo", folder: { name: "Diário", folder: null } },
      toObject: () => structuredClone(data),
    })),
  },
  settings: {
    register: (ns, k, s) => {
      settings[k] = s;
      world[k] = s.default;
    },
    get: (ns, k) => world[k],
    set: async (ns, k, v) => {
      if (settings[k].scope === "world") {
        if (!game.user.isGM) throw Error("forbidden");
        await publish({ key: k, value: v });
      } else {
        world[k] = v;
        settings[k].onChange();
      }
    },
  },
  keybindings: {
    register: (ns, k, data) =>
      window.addEventListener("keydown", (event) => {
        if (event.code === data.editable[0].key) data.onDown({ event });
      }),
  },
};
window.snapshot = () =>
  Object.fromEntries(
    Object.entries(world).filter(([k]) => settings[k].scope === "world"),
  );
window.receive = (sender, msg) => {
  if (msg.world) {
    Object.assign(world, structuredClone(msg.world));
    for (const k of Object.keys(msg.world)) settings[k].onChange();
  } else if (msg.key) {
    world[msg.key] = structuredClone(msg.value);
    settings[msg.key].onChange();
  } else call("updateUser", game.users.get(msg.doc), msg.changed, {}, sender);
};
window.setOnline = (online) => {
  game.users.activeGM = online ? users[0] : null;
  call("userConnected", users[0], online);
};
await import("../scripts/main.js");
call("init");
game.ready = true;
call("ready");
