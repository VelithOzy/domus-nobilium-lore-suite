// Small Foundry API test double. Document sender IDs are assigned by the harness.
const ID = "domus-nobilium-lore-suite";
const handlers = {},
  settings = {},
  // Foundry's own "core.permissions": Assistant GMs and up modify settings until the module says.
  world = { permissions: { SETTINGS_MODIFY: [3, 4] } };
settings.permissions = { scope: "world" };
let hookIds = 0;
const add = (key, fn) => {
  (handlers[key] ??= []).push([++hookIds, fn]);
  return hookIds;
};
const call = (key, ...args) =>
  (handlers[key] ?? []).slice().forEach(([, fn]) => fn(...args));
window.Hooks = {
  on: add,
  once: add,
  off: (key, ref) =>
    (handlers[key] = (handlers[key] ?? []).filter(
      ([id, fn]) => id !== ref && fn !== ref,
    )),
};
window.CONST = {
  KEYBINDING_PRECEDENCE: { PRIORITY: 0 },
  USER_ROLES: { PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4 },
};
// Like Foundry, cancel at the document any drag whose target isn't marked draggable. An element
// in a shadow root reaches here as its host.
document.addEventListener("dragstart", (event) => {
  if (event.target.getAttribute?.("draggable") !== "true") event.preventDefault();
});
const actor = location.hash.slice(1);
// "?hosted" plays a host that keeps files in its own storage, like Sqyre or The Forge: it
// replaces the FilePicker class, answers uploads with CDN addresses without an extension, and
// refuses the plain "data" source.
const hosted = new URLSearchParams(location.search).has("hosted");
const CDN = "https://media.hosted.test/";
const DUSK = "modules/" + ID + "/assets/dusk.webp";
const users = [
  ["gm", "Game Master", 4, null, "#c0392b"],
  // On the host, the portrait is a CDN address with no extension.
  ["trusted", "Mira", 2, hosted ? CDN + "portraits/mira?sig=1" : "tests/fixtures/portrait.svg", "#2e86c1"],
  // The default portrait, but a token image: the token shows.
  ["player", "Aldric", 1, ["icons/svg/mystery-man.svg", DUSK], "#27ae60"],
  // Missing file: the portrait falls back to initials.
  ["away", "Elowen", 1, "worlds/test/elowen.webp", "#8e44ad"],
].map(([id, name, role, img, css]) => ({
  id,
  name,
  role,
  isGM: role === 4,
  active: id !== "away",
  character: img
    ? {
        id: "actor-" + id,
        img: [img].flat()[0],
        prototypeToken: { texture: { src: [img].flat()[1] ?? "" } },
      }
    : null,
  avatar: "icons/svg/mystery-man.svg",
  color: { css },
  // Foundry's role permissions: only "Modify Configuration Settings" varies here.
  // Tests change file permissions through files().
  can(permission) {
    return permission === "SETTINGS_MODIFY"
      ? role === 4 || world.permissions.SETTINGS_MODIFY.includes(role)
      : this.files(permission);
  },
  files: () => true,
  setFlag: (ns, k, v) =>
    publish({ doc: id, changed: { flags: { [ns]: { [k]: v } } } }),
}));
const route = (path) => "/" + path;
// Foundry's FilePicker as far as the module uses it. Calls are logged in window.files. Stored
// files are shared by the clients of one browser context, like a server's.
window.files = { calls: [] };
const log = (...call) => window.files.calls.push(call.join(" "));
const stored = () => JSON.parse(localStorage.getItem("files") ?? "[]");
const store = (path) => localStorage.setItem("files", JSON.stringify([...stored(), path]));
class FilePicker {
  static get implementation() {
    return window.CONFIG.ux.FilePicker;
  }
  static async browse(source, target) {
    // On the host, Foundry's own file listing isn't served.
    if (hosted) {
      log("base-class browse", source, target);
      throw Error("Foundry's data folder is not served by this host");
    }
    log("browse", source, target);
    return {
      dirs: [],
      files: [DUSK, ...stored().filter((p) => p.startsWith(target + "/"))],
    };
  }
  static async createDirectory(source, target) {
    log("createDirectory", source, target);
    throw Error("EEXIST: " + target);
  }
  // Like Foundry: refusals come back as false with a notification, never as an exception.
  static async upload(source, target, file) {
    if (hosted) {
      log("base-class upload", source, target, file.name);
      return {};
    }
    log("upload", source, target, file.name);
    window.uploaded = file;
    if (window.files.refuse) {
      ui.notifications.error(window.files.refuse);
      return false;
    }
    const path = target.replace(/\/$/, "") + "/" + file.name;
    store(path);
    return { status: "success", path };
  }
  static async uploadPersistent(id, path, file, body, options) {
    if (!game.modules.get(id).persistentStorage)
      throw Error(`Package ${id} does not have persistent storage enabled.`);
    return this.upload("data", `modules/${id}/storage/${path}`, file, body, options);
  }
  constructor(options = {}) {
    this.options = options;
    this.activeSource = "data";
    this.sources = { data: { target: "" } };
    this.listeners = [];
  }
  addEventListener(type, fn) {
    this.listeners.push([type, fn]);
  }
  // A plain window outside the journal's dialog, listing the files the host serves.
  async render() {
    const { files } = await this.constructor.browse(this.activeSource, "library");
    this.element = document.createElement("div");
    this.element.id = "file-picker";
    this.element.setAttribute("role", "dialog");
    for (const path of files) {
      const b = document.createElement("button");
      b.dataset.path = path;
      b.textContent = path;
      b.onclick = () => {
        this.options.callback?.(path, this);
        this.close();
      };
      this.element.append(b);
    }
    const close = document.createElement("button");
    close.className = "close";
    close.textContent = "Close";
    close.onclick = () => this.close();
    this.element.append(close);
    document.body.append(this.element);
    return this;
  }
  async close() {
    this.element?.remove();
    for (const [type, fn] of this.listeners) if (type === "close") fn();
    call("close" + this.constructor.name, this);
    if (this.constructor !== FilePicker) call("closeFilePicker", this);
    call("closeApplicationV2", this);
  }
}
// The host's subclass: its own source and storage, answering with CDN addresses.
class HostedFilePicker extends FilePicker {
  static async browse(source, target) {
    log("browse", source, target);
    if (source !== "hosted") throw Error(`Unknown storage source "${source}"`);
    const files = stored().filter((p) =>
      p.startsWith(CDN + encodeURIComponent(target) + "/"),
    );
    return { dirs: [], files: [CDN + "library/banner?sig=9", ...files] };
  }
  static async upload(source, target, file) {
    log("upload", source, target, file.name);
    window.uploaded = file;
    if (window.files.refuse) {
      ui.notifications.error(window.files.refuse);
      return false;
    }
    const folder = encodeURIComponent(target.replace(/\/$/, ""));
    const path = CDN + folder + "/" + file.name.replace(/\.\w+$/, "") + "?v=1";
    store(path);
    return { status: "success", path };
  }
  constructor(options) {
    super(options);
    this.activeSource = "hosted";
    this.sources = { hosted: { target: "" } };
  }
}
window.CONFIG = { ux: { FilePicker: hosted ? HostedFilePicker : FilePicker } };
window.ui = { notifications: { error: (message) => log("notified", message) } };
window.foundry = {
  utils: {
    getRoute: route,
    randomID: () => crypto.randomUUID().replaceAll("-", "").slice(0, 16),
  },
  applications: { apps: { FilePicker } },
};
window.game = {
  world: { id: "world" },
  modules: new Map([[ID, { persistentStorage: true }]]),
  data: { files: { storages: hosted ? ["data", "hosted"] : ["data", "public"], s3: null } },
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
      if (ns === "core") {
        if (!game.user.isGM) throw Error("forbidden");
        return publish({ key: k, value: v });
      }
      if (settings[k].scope === "world") {
        if (!game.user.can("SETTINGS_MODIFY")) throw Error("forbidden");
        await publish({ key: k, value: v });
      } else {
        world[k] = v;
        settings[k].onChange?.();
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
    for (const k of Object.keys(msg.world)) settings[k].onChange?.();
  } else if (msg.key) {
    world[msg.key] = structuredClone(msg.value);
    settings[msg.key].onChange?.();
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
