import {
  ID,
  fields,
  filed,
  mayManage,
  sortEntries,
  mayCreate,
  mayEdit,
  mayAuthor,
  mayFolder,
  relations,
  sections,
  states,
  heats,
  questStates,
  stepStates,
  unfinished,
  safeImage,
  webImage,
  originOf,
} from "./model.js";
import { templates } from "./text.js";
import {
  button as btn,
  escape as esc,
  icon,
  menu,
  segmented,
  heatGlyphs,
  picture,
  frame,
  initials,
  prose,
  minutes,
  glyphs,
  plural,
  sectionOf,
  form,
  seal,
  tags,
  mainTag,
  steps,
  stepRow,
  domainsOf,
} from "./render.js";
import { Thumbnails, cardSize } from "./thumbnails.js";
import { cropButton, openCropper } from "./cropper.js";
import { Digests, norm } from "./digest.js";
import { fill, forget, patch } from "./patch.js";
import { Tracker } from "./tracker.js";

const summaries = {
  npc: ["occupation", "affiliation"],
  faction: ["base", "leader"],
  pantheon: ["epithet", "domains"],
  place: ["region"],
};

// Scrolls a box just enough to show its selected item, without moving anything around it.
function reveal(box) {
  const item = [...box.querySelectorAll("[aria-current], [aria-pressed=true]")].filter((n) => n.offsetWidth).at(-1);
  if (!item) return;
  const a = item.getBoundingClientRect(),
    b = box.getBoundingClientRect();
  if (a.left < b.left || a.right > b.right)
    box.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  if (a.top < b.top || a.bottom > b.bottom)
    box.scrollTop += a.top - b.top - (b.height - a.height) / 2;
}

export class Journal {
  constructor(api) {
    this.api = api;
    this.t = api.t;
    // Some words change with the kind: for gods and entities, a folder is a pantheon.
    this.tk = (key, kind = this.kind) => this.t(key + ":" + kind) || this.t(key);
    this.kind = "achievement";
    this.trail = [];
    this.thumbnails = new Thumbnails();
    this.digests = new Digests();
    this.pendingAwards = new Map();
    this.pendingSteps = new Map();
    this.reset();
    this.saved = new Set(this.read("bookmarks"));
    this.pins = new Set(this.read("pins"));
    const host = document.createElement("div");
    host.id = ID;
    document.body.append(host);
    this.root = host.attachShadow({ mode: "open" });
    const assets = api.route("modules/" + ID) + "/";
    this.root.addEventListener(
      "error",
      (event) => {
        const img = event.target;
        if (img.tagName !== "IMG") return;
        if (img.dataset.original) {
          img.src = img.dataset.original;
          delete img.dataset.original;
          return;
        }
        // Achievements fall back to the trophy; portraits to the monogram underneath.
        if (img.closest(".seal")) img.insertAdjacentHTML("afterend", icon("trophy"));
        img.remove();
      },
      true,
    );
    for (const [family, weight, style = "normal"] of [
      ["source-sans-3", 400],
      ["source-sans-3", 400, "italic"],
      ["source-sans-3", 600],
      ["literata", 400],
      ["literata", 400, "italic"],
      ["literata", 600],
    ]) {
      const font = new FontFace(
        "dn-" + family,
        `url("${assets}assets/${family}-latin-${weight}-${style}.woff2")`,
        { weight: String(weight), style },
      );
      document.fonts.add(font);
      font.load().catch(console.warn);
    }
    this.root.innerHTML = `<link rel="stylesheet" href="${esc(assets)}styles/journal.css"><link rel="stylesheet" href="${esc(assets)}styles/cropper.css"><link rel="stylesheet" href="${esc(assets)}styles/quests.css"><dialog aria-label="Domus Nobilium"><div id="page"><div class="shell"><aside class="rail"></aside><main><header class="top"></header><div id="notice"></div><div id="above"></div><div id="tools"></div><div id="list"></div></main></div></div><div id="panel" hidden></div><div id="picker" hidden></div><div id="cropper" hidden></div><div id="viewer" hidden></div><div id="pending" role="status"></div><div class="alerts" role="status"></div></dialog><section id="tracker" hidden></section><div class="alerts" role="status"></div>`;
    this.$ = (sel) => this.root.querySelector(sel);
    this.tracker = new Tracker(this);
    // Unlike the dialog, the tracker shows by itself, so it waits for the styles.
    Promise.all(
      [...this.root.querySelectorAll("link")].map(
        (link) => new Promise((done) => (link.onload = link.onerror = done)),
      ),
    ).then(() => {
      this.styled = true;
      this.tracker.draw();
    });
    this.win = this.$("dialog");
    this.win.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!this.closeMenu(true)) this.back();
    });
    this.win.addEventListener("click", (event) => {
      // Styled menus answer before the run lock, like award toggles.
      const inMenu = event.target.closest(".menu");
      if (this.menuOpen && inMenu !== this.menuOpen) this.closeMenu();
      if (inMenu) {
        const option = event.target.closest("[role=option]");
        if (option) return this.pickOption(option);
        if (event.target.closest(".menu-button"))
          return inMenu === this.menuOpen ? this.closeMenu(true) : this.openMenu(inMenu);
        return;
      }
      if (event.target.closest("#viewer")) return this.hideViewer();
      const b = event.target.closest("[data-act]");
      if (b?.dataset.act === "toggle") return this.toggleAward(b);
      if (b?.dataset.act === "objective") return this.mark(b.dataset.id, b.dataset.objective);
      if (b) this.run(() => this.click(b.dataset.act, b.dataset.id, b));
      else if (["panel", "picker"].includes(event.target.id)) this.back();
    });
    this.win.addEventListener("submit", (event) => {
      event.preventDefault();
      this.run(() => this.submit(event.target));
    });
    this.win.addEventListener("input", (event) => {
      if (event.target.id === "search") {
        this.query = event.target.value;
        this.list();
      }
      if (event.target.closest("#panel form")) this.dirty = true;
    });
    this.win.addEventListener("change", (event) => {
      const { id, value, files } = event.target;
      if (["filter", "sort"].includes(id)) {
        if (id === "sort") this.chosenSort = value;
        else this.filter = value;
        this.draw();
      }
      if (id === "language")
        this.run(async () => {
          await api.setLanguage(value);
          this.settings();
          this.draw();
        });
      if (["readingFont", "textSize", "questTracker"].includes(id))
        this.run(async () => {
          await api.setPreference(id, value);
          this.applyReading();
          this.tracker.draw();
        });
      if (id === "move")
        this.run(() =>
          this.save({ op: "move", ids: [this.active], folder: value }),
        );
      if (id === "file" && files[0]) {
        const file = files[0];
        // Cleared so the same file can be picked again after cancelling the crop.
        event.target.value = "";
        // An entry picture is framed first. Pictures in the text upload as they are.
        this.run(async () =>
          this.insert ? this.choose(await api.upload(file)) : openCropper(this, file),
        );
      }
    });
    this.win.addEventListener("keydown", (event) => {
      const trigger = event.target.closest?.(".menu-button");
      if (trigger && ["ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        return this.openMenu(trigger.closest(".menu"));
      }
      const option = event.target.closest?.("[role=option]");
      if (option) {
        const all = [...option.closest(".menu-list").querySelectorAll("[role=option]")];
        const i = all.indexOf(option);
        const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[event.key];
        if (to !== undefined) {
          event.preventDefault();
          all[Math.max(0, Math.min(all.length - 1, to))].focus();
        }
        if (event.key === "Tab") {
          event.preventDefault();
          this.closeMenu(true);
        }
        return;
      }
      if (event.key === "Tab" && this.mode) {
        const scope = !this.$("#cropper").hidden
          ? "#cropper"
          : !this.$("#picker").hidden
            ? "#picker"
            : "#panel";
        const buttons = [
          ...this.$(scope).querySelectorAll("button,input,select,textarea"),
        ].filter((b) => !b.disabled && b.offsetWidth);
        const first = buttons[0],
          last = buttons.at(-1);
        if (
          event.shiftKey
            ? this.root.activeElement === first
            : this.root.activeElement === last
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
      if (event.key === "/" && !this.typing() && !this.mode) {
        event.preventDefault();
        this.$("#search").focus();
      }
    });
    // Dropping on a folder files the entry. Dropping on a sibling sets its position.
    // Foundry cancels, at the document, every drag whose target isn't marked draggable. Seen from
    // there, a card in this shadow root is its host, so the journal's own drags stop here.
    this.win.addEventListener("dragstart", (event) => {
      const card = event.target.closest?.("[data-drag]");
      if (!card) return;
      event.stopPropagation();
      if (this.busy) return event.preventDefault();
      this.dragging = card;
      event.dataTransfer.setData("text/plain", card.querySelector("h2")?.textContent ?? "");
      event.dataTransfer.effectAllowed = "move";
      this.$("#page").classList.add("dragging");
    });
    this.win.addEventListener("dragend", () => this.endDrag());
    this.win.addEventListener("dragover", (event) => {
      const target = this.dropTarget(event);
      if (this.over !== target) {
        this.over?.classList.remove("over", "after");
        this.over = target;
        if (target) {
          target.classList.add("over");
          target.classList.toggle("after", Boolean(
            this.dragging.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING,
          ));
        }
      }
      if (!target) return;
      event.stopPropagation();
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    });
    this.win.addEventListener("dragleave", (event) => {
      if (!this.over?.contains(event.relatedTarget)) {
        this.over?.classList.remove("over", "after");
        this.over = null;
      }
    });
    this.win.addEventListener("drop", (event) => {
      const target = this.dropTarget(event);
      const id = this.dragging?.dataset.drag;
      this.endDrag();
      if (!target) return;
      event.stopPropagation();
      event.preventDefault();
      if (target.hasAttribute("data-drop"))
        return this.run(() => this.save({ op: "move", ids: [id], folder: target.dataset.drop }));
      this.run(async () => {
        this.saving = true;
        await api.send({
          op: "reorder", id, target: target.dataset.drag, sort: this.sort, locale: api.locale(),
        });
        this.chosenSort = "manual";
        this.refresh();
      });
    });
    // Foundry listens on the window. Shadow DOM retargets input events to the host.
    window.addEventListener(
      "keydown",
      (event) => {
        if (this.win.open && this.menuOpen && this.seek(event)) {
          event.stopImmediatePropagation();
          event.preventDefault();
        } else if (
          this.win.open &&
          event.key === "Enter" &&
          !event.isComposing &&
          this.root.activeElement?.name === "objective"
        ) {
          // Enter in an objective starts the next one instead of saving the form.
          event.stopImmediatePropagation();
          event.preventDefault();
          this.addStep(this.root.activeElement.closest(".step"));
        } else if (
          this.win.open &&
          ((this.typing() && event.key !== "Tab") || event.key === "Escape")
        ) {
          event.stopImmediatePropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            if (!this.closeMenu(true)) this.back();
          }
        }
      },
      true,
    );
    // Open menus float over everything; scrolling the box their trigger is in closes them.
    this.win.addEventListener(
      "scroll",
      (event) => {
        if (this.menuOpen && event.target.contains(this.menuOpen)) this.closeMenu();
      },
      true,
    );
    window.addEventListener("resize", () => this.closeMenu());
  }
  openMenu(menu) {
    this.closeMenu();
    const trigger = menu.querySelector(".menu-button"),
      list = menu.querySelector(".menu-list");
    this.menuOpen = menu;
    menu.classList.add("open");
    trigger.setAttribute("aria-expanded", "true");
    list.hidden = false;
    // Fixed to the viewport, so scrolling sheets and tables never clip it.
    const r = trigger.getBoundingClientRect();
    list.style.minWidth = Math.ceil(r.width) + "px";
    const below = innerHeight - r.bottom - 12,
      above = r.top - 12;
    const up = list.scrollHeight > below && above > below;
    list.style.maxHeight = Math.min(440, Math.max(140, up ? above : below)) + "px";
    const h = list.offsetHeight,
      w = list.offsetWidth;
    list.style.top = (up ? Math.max(8, r.top - 6 - h) : r.bottom + 6) + "px";
    list.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    list.classList.toggle("up", up);
    const chosen = list.querySelector('[aria-selected="true"]') ?? list.querySelector("[role=option]");
    chosen?.focus({ preventScroll: true });
    chosen?.scrollIntoView({ block: "nearest" });
  }
  closeMenu(focus = false) {
    const menu = this.menuOpen;
    if (!menu) return false;
    this.menuOpen = null;
    menu.classList.remove("open");
    menu.querySelector(".menu-button").setAttribute("aria-expanded", "false");
    menu.querySelector(".menu-list").hidden = true;
    if (focus && menu.isConnected) menu.querySelector(".menu-button").focus({ preventScroll: true });
    // The entry changed while its menu was open. A choice being made comes first.
    if (this.late) setTimeout(() => this.refresh());
    this.late = false;
    return true;
  }
  // Letters jump to the next option that starts with them, as in a native select.
  seek({ key, ctrlKey, altKey, metaKey }) {
    if (key.length !== 1 || ctrlKey || altKey || metaKey) return false;
    const now = Date.now();
    const typed = now - this.soughtAt < 700 ? this.sought : "";
    // Space chooses the option, unless it continues a word.
    if (key === " " && !typed) return false;
    this.sought = typed + norm(key);
    this.soughtAt = now;
    const options = [...this.menuOpen.querySelectorAll("[role=option]")];
    const at = options.indexOf(this.root.activeElement);
    // The same letter again moves on to the next match.
    const again = [...this.sought].every((c) => c === this.sought[0]);
    const word = again ? this.sought[0] : this.sought;
    const from = Math.max(0, again ? at + 1 : at);
    [...options.slice(from), ...options.slice(0, from)]
      .find((o) => norm(o.dataset.label).startsWith(word))
      ?.focus();
    return true;
  }
  pickOption(option) {
    const menu = option.closest(".menu"),
      input = menu.querySelector("input"),
      trigger = menu.querySelector(".menu-button"),
      { value, label } = option.dataset;
    this.closeMenu(true);
    if (input.value === value) return;
    input.value = value;
    for (const o of menu.querySelectorAll("[role=option]"))
      o.setAttribute("aria-selected", String(o === option));
    const mark = option.querySelector(".mark");
    menu.querySelector(".menu-value").innerHTML =
      (mark.childElementCount ? mark.outerHTML : "") + `<span>${esc(label)}</span>`;
    trigger.setAttribute("aria-label", `${trigger.dataset.label}: ${label}`);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  dropTarget(event) {
    if (!this.dragging?.isConnected) return null;
    const target = event.target.closest?.("[data-drop], [data-drag]");
    if (target?.hasAttribute("data-drop")) return target;
    if (target && target !== this.dragging && target.parentElement === this.dragging.parentElement
      && mayManage(this.api.user)) return target;
    return null;
  }
  endDrag() {
    this.dragging = null;
    this.$("#page").classList.remove("dragging");
    this.over?.classList.remove("over", "after");
    this.over = null;
  }
  typing() {
    return this.root.activeElement?.matches("input,textarea,select");
  }
  read(k) {
    try {
      return JSON.parse(localStorage.getItem(this.api.localKey + k)) ?? [];
    } catch {
      return [];
    }
  }
  store(k, data) {
    try {
      localStorage.setItem(this.api.localKey + k, JSON.stringify(data));
    } catch {
      /* Session-only preferences */
    }
  }
  reset() {
    Object.assign(this, {
      query: "",
      filter: this.kind === "quest" ? "active" : "all",
      folder: "all",
      person: this.api.user.isGM ? "party" : this.api.user.id,
      chosenSort: null,
      favorites: false,
    });
  }
  get sort() {
    return this.chosenSort ?? (this.api.manual(this.kind)
      ? "manual"
      : { theory: "popular", quest: "recent" }[this.kind] ?? "title");
  }
  get players() {
    return this.api
      .users()
      .filter((u) => !u.isGM && u.role > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  name(id) {
    return this.api.users().find((u) => u.id === id)?.name ?? this.t("unknown");
  }
  date(at) {
    const locale = this.api.locale();
    if (this.dateLocale !== locale) {
      this.dateLocale = locale;
      this.dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    }
    return this.dateFormat.format(new Date(at));
  }
  entry(id) {
    return this.api.entries().find((e) => e.id === id);
  }
  folders(kind = this.kind) {
    const collator = new Intl.Collator(this.api.locale(), { numeric: true, sensitivity: "base" });
    return this.api
      .folders()
      .filter((f) => f.kind === kind)
      .sort((a, b) => collator.compare(a.name, b.name));
  }
  folderOf(e) {
    return e.folder && this.api.folders().some((f) => f.id === e.folder)
      ? e.folder
      : "";
  }
  // Internal links point at an entry or at the Foundry page it was imported from.
  resolve = (ref) => {
    const all = this.api.entries();
    const e =
      all.find((x) => x.id === ref || x.source === ref || x.also?.includes(ref)) ??
      all.find((x) => x.source?.startsWith(ref + ".JournalEntryPage."));
    return e ? { act: "detail", id: e.id } : null;
  };
  open() {
    // Not while Foundry's file browser has the screen.
    if (!this.win.open && !this.away) {
      this.draw();
      this.win.showModal();
      this.reveal();
    }
  }
  // Opens the journal straight on a quest, from the tracker.
  show(id) {
    const e = this.entry(id);
    if (!e || this.win.open || this.away) return;
    this.kind = e.kind;
    this.reset();
    this.filter = e.status;
    this.open();
    this.detail(e);
  }
  toggle() {
    if (this.win.open) this.back();
    else this.open();
  }
  back() {
    if (this.busy) return;
    if (!this.$("#viewer").hidden) return this.hideViewer();
    if (this.cropper) return this.cropper.close();
    if (!this.$("#picker").hidden) return this.hidePicker();
    if (!this.mode) return this.win.close();
    if (this.dirty && !window.confirm(this.t("discard"))) return;
    if (this.mode === "detail" && this.trail.length) {
      const previous = this.entry(this.trail.pop());
      if (previous) return this.detail(previous);
    }
    this.clear();
  }
  clear() {
    this.closeMenu();
    this.mode = null;
    this.dirty = false;
    this.active = null;
    this.trail = [];
    this.$("#panel").hidden = true;
    this.$("#panel").replaceChildren();
    forget(this.$("#panel"));
    this.$("#page").inert = false;
    this.draw();
    [...this.root.querySelectorAll(".rail .selected")]
      .find((n) => n.offsetWidth)
      ?.focus({ preventScroll: true });
  }
  // News comes with a picture and stays a little longer.
  toast(text, art = "") {
    const node = document.createElement("div");
    const [lead, ...rest] = String(text).split("\n");
    node.innerHTML =
      art +
      `<span>${rest.length ? `<small>${esc(lead)}</small><b>${esc(rest.join(" "))}</b>` : esc(lead)}</span>`;
    this.root.querySelectorAll(".alerts")[this.win.open ? 0 : 1].append(node);
    setTimeout(() => node.remove(), art ? 6500 : 3500);
  }
  // Tells of new and finished quests since the last look, except to whoever made the change.
  news(entries) {
    const before = this.known;
    const quests = entries.filter((e) => e.kind === "quest");
    this.known = new Map(quests.map((e) => [e.id, e.status]));
    if (!before) return;
    for (const e of quests) {
      const was = before.get(e.id);
      const what =
        was === undefined
          ? unfinished(e) && !this.creating && "newQuest"
          : was !== e.status && !unfinished(e) && e.id !== this.finishing && e.status;
      if (what)
        this.toast(this.t(what + "Toast") + "\n" + e.title, `<span class="seal">${icon("compass")}</span>`);
    }
  }
  // Reading preferences live on the host, so the stylesheet applies them without a redraw.
  applyReading() {
    const host = this.root.host;
    host.dataset.readingFont = this.api.preference("readingFont");
    host.dataset.textSize = this.api.preference("textSize");
  }
  refresh() {
    this.applyReading();
    const seen = new Set(this.read("seen"));
    const entries = this.api.entries();
    for (const e of entries) {
      if (e.kind !== "achievement") continue;
      const mine = e.awards.some((a) => a.user === this.api.user.id);
      // A revoked achievement notifies again if it is granted later.
      if (!mine) seen.delete(e.id);
      if (!mine || seen.has(e.id)) continue;
      seen.add(e.id);
      this.toast(this.t("unlocked") + "\n" + e.title, seal(e.image ?? "", this.api.route));
    }
    this.store("seen", [...seen]);
    this.news(entries);
    this.tracker.draw();
    if (!this.win.open) return;
    this.draw(entries);
    if (this.mode === "detail" && !this.busy) {
      const e = this.entry(this.active);
      if (!e) this.clear();
      // An open menu isn't pulled from under the pointer. The page catches up when it closes.
      else if (this.menuOpen) this.late = true;
      else this.detail(e);
    }
  }
  async run(fn) {
    if (this.busy) return;
    this.busy = true;
    this.root
      .querySelectorAll("#cropper [role=alert],#picker [role=alert],#panel [role=alert]")
      .forEach((alert) => alert.remove());
    const timer = setTimeout(() => {
      this.win.setAttribute("aria-busy", "true");
      if (!this.$("#pending").textContent)
        this.$("#pending").textContent = this.t(
          this.saving ? "saving" : "working",
        );
    }, 200);
    try {
      await fn();
    } catch (err) {
      console.warn(ID, err);
      // A menu on the entry's page may show a choice that wasn't saved, and the message below
      // is only for now: the next redraw starts the page over.
      if (this.mode === "detail") forget(this.$("#panel"));
      // A host's own reason, such as why it refused an upload, follows the message.
      const message =
        (this.tk(err.message) || this.t("failed")) +
        (err.detail ? " (" + String(err.detail).slice(0, 300) + ")" : "");
      const sheet =
        this.$("#cropper .sheet") || this.$("#picker .sheet") || this.$("#panel .sheet");
      if (sheet) {
        const alert =
          sheet.querySelector('[role="alert"]') || document.createElement("p");
        alert.setAttribute("role", "alert");
        alert.textContent =
          message +
          (err.message === "offline" && this.dirty
            ? " " + this.t("retry")
            : "");
        const actions = sheet.querySelector("form .actions");
        if (actions) actions.before(alert);
        else sheet.querySelector(".sheet-body").prepend(alert);
        alert.scrollIntoView({ block: "nearest" });
      } else this.toast(message);
    } finally {
      clearTimeout(timer);
      this.win.removeAttribute("aria-busy");
      this.$("#pending").textContent = "";
      this.saving = false;
      this.busy = false;
    }
  }
  async save(action, close = false) {
    this.saving = true;
    await this.api.send(action);
    if (close) this.clear();
    else this.refresh();
    if (!close && this.mode === "detail" && this.entry(this.active))
      this.detail(this.entry(this.active));
  }
  earned(e, person = this.person) {
    return e.awards.some((a) => person === "party" || a.user === person);
  }

  // Layout: an index of every kind on the left, the selected kind on the right.
  draw(entries = this.api.entries()) {
    const { kind } = this;
    const all = entries.filter((e) => e.kind === kind);
    const page = this.$("#page"),
      rail = this.$(".rail");
    const y = page.scrollTop;
    this.keepFocus(() => {
      const strips = () => [rail, ...rail.querySelectorAll("nav, .strip")];
      const places = strips().map((n) => [n.scrollLeft, n.scrollTop]);
      if (fill(rail, this.rail(entries, all)))
        strips().forEach((n, i) => ([n.scrollLeft, n.scrollTop] = places[i] ?? [0, 0]));
      fill(this.$(".top"), this.top(all));
      fill(
        this.$("#notice"),
        this.api.online()
          ? ""
          : `<p class="notice" role="status">${icon("triangle-alert")} ${esc(this.t("offline"))}</p>`,
      );
      fill(
        this.$("#above"),
        kind === "achievement" ? this.roster(all) : kind === "quest" ? this.tabs() : "",
      );
      fill(this.$("#tools"), this.toolbar());
      const search = this.$("#search");
      if (search.value !== this.query) search.value = this.query;
      this.list(all);
    });
    if (this.menuOpen && !this.menuOpen.isConnected) this.menuOpen = null;
    if (this.dragging && !this.dragging.isConnected) this.endDrag();
    page.scrollTop = y;
    const place = this.whereabouts;
    if (this.place !== place && this.win.open) this.reveal();
  }
  get whereabouts() {
    return [this.kind, this.folder, this.filter].join("/");
  }
  // Brings the selected kind, folder and tab into view.
  reveal() {
    this.place = this.whereabouts;
    for (const box of this.root.querySelectorAll(".rail, .rail nav, .rail .strip, .tabs")) reveal(box);
  }
  // Redraws, then gives the keyboard focus back to the same control if it was replaced.
  keepFocus(redraw) {
    const el = this.root.activeElement;
    const same = el && this.finder(el);
    const caret = el?.matches("#search, textarea") && [el.selectionStart, el.selectionEnd];
    redraw();
    // A control that only moved loses the focus too.
    if (!same || this.root.activeElement === el) return;
    const again = [...this.root.querySelectorAll(same)].find((n) => n.offsetWidth);
    again?.focus({ preventScroll: true });
    if (caret) again?.setSelectionRange(...caret);
  }
  // A selector for the same control in freshly drawn markup.
  finder(el) {
    const quote = (v) => `"${CSS.escape(v)}"`;
    const input = el.closest(".menu")?.querySelector("input");
    if (input)
      return `.menu:has(${input.id ? "#" + CSS.escape(input.id) : `[name=${quote(input.name)}]`}) .menu-button`;
    if (el.id) return "#" + CSS.escape(el.id);
    if (!el.dataset.act) return "";
    const area = el.closest("#page, #panel, #tracker")?.id;
    return (
      (area ? `#${area} ` : "") +
      ["act", "id", "user", "objective"]
        .filter((k) => k in el.dataset)
        .map((k) => `[data-${k}=${quote(el.dataset[k])}]`)
        .join("")
    );
  }
  top(all) {
    const { kind, t, api } = this;
    const folder = api.folders().find((f) => f.id === this.folder);
    const count = all.length;
    // Achievements and quests stand on their own in the index.
    const crumbs = [
      ...(sections[sectionOf(kind)].length > 1 ? [t(sectionOf(kind))] : []),
      ...(folder ? [t(plural(kind))] : []),
    ];
    return `<div class="heading">
     ${crumbs.length ? `<p class="eyebrow">${crumbs.map(esc).join(' <span aria-hidden="true">/</span> ')}</p>` : ""}
     <div class="title-row"><h1>${esc(folder ? folder.name : t(plural(kind)))}</h1><span class="count">${count && !folder ? count : ""}</span>
      ${folder && mayFolder(api.user, folder) ? btn("renameFolder", this.tk("renameFolder"), "pencil", "ghost small", folder.id) + btn("removeFolder", this.tk("removeFolder"), "trash-2", "ghost small danger", folder.id) : ""}</div>
     <p class="lede">${esc(t("about" + kind + (mayManage(api.user) && kind === "achievement" ? "GM" : "")))}</p>
    </div>
    <div class="row end top-actions">
     ${btn("settings", t("settings"), "settings", "square")}${btn("close", t("close"), "x", "square")}
    </div>`;
  }
  rail(entries, current) {
    const { t, kind } = this;
    const folders = filed.includes(kind) ? this.folders() : [];
    const counts = new Map(folders.map((f) => [f.id, 0]));
    for (const e of current) {
      const key = counts.has(e.folder) ? e.folder : "";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const tree = (style) => this.tree(style, folders, counts, current.length);
    const item = (k) => {
      const all = entries.filter((e) => e.kind === k);
      const n =
        k === "achievement"
          ? `${all.filter((e) => this.earned(e)).length}/${all.length}`
          : all.length;
      // Each filed kind owns its folders: they open as a branch under that kind.
      const branch = k === kind && filed.includes(k);
      const state = k !== kind ? "" : !branch || this.folder === "all" ? "selected" : "parent";
      return `<button type="button" class="kind ${state}" data-act="kind" data-id="${k}" ${k === kind ? 'aria-current="page"' : ""}>${icon(glyphs[k])}<span>${esc(t(plural(k)))}</span><small>${n || ""}</small></button>${branch ? tree("branch") : ""}`;
    };
    const group = (s) =>
      `<p class="group" aria-hidden="true">${esc(t(s))}</p>${sections[s].map(item).join("")}`;
    return `<div class="crest">${icon("crown")}<span>Domus Nobilium</span></div>
  <nav aria-label="${esc(t("index"))}">${item("achievement")}${item("quest")}${group("entities")}${group("lore")}</nav>
  ${filed.includes(kind) ? tree("strip") : ""}`;
  }
  // Folders of the selected kind: a branch in the index, or a chip row on narrow screens.
  tree(style, folders, counts, total) {
    const { t, kind, api } = this;
    if (!folders.length && !mayCreate(api.user, kind)) return "";
    const name = this.tk("foldersOf").replace("{kind}", t(plural(kind)));
    const row = (id, label, glyph, n, drop) =>
      `<button type="button" class="folder ${this.folder === id ? "selected" : ""}" data-act="folder" data-id="${esc(id)}" ${this.folder === id ? 'aria-current="true"' : ""} ${drop === undefined ? "" : `data-drop="${esc(drop)}"`}>${icon(glyph)}<span>${esc(label)}</span><small>${n || ""}</small></button>`;
    return `<div class="tree ${style}" role="group" aria-label="${esc(name)}">
   ${style === "strip" ? `<p class="group" aria-hidden="true">${esc(name)}</p>${row("all", t("everything"), "library", total)}` : ""}
   ${folders.map((f) => row(f.id, f.name, this.folder === f.id ? "folder-open" : "folder", counts.get(f.id), f.id)).join("")}
   ${folders.length ? row("none", this.tk("unfiled"), "folder", counts.get(""), "") : ""}
   ${mayCreate(api.user, kind) ? `<button type="button" class="folder add" data-act="newFolder" data-id="">${icon("folder-plus")}<span>${esc(this.tk("newFolder"))}</span></button>` : ""}
  </div>`;
  }
  roster(all) {
    const { t } = this;
    const who = (id, label, avatar) => {
      const n = all.filter((e) => this.earned(e, id)).length;
      const pct = Math.round((n * 100) / (all.length || 1));
      return `<button type="button" class="who ${this.person === id ? "selected" : ""}" data-act="person" data-id="${esc(id)}" aria-pressed="${this.person === id}">${avatar}<span><b>${esc(label)}</b><small>${n} / ${all.length}</small></span><i style="--p:${pct}%"></i></button>`;
    };
    return `<div class="roster" role="group" aria-label="${esc(t("progressBy"))}">${who("party", t("party"), `<span class="face lit party">${icon("users")}</span>`)}${this.players
      .map((u) => who(u.id, u.name, this.face(u)))
      .join("")}</div>`;
  }
  // Quests by status. list() fills in the counts, which follow the search.
  tabs() {
    const { t } = this;
    return `<div class="tabs" role="group" aria-label="${esc(t("questStatus"))}">${questStates
      .map(
        (s) =>
          `<button type="button" class="${this.filter === s ? "selected" : ""}" data-act="filter" data-id="${s}" aria-pressed="${this.filter === s}"><span>${esc(t("tab" + s))}</span><small></small></button>`,
      )
      .join("")}</div>`;
  }
  toolbar() {
    const { kind, t, api } = this;
    const filters = {
      npc: [
        { value: "all", label: t("anyRelation") },
        ...relations.map((r) => ({ value: r, label: t(r), dot: true, tone: r })),
        { value: "dead", label: t("dead"), icon: "skull" },
      ],
      theory: [
        { value: "all", label: t("allTheories") },
        { group: t("status") },
        ...states.map((s) => ({ value: s, label: t(s), dot: true, tone: s })),
        { group: t("heat") },
        ...heats.map((h) => ({ value: h, label: t(h), icon: heatGlyphs[h], tone: h, hint: t(h + "Hint") })),
      ],
    };
    const filter =
      kind === "achievement"
        ? `<div class="switch" role="group" aria-label="${esc(t("filter"))}">${["all", "earned", "locked"].map((k) => btn("filter", t(k), "", this.filter === k ? "selected" : "", k, `aria-pressed="${this.filter === k}"`)).join("")}</div>`
        : filters[kind]
          ? menu({ id: "filter", label: t("filter"), glyph: "list-filter", value: this.filter, items: filters[kind] })
          : "";
    const sort =
      kind === "achievement"
        ? ""
        : menu({
            id: "sort",
            label: t("sort"),
            glyph: "arrow-up-down",
            value: this.sort,
            items: ({ theory: ["popular", "recent", "title", "manual"], quest: ["recent", "title", "manual"] }[kind] ?? ["title", "recent", "manual"]).map((k) => ({
              value: k,
              label: t(k === "title" ? "alpha" : k),
            })),
          });
    return `<div class="toolbar">
   <label class="search">${icon("search")}<input id="search" type="search" placeholder="${esc(t("searchIn"))} ${esc(t(plural(kind)))}" aria-label="${esc(t("search"))}" autocomplete="off"><kbd aria-hidden="true">/</kbd></label>
   ${filter}${sort}
   ${btn("favorites", t("favorites"), "bookmark", "chip " + (this.favorites ? "selected" : ""), "", `aria-pressed="${this.favorites}"`)}
   <span class="spacer"></span>
   ${mayCreate(api.user, kind) ? btn("new", t("new" + kind), "plus", "primary") : ""}
  </div>`;
  }
  list(all = this.api.entries().filter((e) => e.kind === this.kind)) {
    const { kind, api, filter } = this;
    const folderIds = this.folder === "all" ? null : new Set(api.folders().map((f) => f.id));
    const q = norm(this.query.trim());
    const found = all.filter((e) => {
      if (folderIds) {
        const want = this.folder === "none" ? "" : this.folder;
        if ((folderIds.has(e.folder) ? e.folder : "") !== want) return false;
      }
      if (this.favorites && !this.saved.has(e.id)) return false;
      if (q && !this.digests.of(e).search.includes(q) && !norm(this.name(e.author)).includes(q))
        return false;
      return true;
    });
    const shown = found.filter((e) => {
      if (filter === "all") return true;
      if (kind === "quest") return e.status === filter;
      if (kind === "achievement") return this.earned(e) === (filter === "earned");
      if (kind === "npc") return filter === "dead" ? e.dead : e.relation === filter;
      if (kind === "theory")
        return heats.includes(filter) ? (e.heat ?? "") === filter : e.status === filter;
      return true;
    });
    if (kind === "quest")
      for (const s of questStates)
        this.$(`.tabs [data-id=${s}] small`).textContent =
          found.filter((e) => e.status === s).length || "";
    sortEntries(shown, this.sort, api.locale());
    const list = this.$("#list");
    list.className =
      "list " +
      (kind === "achievement"
        ? "medals"
        : sections.entities.includes(kind)
          ? "gallery " + kind
          : { theory: "ledgers", quest: "quests" }[kind] ?? "docs");
    // Across all gods and entities, each pantheon gathers its own; those in none come last.
    const grouped = kind === "pantheon" && this.folder === "all" && shown.length && this.folders().length;
    if (grouped) list.className = "list pantheons";
    const players = kind === "achievement" ? this.players : null;
    patch(
      list,
      !shown.length
        ? [{ key: "", html: this.empty(all, found) }]
        : grouped
          ? this.pantheons(shown)
          : shown.map((e) => ({ key: e.id, html: players ? this.medal(e, players) : this.card(e) })),
    );
    this.thumbnails.watch(list);
  }
  pantheons(shown) {
    const groups = [
      ...this.folders().map((f) => ({ id: f.id, name: f.name })),
      { id: "", name: this.tk("unfiled") },
    ];
    const byFolder = new Map(groups.map((g) => [g.id, []]));
    for (const e of shown) (byFolder.get(e.folder) ?? byFolder.get("")).push(e);
    return groups
      .filter((g) => byFolder.get(g.id).length)
      .map((g) => {
        const members = byFolder.get(g.id);
        return {
          key: "group:" + g.id,
          html: `<section class="pantheon-group ${g.id ? "" : "unfiled"}" aria-labelledby="pantheon-${esc(g.id || "none")}">
   <header class="pantheon-head"><h2 id="pantheon-${esc(g.id || "none")}">${icon(g.id ? "sun" : "folder")}<span>${esc(g.name)}</span></h2><small>${members.length}</small></header>
   <div class="gallery pantheon"></div>
  </section>`,
          inner: { sel: ".gallery", items: members.map((e) => ({ key: e.id, html: this.card(e) })) },
        };
      });
  }
  empty(all, found) {
    const { kind, api, t } = this;
    // Quests that match are all under other tabs.
    if (kind === "quest" && found.length)
      return `<div class="empty">
  <span class="glyph">${icon(glyphs.quest)}</span>
  <h2>${esc(t("empty" + this.filter))}</h2>
  <p>${esc(t("emptyTabHint"))}</p></div>`;
    const starter = !all.length && mayManage(api.user) && kind === "achievement";
    const can = mayCreate(api.user, kind);
    const filtered = all.length > 0;
    const inFolder = filed.includes(kind) && this.folder !== "all" && !this.query && !this.favorites;
    return `<div class="empty">
  <span class="glyph">${icon(inFolder ? "folder-open" : glyphs[kind])}</span>
  <h2>${esc(inFolder ? this.tk("emptyFolder") : t(filtered ? "empty" : "none"))}</h2>
  <p>${esc(
    starter
      ? t("starterHint")
      : inFolder
        ? this.tk("emptyFolderHint")
        : filtered
          ? t("emptyHint")
          : can
            ? t("first" + kind)
            : t("waiting"),
  )}</p>
  <div class="row center">${
    starter
      ? btn("starter", t("start"), "plus", "primary")
      : filtered && !inFolder
        ? btn("reset", t("reset"))
        : can && !filtered
          ? btn("new", t("new" + kind), "plus", "primary")
          : ""
  }</div></div>`;
  }
  card(e) {
    if (sections.entities.includes(e.kind)) return this.figure(e);
    return { theory: () => this.ledger(e), quest: () => this.quest(e) }[e.kind]?.() ?? this.doc(e);
  }
  drag(e) {
    return mayEdit(this.api.user, e)
      ? `draggable="true" data-drag="${esc(e.id)}"`
      : "";
  }
  ribbon(e) {
    return this.saved.has(e.id)
      ? `<span class="ribbon" title="${esc(this.t("bookmarked"))}">${icon("bookmark")}</span>`
      : "";
  }
  figure(e) {
    const { t, api } = this;
    const sub = (summaries[e.kind] ?? [])
      .map((f) => e[f])
      .filter(Boolean)
      .join(" · ");
    return `<article class="figure ${e.dead ? "dead" : ""}" ${this.drag(e)}>
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    ${frame(e.image, e.title, api.route, "cover", cardSize(e.kind), e.thumbnail)}
    <span class="caption"><h2>${esc(e.title)}</h2>${e.kind === "pantheon" ? this.divine(e) : sub ? `<span class="sub">${esc(sub)}</span>` : ""}</span>
    ${e.kind === "npc" ? `<span class="mood ${e.relation}">${esc(t(e.relation))}</span>` : ""}
    ${e.dead ? `<span class="died" title="${esc(t("dead"))}">${icon("skull")}</span>` : ""}
   </button>${this.ribbon(e)}
  </article>`;
  }
  // A god or entity's card: its epithet, then its domains in one compact line.
  divine(e) {
    const domains = domainsOf(e.domains);
    return `${e.epithet ? `<span class="epithet">${esc(e.epithet)}</span>` : ""}${domains.length ? `<span class="domains">${domains.map((d) => `<span>${esc(d)}</span>`).join("")}</span>` : ""}`;
  }
  get manages() {
    return mayManage(this.api.user);
  }
  // An objective's state, ahead of the save while one is on its way.
  stateOf(e, o) {
    return this.pendingSteps.get(e.id + ":" + o.id)?.state ?? o.state;
  }
  progress(e) {
    return [e.objectives.filter((o) => this.stateOf(e, o) === "done").length, e.objectives.length];
  }
  quest(e) {
    const { t } = this;
    const [done, total] = this.progress(e);
    const { excerpt } = this.digests.of(e);
    const facts = ["giver", "reward"].filter((f) => e[f]).map((f) => `${t(f)}: ${e[f]}`);
    return `<article class="quest ${e.status}" ${this.drag(e)}>
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    <span class="progress">${total ? `<b>${done}/${total}</b><i style="--p:${Math.round((done * 100) / total)}%"></i>` : icon(glyphs.quest)}</span>
    <span class="copy">${mainTag(e, t)}<h2>${esc(e.title)}</h2>
    ${excerpt ? `<p>${esc(excerpt)}</p>` : ""}
    ${facts.length ? `<span class="meta">${esc(facts.join(" · "))}</span>` : ""}</span>
   </button>${this.pinButton(e)}${this.ribbon(e)}
  </article>`;
  }
  // The main quest is on everyone's tracker, so there is nothing to pin.
  pinButton(e) {
    if (!unfinished(e) || e.primary) return "";
    const on = this.pins.has(e.id);
    return btn("pin", this.t(on ? "unpin" : "pin"), "pin", "square " + (on ? "selected" : ""), e.id, `aria-pressed="${on}"`);
  }
  // Moves an objective on: open, done, failed, open. It shows at once, and clicks don't wait
  // for the save before them.
  async mark(id, objective) {
    const e = this.entry(id);
    const o = e?.objectives.find((x) => x.id === objective);
    if (!o || !this.manages) return;
    const key = id + ":" + objective;
    const next = { state: stepStates[(stepStates.indexOf(this.stateOf(e, o)) + 1) % stepStates.length] };
    this.pendingSteps.set(key, next);
    this.refresh();
    let failure;
    try {
      await this.api.send({ op: "objective", id, objective, state: next.state });
    } catch (err) {
      console.warn(ID, err);
      failure = err;
    }
    if (this.pendingSteps.get(key) === next) this.pendingSteps.delete(key);
    this.refresh();
    if (failure) this.toast(this.t(failure.message) || this.t("failed"));
  }
  // Adds an objective to the editor, after the given row or at the end.
  addStep(after) {
    const list = this.$("#panel .steps ol");
    const html = stepRow(null, this.t);
    if (after) after.insertAdjacentHTML("afterend", html);
    else list.insertAdjacentHTML("beforeend", html);
    (after?.nextElementSibling ?? list.lastElementChild).querySelector("input").focus();
    this.dirty = true;
  }
  ledger(e) {
    const { t } = this;
    return `<article class="ledger" ${this.drag(e)}>
   ${this.votes(e, "tall")}
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    <span class="line">${tags(e, t)}</span>
    <h2>${esc(e.title)}</h2>
    <p>${esc(this.digests.of(e).excerpt)}</p>
    <span class="meta">${esc(this.name(e.author))} · <time>${this.date(e.created)}</time> · ${icon("message-circle")} ${e.comments.length}</span>
   </button>${this.ribbon(e)}
  </article>`;
  }
  doc(e) {
    const { t, api } = this;
    const { excerpt, minutes, thumb } = this.digests.of(e);
    return `<article class="doc" ${this.drag(e)}>
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    <span class="copy"><h2>${esc(e.title)}</h2>
    <p>${esc(excerpt)}</p>
    <span class="meta">${esc(this.name(e.author))} · ${esc(t("minutes").replace("{n}", minutes))}</span></span>
    ${thumb ? `<span class="thumb">${picture(thumb, api.route, "", 240)}</span>` : ""}
   </button>${this.ribbon(e)}
  </article>`;
  }
  medal(e, players = this.players) {
    const { t, api } = this;
    const won = this.earned(e);
    return `<article class="medal ${won ? "won" : ""}" ${this.drag(e)} data-entry="${esc(e.id)}">
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    ${seal(e.image, api.route, "", cardSize(e.kind), e.thumbnail)}
    <span class="copy"><h2>${esc(e.title)}</h2><p>${esc(e.subtitle)}</p></span>
   </button>${this.ribbon(e)}
   <div class="holders">
    <div class="faces" role="group" aria-label="${esc(t("holders"))}">${players.map((u) => this.face(u, e, mayManage(api.user), 96)).join("") || (mayManage(api.user) ? `<small>${esc(t("noPlayers"))}</small>` : "")}</div>
    <span class="tally">${this.tally(e, players)}</span>
   </div>
  </article>`;
  }
  has(e, user) {
    const key = e.id + ":" + user;
    return this.pendingAwards.has(key)
      ? this.pendingAwards.get(key)
      : e.awards.some((a) => a.user === user);
  }
  tally(e, players = this.players) {
    return players.length
      ? `${players.filter((u) => this.has(e, u.id)).length}/${players.length}`
      : "";
  }
  // A player's character portrait, cropped to a circle. Lit when they hold the achievement.
  face(u, e, interactive = false, size = 0) {
    const { t } = this;
    const on = e ? this.has(e, u.id) : true;
    const award = e?.awards.find((a) => a.user === u.id);
    const label = e
      ? `${u.name}: ${t(on ? "hasIt" : "lacksIt")}${on && award ? " · " + this.date(award.at) : ""}${interactive ? " — " + t(on ? "clickRevoke" : "clickGrant") : ""}`
      : u.name;
    const inner = `<span class="monogram" aria-hidden="true">${esc(initials(u.name))}</span>${picture(this.api.face(u), this.api.route, "", size)}<span class="tick" aria-hidden="true">${icon("check")}</span>`;
    const style = `style="--tint:${this.api.tint(u)}"`;
    return interactive && e
      ? `<button type="button" class="face ${on ? "on" : ""}" data-act="toggle" data-id="${esc(e.id)}" data-user="${esc(u.id)}" aria-pressed="${on}" aria-label="${esc(label)}" title="${esc(label)}" ${style}>${inner}</button>`
      : `<span class="face ${e ? (on ? "on" : "") : "lit"}" role="img" aria-label="${esc(label)}" title="${esc(label)}" ${style}>${inner}</span>`;
  }
  async toggleAward(b) {
    const { id, user } = b.dataset;
    const e = this.entry(id);
    if (!e || !mayManage(this.api.user)) return;
    const key = id + ":" + user;
    const on = this.has(e, user);
    this.pendingAwards.set(key, !on);
    this.paint(id, user, true);
    try {
      await this.api.send({ op: on ? "revoke" : "award", id, players: [user] });
    } catch (err) {
      console.warn(ID, err);
      this.pendingAwards.delete(key);
      this.paint(id, user, false);
      this.toast(this.t(err.message) || this.t("failed"));
      return;
    }
    if (this.pendingAwards.get(key) === !on) this.pendingAwards.delete(key);
    this.paint(id, user, this.pendingAwards.has(key));
  }
  paint(id, user, pending) {
    const e = this.entry(id),
      u = this.api.users().find((x) => x.id === user);
    if (!e || !u) return;
    const tmp = document.createElement("template");
    tmp.innerHTML = this.face(u, e, true);
    const fresh = tmp.content.firstElementChild;
    for (const b of this.root.querySelectorAll(
      `.face[data-id="${CSS.escape(id)}"][data-user="${CSS.escape(user)}"]`,
    )) {
      b.className = fresh.className;
      b.classList.toggle("pending", pending);
      for (const a of ["aria-pressed", "aria-label", "title"])
        b.setAttribute(a, fresh.getAttribute(a));
    }
    for (const tally of this.root.querySelectorAll(
      `[data-entry="${CSS.escape(id)}"] .tally`,
    ))
      tally.textContent = this.tally(e);
  }
  votes(e, style = "") {
    const on = e.votes.includes(this.api.user.id);
    const label = `${this.t(on ? "unvote" : "vote")} (${e.votes.length})`;
    return `<button type="button" class="vote ${style} ${on ? "selected" : ""}" data-act="vote" data-id="${esc(e.id)}" aria-pressed="${on}" aria-label="${esc(label)}" title="${esc(label)}">${icon("chevron-up")}<b>${e.votes.length}</b></button>`;
  }

  panel(mode, title, html, e, cls = "", head = "", sub = "") {
    const panel = this.$("#panel");
    // The same page drawn again, such as an entry someone else just changed.
    const again = this.mode === mode && this.active === e?.id && !panel.hidden;
    const draft = this.$("#comment")?.value;
    this.mode = mode;
    this.dirty = false;
    this.active = e?.id;
    this.revision = e?.revision;
    this.$("#page").inert = true;
    panel.hidden = false;
    const backTo = mode === "detail" && this.trail.length ? this.entry(this.trail.at(-1)) : null;
    const markup = `<section role="dialog" aria-modal="true" aria-label="${esc(title)}" class="sheet ${cls}">
   <div class="sheet-head">${backTo ? btn("close", this.t("backTo") + " " + backTo.title, "arrow-left", "square") : ""}${sub ? `<div class="titles"><h2>${esc(title)}</h2><p class="epithet">${esc(sub)}</p></div>` : `<h2>${esc(title)}</h2>`}<div class="row end">${head}${btn("close", this.t("close"), "x", "square")}</div></div>
   <div class="sheet-body">${html}</div></section>`;
    this.keepFocus(() => {
      // Forms hold what the reader typed, so only an entry's page may be left as it is.
      if (mode !== "detail") forget(panel);
      const scroll = again ? this.$(".sheet-body").scrollTop : 0;
      if (!fill(panel, markup)) return;
      const comment = this.$("#comment");
      if (comment && draft) comment.value = draft;
      this.$(".sheet-body").scrollTop = scroll;
    });
    if (again && this.root.activeElement) return;
    (
      panel.querySelector(".sheet-body input:not([type=hidden]):not([type=file]):enabled") ||
      panel.querySelector(".sheet-head button")
    )?.focus({ preventScroll: true });
  }
  actions(name = "save") {
    return `<div class="row end actions">${btn("close", this.t("cancel"), "", "ghost")}<button class="primary" type="submit">${esc(this.t(name))}</button></div>`;
  }
  edit(e) {
    const { t, api } = this;
    const kind = e?.kind ?? this.kind;
    this.editKind = kind;
    this.coverThumb = e?.thumbnail ?? "";
    const folders = filed.includes(kind)
      ? Object.assign(this.folders(kind), {
          selected: ["all", "none"].includes(this.folder) ? "" : this.folder,
        })
      : null;
    // Journal managers may assign authorship on creation and on edit.
    const authors = mayManage(api.user)
      ? Object.assign(
          api.users().filter((u) => mayAuthor(u, kind)),
          { selected: e?.author ?? api.user.id },
        )
      : null;
    // An author whose account is gone stays chosen until another author is chosen.
    if (authors && !authors.some((u) => u.id === authors.selected))
      authors.push({ id: authors.selected, name: this.name(authors.selected) });
    this.panel(
      "edit",
      e ? t("editing") + " " + e.title : t("new" + kind),
      `<form class="editor">${form(kind, e, (key) => this.tk(key, kind), api.route, folders, authors)}${this.actions()}</form>`,
      e,
      "wide",
    );
    cropButton(this);
  }
  folderForm(folder) {
    const { t } = this;
    this.editFolder = folder;
    this.panel(
      "folder",
      folder
        ? this.tk("renameFolder")
        : t("newFolder:" + this.kind) || t("newFolder") + " · " + t(plural(this.kind)),
      `<form><label class="field">${esc(this.tk("folderName"))}<input name="name" required maxlength="60" value="${esc(folder?.name)}" autocomplete="off"></label>${this.actions(folder ? "save" : "create")}</form>`,
      null,
      "narrow",
    );
  }
  detail(e, push = false) {
    const { api, t } = this,
      user = api.user;
    if (push && this.mode === "detail" && this.active && this.active !== e.id)
      this.trail.push(this.active);
    const can = mayEdit(user, e);
    const saved = this.saved.has(e.id);
    const head = `${btn("bookmark", t(saved ? "unbookmark" : "bookmark"), "bookmark", "square " + (saved ? "selected" : ""), e.id, `aria-pressed="${saved}"`)}${e.kind === "quest" ? this.pinButton(e) : ""}${can ? btn("edit", t("edit"), "pencil", "square", e.id) + btn("delete", t("remove"), "trash-2", "square danger", e.id) : ""}`;
    const byline = `<p class="byline">${esc(t("recorded"))} ${esc(this.name(e.author))} · <time>${this.date(e.created)}</time>${e.body ? " · " + esc(t("minutes").replace("{n}", minutes(e.body))) : ""}</p>`;
    const move =
      filed.includes(e.kind) && mayEdit(user, e)
        ? `<div class="field inline move"><span>${esc(this.tk("folder", e.kind))}</span>${menu({
            id: "move",
            label: this.tk("folder", e.kind),
            value: this.folderOf(e),
            items: [
              { value: "", label: this.tk("unfiled", e.kind), icon: "folder" },
              ...this.folders(e.kind).map((f) => ({ value: f.id, label: f.name, icon: "folder" })),
            ],
          })}</div>`
        : "";
    // Everyone who may not change a prelude is told who may.
    const owner = api.users().find((u) => u.id === e.author);
    const locked =
      e.kind === "prelude" && !can
        ? `<p class="locked">${icon("lock")}<span>${esc(
            owner && !owner.isGM && mayEdit(owner, e)
              ? t("readOnly").replace("{author}", owner.name)
              : t("readOnlyGM"),
          )}</span></p>`
        : "";
    let html, cls;
    if (e.kind === "achievement") {
      cls = "trophy";
      html = `<div class="trophy-head">${seal(e.image, api.route, "big")}<p class="lede">${esc(e.subtitle)}</p></div>
   <h3>${esc(t("holders"))}</h3>
   <div class="faces large" role="group" aria-label="${esc(t("holders"))}" data-entry="${esc(e.id)}">${this.players.map((u) => this.face(u, e, mayManage(user))).join("") || `<small>${esc(t("noPlayers"))}</small>`}</div>
   ${mayManage(user) && this.players.length ? `<small class="hint">${esc(t("toggleHint"))}</small>` : ""}
   <ul class="awards">${e.awards.map((a) => `<li>${icon("award")}<b>${esc(this.name(a.user))}</b><time>${this.date(a.at)}</time><small>${esc(t("by"))} ${esc(this.name(a.by))}</small></li>`).join("")}</ul>
   ${byline}`;
    } else if (sections.entities.includes(e.kind)) {
      cls = "dossier-sheet";
      // A god's epithet and domains sit under its name; text from the retired
      // "deities" field stays in view until the entry is edited.
      const shown = fields[e.kind].filter(
        (f) => f !== "notes" && !(e.kind === "pantheon" && ["epithet", "domains"].includes(f)),
      );
      const facts = [...shown, ...(e.kind === "pantheon" ? ["deities"] : [])]
        .filter((f) => typeof e[f] === "string" && e[f].trim())
        .map((f) => `<div><dt>${esc(t(f))}</dt><dd>${esc(e[f])}</dd></div>`)
        .join("");
      // Those who may move the entry see its pantheon in the menu beside the picture.
      const pantheon = !move && this.api.folders().find((f) => f.id === this.folderOf(e));
      const domains = e.kind === "pantheon" ? domainsOf(e.domains) : [];
      const divine =
        pantheon || domains.length
          ? `<div class="divine">${pantheon ? `<p class="of">${icon("sun")}<span>${esc(this.tk("folder", e.kind))}</span><b>${esc(pantheon.name)}</b></p>` : ""}${domains.length ? `<ul class="line" aria-label="${esc(t("domains"))}">${domains.map((d) => `<li class="tag">${esc(d)}</li>`).join("")}</ul>` : ""}</div>`
          : "";
      html = `<div class="dossier ${e.kind}">
    <aside>
     ${e.image ? `<button type="button" class="zoom" data-act="zoom" data-id="${esc(e.image)}" aria-label="${esc(t("enlarge"))}">${frame(e.image, e.title, api.route, "portrait " + e.kind)}</button>` : frame("", e.title, api.route, "portrait " + e.kind)}
     ${e.kind === "npc" ? `<div class="row">${tags(e, t)}</div>` : ""}
     ${facts ? `<dl class="facts">${facts}</dl>` : ""}
     ${move}
    </aside>
    <div class="reading">${e.kind === "pantheon" ? divine : ""}${e.notes ? `<div class="prose">${prose(e.notes, api.route, this.resolve)}</div>` : `<p class="muted">${esc(t("noNotes"))}</p>`}${byline}</div>
   </div>`;
    } else if (e.kind === "quest") {
      cls = "reading-sheet quest-sheet";
      const [done, total] = this.progress(e);
      const facts = ["giver", "reward"]
        .filter((f) => e[f])
        .map((f) => `<div><dt>${esc(t(f))}</dt><dd>${esc(e[f])}</dd></div>`)
        .join("");
      html = `<article class="reading">
    ${byline}
    ${
      can
        ? `<div class="row">${segmented("questStatus", t("questStatus"), questStates.map((s) => ({ value: s, label: t("quest" + s) })), e.status)}
     ${e.status === "active" ? btn("primary", t(e.primary ? "unsetPrimary" : "setPrimary"), "star", "chip " + (e.primary ? "selected" : ""), e.id, `aria-pressed="${e.primary}"`) : ""}</div>`
        : `<div class="row">${tags(e, t)}</div>`
    }
    ${facts ? `<dl class="facts">${facts}</dl>` : ""}
    <div class="objectives-head"><h3>${esc(t("objectives"))}</h3>${total ? `<span class="count">${done}/${total}</span>` : ""}</div>
    ${total ? steps(e, this, t) + (can ? `<small class="hint">${esc(t("stepHint"))}</small>` : "") : `<p class="muted">${esc(t("noObjectives"))}</p>`}
    ${e.notes ? `<h3>${esc(this.tk("notes", "quest"))}</h3><div class="prose">${prose(e.notes, api.route, this.resolve)}</div>` : ""}
   </article>
   ${move ? `<div class="row meta-row">${move}</div>` : ""}`;
    } else {
      cls = "reading-sheet";
      html = `<article class="reading">
    ${byline}${locked}
    ${e.kind === "theory" ? `<div class="row">${tags(e, t)}</div>` : ""}
    ${e.kind === "theory" && heats.includes(e.heat) ? `<p class="heat-note ${e.heat}">${icon(heatGlyphs[e.heat])}<b>${esc(t(e.heat))}</b><span>${esc(t(e.heat + "Hint"))}</span></p>` : ""}
    <div class="prose">${prose(e.body, api.route, this.resolve)}</div>
   </article>
   ${move ? `<div class="row meta-row">${move}</div>` : ""}
   ${
     e.kind === "theory"
       ? `<div class="row verdict-row">${this.votes(e)}</div>
   ${
     mayManage(user)
       ? `<section class="judge" aria-label="${esc(t("gmCall"))}"><p class="group">${esc(t("gmCall"))}</p>
    <div class="control"><span>${esc(t("status"))}</span>${segmented("verdict", t("status"), states.map((s) => ({ value: s, label: t(s) })), e.status)}</div>
    <div class="control"><span>${esc(t("heat"))}</span>${segmented("heat", t("heat"), [{ value: "", label: t("noHeat") }, ...heats.map((h) => ({ value: h, label: t(h), icon: heatGlyphs[h] }))], e.heat ?? "")}</div>
   </section>`
       : ""
   }
   <section class="discussion"><h3>${esc(t("comments"))} <span class="count">${e.comments.length}</span></h3>
    ${e.comments.map((c) => `<div class="comment"><div class="row"><b>${esc(this.name(c.author))}</b><time>${this.date(c.at)}</time>${mayManage(user) || c.author === user.id ? btn("removeComment", t("remove"), "trash-2", "square danger", c.id) : ""}</div><p>${esc(c.text)}</p></div>`).join("")}
    <form class="reply"><textarea required id="comment" name="text" maxlength="2000" placeholder="${esc(t("comment"))}" aria-label="${esc(t("comment"))}"></textarea><button type="submit" class="primary">${esc(t("post"))}</button></form>
   </section>`
       : ""
   }`;
    }
    this.panel("detail", e.title, html, e, "wide " + cls, head, e.kind === "pantheon" ? e.epithet : "");
    this.dirty = Boolean(this.$("#comment")?.value);
  }
  settings() {
    const { api, t } = this;
    this.panel(
      "settings",
      t("settings"),
      `<div class="field"><span>${esc(t("language"))}</span>${menu({
        id: "language",
        label: t("language"),
        value: api.language(),
        items: [
          { value: "auto", label: t("auto") },
          { value: "en", label: "English" },
          { value: "pt-BR", label: "Português (Brasil)" },
        ],
      })}</div>
   <div class="field"><span>${esc(t("readingFont"))}</span>${menu({
        id: "readingFont",
        label: t("readingFont"),
        value: api.preference("readingFont"),
        items: [
          { value: "serif", label: t("fontSerif") },
          { value: "sans", label: t("fontSans") },
        ],
      })}</div>
   <div class="field"><span>${esc(t("textSize"))}</span>${menu({
        id: "textSize",
        label: t("textSize"),
        value: api.preference("textSize"),
        items: [
          { value: "normal", label: t("sizeNormal") },
          { value: "large", label: t("sizeLarge") },
          { value: "xlarge", label: t("sizeXlarge") },
        ],
      })}</div>
   <div class="field"><span>${esc(t("questTracker"))}</span>${menu({
        id: "questTracker",
        label: t("questTracker"),
        value: api.preference("questTracker"),
        items: [
          { value: "on", label: t("trackerOn") },
          { value: "off", label: t("trackerOff") },
        ],
      })}</div>
   ${mayManage(api.user) ? `<div class="stack"><p class="group">${esc(t("journalTools"))}</p>${btn("export", t("export"), "download")}<small>${esc(t("exportHint"))}</small></div>` : ""}`,
      null,
      "narrow",
    );
  }
  picker(insert) {
    const { api, t } = this;
    const upload = api.user.can("FILES_UPLOAD"),
      browse = api.user.can("FILES_BROWSE");
    this.insert = insert;
    const picker = this.$("#picker");
    this.$("#panel").inert = true;
    picker.hidden = false;
    picker.innerHTML = `<section role="dialog" aria-label="${esc(t("choose"))}" class="sheet">
   <div class="sheet-head"><h2>${esc(t("choose"))}</h2><div class="row end">${btn("close", t("close"), "x", "square")}</div></div>
   <div class="sheet-body">
   <div class="row">${btn("upload", t("upload"), "upload", "", "", upload ? "" : "disabled")}${btn("browse", t("icons"), "library", "", "icons", browse ? "" : "disabled")}
    <input type="file" id="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,image/avif"></div>
    ${upload && browse ? "" : `<small>${upload ? "" : esc(t("uploadAccess"))} ${browse ? "" : esc(t("browseAccess"))}</small>`}
    ${insert ? `<label class="field">${esc(t("caption"))}<input id="caption" maxlength="160"></label>` : ""}
    <form class="row path"><label class="field">${esc(t(mayManage(api.user) ? "localOrWeb" : "local"))}<input name="path" placeholder="${mayManage(api.user) ? "icons/… · https://…" : "icons/…"}" maxlength="512" required autocomplete="off"></label><button type="submit">${esc(t("use"))}</button></form></div></section>`;
    picker.querySelector(".sheet-body button").focus();
  }
  // Existing files are chosen in Foundry's own file browser, which each host adapts to its
  // storage. The journal steps aside while it is open and comes back with the form as it was.
  async browse() {
    const current = this.insert ? "" : (this.$("#panel [name=image]")?.value ?? "");
    const focus = this.root.activeElement;
    this.away = true;
    this.win.close();
    let path;
    try {
      path = await this.api.pick(webImage(current) ? "" : current);
    } finally {
      this.away = false;
      this.win.showModal();
      if (focus?.isConnected) focus.focus({ preventScroll: true });
    }
    if (path) this.choose(path);
  }
  hidePicker() {
    this.$("#picker").hidden = true;
    this.$("#picker").replaceChildren();
    this.$("#panel").inert = false;
    this.$("#panel button").focus({ preventScroll: true });
  }
  zoom(path) {
    const viewer = this.$("#viewer");
    viewer.hidden = false;
    viewer.innerHTML = `${btn("close", this.t("close"), "x", "square")}${picture(path, this.api.route)}`;
    viewer.querySelector("button").focus();
  }
  hideViewer() {
    this.$("#viewer").hidden = true;
    this.$("#viewer").replaceChildren();
    this.$("#panel .zoom")?.focus({ preventScroll: true });
  }
  choose(path, thumbnail = "") {
    // GMs and trusted players may also type a web address; players only one on the world's own
    // storage. Addresses the host's upload or file browser returned are the GM's to check.
    if (path !== "" && !safeImage(path)) throw Error("invalid");
    if (
      webImage(path) &&
      !mayManage(this.api.user) &&
      !this.api.hosted(path) &&
      !this.api.hosts().includes(originOf(path))
    )
      throw Error("remote");
    const caption = this.$("#caption")?.value.replaceAll("]", "");
    if (!this.$("#picker").hidden) this.hidePicker();
    if (this.insert) {
      const area = this.$("[data-rich]");
      area.setRangeText(
        `\n![${caption ?? ""}](${path})\n`,
        area.selectionStart,
        area.selectionEnd,
        "end",
      );
      area.focus();
    } else {
      this.coverThumb = thumbnail;
      this.$("[name=image]").value = path;
      this.$("#current").innerHTML =
        this.editKind === "achievement"
          ? seal(path, this.api.route, "big")
          : frame(path, this.$("[name=title]").value, this.api.route);
      cropButton(this);
    }
    this.dirty = true;
  }

  async submit(form) {
    const data = new FormData(form);
    if (form.closest("#picker")) return this.choose(data.get("path"));
    const id = this.active;
    if (this.mode === "folder") {
      const folder = this.editFolder;
      await this.save(
        folder
          ? { op: "renameFolder", id: folder.id, name: data.get("name") }
          : { op: "folder", kind: this.kind, name: data.get("name") },
        true,
      );
      return;
    }
    if (this.mode === "detail") {
      await this.save({ op: "comment", id, text: data.get("text") });
      this.$("#comment").value = "";
      this.dirty = false;
      this.$("#comment").focus();
      return;
    }
    const values = Object.fromEntries(data);
    values.dead = data.has("dead");
    if (values.image && this.coverThumb) values.thumbnail = this.coverThumb;
    if (this.editKind === "quest") {
      delete values.objective;
      values.objectives = [...form.querySelectorAll("[name=objective]")]
        .filter((input) => input.value.trim())
        .map((input) => ({ id: input.dataset.step, text: input.value }));
    }
    this.creating = !id;
    try {
      await this.save(
        {
          op: id ? "edit" : "create",
          kind: this.editKind,
          id,
          data: values,
          revision: this.revision,
        },
        true,
      );
      if (!id) {
        this.$("#page").scrollTop = 0;
        this.refresh();
      }
    } finally {
      this.creating = false;
    }
  }
  async click(action, id, b) {
    const { api, t } = this;
    const e = this.entry(id);
    switch (action) {
      case "close":
        this.busy = false;
        return this.back();
      case "settings":
        return this.settings();
      case "kind":
        this.$("#page").scrollTop = 0;
        // The selected kind's own entry in the index means "all its folders".
        if (id === this.kind && this.folder !== "all") this.folder = "all";
        else {
          this.kind = id;
          this.reset();
        }
        break;
      case "folder":
        this.folder = id;
        this.$("#page").scrollTop = 0;
        break;
      case "newFolder":
        return this.folderForm(null);
      case "renameFolder":
        return this.folderForm(api.folders().find((f) => f.id === id));
      case "removeFolder":
        if (window.confirm(this.tk("removeFolderSure"))) {
          await this.save({ op: "removeFolder", id });
          this.folder = "all";
        }
        break;
      case "person":
        this.person = id;
        break;
      case "reset":
        this.reset();
        break;
      case "filter":
        this.filter = id;
        break;
      case "favorites":
        this.favorites = !this.favorites;
        break;
      case "bookmark":
        if (this.saved.has(id)) this.saved.delete(id);
        else this.saved.add(id);
        this.store("bookmarks", [...this.saved]);
        if (this.mode === "detail" && e) return this.detail(e);
        break;
      case "pin":
        if (!this.pins.delete(id)) this.pins.add(id);
        this.store("pins", [...this.pins]);
        this.tracker.draw();
        if (this.mode === "detail" && e) return this.detail(e);
        break;
      case "primary":
        return this.save({ op: "primary", id, primary: !e.primary });
      case "questStatus":
        if (b.getAttribute("aria-pressed") === "true") return;
        this.finishing = this.active;
        try {
          await this.save({ op: "questStatus", id: this.active, status: id });
        } finally {
          this.finishing = null;
        }
        return;
      case "addStep":
        return this.addStep();
      case "stepUp":
      case "stepDown":
      case "stepOut": {
        const row = b.closest(".step");
        const near = action === "stepUp" ? row.previousElementSibling : row.nextElementSibling;
        if (action === "stepOut") {
          const next = near ?? row.previousElementSibling;
          (next?.querySelector("input") ?? this.$("[data-act=addStep]")).focus();
          row.remove();
        } else if (near) {
          near[action === "stepUp" ? "before" : "after"](row);
          b.focus();
          // At either end the arrow is gone.
          if (this.root.activeElement !== b) row.querySelector("input").focus();
        }
        this.dirty = true;
        return;
      }
      case "new":
        return this.edit();
      case "starter":
        return this.save({
          op: "starter",
          data: templates(api.locale()).map(([title, subtitle]) => ({
            title,
            subtitle,
          })),
        });
      case "edit":
        if (!e) throw Error("missing");
        // A page drawn before the author changed may still show the button.
        if (!mayEdit(api.user, e)) {
          this.detail(e);
          throw Error("forbidden");
        }
        return this.edit(e);
      case "detail":
        return e && this.detail(e, true);
      case "vote":
        return this.save({ op: "vote", id });
      case "verdict":
      case "heat":
        if (b.getAttribute("aria-pressed") === "true") return;
        return this.save(
          action === "verdict"
            ? { op: "status", id: this.active, status: id }
            : { op: "heat", id: this.active, heat: id },
        );
      case "delete":
        if (window.confirm(t("sure")))
          await this.save({ op: "delete", id, revision: this.revision }, true);
        return;
      case "removeComment":
        if (window.confirm(t("sure")))
          await this.save({
            op: "removeComment",
            id: this.active,
            comment: id,
          });
        return;
      case "zoom":
        return this.zoom(id);
      case "noImage":
        this.insert = false;
        return this.choose("");
      case "insert":
      case "image":
        return this.picker(action === "insert");
      case "upload":
        return this.$("#file").click();
      case "browse":
        return this.browse();
      case "bold":
      case "italic":
      case "heading":
      case "list": {
        const area = this.$("[data-rich]"),
          start = area.selectionStart,
          end = area.selectionEnd;
        const mark = { bold: "**", italic: "*", heading: "## ", list: "• " }[action];
        const block = ["heading", "list"].includes(action);
        const lineStart = area.value.lastIndexOf("\n", start - 1) + 1;
        if (block) area.setRangeText(mark, lineStart, lineStart);
        else area.setRangeText(mark + area.value.slice(start, end) + mark, start, end);
        area.focus();
        area.setSelectionRange(start + mark.length, end + mark.length);
        this.dirty = true;
        return;
      }
      case "preview": {
        const area = this.$("[data-rich]"),
          preview = this.$("#preview");
        area.closest("label").hidden = !area.closest("label").hidden;
        const showing = area.closest("label").hidden;
        preview.hidden = !showing;
        preview.innerHTML = prose(area.value, api.route, this.resolve);
        for (const tool of this.root.querySelectorAll(".tools button"))
          if (tool !== b) tool.disabled = showing;
        b.querySelector("span").textContent = t(showing ? "write" : "preview");
        return;
      }
      case "export": {
        if (!mayManage(api.user)) throw Error("forbidden");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob(
            [JSON.stringify({ entries: api.entries(), folders: api.folders() }, null, 2)],
            { type: "application/json" },
          ),
        );
        link.download = ID + ".json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
        return;
      }
    }
    this.draw();
  }
}
