/**
 * Turns docs/ into the pages of the GitHub wiki, in wiki/: `node scripts/wiki.mjs`.
 * The documentation is written once, in docs/. The wiki has no folders: names, links and pictures are adapted here.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";

const REPOSITORY = process.env.GITHUB_REPOSITORY ?? "Bastian-Noel/S3aled";
const out = "wiki";
const ORDER = ["README", "install", "settings", "all-settings", "automations", "storage", "email", "accounts", "using", "admin", "maintain", "legal", "how-it-works", "security", "faq", "develop"];
const folders = { "docs/en": "", "docs/fr": "FR-", "docs/project": "Project-" };
const heading = (path) => readFileSync(path, "utf8").match(/^# (.+)$/mu)[1].trim();
const pages = new Map();
for (const [folder, prefix] of Object.entries(folders)) {
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".md"))) {
    const path = `${folder}/${file}`;
    const name = path === "docs/en/README.md" ? "Home" : file === "README.md" ? `${prefix}Home` : prefix + heading(path).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/gu, "");
    pages.set(path, { name, title: heading(path) });
  }
}

function link(target, from) {
  if (/^(https?:|mailto:|#)/u.test(target)) return target;
  const [path, anchor] = target.split("#");
  const full = posix.join(posix.dirname(from), decodeURI(path));
  const page = pages.get(full);
  if (page) return encodeURI(page.name) + (anchor ? `#${anchor}` : "");
  const image = /\.(svg|png|gif)$/u.test(full);
  return image ? `https://raw.githubusercontent.com/${REPOSITORY}/main/${full}` : `https://github.com/${REPOSITORY}/blob/main/${full}${anchor ? `#${anchor}` : ""}`;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const [path, { name }] of pages) {
  const body = readFileSync(path, "utf8")
    .replace(/\]\(([^)\s]+)\)/gu, (_, target) => `](${link(target, path)})`)
    .replace(/(src|href)="([^"]+)"/gu, (_, attribute, target) => `${attribute}="${link(target, path)}"`)
    // The wiki shows the name of the page above it.
    .replace(/^# .+\n+/u, "");
  writeFileSync(join(out, `${name}.md`), body);
}
const menu = (folder) => ORDER.map((id) => pages.get(`${folder}/${id}.md`)).map(({ name, title }) => `- [${title}](${encodeURI(name)})`).join("\n");
writeFileSync(join(out, "_Sidebar.md"), `### English\n\n${menu("docs/en")}\n\n### Français\n\n${menu("docs/fr")}\n`);
writeFileSync(join(out, "_Footer.md"), `Written in [docs/](https://github.com/${REPOSITORY}/tree/main/docs): correct it there, this wiki follows.\n`);
console.log(`${pages.size} pages in ${out}/`);
