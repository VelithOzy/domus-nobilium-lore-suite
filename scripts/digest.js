// What search and cards read from an entry. Long texts are stripped of their markup once and
// read again only when one of them changes, not on every keystroke.
import { fields } from "./model.js";
import { plain, firstImage, minutes } from "./render.js";

export const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export class Digests {
  #known = new Map();

  of(e) {
    const texts = [
      e.title,
      ...fields[e.kind].map((f) => e[f]),
      e.deities,
      ...(e.objectives ?? []).map((o) => o.text),
    ];
    const known = this.#known.get(e.id);
    if (known?.texts.length === texts.length && texts.every((v, i) => v === known.texts[i]))
      return known.digest;
    const long = e.body ?? e.notes;
    const digest = {
      search: norm([e.title, ...texts.slice(1).map(plain)].join(" ")),
      excerpt: plain(long).slice(0, 320),
      minutes: minutes(long),
      thumb: firstImage(e.body),
    };
    this.#known.set(e.id, { texts, digest });
    return digest;
  }
}
