import {
  ID,
  fields,
  filed,
  mayCreate,
  mayEdit,
  mayFolder,
  relic,
  relations,
  sections,
  states,
  heats,
  validImage,
  remoteImage,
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
  plain,
  firstImage,
  minutes,
  glyphs,
  plural,
  sectionOf,
  form,
  swatches,
  tags,
  domainsOf,
} from "./render.js";
import {
  build,
  chunks,
  defaultFolder,
  dropped,
  guess,
  readFiles,
  survey,
  targets,
} from "./import.js";
import { cropButton, openCropper } from "./cropper.js";

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
const summaries = {
  npc: ["occupation", "affiliation"],
  faction: ["base", "leader"],
  pantheon: ["epithet", "domains"],
  place: ["region"],
};

export class Journal {
  constructor(api) {
    this.api = api;
    this.t = api.t;
    // Some words change with the kind: for gods and entities, a folder is a pantheon.
    this.tk = (key, kind = this.kind) => this.t(key + ":" + kind) || this.t(key);
    this.kind = "achievement";
    this.trail = [];
    this.pendingAwards = new Map();
    this.reset();
    this.saved = new Set(this.read("bookmarks"));
    const host = document.createElement("div");
    host.id = ID;
    document.body.append(host);
    this.root = host.attachShadow({ mode: "open" });
    const assets = api.route("modules/" + ID) + "/";
    this.root.addEventListener(
      "error",
      (event) => {
        const img = event.target;
        if (img.tagName !== "IMG" || img.dataset.fallback) return;
        // Portraits fall back to the monogram underneath.
        if (img.closest(".frame, .face")) return img.remove();
        img.dataset.fallback = "true";
        img.classList.add("relic");
        img.src = api.route(relic(1));
      },
      true,
    );
    for (const [family, weight, style = "normal"] of [
      ["cinzel", 600],
      ["source-sans-3", 400],
      ["source-sans-3", 600],
      ["eb-garamond", 400],
      ["eb-garamond", 400, "italic"],
      ["eb-garamond", 600],
    ]) {
      const font = new FontFace(
        "dn-" + family,
        `url("${assets}assets/${family}-latin-${weight}-${style}.woff2")`,
        { weight: String(weight), style },
      );
      document.fonts.add(font);
      font.load().catch(console.warn);
    }
    this.root.innerHTML = `<link rel="stylesheet" href="${esc(assets)}styles/journal.css"><link rel="stylesheet" href="${esc(assets)}styles/cropper.css"><dialog aria-label="Domus Nobilium"><div id="page"></div><div id="panel" hidden></div><div id="picker" hidden></div><div id="cropper" hidden></div><div id="viewer" hidden></div><div id="pending" role="status"></div><div class="alerts" role="status"></div></dialog><div class="alerts" role="status"></div>`;
    this.$ = (sel) => this.root.querySelector(sel);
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
      if (this.mode !== "import" && event.target.closest("#panel form"))
        this.dirty = true;
    });
    this.win.addEventListener("change", (event) => {
      const { id, value, files, name } = event.target;
      if (["filter", "sort"].includes(id)) {
        this[id] = value;
        this.draw();
        this.$("#" + id)?.parentElement.querySelector(".menu-button").focus({ preventScroll: true });
      }
      if (id === "language")
        this.run(async () => {
          await api.setLanguage(value);
          this.settings();
          this.draw();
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
      if (["importDir", "importFiles"].includes(id) && files.length)
        this.run(() =>
          this.loadFiles(
            [...files].map((file) => ({
              file,
              path: file.webkitRelativePath || file.name,
            })),
          ),
        );
      if (id === "hidden") {
        this.imp.hidden = event.target.checked;
        this.readPlan();
        this.showImport();
      }
      if (name?.startsWith("target:")) {
        this.readPlan();
        const row = event.target.closest("tr");
        row.classList.toggle("off", value === "skip");
        row.querySelector('input[name^="folder:"]').disabled = value === "skip";
        this.$("#importSummary").innerHTML = this.planSummary();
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
    // Cards can be dragged onto a folder in the index.
    this.win.addEventListener("dragstart", (event) => {
      const card = event.target.closest?.("[data-drag]");
      if (!card) return;
      this.dragging = card.dataset.drag;
      event.dataTransfer.setData("text/plain", card.querySelector("h2")?.textContent ?? "");
      event.dataTransfer.effectAllowed = "move";
      this.$("#page").classList.add("dragging");
    });
    this.win.addEventListener("dragend", () => this.endDrag());
    this.win.addEventListener("dragover", (event) => {
      const target = event.target.closest?.(this.dragging ? "[data-drop]" : ".dropzone");
      if (!target || (!this.dragging && !event.dataTransfer.types.includes("Files")))
        return;
      event.preventDefault();
      event.dataTransfer.dropEffect = this.dragging ? "move" : "copy";
      this.root.querySelectorAll(".over").forEach((n) => n !== target && n.classList.remove("over"));
      target.classList.add("over");
    });
    this.win.addEventListener("dragleave", (event) => {
      if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget))
        this.root.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
    });
    this.win.addEventListener("drop", (event) => {
      const id = this.dragging;
      const target = event.target.closest?.(id ? "[data-drop]" : ".dropzone");
      this.endDrag();
      if (!target) return;
      event.preventDefault();
      if (id)
        this.run(() => this.save({ op: "move", ids: [id], folder: target.dataset.drop }));
      else {
        const files = dropped(event.dataTransfer);
        this.run(async () => this.loadFiles(await files));
      }
    });
    // Foundry listens on the window. Shadow DOM retargets input events to the host.
    window.addEventListener(
      "keydown",
      (event) => {
        if (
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
    // Open menus float over everything; anything that moves their trigger closes them.
    this.win.addEventListener(
      "scroll",
      (event) => {
        if (this.menuOpen && !event.target.closest?.(".menu-list")) this.closeMenu();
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
  endDrag() {
    this.dragging = null;
    this.$("#page").classList.remove("dragging");
    this.root.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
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
      filter: "all",
      folder: "all",
      person: this.api.user.isGM ? "party" : this.api.user.id,
      sort: this.kind === "theory" ? "popular" : "title",
      favorites: false,
    });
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
    return new Date(at).toLocaleDateString(this.api.locale(), {
      dateStyle: "medium",
    });
  }
  entry(id) {
    return this.api.entries().find((e) => e.id === id);
  }
  folders(kind = this.kind) {
    return this.api
      .folders()
      .filter((f) => f.kind === kind)
      .sort((a, b) =>
        a.name.localeCompare(b.name, this.api.locale(), {
          numeric: true,
          sensitivity: "base",
        }),
      );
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
    if (!this.win.open) {
      this.draw();
      this.win.showModal();
    }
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
    this.mode = null;
    this.dirty = false;
    this.active = null;
    this.trail = [];
    this.$("#panel").hidden = true;
    this.$("#panel").replaceChildren();
    this.$("#page").inert = false;
    this.draw();
    [...this.root.querySelectorAll(".rail .selected")]
      .find((n) => n.offsetWidth)
      ?.focus({ preventScroll: true });
  }
  toast(text, path = "") {
    const node = document.createElement("div");
    const [lead, ...rest] = String(text).split("\n");
    node.innerHTML =
      picture(path, this.api.route) +
      `<span>${rest.length ? `<small>${esc(lead)}</small><b>${esc(rest.join(" "))}</b>` : esc(lead)}</span>`;
    this.root.querySelectorAll(".alerts")[this.win.open ? 0 : 1].append(node);
    setTimeout(() => node.remove(), path ? 6500 : 3500);
  }
  refresh() {
    const seen = new Set(this.read("seen"));
    for (const e of this.api.entries()) {
      if (e.kind !== "achievement") continue;
      const mine = e.awards.some((a) => a.user === this.api.user.id);
      // A revoked achievement notifies again if it is granted later.
      if (!mine) seen.delete(e.id);
      if (!mine || seen.has(e.id)) continue;
      seen.add(e.id);
      this.toast(this.t("unlocked") + "\n" + e.title, e.image);
    }
    this.store("seen", [...seen]);
    if (!this.win.open) return;
    this.draw();
    if (this.mode === "detail" && !this.busy) {
      const e = this.entry(this.active);
      if (e) this.detail(e);
      else this.clear();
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
      const message = this.tk(err.message) || this.t("failed");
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
  draw() {
    const { kind, t, api } = this;
    const page = this.$("#page");
    const y = page.scrollTop;
    const focused = this.root.activeElement?.id === "search";
    const folder = this.api.folders().find((f) => f.id === this.folder);
    const count = api.entries().filter((e) => e.kind === kind).length;
    page.innerHTML = `<div class="shell">
  <aside class="rail">${this.rail()}</aside>
  <main>
   <header class="top">
    <div class="heading">
     ${kind === "achievement" ? "" : `<p class="eyebrow">${esc(t(sectionOf(kind)))}${folder ? ` <span aria-hidden="true">/</span> ${esc(t(plural(kind)))}` : ""}</p>`}
     <div class="title-row"><h1>${esc(folder ? folder.name : t(plural(kind)))}</h1><span class="count">${count && !folder ? count : ""}</span>
      ${folder && mayFolder(api.user, folder) ? btn("renameFolder", this.tk("renameFolder"), "pencil", "ghost small", folder.id) + btn("removeFolder", this.tk("removeFolder"), "trash-2", "ghost small danger", folder.id) : ""}</div>
     <p class="lede">${esc(t("about" + kind + (api.user.isGM && kind === "achievement" ? "GM" : "")))}</p>
    </div>
    <div class="row end top-actions">
     ${api.user.isGM ? btn("import", t("import"), "folder-input", "ghost") : ""}
     ${btn("settings", t("settings"), "settings", "square")}${btn("close", t("close"), "x", "square")}
    </div>
   </header>
   ${api.online() ? "" : `<p class="notice" role="status">${icon("triangle-alert")} ${esc(t("offline"))}</p>`}
   ${kind === "achievement" ? this.roster() : ""}
   ${this.toolbar()}
   <div id="list"></div>
  </main></div>`;
    this.list();
    page.scrollTop = y;
    if (focused) this.$("#search").focus({ preventScroll: true });
  }
  rail() {
    const { t, kind, api } = this;
    const entries = api.entries();
    const item = (k) => {
      const all = entries.filter((e) => e.kind === k);
      const n =
        k === "achievement"
          ? `${all.filter((e) => this.earned(e)).length}/${all.length}`
          : all.length;
      // Each filed kind owns its folders: they open as a branch under that kind.
      const tree = k === kind && filed.includes(k);
      const state = k !== kind ? "" : !tree || this.folder === "all" ? "selected" : "parent";
      return `<button type="button" class="kind ${state}" data-act="kind" data-id="${k}" ${k === kind ? 'aria-current="page"' : ""}>${icon(glyphs[k])}<span>${esc(t(plural(k)))}</span><small>${n || ""}</small></button>${tree ? this.tree("branch") : ""}`;
    };
    const group = (s) =>
      `<p class="group" aria-hidden="true">${esc(t(s))}</p>${sections[s].map(item).join("")}`;
    return `<div class="crest">${icon("crown")}<span>Domus Nobilium</span></div>
  <nav aria-label="${esc(t("index"))}">${item("achievement")}${group("entities")}${group("lore")}</nav>
  ${filed.includes(kind) ? this.tree("strip") : ""}`;
  }
  // Folders of the selected kind: a branch in the index, or a chip row on narrow screens.
  tree(style) {
    const { t, kind, api } = this;
    const folders = this.folders();
    const ofKind = api.entries().filter((e) => e.kind === kind);
    const unfiled = ofKind.filter((e) => !this.folderOf(e)).length;
    const name = this.tk("foldersOf").replace("{kind}", t(plural(kind)));
    const row = (id, label, glyph, n, drop) =>
      `<button type="button" class="folder ${this.folder === id ? "selected" : ""}" data-act="folder" data-id="${esc(id)}" ${this.folder === id ? 'aria-current="true"' : ""} ${drop === undefined ? "" : `data-drop="${esc(drop)}"`}>${icon(glyph)}<span>${esc(label)}</span><small>${n || ""}</small></button>`;
    return `<div class="tree ${style}" role="group" aria-label="${esc(name)}">
   ${style === "strip" ? `<p class="group" aria-hidden="true">${esc(name)}</p>${row("all", t("everything"), "library", ofKind.length)}` : ""}
   ${folders.map((f) => row(f.id, f.name, this.folder === f.id ? "folder-open" : "folder", ofKind.filter((e) => this.folderOf(e) === f.id).length, f.id)).join("")}
   ${folders.length ? row("none", this.tk("unfiled"), "folder", unfiled, "") : ""}
   ${mayCreate(api.user, kind) ? `<button type="button" class="folder add" data-act="newFolder" data-id="">${icon("folder-plus")}<span>${esc(this.tk("newFolder"))}</span></button>` : ""}
  </div>`;
  }
  roster() {
    const { t } = this;
    const all = this.api.entries().filter((e) => e.kind === "achievement");
    const who = (id, label, avatar) => {
      const n = all.filter((e) => this.earned(e, id)).length;
      const pct = Math.round((n * 100) / (all.length || 1));
      return `<button type="button" class="who ${this.person === id ? "selected" : ""}" data-act="person" data-id="${esc(id)}" aria-pressed="${this.person === id}">${avatar}<span><b>${esc(label)}</b><small>${n} / ${all.length}</small></span><i style="--p:${pct}%"></i></button>`;
    };
    return `<div class="roster" role="group" aria-label="${esc(t("progressBy"))}">${who("party", t("party"), `<span class="face lit party">${icon("users")}</span>`)}${this.players
      .map((u) => who(u.id, u.name, this.face(u)))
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
            items: (kind === "theory" ? ["popular", "recent", "title"] : ["title", "recent"]).map((k) => ({
              value: k,
              label: t(k === "title" ? "alpha" : k),
            })),
          });
    return `<div class="toolbar">
   <label class="search">${icon("search")}<input id="search" type="search" placeholder="${esc(t("searchIn"))} ${esc(t(plural(kind)))}" aria-label="${esc(t("search"))}" value="${esc(this.query)}" autocomplete="off"><kbd aria-hidden="true">/</kbd></label>
   ${filter}${sort}
   ${btn("favorites", t("favorites"), "bookmark", "chip " + (this.favorites ? "selected" : ""), "", `aria-pressed="${this.favorites}"`)}
   <span class="spacer"></span>
   ${mayCreate(api.user, kind) ? btn("new", t("new" + kind), "plus", "primary") : ""}
  </div>`;
  }
  list() {
    const { kind, api, t, filter } = this;
    const all = api.entries().filter((e) => e.kind === kind);
    const q = norm(this.query.trim());
    const shown = all.filter((e) => {
      if (filed.includes(kind) && this.folder !== "all") {
        const want = this.folder === "none" ? "" : this.folder;
        if (this.folderOf(e) !== want) return false;
      }
      if (this.favorites && !this.saved.has(e.id)) return false;
      if (
        q &&
        !norm(
          [e.title, ...fields[kind].map((f) => plain(e[f])), e.deities, this.name(e.author)].join(" "),
        ).includes(q)
      )
        return false;
      if (filter === "all") return true;
      if (kind === "achievement") return this.earned(e) === (filter === "earned");
      if (kind === "npc") return filter === "dead" ? e.dead : e.relation === filter;
      if (kind === "theory")
        return heats.includes(filter) ? (e.heat ?? "") === filter : e.status === filter;
      return true;
    });
    const collate = (a, b) =>
      a.title.localeCompare(b.title, api.locale(), { numeric: true, sensitivity: "base" });
    if (this.sort === "title" && kind !== "achievement") shown.sort(collate);
    if (this.sort === "recent") shown.sort((a, b) => b.created - a.created);
    if (kind === "theory" && this.sort === "popular")
      shown.sort((a, b) => b.votes.length - a.votes.length);
    const list = this.$("#list");
    list.className =
      "list " +
      (kind === "achievement"
        ? "medals"
        : sections.entities.includes(kind)
          ? "gallery " + kind
          : kind === "theory"
            ? "ledgers"
            : "docs");
    // Across all gods and entities, each pantheon gathers its own; those in none come last.
    const grouped = kind === "pantheon" && this.folder === "all" && shown.length && this.folders().length;
    if (grouped) list.className = "list pantheons";
    list.innerHTML = !shown.length
      ? this.empty(all)
      : grouped
        ? this.pantheons(shown)
        : shown.map((e) => this.card(e)).join("");
  }
  pantheons(shown) {
    const groups = [
      ...this.folders().map((f) => ({ id: f.id, name: f.name })),
      { id: "", name: this.tk("unfiled") },
    ];
    return groups
      .map((g) => {
        const members = shown.filter((e) => this.folderOf(e) === g.id);
        return members.length
          ? `<section class="pantheon-group ${g.id ? "" : "unfiled"}" aria-labelledby="pantheon-${esc(g.id || "none")}">
   <header class="pantheon-head"><h2 id="pantheon-${esc(g.id || "none")}">${icon(g.id ? "sun" : "folder")}<span>${esc(g.name)}</span></h2><small>${members.length}</small></header>
   <div class="gallery pantheon">${members.map((e) => this.card(e)).join("")}</div>
  </section>`
          : "";
      })
      .join("");
  }
  empty(all) {
    const { kind, api, t } = this;
    const starter = !all.length && api.user.isGM && kind === "achievement";
    const can = mayCreate(api.user, kind);
    const filtered = all.length > 0;
    const inFolder = filed.includes(kind) && this.folder !== "all" && !this.query && !this.favorites;
    return `<div class="empty">
  ${starter ? `<div class="sample">${[2, 1, 3].map((i) => picture(relic(i), api.route)).join("")}</div>` : `<span class="glyph">${icon(inFolder ? "folder-open" : glyphs[kind])}</span>`}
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
  }${api.user.isGM && !filtered && kind !== "achievement" ? btn("import", t("importFrom"), "folder-input", "") : ""}</div></div>`;
  }
  card(e) {
    if (e.kind === "achievement") return this.medal(e);
    if (sections.entities.includes(e.kind)) return this.figure(e);
    return e.kind === "theory" ? this.ledger(e) : this.doc(e);
  }
  drag(e) {
    return filed.includes(e.kind) && mayEdit(this.api.user, e)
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
    ${frame(e.image, e.title, api.route, "cover")}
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
  ledger(e) {
    const { t } = this;
    return `<article class="ledger" ${this.drag(e)}>
   ${this.votes(e, "tall")}
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    <span class="line">${tags(e, t)}</span>
    <h2>${esc(e.title)}</h2>
    <p>${esc(plain(e.body).slice(0, 320))}</p>
    <span class="meta">${esc(this.name(e.author))} · <time>${this.date(e.created)}</time> · ${icon("message-circle")} ${e.comments.length}</span>
   </button>${this.ribbon(e)}
  </article>`;
  }
  doc(e) {
    const { t, api } = this;
    const thumb = firstImage(e.body);
    return `<article class="doc" ${this.drag(e)}>
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    <span class="copy"><h2>${esc(e.title)}</h2>
    <p>${esc(plain(e.body).slice(0, 280))}</p>
    <span class="meta">${esc(this.name(e.author))} · ${esc(t("minutes").replace("{n}", minutes(e.body)))}</span></span>
    ${thumb ? `<span class="thumb">${picture(thumb, api.route)}</span>` : ""}
   </button>${this.ribbon(e)}
  </article>`;
  }
  medal(e) {
    const { t, api } = this;
    const won = this.earned(e);
    const players = this.players;
    return `<article class="medal ${won ? "won" : ""}" data-entry="${esc(e.id)}">
   <button type="button" class="hit" data-act="detail" data-id="${esc(e.id)}">
    <span class="seal">${picture(e.image, api.route)}</span>
    <span class="copy"><h2>${esc(e.title)}</h2><p>${esc(e.subtitle)}</p></span>
   </button>${this.ribbon(e)}
   <div class="holders">
    <div class="faces" role="group" aria-label="${esc(t("holders"))}">${players.map((u) => this.face(u, e, api.user.isGM)).join("") || (api.user.isGM ? `<small>${esc(t("noPlayers"))}</small>` : "")}</div>
    <span class="tally">${this.tally(e)}</span>
   </div>
  </article>`;
  }
  has(e, user) {
    const key = e.id + ":" + user;
    return this.pendingAwards.has(key)
      ? this.pendingAwards.get(key)
      : e.awards.some((a) => a.user === user);
  }
  tally(e) {
    const players = this.players;
    return players.length
      ? `${players.filter((u) => this.has(e, u.id)).length}/${players.length}`
      : "";
  }
  // A player's character portrait, cropped to a circle. Lit when they hold the achievement.
  face(u, e, interactive = false) {
    const { t } = this;
    const on = e ? this.has(e, u.id) : true;
    const award = e?.awards.find((a) => a.user === u.id);
    const label = e
      ? `${u.name}: ${t(on ? "hasIt" : "lacksIt")}${on && award ? " · " + this.date(award.at) : ""}${interactive ? " — " + t(on ? "clickRevoke" : "clickGrant") : ""}`
      : u.name;
    const inner = `<span class="monogram" aria-hidden="true">${esc(initials(u.name))}</span>${picture(this.api.face(u), this.api.route)}<span class="tick" aria-hidden="true">${icon("check")}</span>`;
    const style = `style="--tint:${this.api.tint(u)}"`;
    return interactive && e
      ? `<button type="button" class="face ${on ? "on" : ""}" data-act="toggle" data-id="${esc(e.id)}" data-user="${esc(u.id)}" aria-pressed="${on}" aria-label="${esc(label)}" title="${esc(label)}" ${style}>${inner}</button>`
      : `<span class="face ${e ? (on ? "on" : "") : "lit"}" role="img" aria-label="${esc(label)}" title="${esc(label)}" ${style}>${inner}</span>`;
  }
  async toggleAward(b) {
    const { id, user } = b.dataset;
    const e = this.entry(id);
    if (!e || !this.api.user.isGM) return;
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
    this.mode = mode;
    this.dirty = false;
    this.active = e?.id;
    this.revision = e?.revision;
    const panel = this.$("#panel");
    this.$("#page").inert = true;
    panel.hidden = false;
    const backTo = mode === "detail" && this.trail.length ? this.entry(this.trail.at(-1)) : null;
    panel.innerHTML = `<section role="dialog" aria-modal="true" aria-label="${esc(title)}" class="sheet ${cls}">
   <div class="sheet-head">${backTo ? btn("close", this.t("backTo") + " " + backTo.title, "arrow-left", "square") : ""}${sub ? `<div class="titles"><h2>${esc(title)}</h2><p class="epithet">${esc(sub)}</p></div>` : `<h2>${esc(title)}</h2>`}<div class="row end">${head}${btn("close", this.t("close"), "x", "square")}</div></div>
   <div class="sheet-body">${html}</div></section>`;
    (
      (mode === "import" ? panel.querySelector(".sheet-body button") : null) ||
      panel.querySelector(".sheet-body input:not([type=hidden]):not([type=file]):enabled") ||
      panel.querySelector(".sheet-head button")
    )?.focus({ preventScroll: true });
  }
  actions(name = "save", label = "") {
    return `<div class="row end actions">${btn("close", this.t("cancel"), "", "ghost")}<button class="primary" type="submit">${esc(label || this.t(name))}</button></div>`;
  }
  edit(e) {
    const { t, api } = this;
    const kind = e?.kind ?? this.kind;
    this.editKind = kind;
    const folders = filed.includes(kind)
      ? Object.assign(this.folders(kind), {
          selected: ["all", "none"].includes(this.folder) ? "" : this.folder,
        })
      : null;
    const authors =
      api.user.isGM && e ? api.users().filter((u) => u.role >= 1) : null;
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
    const can = mayEdit(user, e) && (user.isGM || !e.awards?.length);
    const text = this.$("#comment")?.value;
    const scroll = this.$(".sheet-body")?.scrollTop ?? 0;
    const focus = this.root.activeElement?.id === "comment";
    const saved = this.saved.has(e.id);
    const head = `${btn("bookmark", t(saved ? "unbookmark" : "bookmark"), "bookmark", "square " + (saved ? "selected" : ""), e.id, `aria-pressed="${saved}"`)}${can ? btn("edit", t("edit"), "pencil", "square", e.id) + btn("delete", t("remove"), "trash-2", "square danger", e.id) : ""}`;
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
    let html, cls;
    if (e.kind === "achievement") {
      cls = "trophy";
      html = `<div class="trophy-head"><span class="seal big">${picture(e.image, api.route)}</span><p class="lede">${esc(e.subtitle)}</p></div>
   <h3>${esc(t("holders"))}</h3>
   <div class="faces large" role="group" aria-label="${esc(t("holders"))}" data-entry="${esc(e.id)}">${this.players.map((u) => this.face(u, e, user.isGM)).join("") || `<small>${esc(t("noPlayers"))}</small>`}</div>
   ${user.isGM && this.players.length ? `<small class="hint">${esc(t("toggleHint"))}</small>` : ""}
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
    } else {
      cls = "reading-sheet";
      html = `<article class="reading">
    ${byline}
    ${e.kind === "theory" ? `<div class="row">${tags(e, t)}</div>` : ""}
    ${e.kind === "theory" && heats.includes(e.heat) ? `<p class="heat-note ${e.heat}">${icon(heatGlyphs[e.heat])}<b>${esc(t(e.heat))}</b><span>${esc(t(e.heat + "Hint"))}</span></p>` : ""}
    <div class="prose">${prose(e.body, api.route, this.resolve)}</div>
   </article>
   ${move ? `<div class="row meta-row">${move}</div>` : ""}
   ${
     e.kind === "theory"
       ? `<div class="row verdict-row">${this.votes(e)}</div>
   ${
     user.isGM
       ? `<section class="judge" aria-label="${esc(t("gmCall"))}"><p class="group">${esc(t("gmCall"))}</p>
    <div class="control"><span>${esc(t("status"))}</span>${segmented("verdict", t("status"), states.map((s) => ({ value: s, label: t(s) })), e.status)}</div>
    <div class="control"><span>${esc(t("heat"))}</span>${segmented("heat", t("heat"), [{ value: "", label: t("noHeat") }, ...[...heats].reverse().map((h) => ({ value: h, label: t(h), icon: heatGlyphs[h] }))], e.heat ?? "")}</div>
   </section>`
       : ""
   }
   <section class="discussion"><h3>${esc(t("comments"))} <span class="count">${e.comments.length}</span></h3>
    ${e.comments.map((c) => `<div class="comment"><div class="row"><b>${esc(this.name(c.author))}</b><time>${this.date(c.at)}</time>${user.isGM || c.author === user.id ? btn("removeComment", t("remove"), "trash-2", "square danger", c.id) : ""}</div><p>${esc(c.text)}</p></div>`).join("")}
    <form class="reply"><textarea required id="comment" name="text" maxlength="2000" placeholder="${esc(t("comment"))}" aria-label="${esc(t("comment"))}">${esc(text)}</textarea><button type="submit" class="primary">${esc(t("post"))}</button></form>
   </section>`
       : ""
   }`;
    }
    this.panel("detail", e.title, html, e, "wide " + cls, head, e.kind === "pantheon" ? e.epithet : "");
    this.$(".sheet-body").scrollTop = scroll;
    if (focus) this.$("#comment")?.focus({ preventScroll: true });
    this.dirty = Boolean(text);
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
   ${api.user.isGM ? `<div class="stack"><p class="group">${esc(t("gmTools"))}</p>${btn("import", t("importFrom"), "folder-input")}${btn("export", t("export"), "download")}<small>${esc(t("exportHint"))}</small></div>` : ""}`,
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
    <form class="row path"><label class="field">${esc(t(api.user.role >= 2 ? "localOrWeb" : "local"))}<input name="path" placeholder="${api.user.role >= 2 ? "icons/… · https://…" : "icons/…"}" maxlength="512" required autocomplete="off"></label><button type="submit">${esc(t("use"))}</button></form>
    <p class="group">${esc(t("relics"))}</p>
    <div class="swatches">${swatches(api.route, t)}</div>
    <div id="browser"></div></div></section>`;
    picker.querySelector(".sheet-body button").focus();
  }
  async browse(folder) {
    const { t, api } = this;
    let data;
    try {
      data = await api.browse(folder);
    } catch {
      throw Error("noBrowse");
    }
    const parent = folder.split("/").slice(0, -1).join("/");
    this.$("#browser").innerHTML = `<p class="group">${esc(folder || "/")}</p><div class="row tools">
   ${folder ? btn("browse", t("back"), "arrow-left", "", parent) : ""}
   ${data.dirs.map((path) => btn("browse", decodeURIComponent(path.split("/").pop()), "folder", "", "" + path)).join("")}</div>
   <div class="files">${data.files.map((path) => `<button class="swatch" type="button" data-act="relic" data-id="${esc(path)}" title="${esc(path)}">${picture(path, api.route)}</button>`).join("")}</div>`;
    this.$("#browser").scrollIntoView({ block: "nearest" });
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
  choose(path) {
    // GMs and trusted players may also use a web image; the GM's check enforces the same rule.
    const web = remoteImage(path);
    if (path !== "" && !validImage(path) && !(web && this.api.user.role >= 2))
      throw Error(web ? "remote" : "invalid");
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
      this.$("[name=image]").value = path;
      this.$("#current").innerHTML =
        this.editKind === "achievement"
          ? picture(path, this.api.route)
          : frame(path, this.$("[name=title]").value, this.api.route);
      cropButton(this);
    }
    this.dirty = true;
  }

  // Import: Foundry journal exports or this world's journals, mapped to kinds and folders.
  // Foundry pages already brought in, including map pages merged into a place.
  imported() {
    return new Set(this.api.entries().flatMap((e) => [e.source, ...(e.also ?? [])]).filter(Boolean));
  }
  importer() {
    this.imp = { rows: [], problems: [], hidden: false, origin: "", result: null };
    this.showImport();
  }
  showImport() {
    const { t } = this,
      imp = this.imp;
    const sources = this.imported();
    let html;
    if (imp.result) {
      const r = imp.result;
      html = `<div class="import done"><p class="lede">${esc(t("imported").replace("{n}", r.count))}</p>
    <ul class="tally-list">${Object.entries(r.kinds).map(([k, n]) => `<li><button type="button" class="link" data-act="goto" data-id="${k}">${icon(glyphs[k])}${esc(t(plural(k)))}</button><b>${n}</b></li>`).join("")}</ul>
    ${this.importNotes(r.notes)}
    <div class="row end actions">${btn("close", t("done"), "", "primary")}</div></div>`;
    } else {
      const rows = imp.rows;
      const groups = Map.groupBy(rows, (r) => r.journal.path.join(" / "));
      html = `<div class="import">
    <p class="lede">${esc(t("importLede"))}</p>
    <div class="sources">
     ${btn("pickDir", t("pickDir"), "folder-open", rows.length ? "" : "primary")}
     ${btn("pickFiles", t("pickFiles"), "file-json")}
     ${btn("pickWorld", t("pickWorld"), "library")}
     <input type="file" id="importDir" webkitdirectory multiple hidden>
     <input type="file" id="importFiles" accept=".json,application/json" multiple hidden>
    </div>
    ${rows.length ? "" : `<div class="dropzone">${icon("folder-input")}<span>${esc(t("dropHere"))}</span><small>${esc(t("dropHint"))}</small></div>`}
    ${imp.problems.length ? `<p class="warn">${icon("triangle-alert")} ${esc(t("notJournals").replace("{n}", imp.problems.length))}</p>` : ""}
    ${
      rows.length
        ? `<form class="plan">
     <p class="found">${esc(t("found").replace("{j}", rows.length).replace("{p}", rows.reduce((n, r) => n + r.journal.data.pages.length, 0)))}${imp.origin ? ` · <b>${esc(imp.origin)}</b>` : ""}</p>
     <table><thead><tr><th>${esc(t("journal"))}</th><th class="num">${esc(t("pages"))}</th><th>${esc(t("importAs"))}</th><th>${esc(t("folder"))}</th></tr></thead>
     <tbody>${[...groups]
       .map(
         ([path, list]) =>
           `${path ? `<tr class="path"><th colspan="4">${icon("folder")} ${esc(path)}</th></tr>` : ""}${list
             .map((r) => {
               const i = rows.indexOf(r);
               const s = survey(r.journal, sources, imp.hidden);
               const off = r.kind === "skip";
               return `<tr class="${off ? "off" : ""}"><td><b>${esc(r.journal.name)}</b>${s.already ? `<small>${esc(t("already").replace("{n}", s.already))}</small>` : ""}${s.hidden && !imp.hidden ? `<small>${esc(t("hiddenPages").replace("{n}", s.hidden))}</small>` : ""}</td>
            <td class="num">${s.count}</td>
            <td>${menu({
              name: "target:" + i,
              label: `${t("importAs")}: ${r.journal.name}`,
              value: r.kind,
              cls: "wide",
              items: targets.map((k) => ({
                value: k,
                label: k === "skip" ? t("skip") : t(plural(k)),
                icon: k === "skip" ? "ban" : glyphs[k],
                tone: k === "skip" ? "skip" : "",
              })),
            })}</td>
            <td><input name="folder:${i}" value="${esc(r.folder)}" maxlength="60" placeholder="${esc(t("unfiled"))}" aria-label="${esc(t("folder"))}: ${esc(r.journal.name)}" ${off ? "disabled" : ""}></td></tr>`;
             })
             .join("")}`,
       )
       .join("")}</tbody></table>
     <label class="check"><input type="checkbox" id="hidden" ${imp.hidden ? "checked" : ""}>${esc(t("includeHidden"))}</label>
     <p class="summary" id="importSummary">${this.planSummary()}</p>
     ${this.actions("", t("importNow"))}
    </form>`
        : ""
    }</div>`;
    }
    this.panel("import", t("importTitle"), html, null, "wide import-sheet");
  }
  readPlan() {
    const form = this.$("#panel form.plan");
    if (!form) return;
    const data = new FormData(form);
    this.imp.rows.forEach((r, i) => {
      r.kind = data.get("target:" + i) ?? r.kind;
      if (data.has("folder:" + i)) r.folder = data.get("folder:" + i);
    });
  }
  planSummary() {
    const { t } = this;
    const sources = this.imported();
    const counts = {};
    for (const r of this.imp.rows)
      if (r.kind !== "skip")
        counts[r.kind] = (counts[r.kind] ?? 0) + survey(r.journal, sources, this.imp.hidden).count;
    const parts = Object.entries(counts)
      .filter(([, n]) => n)
      .map(([k, n]) => `<b>${n}</b> ${esc(t(plural(k)))}`);
    return parts.length ? esc(t("willCreate")) + " " + parts.join(", ") : esc(t("nothingSelected"));
  }
  importNotes(n) {
    const { t } = this;
    const lines = [
      n.already && t("noteAlready").replace("{n}", n.already),
      n.hidden && t("noteHidden").replace("{n}", n.hidden),
      n.skipped && t("noteSkipped").replace("{n}", n.skipped),
      n.truncated && t("noteTruncated").replace("{n}", n.truncated),
      n.dropped.length && t("noteDropped").replace("{n}", n.dropped.length),
    ].filter(Boolean);
    return lines.length
      ? `<ul class="notes">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>${n.dropped.length ? `<details><summary>${esc(t("droppedList"))}</summary><ul class="paths">${n.dropped.slice(0, 50).map((p) => `<li>${esc(p)}</li>`).join("")}</ul></details>` : ""}`
      : "";
  }
  async loadFiles(items) {
    const { journals, problems } = await readFiles(items);
    this.imp.problems = problems;
    const root = items.find((x) => x.path.includes("/"))?.path.split("/")[0] ?? "";
    this.loadJournals(journals, root);
  }
  loadJournals(journals, origin) {
    if (!journals.length) {
      this.showImport();
      throw Error("noJournals");
    }
    const collate = (a, b) => a.localeCompare(b, this.api.locale(), { numeric: true });
    this.imp.origin = origin;
    this.imp.rows = journals
      .map((journal) => ({ journal, kind: guess(journal.name), folder: defaultFolder(journal.name) }))
      .sort(
        (a, b) =>
          collate(a.journal.path.join("/"), b.journal.path.join("/")) ||
          collate(a.journal.name, b.journal.name),
      );
    this.showImport();
  }
  async runImport() {
    const { t, api } = this;
    this.readPlan();
    const sources = this.imported();
    const request = build(
      this.imp.rows
        .filter((r) => r.kind !== "skip")
        .map((r) => ({ journal: r.journal, kind: r.kind, folder: r.folder.trim() })),
      sources,
      { hidden: this.imp.hidden, markers: t("pointsOfInterest") },
    );
    if (!request.data.length) throw Error("nothingToImport");
    const parts = chunks(request);
    this.saving = true;
    for (const [i, part] of parts.entries()) {
      this.$("#pending").textContent = t("importing")
        .replace("{i}", i + 1)
        .replace("{n}", parts.length);
      await api.send(part);
    }
    const kinds = {};
    for (const x of request.data) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
    this.imp.result = { count: request.data.length, kinds, notes: request.notes };
    this.showImport();
    this.draw();
  }

  async submit(form) {
    const data = new FormData(form);
    if (form.closest("#picker")) return this.choose(data.get("path"));
    const id = this.active;
    if (this.mode === "import") return this.runImport();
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
      this.draw();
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
      case "import":
        return this.importer();
      case "pickDir":
        return this.$("#importDir").click();
      case "pickFiles":
        return this.$("#importFiles").click();
      case "pickWorld":
        this.imp.problems = [];
        return this.loadJournals(api.journals(), t("thisWorld"));
      case "goto":
        this.kind = id;
        this.reset();
        this.clear();
        return;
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
      case "new":
        return this.edit();
      case "starter":
        return this.save({
          op: "starter",
          data: templates(api.locale()).map(([title, subtitle], i) => ({
            title,
            subtitle,
            image: relic(i),
          })),
        });
      case "edit":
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
      case "relic":
        return this.choose(id);
      case "noImage":
        this.insert = false;
        return this.choose("");
      case "insert":
      case "image":
        return this.picker(action === "insert");
      case "upload":
        return this.$("#file").click();
      case "browse":
        return this.browse(id);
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
