import { ID, change, kinds, validImage } from "./model.js";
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
const picker = () => foundry.applications.apps.FilePicker;
const currentGM = () => game.users.activeGM?.id === game.user.id;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function write(action, actorId) {
  const job = queue.then(async () => {
    if (!currentGM()) throw Error("offline");
    const next = change(
      state(),
      action,
      game.users.get(actorId),
      users(),
      () => foundry.utils.randomID(),
    );
    if (!same(next.folders, folders()))
      await game.settings.set(ID, "folders", { folders: next.folders });
    for (const kind of kinds) {
      if (kind === "achievement") continue;
      const list = next.entries.filter((e) => e.kind === kind);
      if (!same(list, setting(shard(kind)).entries ?? []))
        await game.settings.set(ID, shard(kind), { entries: list });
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
  if (currentGM()) return write(action, game.user.id);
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
  const result = await picker().uploadPersistent(
    ID,
    "",
    new File([file], filename, { type: file.type }),
    {},
    { notify: false },
  );
  if (!validImage(result?.path)) throw Error("noUpload");
  return result.path;
}
async function browse(folder) {
  if (!game.user.can("FILES_BROWSE")) throw Error("noBrowse");
  const { dirs, files } = await picker().browse("data", folder);
  return { dirs, files: files.filter(validImage) };
}
// Journals in this world, with the names of the folders that hold them.
function journals() {
  if (!game.user.isGM) return [];
  const path = (folder) => {
    const out = [];
    for (let f = folder; f && out.length < 8; f = f.folder) out.unshift(f.name);
    return out;
  };
  return game.journal.contents.map((j) => ({
    key: j.uuid,
    uuid: j.uuid,
    name: j.name,
    path: path(j.folder),
    data: j.toObject(),
  }));
}
// The assigned character's portrait, else the account avatar. Foundry's placeholder shows initials instead.
function face(user) {
  const src = user.character?.img || user.avatar || "";
  return /mystery-man|default-icons/.test(src) ? "" : src;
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
  // How long texts look for this user. The journal applies them on its next refresh.
  const word = (key) => translate(game.i18n.lang || "en", key);
  for (const [key, initial, choices] of [
    ["readingFont", "serif", { serif: "fontSerif", sans: "fontSans" }],
    ["textSize", "normal", { normal: "sizeNormal", large: "sizeLarge", xlarge: "sizeXlarge" }],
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

Hooks.once("ready", () => {
  const api = {
    user: game.user,
    online: () => Boolean(game.users.activeGM),
    users,
    entries,
    folders,
    journals,
    face,
    tint,
    route,
    send,
    upload,
    browse,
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
    if ("character" in changed || "avatar" in changed || "color" in changed)
      journal.refresh();
  });
  game.modules.get(ID).api = {
    open: () => journal.open(),
    toggle: () => journal.toggle(),
  };
  journal.refresh();
});
