// Converts Foundry journal entries (exported JSON or live world documents) into journal entries.
// Simple Quest pages are ordinary journal pages with template HTML, so they are read here too.
import { anyImage, fields, filed, limits, sections } from "./model.js";

export const targets = ["skip", ...filed];
const fold = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

export function guess(name) {
  const n = fold(name);
  if (/quem e quem|indice|index|who'?s who/.test(n)) return "skip";
  if (/\b(npcs?|pnjs?|personage\w*|characters?|pessoas|people)\b/.test(n)) return "npc";
  if (/organiza|faccao|faccoes|faction|guild|ordem|ordens?\b/.test(n)) return "faction";
  if (/pante|deuses|\bdeus\b|\bgods?\b|divin|religi/.test(n)) return "pantheon";
  if (/locat|locais|lugares|cidades?|regio|regiao|\bmaps?\b|mapas?|places?/.test(n))
    return "place";
  if (/teori|theor/.test(n)) return "theory";
  if (/prelud|desvio|background|historias dos jogadores|\bcontos?\b/.test(n))
    return "prelude";
  return "chronicle";
}
const generic =
  /^(npcs?|pnjs?|organizations?|organizacoes|faccoes|factions?|teorias?|theor(y|ies)|locations?|locais|lugares|maps?|mapas?|panteoes|pantheons?|places?|preludios?|preludes?)$/;
export const defaultFolder = (name) =>
  generic.test(fold(name)) ? "" : squash(name).slice(0, limits.folder);

const isJournal = (d) =>
  d && typeof d === "object" && typeof d.name === "string" && Array.isArray(d.pages);
export function journal(data, path = []) {
  const uuid =
    data._stats?.exportSource?.uuid ?? (data._id ? "JournalEntry." + data._id : "");
  return {
    key: uuid || data.name + "|" + path.join("/"),
    uuid,
    name: squash(data.name) || "—",
    path,
    data,
  };
}

// Files come from a folder picker, a file picker or a dropped folder: [{ file, path }].
export async function readFiles(items) {
  const journals = [],
    problems = [];
  for (const { file, path } of items) {
    if (!/\.json$/i.test(path)) continue;
    let data;
    try {
      if (file.size > 25 * 1024 * 1024) throw Error("size");
      data = JSON.parse(await file.text());
    } catch {
      problems.push(path);
      continue;
    }
    if (!isJournal(data)) {
      problems.push(path);
      continue;
    }
    journals.push(journal(data, path.split("/").slice(0, -1)));
  }
  // Drop the folders every file shares so rows show only what tells them apart.
  let shared = 0;
  const first = journals[0]?.path ?? [];
  while (shared < first.length && journals.every((j) => j.path[shared] === first[shared])) shared++;
  for (const j of journals) j.path = j.path.slice(Math.min(shared, j.path.length));
  return { journals, problems };
}
export async function dropped(transfer) {
  const out = [];
  const visit = async (entry, prefix) => {
    if (!entry) return;
    if (entry.isFile) {
      const file = await new Promise((ok, fail) => entry.file(ok, fail));
      out.push({ file, path: prefix + entry.name });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
        for (const child of batch) await visit(child, prefix + entry.name + "/");
      } while (batch.length);
    }
  };
  const entries = [...transfer.items].map((item) => item.webkitGetAsEntry?.());
  for (const entry of entries) await visit(entry, "");
  if (!out.length)
    for (const file of transfer.files) out.push({ file, path: file.name });
  return out;
}

const level = (o) => (typeof o?.default === "number" ? o.default : -1);
// Observer or better. Pages the players cannot read in Foundry stay out by default.
export const visible = (page, j) => {
  const own = level(page.ownership);
  return (own >= 0 ? own : level(j.data.ownership)) >= 2;
};
const pages = (j) =>
  j.data.pages
    .filter((p) => p && typeof p.name === "string")
    .slice()
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
export const source = (j, page) =>
  j.uuid && page._id ? j.uuid + ".JournalEntryPage." + page._id : "";

export function survey(j, sources, hidden) {
  const all = pages(j);
  const shown = all.filter((p) => hidden || visible(p, j));
  return {
    total: all.length,
    hidden: all.length - all.filter((p) => visible(p, j)).length,
    already: shown.filter((p) => sources.has(source(j, p))).length,
    count: shown.filter(
      (p) => ["text", "image"].includes(p.type) && !sources.has(source(j, p)),
    ).length,
  };
}

const synonyms = {
  occupation: ["ocupacao", "occupation", "funcao", "cargo", "profissao", "role", "papel"],
  affiliation: ["faccao", "faction", "afiliacao", "affiliation", "organizacao", "organization", "casa", "house"],
  location: ["localizacao", "location", "local", "ultima localizacao", "last seen", "paradeiro", "residencia", "lar"],
  motive: ["motivacao", "motivation", "motive", "desejo"],
  leader: ["lider", "lideres", "lideranca", "liderancas", "leader", "leaders", "lideres atuais"],
  base: ["base", "sede", "headquarters", "capital", "quartel general"],
  goals: ["objetivos", "objetivo", "goals", "goal", "proposito", "purpose"],
  allies: ["aliados", "allies"],
  rivals: ["rivais", "inimigos", "rivals", "enemies"],
  deities: ["divindades", "deuses", "deities", "gods"],
  domains: ["dominios", "domains"],
  symbols: ["simbolos", "simbolo", "symbols", "symbol"],
  rites: ["ritos", "rites", "principios", "tenets"],
  temples: ["templos", "locais sagrados", "temples", "holy sites"],
  region: ["regiao", "region", "continente", "territorio", "territory"],
};
const fieldFor = (kind, label) =>
  fields[kind].find((f) => synonyms[f]?.includes(fold(label).replace(/:$/, "")));

const BLOCK = new Set(
  "P DIV SECTION ARTICLE ASIDE HEADER FOOTER TABLE THEAD TBODY TFOOT TR TD TH UL OL LI H1 H2 H3 H4 H5 H6 BLOCKQUOTE FIGURE FIGCAPTION HR IMG PRE DL DT DD".split(
    " ",
  ),
);
const onlyStrong = (p) =>
  p.children.length === 1 &&
  ["STRONG", "B"].includes(p.children[0].tagName) &&
  squash(p.textContent) === squash(p.children[0].textContent);
const unbracket = (s) => String(s).replace(/[[\]]/g, "");

// HTML to the journal's small markup: paragraphs, ## headings, **bold**, *italic*, • lists, images and links.
export function markup(html, { lift = false, dropped = [] } = {}) {
  const text = String(html ?? "")
    .replace(/@UUID\[([^\]]+)\](?:\{([^}]*)\})?/g, (_, ref, label) => {
      const name = unbracket(label || ref.split(".").pop());
      return /^JournalEntry\.[\w]+(\.JournalEntryPage\.[\w]+)?$/.test(ref)
        ? `[${name}](@${ref})`
        : name;
    })
    .replace(/@\w+\[([^\]]+)\](?:\{([^}]*)\})?/g, (_, ref, label) =>
      unbracket(label || ref.split(".").pop()),
    );
  const body = new DOMParser().parseFromString(
    "<!DOCTYPE html><body>" + text,
    "text/html",
  ).body;
  body
    .querySelectorAll(".secret:not(.revealed), script, style, template, iframe")
    .forEach((n) => n.remove());
  const facts = [];
  // Simple Quest sidebars list labels and values in alternating paragraphs.
  for (const article of body.querySelectorAll("article")) {
    const ps = [...article.children];
    if (ps.length < 2 || !ps.every((p) => p.tagName === "P")) continue;
    let label = "";
    for (const p of ps) {
      if (onlyStrong(p)) label = squash(p.textContent).replace(/:$/, "");
      else if (label) {
        if (squash(p.textContent)) facts.push([label, squash(p.textContent)]);
        label = "";
      }
    }
    article.remove();
  }
  let image = "";
  if (lift) {
    // Leading "Label: value" paragraphs, as in Simple Quest location and organization templates.
    for (const p of body.querySelectorAll("p")) {
      const first = p.firstElementChild;
      const starts =
        first &&
        ["STRONG", "B"].includes(first.tagName) &&
        !squash([...p.childNodes].slice(0, [...p.childNodes].indexOf(first)).map((n) => n.textContent).join(""));
      const label = starts ? squash(first.textContent) : "";
      if (starts && label.endsWith(":") && label.length <= 42) {
        const value = squash(p.textContent.slice(p.textContent.indexOf(first.textContent) + first.textContent.length));
        if (value) facts.push([label.slice(0, -1).trim(), value]);
        p.remove();
      } else if (squash(p.textContent) && !onlyStrong(p)) break;
    }
    const img = body.querySelector("img[src]");
    if (img && anyImage(img.getAttribute("src"))) {
      image = img.getAttribute("src");
      img.remove();
    }
  }
  const out = [];
  let line = "";
  const flush = () => {
    const value = line.replace(/[ \t ]+/g, " ").trim();
    if (value && value !== "**" && value !== "*") out.push(value);
    line = "";
  };
  const blank = () => {
    flush();
    if (out.length && out.at(-1) !== "") out.push("");
  };
  const capture = (node) => {
    const saved = line;
    line = "";
    walk(node, true);
    const inner = line;
    line = saved;
    return inner.replace(/\s+/g, " ");
  };
  const wrap = (node, mark) => {
    const inner = capture(node);
    const trimmed = inner.trim();
    if (!trimmed) {
      line += inner;
      return;
    }
    const lead = inner.match(/^\s*/)[0],
      tail = inner.match(/\s*$/)[0];
    line += lead + mark + trimmed.replaceAll(mark, "") + mark + tail;
  };
  const picture = (img, caption = "") => {
    const src = img.getAttribute("src") ?? "";
    if (!anyImage(src)) {
      if (src) dropped.push(src);
      return;
    }
    flush();
    out.push(`![${unbracket(caption || img.getAttribute("alt") || "")}](${src})`);
  };
  function walk(node, flat = false) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        line += child.nodeValue.replace(/\s+/g, " ");
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName;
      if (flat && BLOCK.has(tag) && tag !== "IMG") {
        line += " ";
        walk(child, true);
        line += " ";
        continue;
      }
      switch (tag) {
        case "BR":
          if (flat) line += " ";
          else flush();
          break;
        case "STRONG":
        case "B":
          wrap(child, "**");
          break;
        case "EM":
        case "I":
          wrap(child, "*");
          break;
        case "IMG":
          if (!flat) picture(child);
          break;
        case "HR":
          flush();
          out.push("---");
          break;
        case "H1":
        case "H2":
        case "H3":
        case "H4":
        case "H5":
        case "H6": {
          flush();
          const title = capture(child).replace(/\*+/g, "").trim();
          if (title) out.push("## " + title);
          break;
        }
        case "UL":
        case "OL": {
          flush();
          let n = Number(child.getAttribute("start")) || 1;
          for (const li of child.children) {
            if (li.tagName !== "LI") continue;
            const item = capture(li).trim();
            if (item) out.push((tag === "OL" ? n++ + ". " : "• ") + item);
            for (const img of li.querySelectorAll("img")) picture(img);
          }
          break;
        }
        case "FIGURE": {
          flush();
          const caption = squash(child.querySelector("figcaption")?.textContent);
          for (const img of child.querySelectorAll("img")) picture(img, caption);
          break;
        }
        case "P": {
          flush();
          if (onlyStrong(child) && squash(child.textContent).length <= 60 && !/:$/.test(squash(child.textContent))) {
            out.push("## " + squash(child.textContent));
            break;
          }
          if (!squash(child.textContent) && !child.querySelector("img")) {
            blank();
            break;
          }
          walk(child);
          flush();
          break;
        }
        default:
          if (BLOCK.has(tag)) {
            flush();
            walk(child);
            flush();
          } else walk(child, flat);
      }
    }
  }
  walk(body);
  flush();
  while (out[0] === "") out.shift();
  while (out.at(-1) === "") out.pop();
  return { text: out.join("\n"), image, facts };
}

const fit = (value, max, notes) => {
  const text = String(value ?? "").trim();
  if (text.length <= max) return text;
  notes.truncated++;
  return text.slice(0, max - 1).trimEnd() + "…";
};
const DEAD = /\s*\((?:💀|☠️?|morto|morta|dead|falecid[oa])\)\s*|\s*💀\s*/giu;

// Builds the import request. Each row is { journal, kind, folder }.
export function build(rows, sources, { hidden = false, markers = "Points of interest" } = {}) {
  const notes = { truncated: 0, dropped: [], skipped: 0, hidden: 0, already: 0 };
  const folders = new Map(),
    data = [];
  for (const { journal: j, kind, folder } of rows) {
    if (!filed.includes(kind)) continue;
    const folderKey = folder ? kind + "|" + fold(folder) : "";
    if (folder && !folders.has(folderKey))
      folders.set(folderKey, { key: folderKey, kind, name: folder.slice(0, limits.folder) });
    for (const page of pages(j)) {
      if (!hidden && !visible(page, j)) {
        notes.hidden++;
        continue;
      }
      const ref = source(j, page);
      if (ref && sources.has(ref)) {
        notes.already++;
        continue;
      }
      const item = convert(page, kind, notes, markers);
      if (!item) {
        notes.skipped++;
        continue;
      }
      if (ref) item.source = ref;
      item.folder = folderKey;
      data.push(item);
    }
  }
  // Map pages with the same name as a place become that place's picture and points of interest.
  for (const map of data.filter((x) => x.mapOf)) {
    const twin = data.find(
      (x) => x !== map && !x.mapOf && x.kind === "place" && fold(x.title) === fold(map.title),
    );
    if (twin) {
      if (!twin.image) twin.image = map.image;
      if (map.source) twin.also = [...(twin.also ?? []), map.source];
      if (map.notes) twin.notes = fit([twin.notes, map.notes].filter(Boolean).join("\n\n"), limits.notes, notes);
      data.splice(data.indexOf(map), 1);
    }
  }
  for (const x of data) delete x.mapOf;
  return { folders: [...folders.values()], data, notes };
}

function convert(page, kind, notes, heading = "Points of interest") {
  let title = squash(page.name);
  const dead = DEAD.test(title);
  DEAD.lastIndex = 0;
  if (kind === "npc") title = squash(title.replace(DEAD, " "));
  title = fit(title || "—", limits.title, notes);
  const entity = sections.entities.includes(kind);
  if (page.type === "image") {
    const src = page.src ?? "";
    if (!anyImage(src)) {
      if (src) notes.dropped.push(src);
      return null;
    }
    const caption = squash(page.image?.caption);
    if (!entity)
      return { kind, title, body: `![${unbracket(caption)}](${src})` };
    const markers = Object.values(page.flags?.["simple-quest"]?.markers ?? {})
      .filter((m) => m && !m.hidden && squash(m.title))
      .map((m) => `• **${squash(m.title)}**${squash(m.description) ? " — " + squash(m.description) : ""}`);
    const lines = [caption, markers.length ? "## " + heading + "\n" + markers.join("\n") : ""];
    return {
      kind,
      title,
      image: src,
      ...empty(kind),
      notes: fit(lines.filter(Boolean).join("\n\n"), limits.notes, notes),
      mapOf: kind === "place",
      ...(kind === "npc" ? { relation: "neutral", dead } : {}),
    };
  }
  if (page.type !== "text") return null;
  const parsed = markup(page.text?.content ?? "", { lift: entity, dropped: notes.dropped });
  if (!entity) {
    const body = fit(parsed.text, limits.body, notes);
    return body ? { kind, title, body } : null;
  }
  const item = { kind, title, image: parsed.image, ...empty(kind) };
  const extra = [];
  for (const [label, value] of parsed.facts) {
    const field = fieldFor(kind, label);
    if (["nome", "name"].includes(fold(label)) && fold(value) === fold(title)) continue;
    if (field && !item[field]) item[field] = fit(value, limits.field, notes);
    else extra.push(`**${label}:** ${value}`);
  }
  item.notes = fit([extra.join("\n"), parsed.text].filter(Boolean).join("\n\n"), limits.notes, notes);
  if (kind === "npc") Object.assign(item, { relation: "neutral", dead });
  return item;
}
const empty = (kind) =>
  Object.fromEntries(fields[kind].map((f) => [f, ""]));
// Smaller requests reach the GM through Foundry even when another GM runs the import.
export function chunks(request, size = 80000) {
  const out = [];
  let current = [],
    length = 0;
  for (const item of request.data) {
    const n = JSON.stringify(item).length;
    if (current.length && length + n > size) {
      out.push(current);
      current = [];
      length = 0;
    }
    current.push(item);
    length += n;
  }
  if (current.length) out.push(current);
  return out.map((data) => ({
    op: "import",
    folders: request.folders.filter((f) => data.some((x) => x.folder === f.key)),
    data,
  }));
}
