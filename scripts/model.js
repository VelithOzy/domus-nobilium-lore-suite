export const ID = "domus-nobilium-lore-suite";
export const kinds = [
  "achievement",
  "npc",
  "faction",
  "pantheon",
  "place",
  "theory",
  "prelude",
  "chronicle",
];
export const fields = {
  achievement: ["subtitle"],
  npc: ["occupation", "affiliation", "location", "motive", "notes"],
  faction: ["leader", "base", "goals", "allies", "rivals", "notes"],
  // One god or entity per entry; its folder is its pantheon.
  pantheon: ["epithet", "domains", "symbols", "rites", "temples", "notes"],
  place: ["region", "notes"],
  theory: ["body"],
  prelude: ["body"],
  chronicle: ["body"],
};
export const sections = {
  achievements: ["achievement"],
  entities: ["npc", "faction", "pantheon", "place"],
  lore: ["theory", "prelude", "chronicle"],
};
// Every kind except achievements can be organized in folders.
export const filed = kinds.filter((k) => k !== "achievement");
export const pictured = (kind) => !sections.lore.includes(kind);
export const limits = {
  title: 90,
  subtitle: 240,
  notes: 20000,
  body: 60000,
  folder: 60,
  field: 400,
};
export const relations = ["allied", "neutral", "enemy"];
export const states = ["open", "confirmed", "disproved"];
// The GM's hot-or-cold hint on a theory, from best to worst. "" means no hint.
export const heats = ["hot", "warm", "cold"];
export const mayCreate = (user, kind) =>
  Boolean(user?.role >= 1 && (kind !== "achievement" || user.role >= 2));
export const mayEdit = (user, entry) =>
  user.isGM || (entry.author === user.id && mayCreate(user, entry.kind));
export const mayFolder = (user, folder) =>
  user.isGM || (folder.author === user.id && user.role >= 1);
export const relic = (i) => "modules/" + ID + "/assets/relic-" + i + ".webp";
export function validImage(path) {
  if (
    typeof path !== "string" ||
    path.length > 512 ||
    !/^[\p{L}\p{N}_][\p{L}\p{N}_ @+%./'()~-]*\.(webp|png|jpe?g|gif|avif|svg)$/iu.test(
      path,
    )
  )
    return false;
  try {
    const decoded = decodeURIComponent(path);
    return (
      !/[\x00-\x1f\\?#:%]|(?:^|\/)\.\.?(?:\/|$)/.test(decoded) &&
      !decoded.startsWith("/")
    );
  } catch {
    return false;
  }
}
// Web images are accepted from the GM and trusted players. Imported journals often use them.
export function remoteImage(path) {
  if (typeof path !== "string" || path.length > 512 || /["'<>\s\\]/.test(path))
    return false;
  try {
    const url = new URL(path);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      /\.(webp|png|jpe?g|gif|avif)$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}
export const anyImage = (path) => validImage(path) || remoteImage(path);
// Entries written before a pantheon became one god or entity may still hold a "deities"
// text. The editor puts it at the top of the notes, under a heading, until the notes hold it.
export function carry(e, heading) {
  const old = typeof e?.deities === "string" ? e.deities.trim() : "";
  const notes = e?.notes ?? "";
  if (!old || notes.includes(old)) return notes;
  return `## ${heading}\n${old}` + (notes ? "\n\n" + notes : "");
}
const imageLines = (text) =>
  new Set(
    [...String(text ?? "").matchAll(/^!\[[^\]]*\]\((.+)\)$/gm)]
      .map((m) => m[1])
      .filter(remoteImage),
  );
function requireThat(condition, code = "invalid") {
  if (!condition) throw Error(code);
}
function clean(v, limit, required = false) {
  requireThat(
    typeof v === "string" && v.length <= limit && (!required || v.trim()),
  );
  return v.trim();
}
const limitOf = (field) => limits[field] ?? limits.field;
function details(input, kind, user, old) {
  requireThat(input && typeof input === "object");
  const data = { title: clean(input.title, limits.title, true) };
  for (const field of fields[kind])
    data[field] = clean(
      input[field] ?? "",
      limitOf(field),
      ["body", "subtitle"].includes(field),
    );
  if (kind === "npc") {
    requireThat(relations.includes(input.relation));
    data.relation = input.relation;
    data.dead = input.dead === true;
  }
  if (pictured(kind)) {
    const image = input.image ?? "";
    // Entities may go without a picture and show a monogram. Achievements always need one.
    requireThat(anyImage(image) || (image === "" && kind !== "achievement"));
    data.image = image;
  }
  // Players keep web images that are already there but cannot add new ones.
  if (user.role < 2) {
    for (const field of ["body", "notes"]) {
      if (!(field in data)) continue;
      const before = imageLines(old?.[field]);
      for (const url of imageLines(data[field]))
        requireThat(before.has(url), "remote");
    }
    if (remoteImage(data.image)) requireThat(old?.image === data.image, "remote");
  }
  return data;
}
const extras = (kind) =>
  kind === "achievement"
    ? { awards: [] }
    : kind === "theory"
      ? { votes: [], comments: [], status: "open", heat: "" }
      : {};
const same = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

// Only called on the elected GM. Identity and time come from Foundry, never the request.
export function change(state, action, user, users, uuid, now = Date.now()) {
  requireThat(user?.role >= 1, "forbidden");
  requireThat(action && typeof action === "object");
  const entries = structuredClone(state.entries ?? []);
  const folders = structuredClone(state.folders ?? []);
  const e = entries.find((x) => x.id === action.id);
  const folderFor = (kind, id) => {
    if (!id) return "";
    requireThat(
      typeof id === "string" &&
        folders.some((f) => f.id === id && f.kind === kind),
    );
    return id;
  };
  const create = (kind, input, extra = {}) => {
    requireThat(kinds.includes(kind) && mayCreate(user, kind), "forbidden");
    entries.unshift({
      id: uuid(),
      kind,
      author: user.id,
      created: now,
      revision: 1,
      ...details(input, kind, user),
      folder: folderFor(kind, input.folder),
      ...extras(kind),
      ...extra,
    });
  };
  const folderName = (kind, name, except) => {
    const value = clean(name, limits.folder, true);
    requireThat(
      !folders.some(
        (f) => f.kind === kind && f.id !== except && same(f.name, value),
      ),
      "exists",
    );
    return value;
  };
  switch (action.op) {
    case "create":
      create(action.kind, action.data);
      break;
    case "starter":
      requireThat(
        user.isGM && !entries.some((x) => x.kind === "achievement"),
        "forbidden",
      );
      requireThat(Array.isArray(action.data) && action.data.length === 9);
      for (const input of action.data.slice().reverse())
        create("achievement", input);
      break;
    case "import": {
      requireThat(user.isGM, "forbidden");
      requireThat(
        Array.isArray(action.data) &&
          action.data.length <= 500 &&
          action.data.every((x) => x && typeof x === "object") &&
          Array.isArray(action.folders) &&
          action.folders.length <= 200,
      );
      const keys = new Map();
      for (const f of action.folders) {
        requireThat(filed.includes(f?.kind) && typeof f.key === "string");
        const name = clean(f.name, limits.folder, true);
        let folder = folders.find((x) => x.kind === f.kind && same(x.name, name));
        if (!folder) {
          folder = { id: uuid(), kind: f.kind, name, author: user.id, created: now };
          folders.push(folder);
        }
        keys.set(f.key, folder.id);
      }
      const sources = new Set(entries.flatMap((x) => [x.source, ...(x.also ?? [])]).filter(Boolean));
      for (const input of action.data.slice().reverse()) {
        const source = clean(input?.source ?? "", 200);
        // Pages merged into this one (a map folded into its place) count as imported too.
        const also = input.also ?? [];
        requireThat(Array.isArray(also) && also.length <= 50);
        const merged = also.map((x) => clean(x, 200)).filter(Boolean);
        if (source && sources.has(source)) continue;
        sources.add(source);
        for (const x of merged) sources.add(x);
        create(
          input.kind,
          { ...input, folder: keys.get(input.folder) ?? "" },
          { ...(source ? { source } : {}), ...(merged.length ? { also: merged } : {}) },
        );
      }
      break;
    }
    case "folder":
      requireThat(
        filed.includes(action.kind) && mayCreate(user, action.kind),
        "forbidden",
      );
      folders.push({
        id: uuid(),
        kind: action.kind,
        name: folderName(action.kind, action.name),
        author: user.id,
        created: now,
      });
      break;
    case "renameFolder":
    case "removeFolder": {
      const folder = folders.find((f) => f.id === action.id);
      requireThat(folder, "missing");
      requireThat(mayFolder(user, folder), "forbidden");
      if (action.op === "renameFolder")
        folder.name = folderName(folder.kind, action.name, folder.id);
      else {
        folders.splice(folders.indexOf(folder), 1);
        for (const x of entries) if (x.folder === folder.id) x.folder = "";
      }
      break;
    }
    case "move":
      requireThat(
        Array.isArray(action.ids) &&
          action.ids.length > 0 &&
          action.ids.length <= 500,
      );
      for (const id of action.ids) {
        const x = entries.find((y) => y.id === id);
        requireThat(x, "missing");
        requireThat(mayEdit(user, x), "forbidden");
        x.folder = folderFor(x.kind, action.folder);
      }
      break;
    default: {
      requireThat(e, "missing");
      if (["edit", "delete"].includes(action.op)) {
        requireThat(mayEdit(user, e), "forbidden");
        requireThat(e.revision === action.revision, "stale");
        requireThat(user.isGM || !e.awards?.length, "forbidden");
        if (action.op === "delete") entries.splice(entries.indexOf(e), 1);
        else {
          Object.assign(e, details(action.data, e.kind, user, e));
          // The retired "deities" text leaves the entry only once the notes carry it.
          const legacy = typeof e.deities === "string" ? e.deities.trim() : "";
          if ("deities" in e && (!legacy || String(e.notes).includes(legacy)))
            delete e.deities;
          if (action.data && "folder" in action.data)
            e.folder = folderFor(e.kind, action.data.folder);
          const author = action.data?.author;
          if (user.isGM && author && author !== e.author) {
            requireThat(users.some((u) => u.id === author && u.role >= 1));
            e.author = author;
          }
          e.revision++;
        }
      } else if (["award", "revoke"].includes(action.op)) {
        requireThat(user.isGM && e.kind === "achievement", "forbidden");
        requireThat(
          Array.isArray(action.players) &&
            action.players.length > 0 &&
            action.players.length <= users.length + e.awards.length,
        );
        for (const id of action.players) {
          // A revoke may also clear an award held by an account that no longer exists.
          requireThat(
            users.some((p) => p.id === id && !p.isGM && p.role > 0) ||
              (action.op === "revoke" && e.awards.some((a) => a.user === id)),
          );
          if (action.op === "revoke")
            e.awards = e.awards.filter((a) => a.user !== id);
          else if (!e.awards.some((a) => a.user === id))
            e.awards.push({ user: id, at: now, by: user.id });
        }
      } else {
        requireThat(e.kind === "theory");
        switch (action.op) {
          case "vote":
            e.votes = e.votes.includes(user.id)
              ? e.votes.filter((id) => id !== user.id)
              : [...e.votes, user.id];
            break;
          case "comment":
            e.comments.push({
              id: uuid(),
              author: user.id,
              at: now,
              text: clean(action.text, 2000, true),
            });
            break;
          case "removeComment": {
            const comment = e.comments.find((c) => c.id === action.comment);
            requireThat(
              comment && (user.isGM || user.id === comment.author),
              "forbidden",
            );
            e.comments.splice(e.comments.indexOf(comment), 1);
            break;
          }
          case "status":
            requireThat(
              user.isGM && states.includes(action.status),
              "forbidden",
            );
            e.status = action.status;
            break;
          case "heat":
            requireThat(
              user.isGM && (action.heat === "" || heats.includes(action.heat)),
              "forbidden",
            );
            e.heat = action.heat;
            break;
          default:
            throw Error("invalid");
        }
      }
    }
  }
  return { entries, folders };
}
