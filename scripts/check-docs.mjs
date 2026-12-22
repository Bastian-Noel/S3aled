/** Checks every link between the pages of the documentation, their anchors and their pictures: `node scripts/check-docs.mjs`. */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const list = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? list(join(folder, entry.name)) : entry.name.endsWith(".md") ? [join(folder, entry.name)] : []));
const files = [...readdirSync(".").filter((name) => name.endsWith(".md")), ...list("docs")];
/** As GitHub does it. */
const slug = (title) => title.replace(/<[^>]+>|[`*]/gu, "").replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1").trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "").replaceAll(" ", "-");
const anchors = new Map();
const anchorsOf = (path) => {
  if (!anchors.has(path)) {
    const text = readFileSync(path, "utf8").replace(/^ *```[\s\S]*?^ *```/gmu, "");
    anchors.set(path, new Set([...[...text.matchAll(/^#{1,6} (.+)$/gmu)].map((match) => slug(match[1])), ...[...text.matchAll(/id="([^"]+)"/gu)].map((match) => match[1])]));
  }
  return anchors.get(path);
};
let problems = 0;
let links = 0;
for (const file of files) {
  const text = readFileSync(file, "utf8").replace(/^ *```[\s\S]*?^ *```/gmu, "");
  for (const [, first, second] of text.matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/gu)) {
    const target = first ?? second;
    if (/^(https?:|mailto:)/u.test(target)) continue;
    links += 1;
    const [path, anchor] = target.split("#");
    const full = path ? normalize(join(dirname(file), decodeURI(path))) : file;
    if (!existsSync(full) || (anchor && full.endsWith(".md") && !anchorsOf(full).has(decodeURIComponent(anchor)))) {
      problems += 1;
      console.error(`${file}: ${target}`);
    }
  }
}
console.log(`${files.length} pages, ${links} links, ${problems} broken`);
process.exitCode = problems ? 1 : 0;
