// Prints the CHANGELOG.md section of a version. Fails when the tag, package.json and the changelog disagree.
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const wanted = (process.argv[2] ?? `v${version}`).replace(/^v/u, "");
if (wanted !== version) {
  console.error(`The tag says ${wanted}, package.json says ${version}.`);
  process.exit(1);
}
const section = readFileSync("CHANGELOG.md", "utf8").replaceAll("\r\n", "\n").split(/^## /mu).find((part) => part.split(/\s/u)[0] === version);
if (!section) {
  console.error(`CHANGELOG.md has no « ## ${version} » section.`);
  process.exit(1);
}
console.log(section.split("\n").slice(1).join("\n").trim());
