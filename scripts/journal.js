import {
  ID,
  fields,
  mayCreate,
  mayEdit,
  relic,
  relations,
  validImage,
} from "./model.js";
import { templates } from "./text.js";
import {
  button as btn,
  escape as esc,
  icon,
  options,
  picture,
  prose,
  tabs,
  glyphs,
  form,
  swatches,
  metadata,
  verdict,
} from "./render.js";

export class Journal {
  constructor(api) {
    this.api = api;
    this.t = api.t;
    this.tab = "achievements";
    this.kind = "achievement";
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
        img.dataset.fallback = "true";
        img.classList.add("relic");
        img.src = api.route(relic(1));
      },
      true,
    );
    for (const [family, weight] of [
      ["cinzel", 600],
      ["source-sans-3", 400],
      ["source-sans-3", 600],
    ]) {
      const font = new FontFace(
        "dn-" + family,
        `url("${assets}assets/${family}-latin-${weight}-normal.woff2")`,
        { weight: String(weight) },
      );
      document.fonts.add(font);
      font.load().catch(console.warn);
    }
    this.root.innerHTML = `<link rel="stylesheet" href="${esc(assets)}styles/journal.css"><dialog aria-label="Domus Nobilium"><div id="page"></div><div id="panel" hidden></div><div id="picker" hidden></div><div id="pending" role="status"></div><div class="alerts" role="status"></div></dialog><div class="alerts" role="status"></div>`;
    this.$ = (sel) => this.root.querySelector(sel);
    this.win = this.$("dialog");
    this.win.addEventListener("cancel", (event) => {
      event.preventDefault();
      this.back();
    });
    this.win.addEventListener("click", (event) => {
      const b = event.target.closest("[data-act]");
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
      if (this.mode !== "award" && event.target.closest("#panel form"))
        this.dirty = true;
    });
    this.win.addEventListener("change", (event) => {
      const { id, value, files } = event.target;
      if (["filter", "person", "sort"].includes(id)) {
        this[id] = value;
        this.draw();
      }
      if (event.target.name === "players") this.updateAward();
      if (id === "language")
        this.run(async () => {
          await api.setLanguage(value);
          this.settings();
          this.draw();
        });
      if (id === "verdict")
        this.run(() =>
          this.save({ op: "status", id: this.active, status: value }),
        );
      if (id === "file" && files[0])
        this.run(async () => {
          this.choose(await api.upload(files[0]));
        });
    });
    this.win.addEventListener("keydown", (event) => {
      if (event.key === "Tab" && this.mode) {
        const buttons = [
          ...this.$(
            this.$("#picker").hidden ? "#panel" : "#picker",
          ).querySelectorAll("button,input,select,textarea"),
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
            this.back();
          }
        }
      },
      true,
    );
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
      person: this.api.user.isGM ? "party" : this.api.user.id,
      sort: "popular",
      favorites: false,
    });
  }
  get players() {
    return this.api.users().filter((u) => !u.isGM && u.role > 0);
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
    if (!this.$("#picker").hidden) {
      this.hidePicker();
      return;
    }
    if (!this.mode) {
      this.win.close();
      return;
    }
    if (this.dirty && !window.confirm(this.t("discard"))) return;
    this.clear();
  }
  clear() {
    this.mode = null;
    this.dirty = false;
    this.active = null;
    this.$("#panel").hidden = true;
    this.$("#panel").replaceChildren();
    this.$("#page").inert = false;
    this.draw();
    this.$("nav .selected")?.focus({ preventScroll: true });
  }
  toast(text, path = "") {
    const node = document.createElement("div");
    node.innerHTML =
      picture(path, this.api.route) + `<span>${esc(text)}</span>`;
    this.root.querySelectorAll(".alerts")[this.win.open ? 0 : 1].append(node);
    setTimeout(() => node.remove(), path ? 6500 : 3500);
  }
  refresh() {
    const seen = new Set(this.read("seen"));
    for (const e of this.api.entries()) {
      const a = e.awards?.find((a) => a.user === this.api.user.id);
      if (!a || seen.has(e.id)) continue;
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
    this.$("#picker [role=alert],#panel [role=alert]")?.remove();
    const timer = setTimeout(() => {
      this.win.setAttribute("aria-busy", "true");
      this.$("#pending").textContent = this.t(
        this.saving ? "saving" : "working",
      );
    }, 200);
    try {
      await fn();
    } catch (err) {
      console.warn(ID, err);
      const message = this.t(err.message) || this.t("failed");
      const sheet = this.$("#picker .sheet") || this.$("#panel .sheet");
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
        else sheet.querySelector(".head").after(alert);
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
  get achievements() {
    return this.api.entries().filter((e) => e.kind === "achievement");
  }
  earned(e) {
    return e.awards.some(
      (a) => this.person === "party" || a.user === this.person,
    );
  }
  draw() {
    const { tab, kind, t, api } = this;
    const ach = tab === "achievements";
    const all = this.achievements,
      count = all.filter((e) => this.earned(e)).length;
    const page = this.$("#page");
    const y = page.scrollTop;
    const focused = this.root.activeElement?.id === "search";
    const selected = (on) => (on ? "selected" : "");
    const pick = (k, items, val, format = t) =>
      `<select id="${k}" aria-label="${esc(format(items[0]))}">${options(items, val, format)}</select>`;
    page.innerHTML = `<header><div class="wrap bar">
   <div class="brand">${icon("crown")}<span>Domus Nobilium</span></div>
   <nav>${Object.keys(tabs)
     .map((key) => btn("tab", t(key), glyphs[key], selected(tab === key), key))
     .join("")}</nav>
   <div class="row end">${btn("settings", t("settings"), "settings", "square")}${btn("close", t("close"), "x", "square")}</div>
  </div></header>
  <section class="titlebar"><div class="wrap">
   <h1>${t(tab)}</h1>
   ${ach ? `<div class="progress"><span>${icon("trophy")} <b>${count} / ${all.length}</b> ${t("progress")}</span><div><i style="width:${(count * 100) / (all.length || 1)}%"></i></div></div>` : ""}
  </div></section>
  <main class="wrap">
   ${api.online() ? "" : `<p class="notice" role="status">${icon("triangle-alert")} ${t("offline")}</p>`}
   <div class="toolbar">
    <div class="switch">${(ach ? ["all", "earned", "locked"] : tabs[tab]).map((k) => btn(ach ? "filter" : "kind", t(ach ? k : k === "theory" ? "theories" : k + "s"), ach ? "" : glyphs[k], selected(ach ? this.filter === k : kind === k), k)).join("")}</div>
    <div class="row controls">
     ${ach ? pick("person", ["party", ...this.players.map((u) => u.id)], this.person, (k) => (k === "party" ? t("party") : this.name(k))) : ""}
     ${kind === "npc" ? pick("filter", ["all", ...relations, "dead"], this.filter) : ""}
     ${kind === "theory" ? pick("sort", ["popular", "recent"], this.sort) : ""}
     <label class="search">${icon("search")}<input id="search" type="search" placeholder="${t("search")}" aria-label="${t("search")}" value="${esc(this.query)}"></label>
     ${btn("favorites", t("favorites"), "bookmark", "square " + selected(this.favorites))}
     ${mayCreate(api.user, kind) ? btn("new", t("new" + kind), "plus", "primary") : ""}
    </div>
   </div>
   <div id="list"></div>
  </main>`;
    this.list();
    page.scrollTop = y;
    if (focused) this.$("#search").focus({ preventScroll: true });
  }
  list() {
    const { kind, api, t, filter } = this;
    const all = api.entries().filter((e) => e.kind === kind);
    const normalize = (v) =>
      v
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
    const filtered = all.filter((e) => {
      if (this.favorites && !this.saved.has(e.id)) return false;
      if (
        !normalize(
          [e.title, ...fields[kind].map((f) => e[f]), this.name(e.author)].join(
            " ",
          ),
        ).includes(normalize(this.query.trim()))
      )
        return false;
      if (filter === "all") return true;
      if (kind === "achievement")
        return this.earned(e) === (filter === "earned");
      return filter === "dead" ? e.dead : e.relation === filter;
    });
    if (kind === "theory" && this.sort === "popular")
      filtered.sort((a, b) => b.votes.length - a.votes.length);
    const starter = !all.length && api.user.isGM && kind === "achievement";
    const list = this.$("#list");
    list.className = kind;
    list.innerHTML = filtered.length
      ? filtered.map((e) => this.card(e)).join("")
      : `<div class="empty">
  ${starter ? `<div class="sample">${[2, 1, 3].map((i) => picture(relic(i), api.route)).join("")}</div>` : icon(glyphs[kind] || "trophy")}
  <h2>${t(all.length ? "empty" : "none")}</h2>
  ${starter ? `<p>${t("starterHint")}</p>${btn("starter", t("start"), "plus")}` : all.length ? btn("reset", t("reset")) : !mayCreate(api.user, kind) ? t("waiting") : btn("new", t("new" + kind), "plus", "primary")}</div>`;
  }
  card(e) {
    const { t, api } = this;
    const ach = e.kind === "achievement",
      earned = ach && this.earned(e);
    const mark = this.saved.has(e.id);
    const bookmark = btn(
      "bookmark",
      t(mark ? "unbookmark" : "bookmark"),
      "bookmark",
      "square mark " + (mark ? "selected" : ""),
      e.id,
    );
    const summary = ach
      ? e.subtitle
      : fields[e.kind]
          .map((f) => e[f])
          .filter(Boolean)
          .join(", ");
    const names = e.awards?.map((a) => this.name(a.user)) ?? [];
    return `<article class="${earned ? "won" : ""}">
   ${bookmark}
   <button class="card" data-act="detail" data-id="${e.id}">
    ${picture(e.image, api.route, "art")}
    <div class="copy">${metadata(e, t)}<h2>${esc(e.title)}</h2>
    <p>${esc(summary.slice(0, 280))}</p></div>
   </button>
   <footer>${
     ach
       ? `<span class="recipients" title="${esc(names.join(", "))}">${icon(earned ? "check" : "lock")}<span>${esc(names.join(", ") || t("nobody"))}</span></span>
   ${api.user.isGM ? btn("award", t("award"), "award", "small", e.id) : ""}`
       : `<span>${esc(this.name(e.author))}<time>${this.date(e.created)}</time></span>${e.kind === "theory" ? this.votes(e) + btn("detail", e.comments.length + "", "message-circle", "small", e.id) : ""}`
   }</footer>
  </article>`;
  }
  votes(e) {
    const on = e.votes.includes(this.api.user.id);
    return btn(
      "vote",
      e.votes.length + "",
      "chevron-up",
      "small " + (on ? "selected" : ""),
      e.id,
      `aria-pressed="${on}"`,
    ).replaceAll(
      `="${e.votes.length}"`,
      `="${this.t(on ? "unvote" : "vote")} (${e.votes.length})"`,
    );
  }
  panel(mode, title, html, e, wide = false) {
    this.mode = mode;
    this.dirty = false;
    this.active = e?.id;
    this.revision = e?.revision;
    const panel = this.$("#panel");
    this.$("#page").inert = true;
    panel.hidden = false;
    panel.innerHTML = `<section role="dialog" aria-modal="true" aria-label="${esc(title)}" class="sheet ${wide ? "wide" : ""}">
   <div class="row head"><h2>${esc(title)}</h2>${btn("close", this.t("close"), "x", "square")}</div>${html}</section>`;
    (
      panel.querySelector("input:not([type=hidden]):enabled") ||
      panel.querySelector("button")
    )?.focus({ preventScroll: true });
  }
  actions(name = "save") {
    return `<div class="row end actions">${btn("close", this.t("cancel"))}<button class="primary" type="submit">${this.t(name)}</button></div>`;
  }
  edit(e) {
    this.panel(
      "edit",
      e ? this.t("edit") : this.t("new" + this.kind),
      `<form class="${tabs.entities.includes(this.kind) ? "entity-fields" : ""}">${form(this.kind, e, this.t, this.api.route)}${this.actions()}</form>`,
      e,
      this.kind === "prelude",
    );
  }
  award(e) {
    const { t } = this;
    const available = this.players.filter(
      (u) => !e.awards.some((a) => a.user === u.id),
    );
    this.panel(
      "award",
      t("give"),
      `<form>
  <div class="row">${picture(e.image, this.api.route)}<h3>${esc(e.title)}</h3></div>
  ${this.players.length ? "" : t("noPlayers")}
  ${available.length > 1 ? btn("all", t("select"), "users") : ""}
  ${this.players
    .map((p) => {
      const won = !available.includes(p);
      return `<label class="check player"><input name="players" type="checkbox" ${won ? "disabled checked" : ""} value="${esc(p.id)}">${esc(p.name)} ${won ? icon("check") : p.active ? "" : `<small>${t("offlineUser")}</small>`}</label>`;
    })
    .join("")}
  ${available.length ? this.actions("award") : ""}</form>`,
      e,
    );
    this.updateAward();
  }
  updateAward() {
    const submit = this.$("#panel button[type=submit]");
    if (!submit) return;
    const count = this.root.querySelectorAll(
      "[name=players]:enabled:checked",
    ).length;
    submit.disabled = !count;
    submit.textContent = this.t("award") + (count ? ` (${count})` : "");
  }
  detail(e) {
    const { api, t } = this,
      user = api.user;
    const can = mayEdit(user, e) && (user.isGM || !e.awards?.length);
    const text = this.$("#comment")?.value;
    const scroll = this.$(".sheet")?.scrollTop ?? 0;
    const focus = this.root.activeElement?.id === "comment";
    const body =
      e.kind === "prelude"
        ? `<div class="prose">${prose(e.body, api.route)}</div>`
        : fields[e.kind]
            .filter((f) => e[f])
            .map(
              (f) =>
                `<div>${["body", "subtitle"].includes(f) ? "" : `<small>${t(f)}</small>`}<p>${esc(e[f])}</p></div>`,
            )
            .join("");
    this.panel(
      "detail",
      e.title,
      `
   <div class="row attribution">${t("recorded")} ${esc(this.name(e.author))}<time>${this.date(e.created)}</time></div>
   ${picture(e.image, api.route, "portrait")}${metadata(e, t)}${body}
   ${e.awards ? `<div>${e.awards.map((a) => `<p>${icon("award")} ${esc(this.name(a.user))} <time>${this.date(a.at)}</time> ${t("by")} ${esc(this.name(a.by))}</p>`).join("") || t("nobody")}</div>` : ""}
   <div class="row actions">${can ? btn("delete", t("remove"), "trash-2", "danger", e.id) + btn("edit", t("edit"), "pencil", "", e.id) : ""}
    ${e.awards && user.isGM ? btn("award", t("award"), "award", "primary", e.id) : ""}
    ${e.votes ? this.votes(e) + (user.isGM ? verdict(e, t) : "") : ""}
   </div>
   ${
     e.comments
       ? `<h3>${t("comments")} (${e.comments.length})</h3>
    ${e.comments.map((c) => `<div class="comment"><div class="row"><b>${esc(this.name(c.author))}</b><small>${this.date(c.at)}</small>${user.isGM || c.author === user.id ? btn("removeComment", t("remove"), "trash-2", "square danger", c.id) : ""}</div><p>${esc(c.text)}</p></div>`).join("")}
    <form><textarea required id="comment" name="text" maxlength="2000" placeholder="${t("comment")}" aria-label="${t("comment")}">${esc(text)}</textarea><button type="submit" class="primary">${t("post")}</button></form>`
       : ""
   }`,
      e,
      true,
    );
    this.$(".sheet").scrollTop = scroll;
    if (focus) this.$("#comment")?.focus({ preventScroll: true });
    this.dirty = Boolean(text);
  }
  settings() {
    const { api, t } = this;
    this.panel(
      "settings",
      t("settings"),
      `<label>${t("language")}<select id="language">${options(["auto", "en", "pt-BR"], api.language(), (k) => ({ auto: t("auto"), en: "English", "pt-BR": "Português (Brasil)" })[k])}</select></label>${api.user.isGM ? btn("export", t("export"), "download") : ""}`,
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
    picker.innerHTML = `<section role="dialog" aria-label="${t("choose")}" class="sheet">
   <div class="row head"><h2>${t("choose")}</h2>${btn("close", t("close"), "x", "square")}</div>
   <div class="row">${btn("upload", t("upload"), "upload", "", "", upload ? "" : "disabled")}${btn("browse", t("icons"), "library", "", "icons", browse ? "" : "disabled")}
    <input type="file" id="file" hidden accept="image/png,image/jpeg,image/gif,image/webp,image/avif"></div>
    ${upload && browse ? "" : `<small>${upload ? "" : t("uploadAccess")} ${browse ? "" : t("browseAccess")}</small>`}
    ${insert ? `<label>${t("caption")}<input id="caption" maxlength="160"></label>` : ""}
    <form><label>${t("local")}<input name="path" placeholder="icons/…" maxlength="512" required></label><button type="submit">${t("choose")}</button></form>
    <div class="swatches">${swatches(api.route, t)}</div>
    <div id="browser"></div></section>`;
    picker.querySelector("button").focus();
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
    this.$("#browser").innerHTML = `<b>${esc(folder)}</b><div class="row tools">
   ${parent ? btn("browse", t("back"), "arrow-left", "", parent) : ""}
   ${data.dirs.map((path) => btn("browse", decodeURIComponent(path.split("/").pop()), "", "", "" + path)).join("")}</div>
   <div class="files">${data.files.map((path) => `<button class="swatch" type="button" data-act="relic" data-id="${esc(path)}" title="${esc(path)}">${picture(path, api.route)}</button>`).join("")}</div>`;
    this.$("#browser").scrollIntoView({ block: "nearest" });
  }
  hidePicker() {
    this.$("#picker").hidden = true;
    this.$("#picker").replaceChildren();
    this.$("#panel").inert = false;
    this.$("#panel button").focus({ preventScroll: true });
  }
  choose(path) {
    if (!validImage(path)) throw Error("invalid");
    const caption = this.$("#caption")?.value.replaceAll("]", "");
    if (!this.$("#picker").hidden) this.hidePicker();
    if (this.kind === "prelude") {
      const area = this.$("[name=body]");
      area.setRangeText(
        `\n![${caption ?? ""}](${path})\n`,
        area.selectionStart,
        area.selectionEnd,
        "end",
      );
      area.focus();
    } else {
      this.$("[name=image]").value = path;
      this.$("#current").innerHTML = picture(path, this.api.route);
    }
    this.dirty = true;
  }
  async submit(form) {
    const data = new FormData(form);
    if (form.closest("#picker")) return this.choose(data.get("path"));
    const id = this.active;
    if (this.mode === "award") {
      const players = data.getAll("players");
      if (!players.length) throw Error("invalid");
      await this.save({ op: "award", id, players }, true);
      this.toast(this.t("awarded") + " (" + players.length + ")");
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
        kind: this.kind,
        id,
        data: values,
        revision: this.revision,
      },
      true,
    );
    if (!id) {
      this.reset();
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
      case "tab":
        this.tab = id;
        this.kind = tabs[id][0];
        this.$("#page").scrollTop = 0;
        this.reset();
        break;
      case "kind":
        this.kind = id;
        this.$("#page").scrollTop = 0;
        this.reset();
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
      case "award":
        return this.award(e);
      case "all":
        this.root
          .querySelectorAll("[name=players]:enabled")
          .forEach((el) => (el.checked = true));
        this.updateAward();
        return;
      case "detail":
        return this.detail(e);
      case "vote":
        return this.save({ op: "vote", id });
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
      case "relic":
        return this.choose(id);
      case "insert":
      case "image":
        return this.picker(action === "insert");
      case "upload":
        return this.$("#file").click();
      case "browse":
        return this.browse(id);
      case "bold":
      case "italic":
      case "heading": {
        const area = this.$("[name=body]"),
          start = area.selectionStart,
          end = area.selectionEnd;
        const mark = { bold: "**", italic: "*", heading: "## " }[action];
        area.setRangeText(
          mark +
            area.value.slice(start, end) +
            (action === "heading" ? "" : mark),
          start,
          end,
        );
        area.focus();
        area.setSelectionRange(start + mark.length, end + mark.length);
        this.dirty = true;
        return;
      }
      case "preview": {
        const area = this.$("[name=body]"),
          preview = this.$("#preview");
        area.hidden = !area.hidden;
        preview.hidden = !area.hidden;
        preview.innerHTML = prose(area.value, api.route);
        for (const tool of this.root.querySelectorAll(".tools button"))
          if (tool !== b) tool.disabled = area.hidden;
        b.innerText = t(area.hidden ? "write" : "preview");
        return;
      }
      case "export": {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([JSON.stringify({ entries: api.entries() }, null, 2)], {
            type: "application/json",
          }),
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
