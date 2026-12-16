// Small Foundry API test double. Document sender IDs are assigned by the harness.
const ID = "domus-nobilium-lore-suite";
const handlers = {},
  settings = {},
  world = {};
window.Hooks = {
  on: (key, fn) => (handlers[key] = fn),
  once: (key, fn) => (handlers[key] = fn),
};
window.CONST = { KEYBINDING_PRECEDENCE: { PRIORITY: 0 } };
const actor = location.hash.slice(1);
const users = [
  ["gm", "Game Master", 4],
  ["trusted", "Mira", 2],
  ["player", "Aldric", 1],
  ["away", "Elowen", 1],
].map(([id, name, role]) => ({
  id,
  name,
  role,
  isGM: role === 4,
  active: id !== "away",
  can: () => true,
  setFlag: (ns, k, v) =>
    publish({ doc: id, changed: { flags: { [ns]: { [k]: v } } } }),
}));
const route = (path) => "/" + path;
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
  settings: {
    register: (ns, k, s) => {
      settings[k] = s;
      world[k] = s.default;
    },
    get: (ns, k) => world[k],
    set: async (ns, k, v) => {
      if (k === "journal") {
        if (!game.user.isGM) throw Error("forbidden");
        await publish({ value: v });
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
window.receive = (sender, msg) => {
  if (msg.value) {
    world.journal = msg.value;
    settings.journal.onChange();
  } else handlers.updateUser(game.users.get(msg.doc), msg.changed, {}, sender);
};
window.setOnline = (online) => {
  game.users.activeGM = online ? users[0] : null;
  handlers.userConnected(users[0], online);
};
await import("../scripts/main.js");
handlers.init();
game.ready = true;
handlers.ready();
