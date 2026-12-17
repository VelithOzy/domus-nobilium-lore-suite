import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { zipSync, unzipSync } from "fflate";
import assert from "node:assert/strict";
const manifest = JSON.parse(readFileSync("module.json", "utf8"));
assert.equal(
  manifest.version,
  JSON.parse(readFileSync("package.json", "utf8")).version,
);
assert.ok(manifest.download.endsWith("/v" + manifest.version + "/module.zip"));
const files = [
  "module.json",
  "README.md",
  ...["scripts", "styles", "assets"].flatMap((dir) =>
    readdirSync(dir).map((name) => dir + "/" + name),
  ),
];
const payload = Object.fromEntries(
  files.map((path) => [path, readFileSync(path)]),
);
const zip = zipSync(payload, { level: 9 });
const contents = unzipSync(zip);
for (const path of [
  ...manifest.esmodules,
  "module.json",
  "styles/journal.css",
  "assets/dusk.webp",
]) {
  assert.ok(contents[path]?.length, path);
  assert.ok(payload[path].equals(contents[path]));
}
// The faces the journal registers ship with it.
for (const family of ["literata", "source-sans-3"]) {
  assert.ok(contents["assets/" + family + "-LICENSE.txt"]?.length, family);
  for (const face of ["400-normal", "400-italic", "600-normal"])
    assert.ok(contents["assets/" + family + "-latin-" + face + ".woff2"]?.length, family + " " + face);
}
// The bundled achievement icons were removed and must not come back.
assert.ok(!Object.keys(contents).some((path) => /relic/i.test(path)));
mkdirSync("dist", { recursive: true });
writeFileSync("dist/module.zip", zip);
writeFileSync("dist/module.json", payload["module.json"]);
console.log("Verified", files.length, "files in dist/module.zip");
