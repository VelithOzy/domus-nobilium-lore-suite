import { icons } from "./icons.js";
import { validImage, relic, fields, relations, states } from "./model.js";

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
  `<button type="button" data-act="${action}" data-id="${escape(id)}" class="${style}" title="${escape(label)}" aria-label="${escape(label)}" ${attrs}>${glyph ? icon(glyph) : ""}${style.includes("square") ? "" : escape(label)}</button>`;
export const options = (items, selected, t) =>
  items
    .map(
      (v) =>
        `<option value="${escape(v)}" ${v === selected ? "selected" : ""}>${escape(t(v))}</option>`,
    )
    .join("");
export function picture(path, route, cls = "") {
  return validImage(path)
    ? `<img class="${cls} ${path.startsWith(relic("").split(".webp")[0]) ? "relic" : ""}" src="${escape(route(path))}" alt="" loading="lazy">`
    : "";
}

// Format a deliberately small markup language without interpreting any user HTML.
export function prose(text, route) {
  return text
    .split("\n")
    .map((line) => {
      const match = line.match(/^!\[([^\]]*)\]\((.+)\)$/);
      if (match && validImage(match[2]))
        return `<figure>${picture(match[2], route)}<figcaption>${escape(match[1])}</figcaption></figure>`;
      const tag = line.startsWith("## ") ? "h3" : "p";
      const content = escape(tag === "h3" ? line.slice(3) : line)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>");
      return `<${tag}>${content || "<br>"}</${tag}>`;
    })
    .join("");
}
export const tabs = {
  achievements: ["achievement"],
  entities: ["npc", "faction", "pantheon"],
  lore: ["theory", "prelude"],
};
export const glyphs = {
  achievements: "trophy",
  entities: "users",
  lore: "book-open",
  npc: "user-round",
  faction: "shield",
  pantheon: "sun",
  theory: "message-circle",
  prelude: "feather",
};
export function form(kind, e, t, route) {
  const image =
    e?.image || relic({ npc: 3, faction: 1, pantheon: 8 }[kind] ?? 0);
  const long = kind === "prelude";
  const input = (key, limit, required = false, label = key) =>
    `<label>${t(label)}<input name="${key}" maxlength="${limit}" ${required ? "required" : ""} value="${escape(e?.[key])}"></label>`;
  return `${input("title", 90, true, tabs.entities.includes(kind) ? "name" : "title")}
 ${fields[kind].map((key) => (["body", "notes"].includes(key) ? "" : input(key, key === "subtitle" ? 240 : 400, key === "subtitle"))).join("")}
 ${kind === "npc" ? `<div class="row"><label>${t("relation")}<select name="relation">${options(relations, e?.relation ?? "neutral", t)}</select></label><label class="check"><input type="checkbox" name="dead" ${e?.dead ? "checked" : ""}>${t("dead")}</label></div>` : ""}
 ${fields[kind].includes("notes") ? `<label>${t("notes")}<textarea name="notes" maxlength="8000">${escape(e?.notes)}</textarea></label>` : ""}
 ${
   fields[kind].includes("body")
     ? `${long ? `<div class="row tools">${["bold", "italic", "heading"].map((k) => button(k, t(k), k, "square")).join("")}${button("insert", t("insertion"), "image")}${button("preview", t("preview"), "eye")}</div>` : ""}
 <label>${t("body")}<textarea aria-label="${t("body")}" name="body" maxlength="40000" required rows="${long ? 13 : 7}">${escape(e?.body)}</textarea></label><div class="prose" id="preview" hidden></div>${long ? `<small>${t("format")}</small>` : ""}`
     : `<div class="row"><div id="current">${picture(image, route)}</div><input name="image" type="hidden" value="${escape(image)}">${button("image", t("choose"), "image")}</div>
 <div class="swatches">${swatches(route, t)}</div>`
 }`;
}
export function swatches(route, t) {
  return Array.from(
    { length: 9 },
    (_, i) =>
      `<button class="swatch" type="button" aria-label="${t("image")} ${i + 1}" data-act="relic" data-id="${relic(i)}">${picture(relic(i), route)}</button>`,
  ).join("");
}
export function metadata(e, t) {
  return e.kind === "npc"
    ? `<span class="tag ${e.relation}">${t(e.relation)}</span>${e.dead ? `<span class="tag">${icon("skull")} ${t("dead")}</span>` : ""}`
    : e.kind === "theory"
      ? `<span class="tag ${e.status}">${t(e.status)}</span>`
      : "";
}
export function verdict(e, t) {
  return `<label>${t("status")}<select id="verdict">${options(states, e.status, t)}</select></label>`;
}
