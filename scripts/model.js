export const ID = "domus-nobilium-lore-suite";
export const kinds = [
  "achievement",
  "quest",
  "npc",
  "faction",
  "pantheon",
  "place",
  "theory",
  "prelude",
  "chronicle",
];
// Only journal managers write these. Everyone else reads them.
export const managed = ["achievement", "quest"];
export const fields = {
  achievement: ["subtitle"],
  quest: ["giver", "reward", "notes"],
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
  quests: ["quest"],
  entities: ["npc", "faction", "pantheon", "place"],
  lore: ["theory", "prelude", "chronicle"],
};
// Every kind except achievements can be organized in folders.
export const filed = kinds.filter((k) => k !== "achievement");
export const pictured = (kind) => kind !== "quest" && !sections.lore.includes(kind);
export const limits = {
  title: 90,
  subtitle: 240,
  notes: 20000,
  body: 60000,
  folder: 60,
  field: 400,
  objective: 240,
  objectives: 50,
};
export const relations = ["allied", "neutral", "enemy"];
export const states = ["open", "confirmed", "disproved"];
// The hot-or-cold hint on a theory, from best to worst. "" means no hint.
export const heats = ["hot", "warm", "cold", "brainrot"];
export const questStates = ["active", "available", "completed", "failed"];
// Quests still ahead of the group: these may be pinned to the on-screen tracker.
export const unfinished = (e) => ["active", "available"].includes(e.status);
// An objective's states, in the order a click goes through them.
export const stepStates = ["open", "done", "failed"];
// Journal management does not confer a Foundry GM role or file permissions.
export const mayManage = (user) => Boolean(user?.isGM || user?.role >= 2);
export const mayCreate = (user, kind) =>
  Boolean(user?.role >= 1 && (!managed.includes(kind) || mayManage(user)));
export const mayEdit = (user, entry) =>
  mayManage(user) || (entry.author === user.id && mayCreate(user, entry.kind));
export const mayFolder = (user, folder) =>
  mayManage(user) || (folder.author === user.id && mayCreate(user, folder.kind));
// Earlier versions bundled nine achievement icons at these paths. The files are gone:
// achievements that still point at one show the placeholder and drop it when saved.
export const oldRelic = (path) =>
  typeof path === "string" &&
  /^modules\/domus-nobilium-lore-suite\/assets\/relic-\d+\.webp$/.test(path);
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
// Web images are accepted from the GM and trusted players.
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
// Any address Foundry or its host may hand back for a picture: a path inside Foundry's files
// (any characters, a query string), or an http(s) address such as a host's storage or CDN, which
// may have no extension. Other schemes, paths that climb out of the files, and characters that
// never belong in an address are refused.
export function safeImage(path) {
  if (
    typeof path !== "string" ||
    !path ||
    path.length > 2048 ||
    /[\x00-\x1f\x7f\\<>"`]/.test(path)
  )
    return false;
  if (/^[a-z][a-z\d+.-]*:/i.test(path)) {
    if (/\s/.test(path)) return false;
    try {
      const url = new URL(path);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }
  const file = path.split(/[?#]/)[0];
  try {
    const decoded = decodeURIComponent(file);
    return (
      /\.(webp|png|jpe?g|gif|avif|svg|bmp|apng)$/i.test(decoded) &&
      !/^[\s/]|[\x00-\x1f\x7f\\:]|(?:^|\/)\.\.?(?:\/|$)/.test(decoded)
    );
  } catch {
    return false;
  }
}
export const webImage = (path) => safeImage(path) && /^https?:/i.test(path);
// The origin of a web image, compared with the storage origins the GM trusts.
export const originOf = (path) => (webImage(path) ? new URL(path).origin : "");
export const imageLines = (text) =>
  new Set(
    [...String(text ?? "").matchAll(/^!\[[^\]]*\]\((.+)\)$/gm)]
      .map((m) => m[1])
      .filter(webImage),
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
function details(input, kind, user, old, hosts = []) {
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
    const image = oldRelic(input.image) ? "" : (input.image ?? "");
    // Without a picture, entities show a monogram and achievements a placeholder.
    requireThat(safeImage(image) || image === "");
    data.image = image;
    const thumbnail = input.thumbnail ?? (image === old?.image ? old.thumbnail : "");
    if (thumbnail) {
      requireThat(image && safeImage(thumbnail));
      data.thumbnail = thumbnail;
    }
  }
  // Players keep web images that are already there and may add ones from the world's own
  // file storage (the GM passes its origins as `hosts`), but no other web address.
  if (!mayManage(user)) {
    const stored = (url) => hosts.includes(originOf(url));
    for (const field of ["body", "notes"]) {
      if (!(field in data)) continue;
      const before = imageLines(old?.[field]);
      for (const url of imageLines(data[field]))
        requireThat(before.has(url) || stored(url), "remote");
    }
    for (const key of ["image", "thumbnail"])
      if (webImage(data[key]))
        requireThat(old?.[key] === data[key] || stored(data[key]), "remote");
  }
  return data;
}
const extras = (kind) =>
  kind === "achievement"
    ? { awards: [] }
    : kind === "theory"
      ? { votes: [], comments: [], status: "open", heat: "" }
      : kind === "quest"
        ? { status: "active", primary: false, objectives: [] }
        : {};
const same = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
// Who may be named author of an entry: an account whose role still lets it write that kind,
// so that being the author always means being able to edit.
export const mayAuthor = (user, kind) => Boolean(user) && mayCreate(user, kind);

// Manual order is the order stored in the world's collection.
export function sortEntries(list, sort, locale) {
  if (sort === "title") {
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    list.sort((a, b) => collator.compare(a.title, b.title));
  } else if (sort === "recent") list.sort((a, b) => b.created - a.created);
  else if (sort === "popular") list.sort((a, b) => b.votes.length - a.votes.length);
  return list;
}

// Only called on the elected GM. Identity and time come from Foundry, never the request.
// `hosts` lists the origins of the world's own file storage, as the GM's client knows them.
export function change(
  state,
  action,
  user,
  users,
  uuid,
  now = Date.now(),
  hosts = [],
) {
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
  // An edit names, orders, adds and removes objectives. Their state is never taken from it, so
  // saving an editor can't undo what someone ticked while it was open.
  const objectives = (input, old = []) => {
    if (input === undefined) return old;
    requireThat(Array.isArray(input) && input.length <= limits.objectives);
    const list = input.map((row) => {
      requireThat(row && typeof row === "object");
      const known = old.find((o) => o.id === row.id);
      return {
        id: known?.id ?? uuid(),
        text: clean(row.text, limits.objective, true),
        state: known?.state ?? "open",
      };
    });
    requireThat(new Set(list.map((o) => o.id)).size === list.length);
    return list;
  };
  const create = (kind, input) => {
    requireThat(kinds.includes(kind) && mayCreate(user, kind), "forbidden");
    entries.unshift({
      id: uuid(),
      kind,
      author: user.id,
      created: now,
      revision: 1,
      ...details(input, kind, user, undefined, hosts),
      folder: folderFor(kind, input.folder),
      ...extras(kind),
    });
    if (kind === "quest") {
      const { status = "active" } = input;
      requireThat(questStates.includes(status));
      Object.assign(entries[0], { status, objectives: objectives(input.objectives) });
    }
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
    case "create": {
      create(action.kind, action.data);
      // Only journal managers may assign a different author.
      const author = action.data.author;
      if (mayManage(user) && author && author !== user.id) {
        requireThat(mayAuthor(users.find((u) => u.id === author), action.kind));
        entries[0].author = author;
      }
      break;
    }
    case "starter":
      requireThat(
        mayManage(user) && !entries.some((x) => x.kind === "achievement"),
        "forbidden",
      );
      requireThat(Array.isArray(action.data) && action.data.length === 9);
      for (const input of action.data.slice().reverse())
        create("achievement", input);
      break;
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
    case "reorder": {
      requireThat(mayManage(user), "forbidden");
      const target = entries.find((x) => x.id === action.target);
      requireThat(e && target, "missing");
      requireThat(e !== target && e.kind === target.kind);
      if (e.kind === "pantheon") requireThat((e.folder || "") === (target.folder || ""));
      const { sort = "manual", locale = "en" } = action;
      requireThat(
        ["manual", "recent", "title"].includes(sort) ||
          (sort === "popular" && e.kind === "theory"),
      );
      requireThat(typeof locale === "string" && locale.length <= 64);
      // Start from the displayed sort, then move just this card to the target's
      // position. Hidden cards retain their relative order and folder membership.
      const list = sortEntries(entries.filter((x) => x.kind === e.kind), sort, locale);
      const position = list.indexOf(target);
      list.splice(list.indexOf(e), 1);
      list.splice(position, 0, e);
      let index = 0;
      for (let i = 0; i < entries.length; i++)
        if (entries[i].kind === e.kind) entries[i] = list[index++];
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
        if (action.op === "delete") entries.splice(entries.indexOf(e), 1);
        else {
          const updated = details(action.data, e.kind, user, e, hosts);
          if (e.kind === "quest") updated.objectives = objectives(action.data.objectives, e.objectives);
          if (!updated.thumbnail) delete e.thumbnail;
          Object.assign(e, updated);
          // The retired "deities" text leaves the entry only once the notes carry it.
          const legacy = typeof e.deities === "string" ? e.deities.trim() : "";
          if ("deities" in e && (!legacy || String(e.notes).includes(legacy)))
            delete e.deities;
          if (action.data && "folder" in action.data)
            e.folder = folderFor(e.kind, action.data.folder);
          const author = action.data?.author;
          if (mayManage(user) && author && author !== e.author) {
            requireThat(mayAuthor(users.find((u) => u.id === author), e.kind));
            e.author = author;
          }
          e.revision++;
        }
      } else if (["award", "revoke"].includes(action.op)) {
        requireThat(mayManage(user) && e.kind === "achievement", "forbidden");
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
      } else if (["questStatus", "primary", "objective"].includes(action.op)) {
        requireThat(e.kind === "quest");
        requireThat(mayManage(user), "forbidden");
        if (action.op === "questStatus") {
          requireThat(questStates.includes(action.status));
          e.status = action.status;
          if (e.status !== "active") e.primary = false;
        } else if (action.op === "primary") {
          requireThat(typeof action.primary === "boolean" && (!action.primary || e.status === "active"));
          if (action.primary) for (const x of entries) if (x.kind === "quest") x.primary = false;
          e.primary = action.primary;
        } else {
          requireThat(stepStates.includes(action.state));
          const step = e.objectives.find((o) => o.id === action.objective);
          requireThat(step, "missing");
          step.state = action.state;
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
              comment && (mayManage(user) || user.id === comment.author),
              "forbidden",
            );
            e.comments.splice(e.comments.indexOf(comment), 1);
            break;
          }
          case "status":
            requireThat(
              mayManage(user) && states.includes(action.status),
              "forbidden",
            );
            e.status = action.status;
            break;
          case "heat":
            requireThat(
              mayManage(user) && (action.heat === "" || heats.includes(action.heat)),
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
