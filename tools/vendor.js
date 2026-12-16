import fs from "node:fs";
const assets = "assets/";
for (const [family, faces] of [
  ["cinzel", ["600-normal"]],
  ["source-sans-3", ["400-normal", "600-normal"]],
  ["eb-garamond", ["400-normal", "400-italic", "600-normal"]],
]) {
  const root = "node_modules/@fontsource/" + family + "/";
  fs.copyFileSync(root + "LICENSE", assets + family + "-LICENSE.txt");
  for (const face of faces) {
    const path = family + "-latin-" + face + ".woff2";
    fs.copyFileSync(root + "files/" + path, assets + path);
  }
}
const icons = {};
for (const name of "trophy users book-open settings x plus search check lock award chevron-up chevron-down chevron-right message-circle pencil trash-2 upload image arrow-left star skull compass shield sun user-round crown scroll-text bookmark bell triangle-alert feather heading bold italic eye download library save list-filter folder folder-plus folder-open folder-input import map-pin file-json maximize-2 list arrow-up-down ban flame thermometer snowflake crop zoom-in zoom-out rotate-ccw move".split(
  " ",
)) {
  const raw = fs.readFileSync(
    "node_modules/lucide-static/icons/" + name + ".svg",
    "utf8",
  );
  icons[name] = raw
    .split(/<svg[^>]*>/)[1]
    .split("</svg>")[0]
    .trim();
}
fs.copyFileSync(
  "node_modules/lucide-static/LICENSE",
  assets + "lucide-LICENSE.txt",
);
fs.writeFileSync(
  "scripts/icons.js",
  "// Lucide icons. See assets/lucide-LICENSE.txt\nexport const icons = " +
    JSON.stringify(icons, null, 2) +
    ";\n",
);
