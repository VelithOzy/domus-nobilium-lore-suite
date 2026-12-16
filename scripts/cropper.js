// Frame a picture the way its entry shows it, then upload a small WebP of that frame.
import { relic, validImage } from "./model.js";
import { escape as esc, icon } from "./render.js";

const MAX_ZOOM = 4;
const LONG_SIDE = 1200;
// The source is re-encoded, so it may be larger than the 5 MB upload limit.
const SOURCE_LIMIT = 20 * 1024 * 1024;
const types = /^image\/(png|jpeg|webp|gif|avif)$/;
// Card frames show art at object-position 50% 15%. The achievement seal centres it.
const shapes = {
  achievement: { aspect: 1, anchor: 0.5 },
  npc: { aspect: 3 / 4, anchor: 0.15 },
  faction: { aspect: 1, anchor: 0.15 },
  pantheon: { aspect: 1, anchor: 0.15 },
  place: { aspect: 16 / 10, anchor: 0.15 },
};
const summaries = {
  npc: ["occupation", "affiliation"],
  faction: ["base", "leader"],
  pantheon: ["epithet", "domains"],
  place: ["region"],
};
const relics = relic("").replace(/\.webp$/, "");
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// Width over height from a computed aspect-ratio such as "3 / 4", "1" or "auto 16 / 10".
const ratio = (el) => {
  const m =
    el &&
    getComputedStyle(el).aspectRatio.match(/([\d.]+)(?:\s*\/\s*([\d.]+))?\s*$/);
  return m ? m[1] / (m[2] ?? 1) : NaN;
};
const button = (act, label, glyph = "", style = "") => {
  const square = style.includes("square");
  return `<button type="button" data-crop="${act}" class="${style}" ${square ? `title="${esc(label)}" aria-label="${esc(label)}"` : ""}>${glyph ? icon(glyph) : ""}${square ? "" : `<span>${esc(label)}</span>`}</button>`;
};

// Stored raster pictures can be cropped again. Relics, SVG and web images can't.
export const croppable = (path) =>
  validImage(path) && !/\.svg$/i.test(path) && !path.startsWith(relics);

async function load(source, route) {
  const file = source instanceof Blob;
  if (file && (!types.test(source.type) || source.size > SOURCE_LIMIT))
    throw Error("cropSource");
  const url = file ? URL.createObjectURL(source) : route(source);
  const img = new Image();
  if (!file) img.crossOrigin = "anonymous";
  img.alt = "";
  img.draggable = false;
  img.src = url;
  try {
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw Error("empty");
    // A picture that taints the canvas could never be exported, so refuse it now.
    const probe = document.createElement("canvas").getContext("2d");
    probe.drawImage(img, 0, 0, 1, 1);
    probe.getImageData(0, 0, 1, 1);
  } catch {
    if (file) URL.revokeObjectURL(url);
    throw Error(file ? "cropSource" : "cropLoad");
  }
  return { img, url: file ? url : "" };
}

// Opens the cropper over the picker (or the form) for the entry being edited.
// `source` is an uploaded File or the stored path of the current picture.
export async function openCropper(journal, source) {
  const shape = shapes[journal.editKind];
  if (!shape) throw Error("invalid");
  const { img, url } = await load(source, journal.api.route);
  journal.cropper = new Cropper(
    journal,
    img,
    url,
    source instanceof Blob ? source : null,
    shape,
  );
}

// Adds a "Crop image" button beside the current picture when it can be cropped again.
export function cropButton(journal) {
  const stack = journal.$("#panel .art-field .stack");
  const choose = stack?.querySelector('[data-act="image"]');
  if (!choose) return;
  const path = journal.$("#panel [name=image]")?.value ?? "";
  const old = stack.querySelector(".crop-open");
  if (!journal.api.user.can("FILES_UPLOAD") || !croppable(path))
    return old?.remove();
  if (old) return;
  choose.insertAdjacentHTML(
    "afterend",
    button("open", journal.t("crop"), "crop", "crop-open"),
  );
  stack
    .querySelector(".crop-open")
    .addEventListener("click", () =>
      journal.run(() =>
        openCropper(journal, journal.$("#panel [name=image]").value),
      ),
    );
}

class Cropper {
  constructor(journal, img, url, file, shape) {
    Object.assign(this, { journal, img, url, file, kind: journal.editKind });
    this.anchor = shape.anchor;
    this.w0 = img.naturalWidth;
    this.h0 = img.naturalHeight;
    this.pointers = new Map();
    this.views = [];
    this.mount(shape.aspect);
  }
  mount(fallback) {
    const { journal, kind } = this,
      t = journal.t;
    const layer = (this.layer = journal.$("#cropper"));
    const picker = journal.$("#picker");
    this.under = picker.hidden ? journal.$("#panel") : picker;
    this.restore = journal.root.activeElement;
    this.under.inert = true;
    const touch = matchMedia("(pointer: coarse)").matches;
    layer.innerHTML = `<section role="dialog" aria-modal="true" aria-label="${esc(t("crop"))}" class="sheet crop-sheet">
   <div class="sheet-head"><h2>${esc(t("crop"))}</h2><div class="row end">${button("cancel", t("close"), "x", "square")}</div></div>
   <div class="sheet-body">
    <div class="crop-main">
     <div class="crop-stage" role="application" tabindex="0" aria-label="${esc(t("cropArea"))}" aria-describedby="cropKeys"><div class="crop-window ${kind === "achievement" ? "round" : ""}"></div></div>
     <div class="crop-zoom">${button("out", t("cropZoomOut"), "zoom-out", "square")}<input type="range" id="cropZoom" min="1" max="${MAX_ZOOM}" step="0.01" value="1" aria-label="${esc(t("cropZoom"))}">${button("in", t("cropZoomIn"), "zoom-in", "square")}<span class="crop-pct" aria-hidden="true">100%</span>${button("reset", t("cropReset"), "rotate-ccw", "square")}</div>
    </div>
    <div class="crop-side">
     <p class="group">${esc(t("cropPreview"))}</p>
     <div class="crop-previews" inert>${this.previews()}</div>
     <div class="crop-help"><p class="crop-hint">${icon("move")}<span>${esc(t(touch ? "cropHintTouch" : "cropHint"))}</span></p>
     <p class="crop-keys" id="cropKeys">${esc(t("cropKeys"))}</p></div>
    </div>
   </div>
   <div class="crop-actions">${this.file ? button("skip", t("cropSkip"), "", "ghost skip") : ""}<span class="spacer"></span>${button("cancel", t("cancel"), "", "ghost")}${button("apply", t("cropApply"), "check", "primary")}</div>
  </section>`;
    layer.hidden = false;
    this.sheet = layer.querySelector(".crop-sheet");
    this.stage = layer.querySelector(".crop-stage");
    this.window = layer.querySelector(".crop-window");
    this.slider = layer.querySelector("#cropZoom");
    this.pct = layer.querySelector(".crop-pct");
    // The card's frame decides the shape, so the crop follows the card if it is restyled.
    this.aspect = ratio(layer.querySelector(".crop-card .frame")) || fallback;
    const page = layer.querySelector(".crop-page");
    if (
      page &&
      !(Math.abs(ratio(page.querySelector(".frame")) - this.aspect) > 0.01)
    )
      page.hidden = true;
    // Zoom 1 is the largest window of that shape inside the picture.
    this.bw = Math.min(this.w0, this.h0 * this.aspect);
    this.bh = Math.min(this.h0, this.bw / this.aspect);
    this.reset();
    this.img.className = "crop-img";
    this.stage.prepend(this.img);
    this.views.push({ box: this.stage, img: this.img, pos: 0.5, stage: true });
    for (const box of layer.querySelectorAll("[data-live]")) {
      const img = this.img.cloneNode();
      box.append(img);
      this.views.push({
        box,
        img,
        pos: box.matches(".crop-round") ? 0.5 : this.anchor,
      });
    }
    this.listen();
    this.observer = new ResizeObserver(() => this.layout());
    for (const v of this.views) this.observer.observe(v.box);
    this.stage.focus({ preventScroll: true });
  }
  previews() {
    const { journal, kind } = this,
      t = journal.t;
    const value = (name) =>
      String(journal.$(`#panel [name="${name}"]`)?.value ?? "").trim();
    const title = esc(value("title") || t(kind));
    if (kind === "achievement")
      return `<div class="crop-card medals"><article class="medal won"><button type="button" class="hit" tabindex="-1"><span class="seal"><span class="crop-round" data-live></span></span><span class="copy"><h2>${title}</h2><p>${esc(value("subtitle"))}</p></span></button></article></div>`;
    const sub = (summaries[kind] ?? []).map(value).filter(Boolean).join(" · ");
    const mood = kind === "npc" ? value("relation") : "";
    return `<div class="crop-card gallery ${kind}"><article class="figure"><button type="button" class="hit" tabindex="-1"><span class="frame cover" data-live></span><span class="caption"><h2>${title}</h2>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</span>${mood ? `<span class="mood ${esc(mood)}">${esc(t(mood))}</span>` : ""}</button></article></div>
     <figure class="crop-page"><span class="frame portrait ${kind}" data-live></span><figcaption>${esc(t("cropPage"))}</figcaption></figure>`;
  }
  listen() {
    const { stage, journal } = this;
    stage.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      stage.focus({ preventScroll: true });
      try {
        stage.setPointerCapture(event.pointerId);
      } catch {
        /* The pointer is already gone. */
      }
      this.pointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      stage.classList.add("dragging");
    });
    stage.addEventListener("pointermove", (event) => this.drag(event));
    const lift = (event) => {
      this.pointers.delete(event.pointerId);
      if (!this.pointers.size) stage.classList.remove("dragging");
    };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
      stage.addEventListener(type, lift);
    stage.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const unit = [1, 16, 400][event.deltaMode] ?? 1;
        const p = this.local(event);
        this.zoomAt(this.z * Math.exp((-event.deltaY * unit) / 600), p.x, p.y);
      },
      { passive: false },
    );
    stage.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 40 : 8;
      const move = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[event.key];
      if (move) this.pan(...move);
      else if (["+", "="].includes(event.key)) this.zoomAt(this.z * 1.1);
      else if (["-", "_"].includes(event.key)) this.zoomAt(this.z / 1.1);
      else if (event.key === "0") this.reset(true);
      else return;
      event.preventDefault();
    });
    // Keys stay inside the cropper so Foundry's shortcuts don't fire. Tab reaches the focus trap.
    this.sheet.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") event.stopPropagation();
    });
    this.sheet.addEventListener("click", (event) => {
      const b = event.target.closest("[data-crop]");
      if (b && !journal.busy) this.act(b.dataset.crop);
    });
    this.slider.addEventListener("input", () =>
      this.zoomAt(Number(this.slider.value)),
    );
  }
  act(name) {
    if (name === "in") this.zoomAt(this.z * 1.25);
    if (name === "out") this.zoomAt(this.z / 1.25);
    if (name === "reset") this.reset(true);
    if (name === "cancel") this.close();
    if (name === "apply") this.journal.run(() => this.apply());
    if (name === "skip") this.journal.run(() => this.use(this.file));
  }
  // The framing the picture has without cropping: centred, or 15% from the top like the cards.
  reset(draw = false) {
    this.z = 1;
    this.cx = this.w0 / 2;
    this.cy = this.bh / 2 + (this.h0 - this.bh) * this.anchor;
    if (draw) this.schedule();
  }
  // The crop in source pixels, kept inside the picture.
  rect() {
    this.z = clamp(this.z, 1, MAX_ZOOM);
    const sw = this.bw / this.z,
      sh = this.bh / this.z;
    this.cx = clamp(this.cx, sw / 2, this.w0 - sw / 2);
    this.cy = clamp(this.cy, sh / 2, this.h0 - sh / 2);
    return { sx: this.cx - sw / 2, sy: this.cy - sh / 2, sw, sh };
  }
  local(event) {
    const r = this.stage.getBoundingClientRect();
    return {
      x: event.clientX - r.left - this.fx,
      y: event.clientY - r.top - this.fy,
    };
  }
  drag(event) {
    const p = this.pointers.get(event.pointerId);
    if (!p) return;
    const other = [...this.pointers.values()].find((q) => q !== p);
    if (!other) this.pan(event.clientX - p.x, event.clientY - p.y);
    else {
      // Pinch: follow the midpoint and scale by the change in finger distance.
      const before = Math.hypot(p.x - other.x, p.y - other.y);
      const after = Math.hypot(
        event.clientX - other.x,
        event.clientY - other.y,
      );
      this.pan((event.clientX - p.x) / 2, (event.clientY - p.y) / 2);
      const mid = this.local({
        clientX: (event.clientX + other.x) / 2,
        clientY: (event.clientY + other.y) / 2,
      });
      if (before > 0) this.zoomAt((this.z * after) / before, mid.x, mid.y);
    }
    p.x = event.clientX;
    p.y = event.clientY;
  }
  // Moves the picture with the pointer, in screen pixels.
  pan(dx, dy) {
    const s = (this.fw * this.z) / this.bw;
    if (!s) return;
    this.cx -= dx / s;
    this.cy -= dy / s;
    this.schedule();
  }
  // Zooms keeping the point under (fx, fy), in frame pixels, where it is.
  zoomAt(z, fx = this.fw / 2, fy = this.fh / 2) {
    const { sx, sy, sw } = this.rect();
    const s = this.fw / sw;
    if (!s) return;
    const px = sx + fx / s,
      py = sy + fy / s;
    this.z = clamp(z, 1, MAX_ZOOM);
    const sw2 = this.bw / this.z,
      s2 = this.fw / sw2;
    this.cx = px - fx / s2 + sw2 / 2;
    this.cy = py - fy / s2 + this.bh / this.z / 2;
    this.schedule();
  }
  schedule() {
    this.stage.classList.add("moving");
    clearTimeout(this.idle);
    // Let the picture re-render crisply once it stops moving.
    this.idle = setTimeout(() => this.stage.classList.remove("moving"), 250);
    this.raf ||= requestAnimationFrame(() => this.render());
  }
  // Sizes each view once per resize. Moves only change transforms.
  layout() {
    for (const v of this.views) {
      const r = v.box.getBoundingClientRect();
      let w = r.width - v.box.clientLeft * 2,
        h = r.height - v.box.clientTop * 2,
        x = 0,
        y = 0;
      if (v.stage) {
        const pad = w < 480 ? 14 : 24;
        const fw = Math.max(
          0,
          Math.min(w - 2 * pad, (h - 2 * pad) * this.aspect),
        );
        x = (w - fw) / 2;
        y = (h - fw / this.aspect) / 2;
        w = fw;
        h = fw / this.aspect;
        Object.assign(this, { fx: x, fy: y, fw: w, fh: h });
        Object.assign(this.window.style, {
          left: x + "px",
          top: y + "px",
          width: w + "px",
          height: h + "px",
        });
      }
      Object.assign(v, { x, y, w, h, k0: Math.max(w / this.bw, h / this.bh) });
      v.img.style.width = this.w0 * v.k0 + "px";
      v.img.style.height = this.h0 * v.k0 + "px";
    }
    this.render();
  }
  render() {
    this.raf = 0;
    const { sx, sy, sw, sh } = this.rect();
    for (const v of this.views) {
      if (!v.w) continue;
      const k = v.k0 * this.z;
      const tx = v.x + (v.w - sw * k) / 2 - sx * k;
      const ty = v.y + (v.h - sh * k) * v.pos - sy * k;
      v.img.style.transform = `translate(${tx}px, ${ty}px) scale(${this.z})`;
    }
    const pct = Math.round(this.z * 100) + "%";
    this.slider.value = String(this.z);
    this.slider.setAttribute("aria-valuetext", pct);
    this.pct.textContent = pct;
  }
  async apply() {
    const { sx, sy, sw, sh } = this.rect();
    // Long side capped, never larger than the source pixels it covers.
    const scale = Math.min(1, LONG_SIDE / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale)),
      h = Math.max(1, Math.round(w / this.aspect));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.img, sx, sy, sw, sh, 0, 0, w, h);
    if (this.kind === "achievement") {
      // The seal is round: clear the corners.
      ctx.globalCompositeOperation = "destination-in";
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, 2 * Math.PI);
      ctx.fill();
    }
    let blob;
    try {
      blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/webp", 0.9),
      );
    } catch {
      throw Error("cropLoad");
    }
    if (!blob) throw Error("failed");
    // Browsers without a WebP encoder return PNG.
    await this.use(
      new File([blob], "crop." + blob.type.split("/")[1], { type: blob.type }),
    );
  }
  async use(file) {
    const path = await this.journal.api.upload(file);
    this.close();
    // Always the entry picture, even if the text's image picker was used earlier.
    this.journal.insert = false;
    this.journal.choose(path);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.idle);
    this.observer.disconnect();
    if (this.url) URL.revokeObjectURL(this.url);
    this.layer.hidden = true;
    this.layer.replaceChildren();
    this.under.inert = false;
    if (this.journal.cropper === this) this.journal.cropper = null;
    if (this.restore?.isConnected) this.restore.focus({ preventScroll: true });
  }
}
