// The quest tracker on the game screen: the group's main quest, then the ones this person pinned.
// It lives beside the journal's dialog, in the same shadow root, and shares its look.
import { unfinished } from "./model.js";
import { button as btn, escape as esc, icon, steps } from "./render.js";
import { fill, patch } from "./patch.js";

export class Tracker {
  #grab = null;

  constructor(journal) {
    this.journal = journal;
    this.el = journal.$("#tracker");
    this.el.innerHTML = '<header></header><ul class="list"></ul>';
    [this.head, this.list] = this.el.children;
    // Where it was left, whether it is folded, and which quests are open. Local, like bookmarks.
    this.state = { open: {}, ...journal.read("tracker") };
    // A mouse click must not leave the focus here: the next Space is meant for Foundry.
    this.el.addEventListener("mousedown", (event) => event.preventDefault());
    this.el.addEventListener("click", (event) => {
      const b = event.target.closest("[data-act]");
      if (b) this.click(b.dataset);
    });
    this.head.addEventListener("pointerdown", (event) => {
      if (event.button || event.target.closest("button")) return;
      const r = this.el.getBoundingClientRect();
      this.#grab = [event.clientX - r.left, event.clientY - r.top];
      this.head.setPointerCapture(event.pointerId);
    });
    this.head.addEventListener("pointermove", (event) => {
      if (!this.#grab) return;
      this.state.x = event.clientX - this.#grab[0];
      this.state.y = event.clientY - this.#grab[1];
      [this.state.x, this.state.y] = this.place();
    });
    for (const type of ["pointerup", "pointercancel"])
      this.head.addEventListener(type, () => {
        if (this.#grab) this.save();
        this.#grab = null;
      });
    window.addEventListener("resize", () => this.place());
  }
  save() {
    this.journal.store("tracker", this.state);
  }
  get quests() {
    const { api, pins } = this.journal;
    return api
      .entries()
      .filter((e) => e.kind === "quest" && unfinished(e) && (e.primary || pins.has(e.id)))
      .sort((a, b) => b.primary - a.primary);
  }
  click({ act, id, objective }) {
    if (act === "objective") return this.journal.mark(id, objective);
    if (act === "detail") return this.journal.show(id);
    if (act === "fold") this.state.folded = !this.state.folded;
    if (act === "expand") this.state.open[id] = !this.opened(this.journal.entry(id));
    this.save();
    this.draw();
  }
  // The main quest starts open; the others start as one line.
  opened(e) {
    return this.state.open[e.id] ?? e.primary;
  }
  draw() {
    const { journal, state, el } = this;
    const { t } = journal;
    const quests = journal.styled && journal.api.preference("questTracker") !== "off" ? this.quests : [];
    el.hidden = !quests.length;
    if (el.hidden) return;
    el.setAttribute("aria-label", t("quests"));
    journal.keepFocus(() => {
      fill(
        this.head,
        `${icon("compass")}<b>${esc(t("quests"))}</b>${btn("fold", t(state.folded ? "expand" : "collapse"), state.folded ? "chevron-down" : "chevron-up", "square", "", `aria-expanded="${!state.folded}"`)}`,
      );
      patch(this.list, state.folded ? [] : quests.map((e) => ({ key: e.id, html: this.row(e) })));
    });
    this.place();
  }
  row(e) {
    const { journal } = this;
    const { t } = journal;
    const [done, total] = journal.progress(e);
    const open = total > 0 && this.opened(e);
    return `<li class="tracked ${e.primary ? "main" : ""}">
   <div class="tracked-head">${total ? btn("expand", t(open ? "collapse" : "expand") + ": " + e.title, open ? "chevron-down" : "chevron-right", "square", e.id, `aria-expanded="${open}"`) : ""}
    <button type="button" class="name" data-act="detail" data-id="${esc(e.id)}">${e.primary ? icon("star") : ""}<span>${esc(e.title)}</span></button>${total ? `<small>${done}/${total}</small>` : ""}</div>
   ${open ? steps(e, journal, t) : ""}
  </li>`;
  }
  // Left where the person put it, or beside Foundry's sidebar, but always inside the window.
  place() {
    const { el, state } = this;
    if (el.hidden) return [state.x, state.y];
    const sidebar = document.getElementById("sidebar");
    if (sidebar && sidebar !== this.sidebar) {
      // Foundry's sidebar opens and closes without telling the window.
      this.sidebar = sidebar;
      new ResizeObserver(() => this.place()).observe(sidebar);
    }
    const side = sidebar?.getBoundingClientRect().left || innerWidth;
    const fit = (v, room) => Math.max(0, Math.min(v, room));
    const x = fit(state.x ?? side - el.offsetWidth - 16, innerWidth - el.offsetWidth);
    const y = fit(state.y ?? 80, innerHeight - el.offsetHeight);
    el.style.left = x + "px";
    el.style.top = y + "px";
    return [x, y];
  }
}
