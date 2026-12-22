import { icons } from "./icons.js";
import {
  safeImage,
  webImage,
  oldRelic,
  fields,
  relations,
  heats,
  questStates,
  sections,
  pictured,
  limits,
  carry,
} from "./model.js";

export const escape = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export const icon = (name) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
export const button = (
  action,
  label,
  glyph = "",
  style = "",
  id = "",
  attrs = "",
) =>
  `<button type="button" data-act="${action}" data-id="${escape(id)}" class="${style}" title="${escape(label)}" aria-label="${escape(label)}" ${attrs}>${glyph ? icon(glyph) : ""}${style.includes("square") ? "" : `<span>${escape(label)}</span>`}</button>`;
// A styled single-choice menu standing in for <select>. The value lives in a hidden
// input, so forms and change handlers read it exactly as they would a select.
// items: {value, label, icon?, dot?, tone?, hint?} or {group: label} to start a labelled group.
// tone colours the icon or dot (allied, enemy, open, hot, ...).
export function menu({ id = "", name = "", value = "", items, label, glyph = "", cls = "" }) {
  const choices = items.filter((i) => !("group" in i));
  const current = choices.find((i) => i.value === value) ?? choices[0];
  const mark = (i) =>
    i.icon || i.dot
      ? `<span class="mark ${escape(i.tone ?? "")}">${i.icon ? icon(i.icon) : '<i class="dot"></i>'}</span>`
      : "";
  const option = (i) =>
    `<button type="button" role="option" tabindex="-1" data-value="${escape(i.value)}" data-label="${escape(i.label)}" aria-selected="${i.value === current.value}">${mark(i) || '<span class="mark"></span>'}<span class="opt">${escape(i.label)}${i.hint ? `<small>${escape(i.hint)}</small>` : ""}</span>${icon("check")}</button>`;
  const groups = [];
  for (const i of items)
    if ("group" in i) groups.push({ label: i.group, items: [] });
    else (groups.at(-1) ?? groups[groups.push({ label: "", items: [] }) - 1]).items.push(i);
  const body = groups
    .map((g) =>
      g.label
        ? `<div role="group" aria-label="${escape(g.label)}"><p class="menu-group" aria-hidden="true">${escape(g.label)}</p>${g.items.map(option).join("")}</div>`
        : g.items.map(option).join(""),
    )
    .join("");
  return `<div class="menu ${cls}"><input type="hidden" ${id ? `id="${escape(id)}"` : ""} ${name ? `name="${escape(name)}"` : ""} value="${escape(current.value)}"><button type="button" class="menu-button" aria-haspopup="listbox" aria-expanded="false" data-label="${escape(label)}" aria-label="${escape(label)}: ${escape(current.label)}">${glyph ? icon(glyph) : ""}<span class="menu-value">${mark(current)}<span>${escape(current.label)}</span></span>${icon("chevron-down")}</button><div class="menu-list" role="listbox" aria-label="${escape(label)}" hidden>${body}</div></div>`;
}
// A row of toggle buttons for a short, always-visible choice.
export const segmented = (act, label, items, value) =>
  `<div class="segmented" role="group" aria-label="${escape(label)}">${items
    .map(
      (i) =>
        `<button type="button" class="${escape(i.value || "none")} ${i.value === value ? "selected" : ""}" data-act="${act}" data-id="${escape(i.value)}" aria-pressed="${i.value === value}">${i.icon ? icon(i.icon) : ""}<span>${escape(i.label)}</span></button>`,
    )
    .join("")}</div>`;
export const heatGlyphs = { hot: "flame", warm: "thermometer", cold: "snowflake", brainrot: "brain" };
function imageSource(path, route) {
  if (!safeImage(path) || oldRelic(path)) return "";
  // A web address on Foundry's own server must name a picture file, so a picture can't make
  // every reader's browser call one of Foundry's routes.
  if (
    webImage(path) &&
    new URL(path).origin === globalThis.location?.origin &&
    !/\.(webp|png|jpe?g|gif|avif|svg|bmp|apng)$/i.test(new URL(path).pathname)
  )
    return "";
  return webImage(path) ? path : route(path);
}
export function picture(path, route, cls = "", size = 0, thumbnail = "") {
  const src = imageSource(path, route);
  if (!src) return "";
  const small = size && imageSource(thumbnail, route);
  const source = small
    ? `src="${escape(small)}" data-original="${escape(src)}"`
    : size
      ? `data-src="${escape(src)}" data-size="${size}"`
      : `src="${escape(src)}"`;
  return `<img class="${cls}" ${source} alt="" loading="lazy" decoding="async" draggable="false" referrerpolicy="no-referrer">`;
}
// An achievement's square frame. Without a picture it shows the trophy glyph.
export const seal = (path, route, cls = "", size = 0, thumbnail = "") =>
  `<span class="seal ${cls}">${picture(path, route, "", size, thumbnail) || icon("trophy")}</span>`;
export const initials = (name) =>
  String(name ?? "")
    .replace(/\(.*?\)/g, "")
    .split(/[\s'-]+/)
    .filter((w) => /^\p{Lu}/u.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("") ||
  String(name ?? "?")
    .trim()
    .slice(0, 1)
    .toUpperCase();
// A picture over a monogram. When the picture is missing or broken, the monogram stays visible.
export const frame = (path, name, route, cls = "", size = 0, thumbnail = "") =>
  `<span class="frame ${cls}"><span class="monogram" aria-hidden="true">${escape(initials(name))}</span>${picture(path, route, "art", size, thumbnail)}</span>`;

function inline(text, resolve) {
  return escape(text)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\(@([\w.-]+)\)/g, (_, label, ref) => {
      const target = resolve(ref);
      return target
        ? `<button type="button" class="link" data-act="${target.act}" data-id="${escape(target.id)}">${label}</button>`
        : `<span class="ref">${label}</span>`;
    });
}
// Format a deliberately small markup language without interpreting any user HTML.
export function prose(text, route, resolve = () => null) {
  const out = [];
  let list = null,
    items = [];
  const close = () => {
    if (list) out.push(`<${list.tag}${list.start}>${items.join("")}</${list.tag}>`);
    list = null;
    items = [];
  };
  // One blank line only separates paragraphs; a longer run leaves one empty line.
  let blanks = 0;
  for (const line of String(text ?? "").split("\n")) {
    if (!line.trim()) {
      blanks++;
      continue;
    }
    if (blanks > 1 && out.length + items.length) {
      close();
      out.push("<p><br></p>");
    }
    blanks = 0;
    const bullet = line.match(/^• (.*)$/),
      numbered = line.match(/^(\d{1,3})\. (.+)$/);
    if (bullet || numbered) {
      const tag = bullet ? "ul" : "ol";
      if (list?.tag !== tag) {
        close();
        list = {
          tag,
          start: numbered && numbered[1] !== "1" ? ` start="${numbered[1]}"` : "",
        };
      }
      items.push(`<li>${inline(bullet ? bullet[1] : numbered[2], resolve)}</li>`);
      continue;
    }
    close();
    const match = line.match(/^!\[([^\]]*)\]\((.+)\)$/);
    if (match && safeImage(match[2])) {
      out.push(
        `<figure><button type="button" class="zoom" data-act="zoom" data-id="${escape(match[2])}" aria-label="${escape(match[1] || "Image")}">${picture(match[2], route)}</button>${match[1] ? `<figcaption>${escape(match[1])}</figcaption>` : ""}</figure>`,
      );
      continue;
    }
    if (/^-{3,}$/.test(line.trim())) {
      out.push("<hr>");
      continue;
    }
    const tag = line.startsWith("## ") ? "h3" : "p";
    const content = inline(tag === "h3" ? line.slice(3) : line, resolve);
    out.push(`<${tag}>${content}</${tag}>`);
  }
  close();
  return out.join("");
}
// Plain text for card excerpts and search.
export function plain(text) {
  return String(text ?? "")
    .split("\n")
    .filter((line) => !/^!\[[^\]]*\]\(.+\)$/.test(line) && !/^-{3,}$/.test(line))
    .map((line) =>
      line
        .replace(/^(## |• |\d{1,3}\. )/, "")
        .replace(/\[([^\]]+)\]\(@[\w.-]+\)/g, "$1")
        .replace(/\*\*?([^*]+)\*\*?/g, "$1"),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
export const firstImage = (text) =>
  String(text ?? "")
    .split("\n")
    .map((line) => line.match(/^!\[[^\]]*\]\((.+)\)$/)?.[1])
    .find(safeImage) ?? "";
export const minutes = (text) =>
  Math.max(1, Math.round(plain(text).split(" ").length / 200));

export const glyphs = {
  achievement: "trophy",
  quest: "compass",
  npc: "user-round",
  faction: "shield",
  pantheon: "sun",
  place: "map-pin",
  theory: "message-circle",
  prelude: "feather",
  chronicle: "scroll-text",
};
// A god's domains, written as a comma separated list, one tag each.
export const domainsOf = (text) =>
  String(text ?? "")
    .split(/[,;·•\n]/)
    .map((d) => d.trim())
    .filter(Boolean);
export const plural = (kind) =>
  kind === "theory" ? "theories" : kind === "achievement" ? "achievements" : kind + "s";
export const sectionOf = (kind) =>
  Object.keys(sections).find((s) => sections[s].includes(kind));

// A quest's objectives. `journal` knows their latest state and whether this person may tick them.
export const steps = (e, journal, t) =>
  `<ul class="objectives">${e.objectives
    .map((o) => {
      const state = journal.stateOf(e, o);
      const inner = `<span class="box" aria-hidden="true">${state === "open" ? "" : icon(state === "done" ? "check" : "x")}</span><span>${escape(o.text)}</span><span class="sr">: ${escape(t("step" + state))}</span>`;
      return `<li>${
        journal.manages
          ? `<button type="button" class="objective ${state}" data-act="objective" data-id="${escape(e.id)}" data-objective="${escape(o.id)}">${inner}</button>`
          : `<p class="objective ${state}">${inner}</p>`
      }</li>`;
    })
    .join("")}</ul>`;
// One objective in the editor. A new one has no id yet.
export const stepRow = (o, t) =>
  `<li class="step"><input name="objective" data-step="${escape(o?.id)}" maxlength="${limits.objective}" value="${escape(o?.text)}" aria-label="${escape(t("objective"))}" autocomplete="off">${button("stepUp", t("objectiveUp"), "chevron-up", "square")}${button("stepDown", t("objectiveDown"), "chevron-down", "square")}${button("stepOut", t("removeObjective"), "x", "square")}</li>`;

const toolbar = (t) =>
  `<div class="row tools" role="toolbar" aria-label="${escape(t("format"))}">${["bold", "italic", "heading", "list"]
    .map((k) => button(k, t(k), k, "square"))
    .join("")}${button("insert", t("insertion"), "image", "ghost")}${button("preview", t("preview"), "eye", "ghost")}</div>`;
export function form(kind, e, t, route, folders, authors) {
  const image = oldRelic(e?.image) ? "" : (e?.image ?? "");
  const rich = fields[kind].includes("body") ? "body" : "notes";
  // Fields with a hint show it as a placeholder.
  const input = (key, limit, required = false, label = key) =>
    `<label class="field ${key}">${escape(t(label))}<input name="${key}" maxlength="${limit}" ${required ? "required" : ""} value="${escape(e?.[key])}" ${t(key + "Hint") ? `placeholder="${escape(t(key + "Hint"))}"` : ""} autocomplete="off"></label>`;
  const short = fields[kind].filter((k) => !["body", "notes"].includes(k));
  const nameField = input(
    "title",
    limits.title,
    true,
    sections.entities.includes(kind) ? "name" : "title",
  );
  const picked = (key, inner) =>
    `<div class="field pick-${key}"><span>${escape(t(key))}</span>${inner}</div>`;
  const place = folders
    ? picked(
        "folder",
        menu({
          name: "folder",
          label: t("folder"),
          value: e?.folder ?? folders.selected ?? "",
          items: [
            { value: "", label: t("unfiled"), icon: "folder" },
            ...folders.map((f) => ({ value: f.id, label: f.name, icon: "folder" })),
          ],
        }),
      )
    : "";
  // The author is who may edit the entry besides journal managers.
  const owner = authors
    ? picked(
        "author",
        menu({
          name: "author",
          label: t("author"),
          value: authors.selected,
          items: authors.map((u) => ({ value: u.id, label: u.name, icon: "user-round" })),
        }) + `<small class="hint">${escape(t("authorHint"))}</small>`,
      )
    : "";
  const art = pictured(kind)
    ? `<div class="art-field"><span id="current">${kind === "achievement" ? seal(image, route, "big") : frame(image, e?.title ?? "", route)}</span><input name="image" type="hidden" value="${escape(image)}"><div class="stack">${button("image", t("choose"), "image")}${button("noImage", t("noImage"), "x", "ghost")}<small>${escape(t(kind === "achievement" ? "sealHint" : "imageHint"))}</small></div></div>`
    : "";
  // Later on, the status is changed on the quest's page.
  const status =
    kind === "quest" && !e
      ? picked(
          "questStatus",
          menu({
            name: "status",
            label: t("questStatus"),
            value: "active",
            items: questStates.map((s) => ({ value: s, label: t("quest" + s), dot: true, tone: s })),
          }),
        )
      : "";
  const objectives =
    kind === "quest"
      ? `<fieldset class="steps"><legend>${escape(t("objectives"))}</legend><ol>${(e ? e.objectives : [null]).map((o) => stepRow(o, t)).join("")}</ol>${button("addStep", t("addObjective"), "plus", "small")}</fieldset>`
      : "";
  const shortField = (key) =>
    input(key, key === "subtitle" ? limits.subtitle : limits.field, key === "subtitle");
  // A god or entity names its pantheon right after its epithet.
  const early = kind === "pantheon" ? 1 : 0;
  // Text from the retired "deities" field waits at the top of the notes.
  const text = rich === "notes" ? carry(e, t("deities")) : e?.[rich];
  const moved = rich === "notes" && text !== (e?.notes ?? "");
  return `<div class="form-grid ${kind}">
  ${art}
  <div class="fields">${nameField}
   ${early ? short.slice(0, early).map(shortField).join("") + place : ""}
   ${short.slice(early).map(shortField).join("")}
   ${kind === "npc" ? `<div class="row">${picked("relation", menu({ name: "relation", label: t("relation"), value: e?.relation ?? "neutral", items: relations.map((r) => ({ value: r, label: t(r), dot: true, tone: r })) }))}<label class="check"><input type="checkbox" name="dead" ${e?.dead ? "checked" : ""}>${escape(t("dead"))}</label></div>` : ""}
   ${status}${early ? "" : place}${owner}
  </div></div>
  ${objectives}
  ${
    kind === "achievement"
      ? ""
      : `<div class="rich">${moved ? `<p class="notice moved" role="note">${escape(t("deitiesMoved"))}</p>` : ""}${toolbar(t)}<label class="field">${escape(t(rich))}<textarea data-rich name="${rich}" maxlength="${limits[rich]}" ${rich === "body" ? "required" : ""} rows="${rich === "body" ? 16 : 9}">${escape(text)}</textarea></label><div class="prose" id="preview" hidden></div><small>${escape(t("formatHint"))}</small></div>`
  }`;
}
export function tags(e, t) {
  return e.kind === "npc"
    ? `<span class="tag ${e.relation}">${escape(t(e.relation))}</span>${e.dead ? `<span class="tag dead">${icon("skull")} ${escape(t("dead"))}</span>` : ""}`
    : e.kind === "theory"
      ? `<span class="tag ${e.status}">${escape(t(e.status))}</span>${heat(e, t)}`
      : e.kind === "quest"
        ? `<span class="tag ${e.status}">${escape(t("quest" + e.status))}</span>${mainTag(e, t)}`
        : "";
}
// Marks the group's main quest.
export const mainTag = (e, t) =>
  e.primary ? `<span class="tag main">${icon("star")}${escape(t("primary"))}</span>` : "";
// The hot-or-cold hint on a theory.
export const heat = (e, t) =>
  heats.includes(e.heat)
    ? `<span class="tag heat ${e.heat}">${icon(heatGlyphs[e.heat])}${escape(t(e.heat))}</span>`
    : "";
