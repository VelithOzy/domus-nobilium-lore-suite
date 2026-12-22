import test from "node:test";
import assert from "node:assert/strict";

let seen;
globalThis.IntersectionObserver = class {
  constructor(callback) {
    seen = (target) => callback([{ target, isIntersecting: true }]);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
};
const { Thumbnails } = await import("../scripts/thumbnails.js");
const settle = () => new Promise((done) => setTimeout(done));

test("a cover seen again after it loaded keeps its picture", async () => {
  const thumbnails = new Thumbnails();
  const made = [];
  thumbnails.make = async (src) => (made.push(src), "blob:" + src);
  const img = { dataset: { src: "a.webp", size: "384" }, isConnected: true };
  seen(img);
  await settle();
  // A redraw can watch a cover that is still loading, so the observer reports it late.
  seen(img);
  await settle();
  assert.equal(img.src, "blob:a.webp");
  assert.deepEqual(made, ["a.webp"]);
});
