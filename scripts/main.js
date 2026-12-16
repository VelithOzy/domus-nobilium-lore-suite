import { ID, change, validImage } from "./model.js";
import { Journal } from "./journal.js";
import { translate } from "./text.js";

let journal,
  queue = Promise.resolve();
const pending = new Map();
const entries = () => game.settings.get(ID, "journal").entries;
const users = () => game.users.contents;
const language = () => game.settings.get(ID, "language");
const route = (path) => foundry.utils.getRoute(path);
const picker = () => foundry.applications.apps.FilePicker;
const currentGM = () => game.users.activeGM?.id === game.user.id;

function write(action, actorId) {
  const job = queue.then(async () => {
    if (!currentGM()) throw Error("offline");
    const updated = change(
      entries(),
      action,
      game.users.get(actorId),
      users(),
      () => foundry.utils.randomID(),
    );
    await game.settings.set(ID, "journal", { entries: updated });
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
  return ["invalid", "missing", "forbidden", "offline", "stale"].includes(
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

Hooks.once("init", () => {
  const pt = game.i18n.lang?.startsWith("pt");
  game.settings.register(ID, "journal", {
    scope: "world",
    config: false,
    type: Object,
    default: { entries: [] },
    onChange: () => journal?.refresh(),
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
    route,
    send,
    upload,
    browse,
    language,
    locale: () => (language() === "auto" ? game.i18n.lang || "en" : language()),
    setLanguage: (value) => game.settings.set(ID, "language", value),
    localKey: ID + "." + game.world.id + "." + game.user.id,
    t: (key) => translate(api.locale(), key),
  };
  journal = new Journal(api);
  Hooks.on("userConnected", () => journal.refresh());
  game.modules.get(ID).api = {
    open: () => journal.open(),
    toggle: () => journal.toggle(),
  };
  journal.refresh();
});
