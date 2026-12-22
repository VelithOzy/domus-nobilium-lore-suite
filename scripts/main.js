import {
  ID,
  change,
  mayManage,
  kinds,
  imageLines,
  originOf,
  safeImage,
  webImage,
} from "./model.js";
import { Journal } from "./journal.js";
import { translate } from "./text.js";

let journal,
  refreshing,
  queue = Promise.resolve();
const pending = new Map();
// Each kind lives in its own world setting, so a vote doesn't resend every prelude.
// Version 1 kept everything in "journal". Those entries are read until their kind is next saved.
const shard = (kind) => (kind === "achievement" ? "journal" : "entries-" + kind);
const setting = (key) => game.settings.get(ID, key) ?? {};
function state() {
  const byId = new Map();
  for (const kind of kinds)
    for (const e of setting(shard(kind)).entries ?? [])
      if (e.kind === kind) byId.set(e.id, e);
  for (const e of setting("journal").entries ?? [])
    if (!byId.has(e.id)) byId.set(e.id, e);
  return { entries: [...byId.values()], folders: setting("folders").folders ?? [] };
}
const entries = () => state().entries;
const folders = () => setting("folders").folders ?? [];
const users = () => game.users.contents;
const language = () => game.settings.get(ID, "language");
const route = (path) => foundry.utils.getRoute(path);
// Hosts that keep files elsewhere (S3, The Forge, Sqyre…) replace Foundry's FilePicker with
// their own class. Calling the base class would skip their storage.
const picker = () => {
  const base = foundry.applications.apps.FilePicker;
  return base.implementation ?? base;
};
const report = (what, ...details) => console.error(`${ID} | ${what}`, ...details);
// Where pictures are uploaded: the module's persistent storage, else a folder of the user data.
const STORAGE = "modules/" + ID + "/storage";
const FALLBACK = ID;
// Addresses this client got from the host's own upload or file browser in this session.
const handed = new Set();
// The storage sources to use, the host's default first: a host's FilePicker may browse and upload
// through its own source (The Forge's "forgevtt", S3) while "data" fails there.
function sources() {
  const out = new Map();
  const files = game.data?.files ?? {};
  const add = (source, bucket) => {
    if (typeof source !== "string" || !source || source === "public" || out.has(source))
      return;
    bucket ||= source === "s3" ? files.s3?.buckets?.[0] : undefined;
    out.set(source, bucket ? { bucket } : {});
  };
  try {
    const app = new (picker())({ type: "image" });
    add(app.activeSource, app.sources?.[app.activeSource]?.bucket);
    for (const [source, info] of Object.entries(app.sources ?? {}))
      add(source, info?.bucket);
  } catch (err) {
    console.warn(`${ID} | could not read the FilePicker's sources`, err);
  }
  for (const source of files.storages ?? []) add(source);
  add("data");
  return [...out];
}
const currentGM = () => game.users.activeGM?.id === game.user.id;
// Who stores changes on this client: the active GM, or, while no GM is connected, a user Foundry
// lets write world settings. The module grants that to Trusted Players unless the GM turns it off.
const writer = () =>
  currentGM() || (!game.users.activeGM && game.user.can("SETTINGS_MODIFY"));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Origins that serve this world's own files: its S3 endpoint and buckets, and storage origins the
// GM's client has seen the host hand back for uploads and picked files. Files on Foundry's own
// server are written as relative paths.
function hosts() {
  const out = new Set(setting("hosts").hosts ?? []);
  const s3 = game.data?.files?.s3;
  const endpoint = s3?.endpoint;
  try {
    const base = new URL(
      typeof endpoint === "string"
        ? endpoint
        : endpoint?.href || `${endpoint.protocol}//${endpoint.host}`,
    );
    out.add(base.origin);
    for (const bucket of s3.buckets ?? [])
      out.add(`${base.protocol}//${bucket}.${base.host}`);
  } catch {
    /* No S3 storage. */
  }
  return [...out];
}
async function remember(path) {
  const origin = originOf(path);
  if (!origin || !currentGM() || hosts().includes(origin)) return;
  const list = setting("hosts").hosts ?? [];
  await game.settings.set(ID, "hosts", { hosts: [...list, origin].slice(-20) });
}
// A player's upload may come back from a storage origin the GM hasn't seen yet. It counts as the
// world's own once the host lists that very file in a folder this module uploads to.
async function vouch(action, user) {
  const known = hosts();
  if (mayManage(user) || !["create", "edit"].includes(action?.op)) return known;
  const data = action.data ?? {};
  const fresh = [data.image, data.thumbnail, ...imageLines(data.body), ...imageLines(data.notes)].filter(
    (url) => webImage(url) && !known.includes(originOf(url)),
  );
  if (!fresh.length) return known;
  const listed = new Set();
  const found = () => fresh.every((url) => listed.has(url));
  for (const [source, options] of sources())
    for (const folder of [STORAGE, FALLBACK])
      if (!found())
        try {
          const { files = [] } = await picker().browse(source, folder, options);
          for (const file of files) listed.add(file);
        } catch (err) {
          console.warn(`${ID} | could not list ${source}:${folder} for a player's picture`, err);
        }
  const vouched = fresh.filter((url) => listed.has(url));
  for (const url of vouched)
    await remember(url).catch((err) => report("could not record the storage origin", err));
  return [...known, ...vouched.map(originOf)];
}

function write(action, actorId) {
  const job = queue.then(async () => {
    if (!writer()) throw Error("offline");
    const user = game.users.get(actorId);
    const next = change(
      state(),
      action,
      user,
      users(),
      () => foundry.utils.randomID(),
      Date.now(),
      await vouch(action, user),
    );
    const reordered = action.op === "reorder"
      ? next.entries.find((e) => e.id === action.id).kind
      : null;
    if (!same(next.folders, folders()))
      await game.settings.set(ID, "folders", { folders: next.folders });
    for (const kind of kinds) {
      if (kind === "achievement") continue;
      const list = next.entries.filter((e) => e.kind === kind);
      const previous = setting(shard(kind));
      if (kind === reordered || !same(list, previous.entries ?? []))
        await game.settings.set(ID, shard(kind), {
          entries: list,
          manual: kind === reordered || previous.manual === true,
        });
    }
    const achievements = next.entries.filter((e) => e.kind === "achievement");
    if (!same(achievements, setting("journal").entries ?? []))
      await game.settings.set(ID, "journal", { entries: achievements });
  });
  queue = job.catch(() => {});
  return job;
}

// A User document update is attributed by Foundry. Don't accept identity or role from a socket payload.
Hooks.on("updateUser", (doc, changed, options, sender) => {
  const flags = changed.flags?.[ID];
  if (!flags || !game.ready) return;
  if (
    doc.id === game.user.id &&
    sender === game.users.activeGM?.id &&
    typeof flags.reply === "string"
  ) {
    const [id, error] = flags.reply.split(":");
    pending.get(id)?.(error);
  }
  if (
    !currentGM() ||
    doc.id !== sender ||
    typeof flags.request !== "string" ||
    flags.request.length > 100000
  )
    return;
  let request;
  try {
    request = JSON.parse(flags.request);
  } catch {
    return;
  }
  if (!/^[a-zA-Z0-9]{16}$/.test(request?.token ?? "")) return;
  write(request.action, sender)
    .then(
      () => doc.setFlag(ID, "reply", request.token + ":"),
      (err) => doc.setFlag(ID, "reply", request.token + ":" + errorCode(err)),
    )
    .catch(console.error);
});
function errorCode(err) {
  return ["invalid", "missing", "forbidden", "offline", "stale", "exists", "remote"].includes(
    err.message,
  )
    ? err.message
    : "failed";
}
async function send(action) {
  if (writer()) return write(action, game.user.id);
  if (!game.users.activeGM) throw Error("offline");
  const token = foundry.utils.randomID(16);
  const request = JSON.stringify({ token, action });
  if (request.length > 100000) throw Error("invalid");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish("timeout"), 20000);
    function finish(error) {
      clearTimeout(timer);
      pending.delete(token);
      if (error) reject(Error(error));
      else resolve();
    }
    pending.set(token, finish);
    game.user.setFlag(ID, "request", request).catch(() => finish("failed"));
  });
}

async function upload(file) {
  if (!game.user.can("FILES_UPLOAD")) throw Error("noUpload");
  if (
    !file ||
    file.size > 5 * 1024 * 1024 ||
    !/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)
  )
    throw Error("badFile");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw Error("badFile");
  bitmap.close();
  const filename = foundry.utils.randomID() + "." + file.type.split("/")[1];
  const named = new File([file], filename, { type: file.type });
  const FP = picker();
  // Foundry creates the storage folder only when it installs the module itself, and
  // createDirectory fails when the folder exists. Hosts may install modules their own way.
  const folder = (source, target, options) =>
    FP.createDirectory(source, target, options).catch(() => {});
  const attempts = [
    [
      "data:" + STORAGE,
      async () => {
        await folder("data", STORAGE);
        return FP.uploadPersistent(ID, "", named, {}, { notify: false });
      },
    ],
    ...sources().map(([source, options]) => [
      source + ":" + FALLBACK,
      async () => {
        await folder(source, FALLBACK, options);
        return FP.upload(source, FALLBACK, named, options, { notify: false });
      },
    ]),
  ];
  const failures = [];
  for (const [where, attempt] of attempts) {
    // Foundry reports a refused upload by returning false and a notification, which the
    // journal's dialog would hide. Its text is kept to tell the user why.
    const [result, said] = await heard(attempt);
    const path = result?.path;
    if (safeImage(path)) {
      handed.add(path);
      remember(path).catch((err) => report("could not record the storage origin", err));
      return path;
    }
    failures.push({ where, result, said });
    // The file may be stored already; don't upload it twice.
    if (typeof path === "string" && path) break;
  }
  report("upload failed. What the host's FilePicker answered for each folder:", failures);
  const reason = failures
    .map((f) => f.said[0] || (f.result instanceof Error ? f.result.message : ""))
    .find(Boolean);
  throw Object.assign(Error("uploadFailed"), { detail: reason ?? "" });
}
// Runs an upload, catching what it throws and the error notifications it raises meanwhile.
async function heard(attempt) {
  const notes = globalThis.ui?.notifications;
  const original = notes?.error;
  const own = notes && Object.hasOwn(notes, "error");
  const said = [];
  if (typeof original === "function")
    notes.error = function (message, ...rest) {
      said.push(String(message?.message ?? message).slice(0, 300));
      return original.call(this, message, ...rest);
    };
  try {
    return [await attempt(), said];
  } catch (err) {
    return [err, said];
  } finally {
    if (typeof original === "function") {
      if (own) notes.error = original;
      else delete notes.error;
    }
  }
}
// Opens the host's own Foundry file browser and resolves with the chosen path, or "" if closed.
// The journal hides itself meanwhile, since its modal dialog would cover the window.
function pick(current = "") {
  if (!game.user.can("FILES_BROWSE")) return Promise.reject(Error("noBrowse"));
  return new Promise((resolve, reject) => {
    let app, timer;
    const hooks = [];
    const finish = (path, error) => {
      clearTimeout(timer);
      for (const [name, id] of hooks.splice(0)) Hooks.off(name, id);
      if (error) reject(error);
      else resolve(path);
    };
    const fail = (err) => {
      report("could not open Foundry's file browser", err);
      finish("", Error("browseFailed"));
    };
    // The choice comes before the window closes. A host's picker gets a moment anyway.
    const closed = (closing) => {
      if (closing !== app) return;
      clearTimeout(timer);
      timer = setTimeout(() => finish(""), 150);
    };
    try {
      app = new (picker())({
        type: "image",
        current: current || "",
        callback: (path) => {
          path = String(path ?? "");
          handed.add(path);
          remember(path).catch((err) => report("could not record the storage origin", err));
          finish(path);
        },
      });
      for (const name of ["closeFilePicker", "closeApplicationV2"])
        hooks.push([name, Hooks.on(name, closed)]);
      app.addEventListener?.("close", () => closed(app));
      Promise.resolve(app.render(true)).catch(fail);
    } catch (err) {
      fail(err);
    }
  });
}
// The assigned character's portrait, else its token image, else the account avatar.
// Foundry's placeholders and wildcard token paths show initials instead.
function face(user) {
  const actor = user.character;
  for (const src of [actor?.img, actor?.prototypeToken?.texture?.src, user.avatar])
    if (safeImage(src) && !/mystery-man|default-icons|[*{]/.test(src)) return src;
  return "";
}
function tint(user) {
  const css = user.color?.css ?? String(user.color ?? "");
  return /^#[0-9a-f]{6}$/i.test(css) ? css : "#8a7a66";
}

Hooks.once("init", () => {
  const pt = game.i18n.lang?.startsWith("pt");
  const refresh = () => {
    clearTimeout(refreshing);
    refreshing = setTimeout(() => journal?.refresh(), 20);
  };
  for (const key of ["journal", "folders", ...kinds.filter((k) => k !== "achievement").map(shard)])
    game.settings.register(ID, key, {
      scope: "world",
      config: false,
      type: Object,
      default: key === "folders" ? { folders: [] } : { entries: [] },
      onChange: refresh,
    });
  game.settings.register(ID, "hosts", {
    scope: "world",
    config: false,
    type: Object,
    default: { hosts: [] },
  });
  game.settings.register(ID, "trustedWrite", {
    name: pt ? "Jogadores Confiáveis salvam sem o Mestre" : "Trusted Players save without a GM",
    hint: pt
      ? "Dá aos Jogadores Confiáveis a permissão do Foundry de alterar configurações do mundo, para que editem o diário com o Mestre desconectado. Essa permissão também deixa eles mudarem outras configurações do mundo."
      : "Gives Trusted Players Foundry's permission to modify world settings, so they can edit the journal while no GM is connected. That permission also lets them change other world settings.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => trust().catch((err) => report("could not update the Trusted Player permission", err)),
  });
  game.settings.register(ID, "language", {
    name: pt ? "Idioma do Domus Nobilium" : "Domus Nobilium language",
    scope: "user",
    config: true,
    type: String,
    default: "auto",
    choices: {
      auto: pt ? "Usar idioma do Foundry" : "Follow Foundry",
      en: "English",
      "pt-BR": "Português (Brasil)",
    },
    onChange: () => journal?.refresh(),
  });
  // How the journal looks for this user. It applies these on its next refresh.
  const word = (key) => translate(game.i18n.lang || "en", key);
  for (const [key, initial, choices] of [
    ["readingFont", "serif", { serif: "fontSerif", sans: "fontSans" }],
    ["textSize", "normal", { normal: "sizeNormal", large: "sizeLarge", xlarge: "sizeXlarge" }],
    ["questTracker", "on", { on: "trackerOn", off: "trackerOff" }],
  ])
    game.settings.register(ID, key, {
      name: "Domus Nobilium: " + word(key),
      scope: "user",
      config: true,
      type: String,
      default: initial,
      choices: Object.fromEntries(Object.entries(choices).map(([value, k]) => [value, word(k)])),
      onChange: () => journal?.refresh(),
    });
  game.keybindings.register(ID, "toggle", {
    name: pt ? "Abrir ou fechar Domus Nobilium" : "Toggle Domus Nobilium",
    editable: [{ key: "KeyJ" }],
    precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY,
    onDown: ({ event }) => {
      if (!journal || journal.typing() || event?.repeat) return false;
      journal.toggle();
      return true;
    },
  });
});

// Keeps Foundry's "Modify Configuration Settings" permission in step with the trustedWrite setting.
async function trust() {
  if (!currentGM()) return;
  const TRUSTED = CONST.USER_ROLES.TRUSTED;
  const permissions = game.settings.get("core", "permissions") ?? {};
  const roles = permissions.SETTINGS_MODIFY ?? [CONST.USER_ROLES.ASSISTANT, CONST.USER_ROLES.GAMEMASTER];
  const on = game.settings.get(ID, "trustedWrite");
  if (roles.includes(TRUSTED) === on) return;
  await game.settings.set("core", "permissions", {
    ...permissions,
    SETTINGS_MODIFY: on ? [...roles, TRUSTED].sort() : roles.filter((r) => r !== TRUSTED),
  });
}

Hooks.once("ready", () => {
  trust().catch((err) => report("could not update the Trusted Player permission", err));
  const api = {
    user: game.user,
    online: () => Boolean(game.users.activeGM) || game.user.can("SETTINGS_MODIFY"),
    users,
    entries,
    manual: (kind) => kind === "achievement" || setting(shard(kind)).manual === true,
    folders,
    face,
    tint,
    route,
    send,
    upload,
    pick,
    hosts,
    hosted: (path) => handed.has(path),
    language,
    locale: () => (language() === "auto" ? game.i18n.lang || "en" : language()),
    setLanguage: (value) => game.settings.set(ID, "language", value),
    preference: (key) => game.settings.get(ID, key),
    setPreference: (key, value) => game.settings.set(ID, key, value),
    localKey: ID + "." + game.world.id + "." + game.user.id,
    t: (key) => translate(api.locale(), key),
  };
  journal = new Journal(api);
  Hooks.on("userConnected", () => journal.refresh());
  Hooks.on("updateUser", (doc, changed) => {
    if ("role" in changed || "character" in changed || "avatar" in changed || "color" in changed)
      journal.refresh();
  });
  Hooks.on("updateActor", (actor, changed) => {
    if (
      ("img" in changed || "prototypeToken" in changed) &&
      users().some((u) => u.character?.id === actor.id)
    )
      journal.refresh();
  });
  game.modules.get(ID).api = {
    open: () => journal.open(),
    toggle: () => journal.toggle(),
  };
  journal.refresh();
});
