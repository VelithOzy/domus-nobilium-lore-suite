// What the journal's search and cards read from each entry (scripts/digest.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Digests, norm } from "../scripts/digest.js";

const story = {
  id: "a",
  kind: "chronicle",
  title: "Sessão 1",
  revision: 1,
  body: "## A **Coroação**\n![Mapa](worlds/a/mapa.webp)\nChegamos ao porto.",
};

test("norm drops accents and case", () => {
  assert.equal(norm("Coroação É"), "coroacao e");
  assert.equal(norm(null), "");
});

test("search covers titles, fields, old deities and objectives, without markup", () => {
  const d = new Digests();
  assert.ok(d.of(story).search.includes("coroacao"));
  assert.ok(!d.of(story).search.includes("**"));
  // A title is searched as written, even when it looks like a list item.
  assert.ok(d.of({ ...story, id: "b", title: "5. Casa" }).search.includes("5. casa"));
  const god = { id: "g", kind: "pantheon", title: "Velaria", domains: "Trovão", deities: "Ílmar" };
  assert.ok(d.of(god).search.includes("trovao"));
  assert.ok(d.of(god).search.includes("ilmar"));
  const quest = {
    id: "q", kind: "quest", title: "O selo", giver: "Ysolde", reward: "Ouro", notes: "",
    objectives: [{ id: "1", text: "Achar a pátina", state: "open" }],
  };
  assert.ok(d.of(quest).search.includes("ysolde"));
  assert.ok(d.of(quest).search.includes("patina"));
});

test("cards get an excerpt, the reading time and the first picture", () => {
  const { excerpt, minutes, thumb } = new Digests().of(story);
  assert.equal(excerpt, "A Coroação Chegamos ao porto.");
  assert.equal(minutes, 1);
  assert.equal(thumb, "worlds/a/mapa.webp");
});

test("an unchanged entry is read once; any changed text is read again", () => {
  const d = new Digests();
  const first = d.of(story);
  // Foundry may hand back a fresh copy of the same entry.
  assert.equal(d.of(structuredClone(story)), first);
  // The revision isn't trusted: only the texts are.
  const edited = d.of({ ...story, body: "Outra noite." });
  assert.notEqual(edited, first);
  assert.ok(edited.search.includes("outra noite"));
  assert.ok(!edited.search.includes("coroacao"));
});
