// Long edge in pixels, allowing for high-density screens.
export const cardSize = (kind) =>
  kind === "achievement" ? 160 : kind === "place" ? 512 : 384;

export async function resize(source, limit) {
  const bitmap = await createImageBitmap(source);
  try {
    const scale = limit / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    return blob?.type === "image/webp" ? blob : null;
  } finally {
    bitmap.close();
  }
}

// Older entries, character portraits and pictures selected from Foundry's library
// have no uploaded thumbnail. Decode only near the viewport, sharing work across
// repeated portraits and redraws. Remote images may not permit canvas access.
export class Thumbnails {
  cache = new Map();
  queue = new Set();
  running = 0;
  observer = new IntersectionObserver((records) => {
    for (const { target, isIntersecting } of records) {
      if (isIntersecting) this.queue.add(target);
      else this.queue.delete(target);
    }
    this.drain();
  }, { rootMargin: "320px" });

  watch(list) {
    this.observer.disconnect();
    this.queue.clear();
    for (const img of list.querySelectorAll("img[data-src]")) this.observer.observe(img);
  }

  drain() {
    for (const img of this.queue) {
      if (this.running >= 3) break;
      this.queue.delete(img);
      this.observer.unobserve(img);
      const { src, size } = img.dataset;
      if (!img.isConnected || !src) continue;
      // Taken: a later redraw that keeps this picture must not load it again.
      delete img.dataset.src;
      const key = size + ":" + src;
      const job = this.cache.get(key) ?? this.make(src, Number(size)).catch(() => src);
      this.cache.delete(key);
      this.cache.set(key, job);
      if (this.cache.size > 256) {
        const oldest = this.cache.keys().next().value;
        this.cache.get(oldest).then((url) => {
          if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        });
        this.cache.delete(oldest);
      }
      this.running++;
      job.then((url) => {
        if (img.isConnected) img.src = url;
        this.running--;
        this.drain();
      });
    }
  }

  async make(src, size) {
    const url = new URL(src, document.baseURI);
    if (url.origin !== location.origin || /\.svg$/i.test(url.pathname)) return src;
    const image = new Image();
    image.referrerPolicy = "no-referrer";
    image.src = src;
    await image.decode();
    const blob = await resize(image, size);
    return blob ? URL.createObjectURL(blob) : src;
  }
}
