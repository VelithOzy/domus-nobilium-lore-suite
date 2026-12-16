export const ID = "domus-nobilium-lore-suite";
export const kinds = [
  "achievement",
  "npc",
  "faction",
  "pantheon",
  "theory",
  "prelude",
];
export const fields = {
  achievement: ["subtitle"],
  npc: ["occupation", "affiliation", "location", "motive", "notes"],
  faction: ["leader", "base", "goals", "allies", "rivals", "notes"],
  pantheon: ["deities", "domains", "symbols", "rites", "temples", "notes"],
  theory: ["body"],
  prelude: ["body"],
};
export const relations = ["allied", "neutral", "enemy"];
export const states = ["open", "confirmed", "disproved"];
export const mayCreate = (user, kind) =>
  Boolean(user?.role >= 1 && (kind !== "achievement" || user.role >= 2));
export const mayEdit = (user, entry) =>
  user.isGM || (entry.author === user.id && mayCreate(user, entry.kind));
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
function requireThat(condition, code = "invalid") {
  if (!condition) throw Error(code);
}
function clean(v, limit, required = false) {
  requireThat(
    typeof v === "string" && v.length <= limit && (!required || v.trim()),
  );
  return v.trim();
}
function details(input, kind) {
  const data = { title: clean(input.title, 90, true) };
  for (const field of fields[kind])
    data[field] = clean(
      input[field] ?? "",
      { body: 40000, subtitle: 240, notes: 8000 }[field] ?? 400,
      ["body", "subtitle"].includes(field),
    );
  if (kind === "npc") {
    requireThat(relations.includes(input.relation));
    data.relation = input.relation;
    data.dead = input.dead === true;
  }
  if (!["theory", "prelude"].includes(kind)) {
    requireThat(validImage(input.image));
    data.image = input.image;
  }
  return data;
}

// Only called on the elected GM. Identity and time come from Foundry, never the request.
export function change(entries, action, user, users, uuid, now = Date.now()) {
  requireThat(user?.role >= 1, "forbidden");
  const next = structuredClone(entries);
  const e = next.find((x) => x.id === action.id);
  const create = (kind, input) => {
    requireThat(kinds.includes(kind) && mayCreate(user, kind), "forbidden");
    const extra =
      kind === "achievement"
        ? { awards: [] }
        : kind === "theory"
          ? { votes: [], comments: [], status: "open" }
          : {};
    next.unshift({
      id: uuid(),
      kind,
      author: user.id,
      created: now,
      revision: 1,
      ...details(input, kind),
      ...extra,
    });
  };
  if (action.op === "create") create(action.kind, action.data);
  else if (action.op === "starter") {
    requireThat(
      user.isGM && !next.some((x) => x.kind === "achievement"),
      "forbidden",
    );
    requireThat(Array.isArray(action.data) && action.data.length === 9);
    for (const input of action.data.slice().reverse())
      create("achievement", input);
  } else {
    requireThat(e, "missing");
    if (["edit", "delete"].includes(action.op)) {
      requireThat(mayEdit(user, e), "forbidden");
      requireThat(e.revision === action.revision, "stale");
      if (action.op === "delete") {
        requireThat(user.isGM || !e.awards?.length, "forbidden");
        next.splice(next.indexOf(e), 1);
      } else {
        requireThat(user.isGM || !e.awards?.length, "forbidden");
        Object.assign(e, details(action.data, e.kind));
        e.revision++;
      }
    } else if (action.op === "award") {
      requireThat(user.isGM && e.kind === "achievement", "forbidden");
      requireThat(
        Array.isArray(action.players) &&
          action.players.length > 0 &&
          action.players.length <= users.length,
      );
      for (const id of action.players) {
        requireThat(users.some((p) => p.id === id && !p.isGM && p.role > 0));
        if (!e.awards.some((a) => a.user === id))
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
          requireThat(user.isGM && states.includes(action.status), "forbidden");
          e.status = action.status;
          break;
        default:
          throw Error("invalid");
      }
    }
  }
  return next;
}
