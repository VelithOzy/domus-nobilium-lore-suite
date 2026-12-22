# Quests, tracker and UX fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the measured usability problems and add quests with an on-screen tracker.

**Architecture:** The journal keeps rendering HTML strings, but only replaces regions and cards whose markup changed. Quests are one more journal kind with its own world setting. The tracker lives in the journal's shadow root, outside the dialog.

**Tech Stack:** Vanilla ES modules, Foundry 14.371, node:test, playwright-core.

**Spec:** docs/superpowers/specs/2026-12-22-quests-and-ux-design.md

## Global Constraints

- No new runtime dependency. No visual redesign of existing screens.
- Every label in English and Brazilian Portuguese (`scripts/text.js`).
- Version stays 1.4.0; releases are separate commits.
- `npm test`, `npm run test:ui` and `npm run build` pass.

## Review Focus

1. Someone ticks an objective while another person has that quest's editor open: saving the editor keeps the tick (Task 3).
2. Quick double click on an objective: goes through both states, none dropped (Task 4).
3. The tracker was dragged on a large screen and opens on a small one: it stays inside the viewport (Task 5).
4. A pinned quest is deleted or finished: it leaves the tracker without errors (Task 5).
5. A comment draft is being typed when someone else changes that theory: text, caret and focus stay (Task 2).

---

### Task 1: Search index

**Files:** Create `scripts/digest.js`. Test `tests/digest.test.js`.

**Interfaces:** Produces `norm(value): string` and `class Digests { of(e): { search, excerpt, minutes, thumb } }`. Cached per entry id and recomputed when any source text changes.

- [ ] Tests: accents ignored; fields, `deities` and objective texts are searchable; same object returned for an unchanged clone; new result after the text changes without a revision bump.
- [ ] Implement; `journal.js` uses it in `list()` and the story and theory cards.

### Task 2: Redraw only what changed

**Files:** Create `scripts/patch.js`, `tests/harness.js`. Modify `scripts/journal.js`, `scripts/thumbnails.js`, `styles/journal.css`. Test `tests/steady.js`.

**Interfaces:** Produces `patch(parent, items: {key, html, inner?: {sel, items}}[])` and `fill(el, html): boolean`.

- [ ] `tests/steady.js`, which fails first (the shared clients move to `tests/harness.js`): with another kind changed remotely, the sort menu stays open, the first card is the same node, its cover keeps `src`, the search caret stays at 2, the rail keeps `scrollTop`; the entry page keeps an open menu and the focused button; a comment draft keeps its caret; `m` in the sort menu focuses "Manual order" without reaching Foundry; Bookmarks keeps keyboard focus; at 390 px the selected kind is inside the strip; the pantheon title uses `dn-literata`.
- [ ] Implement.

### Task 3: Quest rules

**Files:** Modify `scripts/model.js`, `scripts/text.js`. Test `tests/model.test.js`.

**Interfaces:** Produces `questStates = ["active","available","completed","failed"]`, `stepStates = ["open","done","failed"]`, `limits.objective = 240`, `limits.objectives = 50`, and the actions `questStatus {id, status}`, `primary {id, primary}`, `objective {id, objective, state}`. A quest has `giver, reward, notes, objectives: {id, text, state}[], status, primary`.

- [ ] Tests: only managers create, edit and act; one primary at a time, only while active, cleared when the status changes; objective ids and states survive an edit; a tick made after the editor opened survives saving; limits, duplicates and unknown states are refused.
- [ ] Implement.

### Task 4: Quests in the journal

**Files:** Modify `scripts/journal.js`, `scripts/render.js`, `scripts/text.js`, `tools/vendor.js`, `scripts/icons.js`. Create `styles/quests.css`. Test `tests/browser.js`.

**Interfaces:** Produces `steps(e, stateOf, interactive, t): string` in `render.js`, `journal.mark(questId, objectiveId)`, `journal.stateOf(e, o)`, `journal.pins: Set`, `journal.show(id)`.

- [ ] `tests/quests.js`, section `quests()`: a trusted player creates a quest with three objectives, ticks one with a click, double-clicks another to failed, finishes the quest; a player sees no controls; tabs and counts follow; toasts reach the others and not the author.
- [ ] Implement.

### Task 5: Tracker

**Files:** Create `scripts/tracker.js`. Modify `scripts/journal.js`, `scripts/main.js`, `styles/quests.css`. Test `tests/browser.js`.

**Interfaces:** Consumes Task 4. Produces `class Tracker { draw(); place() }` and the user setting `questTracker` (`"on"` or `"off"`).

- [ ] `tests/quests.js`, section `tracker()`: hidden with nothing to show; primary first, then pins; collapses; drags and stays inside a smaller viewport; title opens the quest; managers tick in it, players can't; finished and deleted quests leave; the setting hides it.
- [ ] Implement.

### Task 6: Docs and final check

- [ ] README in both languages. Run every suite, the build, and the audit again against the same campaign. Review screenshots at 1440 and 390.
